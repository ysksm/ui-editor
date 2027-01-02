import { BUILTIN_NODE_TYPES } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { fieldLabel } from "./issue-node";
import { PANEL_SECTIONS, readSections, sectionOf } from "./panel-sections";

describe("右の列の区分", () => {
  it("項目を出す区分: 表示条件・イベントは「動作」、並び・間隔・種類は「見た目」、ほかの props は「内容」", () => {
    expect(["visible", "events.click", "events.rowSelect"].map(sectionOf)).toEqual(
      Array(3).fill("behavior"),
    );
    expect(["props.direction", "props.gap", "props.variant"].map(sectionOf)).toEqual(
      Array(3).fill("style"),
    );
    expect(["props.disabled", "props.requires", "props.selectable"].map(sectionOf)).toEqual(
      Array(3).fill("behavior"),
    );
    expect(
      ["props.text", "props.checked", "props.columns[1].value", "props.options[0].label"].map(
        sectionOf,
      ),
    ).toEqual(Array(4).fill("content"));
    // 見出しにある id と、パネルに欄の無い項目は、どの区分にも入らない
    expect(["", "id", "type", "style", "repeat"].map(sectionOf)).toEqual(Array(5).fill(undefined));
  });

  it("パネルに欄のある項目は、id のほかは、どれかの区分に入る", () => {
    const keys = ["direction", "gap", "text", "label", "variant", "requires", "disabled"];
    keys.push("value", "error", "options", "checked", "rows", "entity", "selectable");
    for (const type of BUILTIN_NODE_TYPES)
      for (const field of ["visible", "events.click", ...keys.map((k) => `props.${k}`)])
        if (fieldLabel({ type }, field)) expect(sectionOf(field), `${type} ${field}`).toBeDefined();
  });

  it("覚えていた値から、知っている区分だけを取り出す", () => {
    expect(readSections(["style", "nope", 3, "style", "params"])).toEqual(["style", "params"]);
    expect(readSections([])).toEqual([]);
    expect(readSections(["toString"])).toEqual([]);
    for (const broken of [undefined, null, "style", { style: true }])
      expect(readSections(broken)).toBeUndefined();
    expect(readSections(Object.keys(PANEL_SECTIONS))).toEqual(Object.keys(PANEL_SECTIONS));
  });
});
