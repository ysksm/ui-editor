import type { ParamDef } from "@ui-editor/poc-model";

/**
 * フレームの帯（画面名の横）に出すパラメータ。生の JSON ではなく「deviceId: dev-001」の札にする。
 * 帯はエディタ側の枠で、生成アプリには無い（今どのレコードを開いているかを見せるためのもの）。
 */

export interface ParamChip {
  name: string;
  /** 札の文字（「名前: 値」。長い値は省略する）。 */
  text: string;
  /** 省略しない全文（title に入れる）。 */
  full: string;
}

export interface FrameBand {
  chips: ParamChip[];
  /** 画面・ダイアログが必須にしているのに、値が入っていないパラメータの名前。 */
  missing: string[];
}

/** 札に出す値の長さの上限（文字）。超える分は「…」にする。 */
const VALUE_LIMIT = 24;

/** 渡されていないのと同じに扱う値（式が何も返さなかった・選択が無い）。 */
function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

function format(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function shorten(text: string): string {
  const chars = [...text];
  return chars.length > VALUE_LIMIT ? `${chars.slice(0, VALUE_LIMIT).join("")}…` : text;
}

/**
 * フレームに渡された値（params）と、その画面・ダイアログのパラメータの定義（defs）から、帯の中身を作る。
 * 空の値は、必須なら missing に入れ、必須でなければ「（空）」の札にする。定義に無い値も札に出す。
 */
export function frameBand(
  params: Readonly<Record<string, unknown>>,
  defs: Readonly<Record<string, ParamDef>> | undefined,
): FrameBand {
  const chips: ParamChip[] = [];
  for (const [name, value] of Object.entries(params)) {
    if (isEmpty(value)) {
      if (!defs?.[name]?.required)
        chips.push({ name, text: `${name}: （空）`, full: `${name}: （空）` });
      continue;
    }
    const full = format(value);
    chips.push({ name, text: `${name}: ${shorten(full)}`, full: `${name}: ${full}` });
  }
  const missing = Object.entries(defs ?? {})
    .filter(([name, def]) => def.required && isEmpty(params[name]))
    .map(([name]) => name);
  return { chips, missing };
}
