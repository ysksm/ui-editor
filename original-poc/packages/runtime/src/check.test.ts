import { formatPath, loadProject, type Node, type Project } from "@ui-editor/poc-model";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkExpressions } from "./check.js";
import { start } from "./engine.js";
import { SCOPE_NAMES, scopeFor } from "./scope.js";

function example(): Project {
  const r = loadProject(
    readFileSync(new URL("../../../examples/device-monitor.poc.json", import.meta.url), "utf8"),
  );
  if (!r.success) throw new Error("題材");
  return r.project;
}

/** 部品 1 つだけの画面を調べて、「場所: 文」にする（場所は部品から先）。 */
function check(node: Omit<Node, "id">, mount?: NonNullable<Node["events"]>[string]): string[] {
  const project: Pick<Project, "screens" | "dialogs"> = {
    screens: [
      {
        id: "s",
        name: "画面",
        path: "/s",
        root: { id: "n", ...node },
        ...(mount && { events: { mount } }),
      },
    ],
    dialogs: [],
  };
  return checkExpressions(project).map((i) => {
    expect(i.severity).toBe("error");
    return `${formatPath(i.path).replace(/^screens\[0\]\.(root\.?)?/, "")}: ${i.message}`;
  });
}

describe("checkExpressions: 式そのものの誤り（評価しない）", () => {
  it("題材には無い。いつも使える名前は、評価のスコープと同じ", () => {
    const project = example();
    expect(checkExpressions(project)).toEqual([]);
    const rt = start(project);
    expect(Object.keys(scopeFor(project, rt, rt.history[0]!))).toEqual([...SCOPE_NAMES]);
  });

  it("構文の誤り・使えない書き方・無い名前。式が 2 つ以上なら、どの式かを付ける", () => {
    const text = (value: string) => check({ type: "Text", props: { text: value } });
    expect(text("{{ recrd.name }}")).toEqual(["props.text: recrd は定義されていません"]);
    expect(text("{{ a + b }}")).toEqual(["props.text: a, b は定義されていません"]);
    expect(text("{{ record. }}")[0]).toMatch(/^props\.text: 構文エラー: /);
    expect(text("{{ state.n = 1 }}")).toEqual(["props.text: 式の中で代入はできません"]);
    expect(text("{{ params.id }} と {{ foo }}")).toEqual([
      "props.text: {{ foo }}: foo は定義されていません",
    ]);
    // 値が取れるかは調べない（データしだい）。許しているグローバルと、式の中の引数は使える
    expect(text("{{ record.a.b.c }}")).toEqual([]);
    expect(text("{{ Math.max(...data.Device.map((d) => d.n)) }}")).toEqual([]);
    // `{{ }}` の対応が崩れているものは、checkProject が知らせる
    expect(text("{{ recrd")).toEqual([]);
    expect(text("ふつうの文字")).toEqual([]);
  });

  it("表示条件・style・入れ子の値も見る。場所は、検証と同じ path", () => {
    expect(
      check({
        type: "Select",
        visible: "{{ v }}",
        props: { options: [{ value: "a", label: "{{ l }}" }], disabled: false },
        style: { color: "{{ c }}", width: 10 },
      }),
    ).toEqual([
      "visible: v は定義されていません",
      "props.options[0].label: l は定義されていません",
      "style.color: c は定義されていません",
    ]);
  });

  it("表の列の値だけ、row と index が使える（見出し・ほかの項目では使えない）", () => {
    const column = { header: "{{ row.h }}", value: "{{ row.v + index }}" };
    expect(check({ type: "Table", props: { rows: "{{ row }}", columns: [column, null] } })).toEqual(
      ["props.rows: row は定義されていません", "props.columns[0].header: row は定義されていません"],
    );
    // 表でない部品の columns は、ふつうの値
    expect(check({ type: "Box", props: { columns: [column] } })).toHaveLength(2);
  });

  it("repeat の中では、1 件の名前と index が使える（each は外の名前だけ）", () => {
    const leaf: Node = { id: "leaf", type: "Text", props: { text: "{{ d.name }} {{ index }}" } };
    const box = (each: string) => ({
      type: "Box",
      repeat: { each, as: "d", key: "{{ d.id }}" },
      children: [leaf],
    });
    expect(check(box("{{ data.Device }}"))).toEqual([]);
    expect(check(box("{{ d.children }}"))).toEqual(["repeat.each: d は定義されていません"]);
    expect(check({ type: "Box", children: [leaf] })).toEqual([
      "children[0].props.text: {{ d.name }}: d は定義されていません",
      "children[0].props.text: {{ index }}: index は定義されていません",
    ]);
  });

  it("アクション: イベントごとに使える名前が違う。閉じた後のアクションは、開いた側の名前で動く", () => {
    const go = (value: string) => [{ type: "navigate" as const, to: "s", params: { id: value } }];
    expect(
      check({
        type: "Table",
        events: {
          rowClick: go("{{ row.id + index + event.row.id }}"),
          change: go("{{ event.value }}"),
          click: go("{{ event.value }}"),
        },
      }),
    ).toEqual(["events.click[0].params.id: event は定義されていません"]);
    expect(
      check({
        type: "Table",
        events: {
          rowSelect: [
            {
              type: "openDialog",
              dialog: "d",
              when: "{{ no }}",
              onClose: { ok: go("{{ row.id + other }}") },
            },
          ],
        },
      }),
    ).toEqual([
      "events.rowSelect[0].when: no は定義されていません",
      "events.rowSelect[0].onClose.ok[0].params.id: other は定義されていません",
    ]);
    // 画面を開いたとき
    expect(check({ type: "Box" }, go("{{ event }}"))).toEqual([
      "events.mount[0].params.id: event は定義されていません",
    ]);
  });
});
