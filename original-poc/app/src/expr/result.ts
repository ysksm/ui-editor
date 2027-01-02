import { checkTemplate, hasBinding } from "@ui-editor/poc-model";
import { evaluate, type Scope } from "@ui-editor/poc-runtime";
import { describeValue, type ShownValue } from "./value";

/**
 * 式の評価の誤りの文が、式の誤り（"error"）か、評価できなかっただけ（"note"）か。
 * 評価の結果（`{ expression, error }`）に種類は無いので、文の形で見分ける: 実行時の例外は `<名前>Error: <文>` の形で返る
 * （`TypeError: …`・`RangeError: …`。式の中で投げた `Error: …` も）。
 * それ以外（「構文エラー: …」「… は定義されていません」「… は参照できません」「式の中で…」「… は使えません」
 * 「式を 1 つだけ書いてください」）と、式を組み立てるときの `SyntaxError: …` は、式そのものの誤り。
 * 制限: 実行時に投げられる SyntaxError（`JSON.parse(record.name)` など）も、同じ形なので式の誤りになる。
 */
export function exprErrorKind(message: string): "error" | "note" {
  return /^[A-Za-z]*Error: /.test(message) && !message.startsWith("SyntaxError: ")
    ? "note"
    : "error";
}

/** 欄の中身を評価した結果。 */
export type ExprResult =
  | { ok: true; value: unknown; shown: ShownValue }
  /** 評価できない（打ちかけ・名前の誤り・今の値では評価できない）。 */
  | { ok: false; text: string };

/**
 * 欄の中身（打ちかけでもよい）を、そのスコープで評価する。式が無い（ふつうの文字）なら undefined。
 * 評価の仕方はプレビューと同じ（全体が 1 つの式なら値そのもの、文の中の式なら、つないだ文字列）。
 */
export function exprResult(text: string, scope: Scope): ExprResult | undefined {
  const broken = checkTemplate(text);
  if (broken) return { ok: false, text: broken };
  if (!hasBinding(text)) return undefined;
  const r = evaluate(text, scope);
  if (r.errors.length === 0) return { ok: true, value: r.value, shown: describeValue(r.value) };
  const lines = r.errors.map((e) =>
    exprErrorKind(e.error) === "error" ? e.error : `今の値では評価できません（${e.error}）`,
  );
  return { ok: false, text: [...new Set(lines)].join("\n") };
}
