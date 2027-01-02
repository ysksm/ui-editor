import { describe, expect, it } from "vitest";
import { recordRowKeys } from "./data-edit";

describe("recordRowKeys（表の行の key）", () => {
  it("主キーで決まり、並びがずれても同じレコードは同じ key のまま", () => {
    const before = recordRowKeys(["met-015", "met-016", "met-017"]);
    // 上の行を消す
    const after = recordRowKeys(["met-016", "met-017"]);
    expect(after).toEqual(before.slice(1));
    // 上に行が増える
    expect(recordRowKeys(["met-100", "met-015", "met-016", "met-017"]).slice(1)).toEqual(before);
  });

  it("主キーが重複・空でも、key は重ならない", () => {
    const keys = recordRowKeys(["a", "b", "b", "", "", "0:b", "1:b"]);
    expect(new Set(keys).size).toBe(keys.length);
    // 重複していないレコードの key は、重複があっても変わらない
    expect(keys[0]).toBe(recordRowKeys(["a"])[0]);
  });
});
