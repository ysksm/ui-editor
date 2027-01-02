import { BUILTIN_NODE_TYPES, type Node } from "@ui-editor/poc-model";
import { currentFrame, scopeFor, start } from "@ui-editor/poc-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import { NodeView } from "../../preview/NodeView";
import { changedFrom, defaultOf } from "./prop-defaults";

const KEYS = ["direction", "gap", "variant", "requires", "disabled", "selectable", "visible"];

describe("項目の既定", () => {
  const project = loadExample();
  const runtime = start(project);
  const scope = scopeFor(project, runtime, currentFrame(runtime)!);
  const html = (node: Node) =>
    renderToStaticMarkup(
      <NodeView node={node} ctx={{ project, runtime, scope, fire: () => {} }} />,
    );
  const base = (type: string): Node => ({
    id: "probe",
    type,
    props: type === "Table" ? { rows: "{{ data.Device }}", entity: "Device" } : {},
  });

  it("どの既定も、項目が無いときのプレビューと同じ結果になる（「既定に戻す」で、言ったとおりの値になる）", () => {
    let checked = 0;
    for (const type of BUILTIN_NODE_TYPES)
      for (const key of KEYS) {
        const initial = defaultOf({ type }, key);
        if (!initial) continue;
        const node = base(type);
        const explicit: Node =
          key === "visible"
            ? { ...node, visible: initial.value as boolean }
            : { ...node, props: { ...node.props, [key]: initial.value } };
        expect(html(explicit), `${type}.${key}`).toBe(html(node));
        expect(initial.text).not.toBe("");
        checked++;
      }
    // 表示条件が 8 種類ぶんと、並び・間隔・種類 2 つ・要る選択・無効・選択
    expect(checked).toBe(BUILTIN_NODE_TYPES.length + 7);
  });

  it("既定と違う値だけを「変わっている」とする。既定と同じ値・保存されていない項目・中身の項目は、変わっていない", () => {
    const box = (props: Node["props"]) => ({ id: "a", type: "Box", props });
    expect(changedFrom(box({ direction: "row" }), "direction")?.text).toBe("縦");
    expect(changedFrom(box({ direction: "column" }), "direction")).toBeUndefined();
    expect(changedFrom(box({}), "direction")).toBeUndefined();
    expect(changedFrom(box({ gap: 0 }), "gap")?.text).toBe("8");
    expect(changedFrom(box({ gap: 8 }), "gap")).toBeUndefined();
    const text: Node = { id: "a", type: "Text", props: { text: "あ" }, visible: "{{ false }}" };
    expect(changedFrom(text, "text")).toBeUndefined();
    expect(changedFrom(text, "visible")?.text).toBe("常に表示");
    expect(changedFrom({ ...text, visible: true }, "visible")).toBeUndefined();
    // 組み込みにない種類
    expect(changedFrom({ id: "a", type: "Chart", props: { gap: 1 } }, "gap")).toBeUndefined();
  });
});
