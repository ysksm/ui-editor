import { describe, expect, it } from "vitest";
import { firstRows, trackRows } from "./rows";

const [a, b, c, d] = ["a", "b", "c", "d"].map((name) => ({ name })) as [
  object,
  object,
  object,
  object,
];

describe("行の key", () => {
  const rows = firstRows([a, b, c]);

  it("変わっていなければ、同じものを返す（別の配列でも）", () => {
    expect(rows.keys).toEqual([0, 1, 2]);
    expect(trackRows(rows, [a, b, c])).toBe(rows);
  });

  it("並べ替え・削除では、key が中身に付いていく。足した行は新しい key", () => {
    expect(trackRows(rows, [b, a, c]).keys).toEqual([1, 0, 2]);
    expect(trackRows(rows, [a, c]).keys).toEqual([0, 2]);
    const added = trackRows(rows, [a, b, c, d]);
    expect(added.keys).toEqual([0, 1, 2, 3]);
    // 消した行の key は使い回さない
    expect(trackRows(trackRows(added, [a, b, c]), [a, b, c, {}]).keys).toEqual([0, 1, 2, 4]);
  });

  it("欄を直した行（同じ番号で中身だけが変わった）は、同じ key のまま。戻しても同じ", () => {
    const edited = trackRows(rows, [a, { name: "b2" }, c]);
    expect(edited.keys).toEqual([0, 1, 2]);
    expect(trackRows(edited, [a, b, c]).keys).toEqual([0, 1, 2]);
  });

  it("動いて空いた番号に、別の行の key を当てない", () => {
    // b が消えて、先頭に新しいものが入った（長さは同じ）: a と c の key はそのまま
    const keys = trackRows(rows, [{}, a, c]).keys;
    expect(keys.slice(1)).toEqual([0, 2]);
    expect(new Set(keys).size).toBe(3);
  });

  it("同じものが 2 つあっても、key は重ならない", () => {
    const twice = trackRows(firstRows([a]), [a, a]);
    expect(twice.keys).toEqual([0, 1]);
    expect(trackRows(twice, [a, a])).toBe(twice);
  });
});
