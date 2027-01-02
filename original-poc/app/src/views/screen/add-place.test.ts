import { BUILTIN_NODE_TYPES, findContainer, type Node } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import { addPlaces, addSections } from "./add-place";

const devices = findContainer(loadExample(), "devices")!.container.root!;

describe("addPlaces: 足した部品が入る場所", () => {
  it("いちばん上でない Box を選んでいるときだけ 2 つ: 中の末尾と、その Box の後ろ", () => {
    expect(addPlaces(devices, "toolbar")).toEqual([
      { label: "toolbar の中の末尾に入れる", parent: "toolbar" },
      { label: "toolbar の後ろに置く", parent: "page", index: 2 },
    ]);
  });

  it("いちばん上の Box を選んでいるときは、中の末尾だけ", () => {
    expect(addPlaces(devices, "page")).toEqual([
      { label: "page の中の末尾に入れる", parent: "page" },
    ]);
  });

  it("Box 以外を選んでいるときは、その後ろ", () => {
    expect(addPlaces(devices, "title")).toEqual([
      { label: "title の後ろに置く", parent: "page", index: 1 },
    ]);
    expect(addPlaces(devices, "edit")).toEqual([
      { label: "edit の後ろに置く", parent: "toolbar", index: 1 },
    ]);
  });

  it("何も選んでいない・選んだ部品がもう無いときは、いちばん上の末尾", () => {
    const top = [{ label: "いちばん上（page）の末尾に入れる" }];
    expect(addPlaces(devices, undefined)).toEqual(top);
    expect(addPlaces(devices, "nowhere")).toEqual(top);
  });

  it("中身が無い・いちばん上の部品が Box でないときは、Box を作る（包む）ことを言う", () => {
    expect(addPlaces(undefined, undefined)).toEqual([
      { label: "Box（page）を作って、その中に入れる" },
    ]);
    // エディタの操作では作れない形（ファイルを手で書いた・MCP から入れた）
    const text: Node = { id: "only", type: "Text" };
    const wrapped = [{ label: "only を Box で包んで、その後ろに置く" }];
    expect(addPlaces(text, undefined)).toEqual(wrapped);
    expect(addPlaces(text, "only")).toEqual(wrapped);
  });
});

describe("addSections: 一覧に出す部品", () => {
  const places = addPlaces(devices, "toolbar");
  const found = (query: string) => addSections(places, query)[0]?.items.map((i) => i.type) ?? [];

  it("打っていなければ、場所ごとに、全部の種類を並べる", () => {
    const sections = addSections(places, " ");
    expect(sections.map((s) => s.label)).toEqual(places.map((p) => p.label));
    for (const [i, section] of sections.entries()) {
      expect(section.items.map((item) => item.type)).toEqual(BUILTIN_NODE_TYPES);
      expect(section.items.every((item) => item.place === places[i])).toBe(true);
    }
    for (const { type, label, about } of sections[0]!.items) {
      expect(label.startsWith(`${type}（`)).toBe(true);
      expect(about).not.toBe("");
    }
  });

  it("型名・呼び名・説明・ほかの呼び方で引ける（大文字と小文字・ひらがなとカタカナは区別しない）", () => {
    expect(found("button")).toEqual(["Button"]);
    expect(found("表")).toEqual(["Table"]);
    expect(found("ぼたん")).toEqual(["Button"]);
    expect(found("チェック")).toEqual(["Checkbox"]);
    expect(found("ドロップダウン")).toEqual(["Select"]);
    expect(found("一覧")).toEqual(["Table"]);
    expect(found("入力")).toEqual(["TextInput", "NumberInput", "Checkbox", "Select"]);
    // 空白で区切った語は、すべて含むもの
    expect(found("入力 数")).toEqual(["NumberInput"]);
  });

  it("合い方の良い順に並べる（そのまま Enter で足せるように）。同じなら、決まった並び", () => {
    expect(found("bu")).toEqual(["Button", "NumberInput"]);
    expect(found("input")).toEqual(["TextInput", "NumberInput"]);
    expect(found("テキスト")).toEqual(["Text", "TextInput"]);
    expect(found("文字")).toEqual(["Text", "TextInput"]);
    expect(found("選")[0]).toBe("Select");
  });

  it("合うものが無ければ、組も出さない", () => {
    expect(addSections(places, "スライダー")).toEqual([]);
  });
});
