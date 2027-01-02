import type { Entity, JsonValue } from "@ui-editor/poc-model";

/**
 * 部品のパネルの欄と、保存されている値の型（純関数）。
 *
 * プレビューと書き出したコードは、値を型で読む（`Boolean(props.disabled)`・`props.checked === true`・
 * `Array.isArray(props.options)`）。だから欄は、打った文字をそのまま保存せず、型に直して保存する。
 * 欄の形（選ぶ・行で入れる・式で入れる）は、いつも保存されている値から導く
 * （「どの形で編集中か」をパネルが別に持つと、部品を選び直したときに見え方が変わる）。
 */

type Value = JsonValue | undefined;

/**
 * 式（`{{` を含む文字列）か。式は文字列のまま保存する。
 * 型の述語（`v is string`）にはしない: 偽のときに「文字列ではない」と読まれて、式でない文字列の分岐が消える。
 */
export function isExpr(v: Value): boolean {
  return typeof v === "string" && v.includes("{{");
}

/** JSON の値を入力欄の文字列に（文字列はそのまま、ほかは JSON）。 */
export function asText(v: Value): string {
  return v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
}

// ---- 数値の欄（NumberInput の「値」・Box の「間隔」） ----

export const NUMBER_PROBLEM = "数値か、式（{{ }}）を入れてください";
export const GAP_PROBLEM = "数値（px）か、単位つきの長さ（例: 1rem）を入れてください";
export const GAP_NEGATIVE = "0 以上の数値にしてください（負の間隔は効きません）";

/** 欄の文字を保存する値に読んだ結果。読めなければ、確定を止める理由。 */
export type Parsed = { ok: true; value: Value } | { ok: false; problem: string };

/** 数値として読める文字か（前後の空白は除く。空は数値にしない = `Number("")` は 0 になる）。 */
function numberOf(text: string): number | undefined {
  const t = text.trim();
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/** NumberInput の「値」: 式・数値。空なら項目を消す。 */
export function parseNumberText(text: string): Parsed {
  if (text.includes("{{")) return { ok: true, value: text };
  if (text.trim() === "") return { ok: true, value: undefined };
  const n = numberOf(text);
  return n === undefined ? { ok: false, problem: NUMBER_PROBLEM } : { ok: true, value: n };
}

/** 0 以上の数（16・0.5・.5）。CSS の gap は負の値を受け付けない。16 進（0x10）・指数（1e3）の書き方は数値にしない。 */
const PLAIN = String.raw`(?:\d+\.?\d*|\.\d+)`;
const PLAIN_NUMBER = new RegExp(`^${PLAIN}$`);
/** 単位つきの長さ（プレビューも書き出したコードも、文字列の gap をそのまま CSS に渡す）。 */
const LENGTH = new RegExp(`^${PLAIN}(?:px|rem|em|%|vw|vh|vmin|vmax|ch)$`, "i");

/** Box の「間隔」: 式・0 以上の数値（px）・単位つきの長さ（文字列のまま）。空なら項目を消す。 */
export function parseGapText(text: string): Parsed {
  if (text.includes("{{")) return { ok: true, value: text };
  const t = text.trim();
  if (t === "") return { ok: true, value: undefined };
  if (PLAIN_NUMBER.test(t)) return { ok: true, value: Number(t) };
  if (LENGTH.test(t)) return { ok: true, value: t };
  const n = numberOf(t);
  return { ok: false, problem: n !== undefined && n < 0 ? GAP_NEGATIVE : GAP_PROBLEM };
}

/** `CommitInput` の `validate` に渡す形（読めなければ理由）。 */
export function problemOf(parse: (text: string) => Parsed): (text: string) => string | undefined {
  return (text) => {
    const r = parse(text);
    return r.ok ? undefined : r.problem;
  };
}

// ---- 壊れた保存（型の合わない、式でない値。前の版のパネルで直した・ファイルを手で直した） ----

/** 欄の下に出す注記と、読み替えられるときの直した値（「直す」で保存し直す）。 */
export interface Broken {
  note: string;
  repair?: JsonValue;
}

/** NumberInput の「値」が、数値でも式でもないとき。 */
export function brokenNumber(v: Value): Broken | undefined {
  // 空の文字列は「値なし」と同じに見える（プレビューの欄は空）ので、注記しない
  if (v === undefined || v === "" || typeof v === "number" || isExpr(v)) return undefined;
  if (typeof v !== "string") return { note: "数値でない値で保存されています" };
  const n = numberOf(v);
  return {
    note: "文字列で保存されています。数値ではありません",
    ...(n !== undefined && { repair: n }),
  };
}

/** Box の「間隔」が、数値でも式でも単位つきの長さでもないとき（"1rem" は当たらない）。 */
export function brokenGap(v: Value): Broken | undefined {
  if (v === undefined || typeof v === "number" || isExpr(v)) return undefined;
  if (typeof v !== "string")
    return { note: "数値でない値で保存されています。プレビューでは間隔が効きません" };
  const t = v.trim();
  if (LENGTH.test(t)) return undefined;
  // 直せるのは、欄が数値として受け付ける書き方だけ（負の数・16 進は、直しても間隔にならない）
  return {
    note: "文字列で保存されています。プレビューでは間隔が効きません",
    ...(PLAIN_NUMBER.test(t) && { repair: Number(t) }),
  };
}

// ---- 真偽の欄（Button の「無効」・Checkbox の「チェック」） ----

/** いいえ（無い・false）／はい（true）／式で決める／壊れた保存。 */
export type BoolShape = "no" | "yes" | "expr" | "broken";

export function boolShape(v: Value): BoolShape {
  if (v === undefined || v === false) return "no";
  if (v === true) return "yes";
  return isExpr(v) ? "expr" : "broken";
}

/** プレビューがその値をどう読むか（NodeView と同じ読み方）。 */
export const BOOL_EFFECT = {
  /** `disabled={Boolean(props.disabled)}` */
  disabled: (v: Value) => Boolean(v),
  /** `checked={props.checked === true}` */
  checked: (v: Value) => v === true,
} as const;

/** 「式で決める」を選んだときに保存する式。今の効き方をそのまま式にする（選んだだけではプレビューを変えない）。 */
export function boolAsExpr(v: Value, effect: (v: Value) => boolean): string {
  return effect(v) ? "{{ true }}" : "{{ false }}";
}

/** 壊れた保存の値を、選択肢の文字にする（文字列は「文字列 "false"」）。 */
export function brokenBoolLabel(v: Value): string {
  return typeof v === "string" ? `文字列 ${JSON.stringify(v)}` : JSON.stringify(v);
}

/** 壊れた保存の注記の頭（何で保存されているか）。 */
export function brokenBoolKind(v: Value): string {
  return typeof v === "string" ? "文字列で保存されています" : "真偽値でない値で保存されています";
}

/** 壊れた保存の注記（プレビューでの今の効き方と、直し方）。 */
export function brokenBoolNote(v: Value, name: keyof typeof BOOL_EFFECT): string {
  const effect =
    name === "checked"
      ? "チェックが付きません"
      : BOOL_EFFECT.disabled(v)
        ? "いつも押せません"
        : "押せます";
  return `${brokenBoolKind(v)}。プレビューでは${effect}。「いいえ」か「はい」を選び直すと直ります`;
}

// ---- 選択肢（Select の options） ----

/** 選択肢の 1 行（value・label のほかのキーは触らずに残す）。 */
export type OptionRow = { [key: string]: JsonValue };

export type OptionsShape =
  /** 行で入れる（無い・要素が全部オブジェクトの配列）。 */
  | { kind: "rows"; rows: OptionRow[] }
  /** 式で渡す。`rows` は「行に直す」で戻せるときの行。 */
  | { kind: "expr"; text: string; rows?: OptionRow[] }
  /** 壊れた保存。`repair` は読み替えられるときの行。 */
  | { kind: "broken"; text: string; note: string; repair?: OptionRow[] };

function isRow(v: unknown): v is OptionRow {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isRows(v: unknown): v is OptionRow[] {
  return Array.isArray(v) && v.every(isRow);
}

/** JSON の「オブジェクトの配列」として読めれば、その行。 */
function rowsOfJson(text: string): OptionRow[] | undefined {
  try {
    const v: unknown = JSON.parse(text);
    return isRows(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 行をまとめて 1 つの式にする（`{{ <行の JSON> }}`。プレビューの選択肢は変わらない）。
 * JSON の文字に `{{` か `}}` があるとき（行の値・表示名が式・行が入れ子のオブジェクトを持つ）は、できない:
 * 式は最初の `}}` で切り出されるので、包むと途中で切れて検証エラーになる。
 */
export function rowsAsExpr(rows: readonly OptionRow[]): string | undefined {
  const json = JSON.stringify(rows);
  return json.includes("{{") || json.includes("}}") ? undefined : `{{ ${json} }}`;
}

/** 全体が 1 つの `{{ … }}` で、中身が JSON の「オブジェクトの配列」のときだけ、その行。 */
export function exprAsRows(text: string): OptionRow[] | undefined {
  const t = text.trim();
  if (t.length < 4 || !t.startsWith("{{") || !t.endsWith("}}")) return undefined;
  return rowsOfJson(t.slice(2, -2));
}

export function optionsShape(v: Value): OptionsShape {
  // 空の文字列は、行が 0 の形で出す（欄に出しても空のままで、空にして確定する手が使えない）
  if (v === undefined || v === "") return { kind: "rows", rows: [] };
  if (isRows(v)) return { kind: "rows", rows: v };
  if (typeof v === "string" && isExpr(v)) {
    const rows = exprAsRows(v);
    return { kind: "expr", text: v, ...(rows && { rows }) };
  }
  if (typeof v === "string") {
    const repair = rowsOfJson(v);
    return {
      kind: "broken",
      text: v,
      note: "文字列で保存されています。プレビューでは選択肢が出ません",
      ...(repair && { repair }),
    };
  }
  return {
    kind: "broken",
    text: JSON.stringify(v),
    note: Array.isArray(v)
      ? "値と表示名の形になっていない行があります。プレビューでは正しく出ません。空にして確定すると、行で入れ直せます"
      : "配列でない値で保存されています。プレビューでは選択肢が出ません。空にして確定すると、行で入れ直せます",
  };
}

/**
 * 行の 1 つの項目を、打った文字で書き換える（ほかの行・ほかのキーは触らない）。
 * 表示名は、空にしたら消す（プレビューは値を表示名に使う）。値は空でも残す（行を消すのは ×）。
 */
export function setOptionText(
  rows: readonly OptionRow[],
  index: number,
  key: "value" | "label",
  text: string,
): OptionRow[] {
  return rows.map((row, i) => {
    if (i !== index) return row;
    if (key === "label" && text === "") {
      const { label: _label, ...rest } = row;
      void _label;
      return rest;
    }
    return { ...row, [key]: text };
  });
}

/** 「＋ 選択肢」で足す行（番号は行の数 + 1。同じ値が既にあれば、無い番号まで進める）。 */
export function nextOption(rows: readonly OptionRow[]): OptionRow {
  let n = rows.length + 1;
  while (rows.some((r) => r.value === `value${n}`)) n++;
  return { value: `value${n}`, label: `選択肢 ${n}` };
}

// ---- 表・表示条件 ----

/**
 * エンティティの属性ごとに 1 列（入れ子 = children の属性は、表のセルに出せないので除く）。
 * 見出しは属性の名前（無い・空なら id。ER のパネルの呼び方と同じ）。
 */
export function columnsFromEntity(entity: Entity): { header: string; value: string }[] {
  return entity.fields
    .filter((f) => f.type !== "children")
    .map((f) => ({ header: f.name || f.id, value: `{{ row.${f.id} }}` }));
}

/** 表示条件が、式でない文字列か（空でない文字列は真なので、いつも表示される）。 */
export function plainVisible(v: boolean | string | undefined): boolean {
  return typeof v === "string" && v !== "" && !v.includes("{{");
}
