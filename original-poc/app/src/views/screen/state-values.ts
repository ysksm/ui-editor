import type { JsonValue } from "@ui-editor/poc-model";

/** state の初期値の型と、欄の文字との読み替え（純関数）。型は、いつも保存されている値から決める。 */

export const STATE_TYPES = ["string", "number", "boolean", "json"] as const;
export type StateType = (typeof STATE_TYPES)[number];

export function stateType(value: JsonValue): StateType {
  const type = typeof value;
  return type === "string" || type === "number" || type === "boolean" ? type : "json";
}

/** 型を変えたときの値。読み替えられる値は引き継ぎ（"10" → 10）、読み替えられなければ、その型の空の値。 */
export function convertState(value: JsonValue, to: StateType): JsonValue {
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
      return read !== undefined && stateType(read) === "json" ? read : null;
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

/** 欄の文字を、その型の値として読む。読めなければ undefined（理由は `stateTextProblem`）。 */
export function readState(text: string, type: StateType): JsonValue | undefined {
  if (type === "string") return text;
  if (type === "number") {
    const n = text.trim() === "" ? NaN : Number(text);
    return Number.isFinite(n) ? n : undefined;
  }
  return parseJson(text);
}

export function stateTextProblem(text: string, type: StateType): string | undefined {
  if (readState(text, type) !== undefined) return undefined;
  return type === "number"
    ? "数値を入れてください"
    : 'JSON の形で入れてください（例: [] ・ {"a": 1} ・ null）';
}

/** 値を、欄の文字に。 */
export function stateText(value: JsonValue): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}
