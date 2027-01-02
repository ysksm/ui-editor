import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { emptyProject, smallProject } from "../fixture.test-util.js";
import type { NavigateAction, OpenDialogAction, Project } from "../schema.js";
import { checkProject } from "../validate.js";
import { findNode } from "../walk.js";
import { addParam, deleteParam, paramNameProblem, renameParam, updateParam } from "./params.js";

const apply = (p: Project, recipe: (d: Project) => void) => produce(p, recipe);
const errors = (p: Project) =>
  checkProject(p)
    .filter((i) => i.severity === "error")
    .map((i) => i.message);
const detail = (p: Project) => p.screens[1]!;
const toDetail = (p: Project) =>
  findNode(p.screens[0]!.root, "table")!.events!.rowClick![0] as NavigateAction;
const toDelete = (p: Project) =>
  findNode(detail(p).root, "btn1")!.events!.click![0] as OpenDialogAction;

describe("パラメータの編集操作", () => {
  it("名前の決まり: 識別子・重複（画面ごと）", () => {
    const c = detail(smallProject());
    expect(paramNameProblem(c, "mode")).toBeUndefined();
    expect(paramNameProblem(c, "my-mode")).toMatch(/英字・数字・_/);
    expect(paramNameProblem(c, "deviceId")).toBe('"deviceId" は既にあります');
    expect(paramNameProblem(c, "deviceId", "deviceId")).toBeUndefined();
    expect(paramNameProblem(smallProject().screens[0]!, "deviceId")).toBeUndefined();
  });

  it("足すと、空いている番号の名前と文字列の型。名前と定義を渡してもよい", () => {
    const names: string[] = [];
    const p = apply(smallProject(), (d) => {
      names.push(addParam(d, "devices"), addParam(d, "devices"));
      names.push(addParam(d, "devices", { name: "only", def: { type: "boolean" } }));
    });
    expect(names).toEqual(["param1", "param2", "only"]);
    expect(p.screens[0]!.params).toEqual({
      param1: { type: "string" },
      param2: { type: "string" },
      only: { type: "boolean" },
    });
    expect(() => apply(p, (d) => void addParam(d, "devices", { name: "only" }))).toThrow();
    expect(() => apply(p, (d) => void addParam(d, "nope"))).toThrow(/"nope" がありません/);
  });

  it("型を ref にすると参照先が決まり、ほかの型にすると参照先が消える。必須は true だけ残す", () => {
    const p = apply(smallProject(), (d) => {
      addParam(d, "devices");
      updateParam(d, "devices", "param1", { type: "ref", required: true });
    });
    expect(p.screens[0]!.params!.param1).toEqual({
      type: "ref",
      entity: "Device",
      required: true,
    });
    const q = apply(p, (d) => {
      updateParam(d, "devices", "param1", { entity: "Alarm" });
      updateParam(d, "devices", "param1", { required: false });
    });
    expect(q.screens[0]!.params!.param1).toEqual({ type: "ref", entity: "Alarm" });
    const r = apply(q, (d) => updateParam(d, "devices", "param1", { type: "number" }));
    expect(r.screens[0]!.params!.param1).toEqual({ type: "number" });
    expect(() => apply(r, (d) => updateParam(d, "devices", "nope", {}))).toThrow(
      /パラメータ "nope" はありません/,
    );

    // 扱うエンティティの無い画面では先頭のエンティティ。エンティティが 1 つも無ければ選べない
    const s = apply(smallProject(), (d) => {
      delete d.screens[0]!.entity;
      addParam(d, "devices", { def: { type: "string" } });
      updateParam(d, "devices", "param1", { type: "ref" });
    });
    expect(s.screens[0]!.params!.param1!.entity).toBe("Device");
    const none = { ...emptyProject(), screens: [{ id: "home", name: "ホーム" }] };
    expect(() =>
      apply(none, (d) => {
        addParam(d, "home");
        updateParam(d, "home", "param1", { type: "ref" });
      }),
    ).toThrow("参照するエンティティがありません");
  });

  it("名前を変えると、path と渡している値（onClose の中も）も書き換える（式は変えない）。並びはそのまま", () => {
    const p = apply(smallProject(), (d) => {
      addParam(d, "deviceDetail", { name: "tab" });
      // 閉じた後に、詳細へ戻る
      toDelete(d).onClose = {
        cancel: [
          { type: "navigate", to: "deviceDetail", params: { tab: "x", deviceId: "{{ 1 }}" } },
        ],
      };
      renameParam(d, "deviceDetail", "deviceId", "id");
    });
    expect(Object.keys(detail(p).params!)).toEqual(["id", "tab"]);
    expect(detail(p).path).toBe("/devices/:id");
    expect(toDetail(p).params).toEqual({ id: "{{ event.row.id }}" });
    const after = toDelete(p).onClose!.cancel![0] as NavigateAction;
    expect(Object.keys(after.params!)).toEqual(["tab", "id"]);
    // 詳細の中の式と、削除の確認（別のダイアログ）の同じ名前のパラメータには触らない
    expect(toDelete(p).params).toEqual({ deviceId: "{{ params.deviceId }}" });
    expect(p.dialogs[0]!.params).toHaveProperty("deviceId");
    expect(errors(p)).toEqual([]);
    expect(() => apply(p, (d) => renameParam(d, "deviceDetail", "id", "tab"))).toThrow();
    expect(() => apply(p, (d) => renameParam(d, "deviceDetail", "nope", "x"))).toThrow();
    expect(apply(p, (d) => renameParam(d, "deviceDetail", "id", "id"))).toBe(p);
    // path の、名前が前から同じ字で始まる別のパラメータには触らない
    const q = apply(p, (d) => {
      detail(d).path = "/devices/:id/:idx";
      renameParam(d, "deviceDetail", "id", "device");
    });
    expect(detail(q).path).toBe("/devices/:device/:idx");
  });

  it("消すと、渡している値も消える。path の指定は残って検証で指摘される", () => {
    const p = apply(smallProject(), (d) => deleteParam(d, "deviceDetail", "deviceId"));
    expect(detail(p)).not.toHaveProperty("params");
    expect(toDetail(p)).toEqual({ type: "navigate", to: "deviceDetail" });
    expect(errors(p)).toEqual(['path のパラメータ "deviceId" が params にありません']);
    expect(() => apply(p, (d) => deleteParam(d, "deviceDetail", "deviceId"))).toThrow();
    // ほかのパラメータの値は残す
    const q = apply(smallProject(), (d) => {
      addParam(d, "deviceDetail", { name: "tab" });
      toDetail(d).params!.tab = "alarms";
      deleteParam(d, "deviceDetail", "deviceId");
    });
    expect(toDetail(q).params).toEqual({ tab: "alarms" });
    expect(Object.keys(detail(q).params!)).toEqual(["tab"]);
  });
});
