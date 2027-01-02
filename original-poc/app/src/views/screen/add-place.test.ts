import { BUILTIN_NODE_TYPES, findContainer, type Node } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import { addPlaces, chosenAdd, NODE_TYPE_LABELS } from "./add-place";

const devices = findContainer(loadExample(), "devices")!.container.root!;

describe("addPlaces: 足した部品が入る場所", () => {
  it("いちばん上でない Box を選んでいるときだけ 2 つ: 中の末尾と、その Box の後ろ", () => {
    expect(addPlaces(devices, "toolbar")).toEqual([
      { label: "toolbar の中の末尾に入れる", prefix: "", parent: "toolbar", index: undefined },
      { label: "toolbar の後ろに置く", prefix: "after:", parent: "page", index: 2 },
    ]);
  });

  it("いちばん上の Box を選んでいるときは、中の末尾だけ", () => {
    expect(addPlaces(devices, "page")).toEqual([
      { label: "page の中の末尾に入れる", prefix: "", parent: "page", index: undefined },
    ]);
  });

  it("Box 以外を選んでいるときは、その後ろ（1 つ目の組なので、value は型名のまま）", () => {
    expect(addPlaces(devices, "title")).toEqual([
      { label: "title の後ろに置く", prefix: "", parent: "page", index: 1 },
    ]);
    expect(addPlaces(devices, "edit")).toEqual([
      { label: "edit の後ろに置く", prefix: "", parent: "toolbar", index: 1 },
    ]);
  });

  it("何も選んでいない・選んだ部品がもう無いときは、いちばん上の末尾", () => {
    const top = [
      {
        label: "いちばん上（page）の末尾に入れる",
        prefix: "",
        parent: undefined,
        index: undefined,
      },
    ];
    expect(addPlaces(devices, undefined)).toEqual(top);
    expect(addPlaces(devices, "nowhere")).toEqual(top);
  });

  it("中身が無い・いちばん上の部品が Box でないときは、Box を作る（包む）ことを言う", () => {
    expect(addPlaces(undefined, undefined)).toEqual([
      {
        label: "Box（page）を作って、その中に入れる",
        prefix: "",
        parent: undefined,
        index: undefined,
      },
    ]);
    // エディタの操作では作れない形（ファイルを手で書いた・MCP から入れた）
    const text: Node = { id: "only", type: "Text" };
    const wrapped = [
      {
        label: "only を Box で包んで、その後ろに置く",
        prefix: "",
        parent: undefined,
        index: undefined,
      },
    ];
    expect(addPlaces(text, undefined)).toEqual(wrapped);
    expect(addPlaces(text, "only")).toEqual(wrapped);
  });
});

describe("chosenAdd: 選ばれた value から、型と場所を決める", () => {
  const two = addPlaces(devices, "toolbar");
  const one = addPlaces(devices, "title");

  it("型名だけの value は 1 つ目の組、after: の付いた value は 2 つ目の組", () => {
    expect(chosenAdd("Button", two)).toEqual({ type: "Button", place: two[0] });
    expect(chosenAdd("after:Button", two)).toEqual({ type: "Button", place: two[1] });
    expect(chosenAdd("Text", one)).toEqual({ type: "Text", place: one[0] });
  });

  it("読めない value（空・知らない型・その組が無いときの after:）は undefined", () => {
    expect(chosenAdd("", two)).toBeUndefined();
    expect(chosenAdd("Slider", two)).toBeUndefined();
    expect(chosenAdd("after:Slider", two)).toBeUndefined();
    expect(chosenAdd("after:Button", one)).toBeUndefined();
  });
});

describe("NODE_TYPE_LABELS: 選択肢の文", () => {
  it("どの型にも、型名で始まる文がある", () => {
    for (const type of BUILTIN_NODE_TYPES)
      expect(NODE_TYPE_LABELS[type].startsWith(`${type}（`)).toBe(true);
  });
});
