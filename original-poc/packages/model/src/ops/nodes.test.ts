import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { smallProject } from "../fixture.test-util.js";
import type { Project } from "../schema.js";
import { checkProject } from "../validate.js";
import { findNode } from "../walk.js";
import { addContainer } from "./containers.js";
import {
  addNode,
  bindingOptions,
  conditionOptions,
  duplicateNode,
  moveNode,
  moveNodeInto,
  nodeIdProblem,
  removeNode,
  renameNodeId,
  updateNode,
  type BindingOption,
} from "./nodes.js";

const apply = (p: Project, recipe: (d: Project) => void) => produce(p, recipe);
const childIds = (p: Project, screen: number, id?: string) =>
  (id ? findNode(p.screens[screen]!.root, id) : p.screens[screen]!.root)!.children!.map(
    (n) => n.id,
  );

describe("ノードの編集操作", () => {
  it("部品を足す（root が無ければ Box を作る）。id は種類から連番", () => {
    const ids: string[] = [];
    const p = apply(smallProject(), (d) => {
      addContainer(d, "screen", { id: "home" });
      ids.push(
        addNode(d, "home", "Text"),
        addNode(d, "home", "Button"),
        addNode(d, "home", "Text"),
      );
      ids.push(addNode(d, "home", "Box", { index: 0 }));
      ids.push(addNode(d, "home", "Button", { parent: "box1" }));
    });
    expect(ids).toEqual(["text1", "button1", "text2", "box1", "button2"]);
    expect(childIds(p, 2)).toEqual(["box1", "text1", "button1", "text2"]);
    expect(childIds(p, 2, "box1")).toEqual(["button2"]);
    expect(findNode(p.screens[2]!.root, "button1")).toEqual({
      id: "button1",
      type: "Button",
      props: { label: "ボタン" },
    });
    expect(() => apply(p, (d) => void addNode(d, "home", "Text", { parent: "text1" }))).toThrow(
      "Box だけ",
    );
    expect(checkProject(p).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("並べ替え・別の Box へ移す・消す・id を変える", () => {
    const base = apply(smallProject(), (d) => {
      addNode(d, "devices", "Text");
      addNode(d, "devices", "Box");
    });
    expect(childIds(base, 0)).toEqual(["table", "text1", "box1"]);
    const p = apply(base, (d) => {
      moveNode(d, "devices", "text1", -1);
      moveNodeInto(d, "devices", "table", "box1");
    });
    expect(childIds(p, 0)).toEqual(["text1", "box1"]);
    expect(childIds(p, 0, "box1")).toEqual(["table"]);
    expect(() => apply(p, (d) => moveNodeInto(d, "devices", "box1", "box1"))).toThrow("自分の中");
    const q = apply(p, (d) => {
      renameNodeId(d, "devices", "text1", "heading");
      removeNode(d, "devices", "box1");
    });
    expect(childIds(q, 0)).toEqual(["heading"]);
    expect(nodeIdProblem(q.screens[0]!, "page")).toBe('"page" は既にあります');
    expect(apply(q, (d) => removeNode(d, "devices", "page")).screens[0]!.root).toBeUndefined();
  });

  it("id が重複した木（直す前の状態）で移しても、ほかの部品は消えない", () => {
    const twins = apply(smallProject(), (d) => {
      addNode(d, "devices", "Box", { id: "row" });
      addNode(d, "devices", "Text", { id: "note" });
      const page = d.screens[0]!.root!;
      page.children!.push({ id: "note", type: "Button" });
      findNode(page, "row")!.children!.push({ id: "note", type: "Table" });
    });
    const types = (p: Project, parent: string) =>
      findNode(p.screens[0]!.root, parent)!.children!.map((n) => `${n.type} ${n.id}`);
    const p = apply(twins, (d) => moveNodeInto(d, "devices", "note", "row", 0));
    expect(types(p, "page")).toEqual(["Table table", "Box row", "Button note"]);
    expect(types(p, "row")).toEqual(["Text note", "Table note"]);
  });

  it("複製: 中の部品とイベントごと、すぐ後ろに置く。id は番号を進める", () => {
    const base = apply(smallProject(), (d) => {
      addNode(d, "devices", "Box", { id: "row" });
      addNode(d, "devices", "Button", { parent: "row", id: "button1" });
      addNode(d, "devices", "Button", { parent: "row", id: "button2" });
      addNode(d, "devices", "Text", { id: "note" });
      updateNode(d, "devices", "button1", {
        events: { click: [{ type: "navigate", to: "deviceDetail" }] },
      });
    });
    const made: string[] = [];
    const p = apply(base, (d) => {
      made.push(duplicateNode(d, "devices", "row"), duplicateNode(d, "devices", "button1"));
    });
    expect(made).toEqual(["row2", "button5"]);
    expect(childIds(p, 0)).toEqual(["table", "row", "row2", "note"]);
    expect(childIds(p, 0, "row")).toEqual(["button1", "button5", "button2"]);
    expect(childIds(p, 0, "row2")).toEqual(["button3", "button4"]);
    // 写しは別もの（元を変えても付いてこない）
    const moved = apply(p, (d) => {
      updateNode(d, "devices", "button1", { events: undefined });
    });
    expect(findNode(moved.screens[0]!.root, "button3")!.events).toEqual({
      click: [{ type: "navigate", to: "deviceDetail" }],
    });
    expect(checkProject(p).filter((i) => i.severity === "error" && /重複/.test(i.message))).toEqual(
      [],
    );
    expect(() => apply(p, (d) => void duplicateNode(d, "devices", "page"))).toThrow("いちばん上");
  });

  it("props の一部を変える・visible・イベント・本物の部品にする", () => {
    const p = apply(smallProject(), (d) => {
      d.screens[1]!.root!.children![0]!.placeholder = true;
      updateNode(d, "deviceDetail", "btn1", {
        props: { label: "削除", variant: "danger" },
        visible: "{{ record != null }}",
        placeholder: false,
      });
      updateNode(d, "devices", "table", { props: { entity: undefined }, events: {} });
    });
    expect(findNode(p.screens[1]!.root, "btn1")).toMatchObject({
      props: { label: "削除", variant: "danger" },
      visible: "{{ record != null }}",
    });
    expect(findNode(p.screens[1]!.root, "btn1")!.placeholder).toBeUndefined();
    expect(findNode(p.screens[0]!.root, "table")).toEqual({
      id: "table",
      type: "Table",
      props: { rows: "{{ data.Device }}" },
    });
  });
});

describe("式の候補", () => {
  const of = (options: BindingOption[]) => new Map(options.map((o) => [o.expression, o.label]));

  it("bindingOptions: その画面で使える名前と、何の値かの説明", () => {
    const p = smallProject();
    const detail = of(bindingOptions(p, "deviceDetail"));
    expect(Object.fromEntries(detail)).toMatchObject({
      "record?.name": "名前",
      "record?.alarms ?? []": "アラームの一覧",
      "params.deviceId": "受け取ったパラメータ",
      "data.Device": "機器の一覧",
      "data.Device.length": "機器の件数",
      "data.Alarm": "アラームの一覧",
      "state.keyword": "アプリの状態",
      "state.selection.Device?.name": "選んでいる機器の名前",
    });
    // 子のエンティティの一覧は、親の中にあるので件数は出さない。フォームでなければ draft は無い
    expect(detail.has("data.Alarm.length")).toBe(false);
    expect(detail.has("draft.name")).toBe(false);
    // 表の中では row が先頭。同じ式は 1 つにする
    const inRow = bindingOptions(p, "devices", { tableEntity: "Device" });
    expect(inRow[0]!.expression).toBe("row.id");
    expect(of(inRow).size).toBe(inRow.length);
  });

  it("bindingOptions: フォームでは、入力中の値と入力エラー", () => {
    const p = apply(smallProject(), (d) => void (d.screens[1]!.kind = "form"));
    expect(Object.fromEntries(of(bindingOptions(p, "deviceDetail")))).toMatchObject({
      "draft.name": "入力中の名前",
      "errors.name": "名前の入力エラー",
    });
  });

  it("conditionOptions: レコードの列挙の値・行を選んでいるか。レコードの無い一覧では、列挙は出さない", () => {
    const p = smallProject();
    const detail = of(conditionOptions(p, "deviceDetail"));
    expect(Object.fromEntries(detail)).toMatchObject({
      'record?.status === "online"': "statusが online",
      "state.selection.Device != null": "機器を選んでいる",
      "state.selection.Device == null": "機器を選んでいない",
    });
    expect([...detail.keys()][0]).toBe('record?.status === "online"');
    const list = [...of(conditionOptions(p, "devices")).keys()];
    expect(list.some((e) => e.startsWith("record"))).toBe(false);
    expect(list.some((e) => e.includes("Alarm"))).toBe(false);
  });
});
