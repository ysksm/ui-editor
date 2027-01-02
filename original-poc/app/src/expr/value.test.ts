import { describe, expect, it } from "vitest";
import { describeValue } from "./value";

describe("describeValue: 式の結果を、値の見た目と型の名前にする", () => {
  it("型の名前は ER のパネルの言い方と同じ。文字列は引用符つき（空の文字列と、値なしを見分ける）", () => {
    expect(describeValue("コアスイッチ A")).toEqual({ text: '"コアスイッチ A"', type: "文字列" });
    expect(describeValue("")).toEqual({ text: '""', type: "文字列" });
    expect(describeValue(950)).toEqual({ text: "950", type: "数値" });
    expect(describeValue(false)).toEqual({ text: "false", type: "真偽" });
    expect(describeValue(null)).toEqual({ text: "（空）", type: "値なし" });
    expect(describeValue(undefined)).toEqual({ text: "（空）", type: "値なし" });
    expect(describeValue(new Date("2026-01-02T03:04:05Z"))).toEqual({
      text: "2026-01-02T03:04:05.000Z",
      type: "日付",
    });
    expect(describeValue(new Date("x")).type).toBe("日付");
    expect(describeValue(() => 1)).toEqual({ text: "（関数）", type: "関数" });
  });

  it("配列は件数と先頭の 3 件、オブジェクトは先頭の 6 項目。深い所は件数と「…」だけ", () => {
    expect(describeValue([])).toEqual({ text: "[]", type: "配列・0 件" });
    expect(describeValue([1, 2, 3, 4])).toEqual({ text: "[1, 2, 3, …]", type: "配列・4 件" });
    expect(describeValue([{ id: "a", tags: ["x", "y"], settings: { dhcp: true } }])).toEqual({
      text: '[{ id: "a", tags: [2 件], settings: {…} }]',
      type: "配列・1 件",
    });
    expect(describeValue({ a: 1, b: null, c: [1], d: {}, e: [], f: 6, g: 7 })).toEqual({
      text: "{ a: 1, b: null, c: [1 件], d: {}, e: [], f: 6, … }",
      type: "オブジェクト",
    });
  });

  it("長い値は切る（全体で 140 字まで）", () => {
    const long = describeValue("あ".repeat(500)).text;
    expect(long.length).toBeLessThanOrEqual(142);
    expect(long.endsWith('…"')).toBe(true);
    const list = describeValue(Array.from({ length: 300 }, () => ({ 説明: "い".repeat(80) })));
    expect(list.text.length).toBeLessThanOrEqual(140);
    expect(list.type).toBe("配列・300 件");
  });
});
