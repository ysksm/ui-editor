import type { JsonValue } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import {
  convertValue,
  inputProblem,
  inputText,
  readInput,
  readValue,
  VALUE_TYPES,
  valueText,
  valueProblem,
  valueType,
  type ValueType,
} from "./value-text";

describe("値の型と、欄の文字", () => {
  it("型は、保存されている値から決める", () => {
    const cases: [JsonValue, ValueType][] = [
      ["", "string"],
      ["true", "string"],
      [0, "number"],
      [false, "boolean"],
      [null, "json"],
      [[], "json"],
      [{ a: 1 }, "json"],
    ];
    for (const [value, type] of cases) expect(valueType(value)).toBe(type);
  });

  it("型を変えると、読み替えられる値は引き継ぎ、読み替えられなければ、その型の空の値になる", () => {
    const cases: [JsonValue, ValueType, JsonValue][] = [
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
      expect(convertValue(value, type), `${JSON.stringify(value)} → ${type}`).toEqual(next);
    // 変えた後は、いつもその型になっている
    for (const type of VALUE_TYPES)
      for (const value of ["", "x", 0, 1.5, true, null, [1], { a: 1 }] as JsonValue[])
        expect(valueType(convertValue(value, type))).toBe(type);
  });

  it("欄の文字を、その型の値として読む。読めなければ理由を返す", () => {
    expect(readValue(" a ", "string")).toBe(" a ");
    expect(readValue(" 16.0 ", "number")).toBe(16);
    expect(readValue('{"a": [1, null]}', "json")).toEqual({ a: [1, null] });
    expect(readValue("null", "json")).toBeNull();
    for (const text of ["", "1e999", "十"]) {
      expect(readValue(text, "number")).toBeUndefined();
      expect(valueProblem(text, "number")).toBe("数値を入れてください");
    }
    expect(valueProblem("{a: 1}", "json")).toMatch(/^JSON の形で入れてください/);
    expect(valueProblem("null", "json")).toBeUndefined();
    expect(valueProblem("", "string")).toBeUndefined();
    // 出した文字を、そのまま読める
    for (const value of ["a", 3, [1, { b: null }], null] as JsonValue[])
      expect(readValue(valueText(value), valueType(value))).toEqual(value);
  });

  it("式も書ける欄では、{{ を含む文字は式（文字列）のまま。ほかは、その型で読む", () => {
    expect(readInput("{{ event.value }}", "number")).toBe("{{ event.value }}");
    expect(readInput("3", "number")).toBe(3);
    expect(readInput("3", "string")).toBe("3");
    expect(readInput("[1]", "json")).toEqual([1]);
    expect(inputProblem("三", "number")).toBe("数値か、式（{{ }}）を入れてください");
    expect(inputProblem("{a}", "json")).toMatch(/^JSON の形で.*式（\{\{ \}\}）でも書けます$/);
    expect(inputProblem("{{ a }}", "json")).toBeUndefined();
  });

  it("型の決まっていない値は、JSON として読めればその値、読めなければ文字列。同じ文字に戻せる", () => {
    for (const [text, value] of [
      ["offline", "offline"],
      ["5", 5],
      ["true", true],
      ["null", null],
      ['"5"', "5"],
      ['["a"]', ["a"]],
      ["{{ event.value }}", "{{ event.value }}"],
    ] as [string, JsonValue][]) {
      expect(readInput(text, "any"), text).toEqual(value);
      expect(inputText(value, "any"), text).toBe(text);
      expect(inputProblem(text, "any")).toBeUndefined();
    }
    expect(inputText("5", "string")).toBe("5");
  });
});
