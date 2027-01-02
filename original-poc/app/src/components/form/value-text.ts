import type { JsonValue } from "@ui-editor/poc-model";

/**
 * 値（JSON）の型と、欄の文字との読み替え（純関数）。state の初期値と、アクションの値の欄（ValueField）で使う。
 */

export const VALUE_TYPES = ["string", "number", "boolean", "json"] as const;
export type ValueType = (typeof VALUE_TYPES)[number];

export function valueType(value: JsonValue): ValueType {
  const type = typeof value;
  return type === "string" || type === "number" || type === "boolean" ? type : "json";
}

/** 型を変えたときの値。読み替えられる値は引き継ぎ（"10" → 10）、読み替えられなければ、その型の空の値。 */
export function convertValue(value: JsonValue, to: ValueType): JsonValue {
  switch (to) {
    case "string":
      return value === null ? "" : typeof value === "string" ? value : JSON.stringify(value);
    case "number": {
      const n = typeof value === "string" && value.trim() === "" ? NaN : Number(value);
      return Number.isFinite(n) && typeof value !== "object" ? n : 0;
    }
    case "boolean":
      return typeof value === "string"
        ? value === "true"
        : typeof value === "number" && value !== 0;
    case "json": {
      // 文字列・数値・真偽のままでは型が替わらないので、一覧・まとまりとして読めなければ null（値なし）
      const read = typeof value === "string" ? parseJson(value) : undefined;
      return read !== undefined && valueType(read) === "json" ? read : null;
    }
  }
}

function parseJson(text: string): JsonValue | undefined {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return undefined;
  }
}

/** 欄の文字を、その型の値として読む。読めなければ undefined（理由は `valueProblem`）。 */
export function readValue(text: string, type: ValueType): JsonValue | undefined {
  if (type === "string") return text;
  if (type === "number") {
    const n = text.trim() === "" ? NaN : Number(text);
    return Number.isFinite(n) ? n : undefined;
  }
  return parseJson(text);
}

export function valueProblem(text: string, type: ValueType): string | undefined {
  if (readValue(text, type) !== undefined) return undefined;
  return type === "number"
    ? "数値を入れてください"
    : 'JSON の形で入れてください（例: [] ・ {"a": 1} ・ null）';
}

/** 値を、欄の文字に。 */
export function valueText(value: JsonValue): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * 式も書ける欄（ValueField）の型。真偽は、文字で打たずに選ぶので、ここには無い。
 * `any` は型の決まっていない値: JSON として読めればその値、読めなければ、打ったままの文字列。
 */
export type InputType = Exclude<ValueType, "boolean"> | "any";

/** 式も書ける欄の文字を読む: `{{` を含めば式（文字列のまま）。 */
export function readInput(text: string, type: InputType): JsonValue | undefined {
  if (text.includes("{{")) return text;
  if (type !== "any") return readValue(text, type);
  const value = parseJson(text);
  return value === undefined ? text : value;
}

/** 式も書ける欄に出す文字。`any` では、ほかの値と紛れる文字列（"5"・"true"）だけ、引用符を付ける。 */
export function inputText(value: JsonValue, type: InputType): string {
  const text = valueText(value);
  return type === "any" && typeof value === "string" && readInput(text, "any") !== value
    ? JSON.stringify(value)
    : text;
}

/** 式も書ける欄で、読めない文字の理由。 */
export function inputProblem(text: string, type: InputType): string | undefined {
  if (readInput(text, type) !== undefined) return undefined;
  return type === "number"
    ? "数値か、式（{{ }}）を入れてください"
    : `${valueProblem(text, "json")}。式（{{ }}）でも書けます`;
}

/** 式だけを受け付ける欄の `validate`: 空（消す）か、式を含む文字だけを確定できる。 */
export const exprOnly = (problem: string) => (text: string) =>
  text === "" || text.includes("{{") ? undefined : problem;
