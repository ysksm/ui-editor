/**
 * 式の評価結果を、画面に出す形（値の見た目と、型の名前）にする（純関数）。
 * 型の名前は、ER のパネルの属性の型と同じ言い方にそろえる（文字列・数値・真偽・日付）。
 */
export interface ShownValue {
  text: string;
  type: string;
}

/** 出す字数の上限（全体・中身の文字列 1 つ）。 */
const MAX_TEXT = 140;
const MAX_INNER = 40;
/** 中身まで出す数（配列の要素・オブジェクトの項目）。 */
const MAX_ITEMS = 3;
const MAX_KEYS = 6;

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** 配列・オブジェクトの中の値を短く書く。`depth` 段より深い所は、件数と「…」だけにする。 */
function brief(value: unknown, depth: number): string {
  if (typeof value === "string") return JSON.stringify(cut(value, MAX_INNER));
  if (typeof value === "function") return "（関数）";
  if (value === null || typeof value !== "object") return String(value);
  if (value instanceof Date) return dateText(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (depth <= 0) return `[${value.length} 件]`;
    const items = value.slice(0, MAX_ITEMS).map((v) => brief(v, depth - 1));
    return `[${[...items, ...(value.length > MAX_ITEMS ? ["…"] : [])].join(", ")}]`;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return "{}";
  if (depth <= 0) return "{…}";
  const items = entries.slice(0, MAX_KEYS).map(([k, v]) => `${k}: ${brief(v, depth - 1)}`);
  return `{ ${[...items, ...(entries.length > MAX_KEYS ? ["…"] : [])].join(", ")} }`;
}

/** 日付の値（式の中の `new Date()` など）。読めない日付でも投げない。 */
function dateText(value: Date): string {
  return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
}

export function describeValue(value: unknown): ShownValue {
  if (value === null || value === undefined) return { text: "（空）", type: "値なし" };
  if (typeof value === "string")
    return { text: JSON.stringify(cut(value, MAX_TEXT)), type: "文字列" };
  if (typeof value === "number" || typeof value === "bigint")
    return { text: String(value), type: "数値" };
  if (typeof value === "boolean") return { text: String(value), type: "真偽" };
  if (typeof value === "function") return { text: "（関数）", type: "関数" };
  if (Array.isArray(value))
    return { text: cut(brief(value, 2), MAX_TEXT), type: `配列・${value.length} 件` };
  if (value instanceof Date) return { text: dateText(value), type: "日付" };
  return { text: cut(brief(value, 1), MAX_TEXT), type: "オブジェクト" };
}
