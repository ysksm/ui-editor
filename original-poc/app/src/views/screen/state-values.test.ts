import type { JsonValue } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import {
  convertState,
  readState,
  STATE_TYPES,
  stateText,
  stateTextProblem,
  stateType,
  type StateType,
} from "./state-values";

describe("state の初期値", () => {
  it("型は、保存されている値から決める", () => {
    const cases: [JsonValue, StateType][] = [
      ["", "string"],
      ["true", "string"],
      [0, "number"],
      [false, "boolean"],
      [null, "json"],
      [[], "json"],
      [{ a: 1 }, "json"],
    ];
    for (const [value, type] of cases) expect(stateType(value)).toBe(type);
  });

  it("型を変えると、読み替えられる値は引き継ぎ、読み替えられなければ、その型の空の値になる", () => {
    const cases: [JsonValue, StateType, JsonValue][] = [
      [12, "string", "12"],
      [true, "string", "true"],
      [null, "string", ""],
      [["a"], "string", '["a"]'],
      ["12.5", "number", 12.5],
      ["", "number", 0],
      ["abc", "number", 0],
      [true, "number", 1],
      [null, "number", 0],
      [[3], "number", 0],
      ["true", "boolean", true],
      ["はい", "boolean", false],
      [2, "boolean", true],
      [{}, "boolean", false],
      ['{"a":1}', "json", { a: 1 }],
      ["12", "json", null],
      ["", "json", null],
      [5, "json", null],
    ];
    for (const [value, type, next] of cases)
      expect(convertState(value, type), `${JSON.stringify(value)} → ${type}`).toEqual(next);
    // 変えた後は、いつもその型になっている
    for (const type of STATE_TYPES)
      for (const value of ["", "x", 0, 1.5, true, null, [1], { a: 1 }] as JsonValue[])
        expect(stateType(convertState(value, type))).toBe(type);
  });

  it("欄の文字を、その型の値として読む。読めなければ理由を返す", () => {
    expect(readState(" a ", "string")).toBe(" a ");
    expect(readState(" 16.0 ", "number")).toBe(16);
    expect(readState('{"a": [1, null]}', "json")).toEqual({ a: [1, null] });
    expect(readState("null", "json")).toBeNull();
    for (const text of ["", "1e999", "十"]) {
      expect(readState(text, "number")).toBeUndefined();
      expect(stateTextProblem(text, "number")).toBe("数値を入れてください");
    }
    expect(stateTextProblem("{a: 1}", "json")).toMatch(/^JSON の形で入れてください/);
    expect(stateTextProblem("null", "json")).toBeUndefined();
    expect(stateTextProblem("", "string")).toBeUndefined();
    // 出した文字を、そのまま読める
    for (const value of ["a", 3, [1, { b: null }], null] as JsonValue[])
      expect(readState(stateText(value), stateType(value))).toEqual(value);
  });
});
