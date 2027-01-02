import { wholeExpression } from "@ui-editor/poc-model";

/**
 * 式の欄の候補（純関数。React は使わない）: カーソルの所で何を補うか・どれが合うか・どう入れるか。
 * 打ちかけの式を相手にするので、構文としては読まない（字の並びだけを見る）。
 */

export interface ExprOption {
  /** 式（`{{ }}` の中身）。 */
  expression: string;
  /** 何の値か（「名前」「機器の一覧」など。無ければ ""）。 */
  label: string;
}

/** 候補を入れる場所。 */
export interface Spot {
  /** 置き換える範囲（打ちかけの名前。無ければ、カーソルの位置・選んでいる範囲）。 */
  start: number;
  end: number;
  /** カーソルの手前まで打ってある名前（候補の絞り込みに使う。「record?.na」など）。 */
  typed: string;
  /** `{{ }}` の中か。外に入れるときは `{{ }}` で包む。 */
  inside: boolean;
  /** 中で、`{{` のすぐ後ろか（空白もまだ無い）。 */
  tight: boolean;
  /** 中で、後ろに `}}` があるか。無ければ一緒に入れる。 */
  closed: boolean;
  /** 打っている間に、候補を自分から出す所か（名前の途中・`{{` を開いた直後）。 */
  eager: boolean;
}

/** 名前のつながり（`record?.settings.dh`）。終わりは、打ちかけの `?`・`.` でもよい。 */
const CHAIN_BEFORE = /[\p{L}_$][\p{L}\p{N}_$]*(?:\??\.[\p{L}\p{N}_$]*)*\??$/u;
const CHAIN_AFTER = /^[\p{L}\p{N}_$]*(?:\??\.[\p{L}_$][\p{L}\p{N}_$]*)*/u;
/** `{{` を書かずに、式の名前から打ち始めたもの。 */
const BARE =
  /(?<![\p{L}\p{N}_$.?])(?:record|row|event|draft|errors|params|data|state)\??\.[\p{L}\p{N}_$.?]*$/u;
/** 閉じている文字列（中の引用符を数えないために取り除く）。 */
const CLOSED_STRING = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/gs;

/**
 * 欄の中身（`text`）と選んでいる範囲（`from`〜`to`。カーソルだけなら同じ）から、候補を入れる場所を決める。
 * 文字列の中・呼び出しの結果の先（`f().`）など、補えない所は undefined。
 */
export function spotAt(text: string, from: number, to: number = from): Spot | undefined {
  const before = text.slice(0, from);
  const after = text.slice(to);
  const open = before.lastIndexOf("{{");
  if (open < 0 || before.lastIndexOf("}}") > open) {
    const outside = { inside: false, tight: false, closed: false };
    const bare = from === to ? BARE.exec(before)?.[0] : undefined;
    if (bare !== undefined)
      return {
        ...outside,
        start: from - bare.length,
        end: to + CHAIN_AFTER.exec(after)![0].length,
        typed: bare,
        eager: true,
      };
    // 欄の全体が 1 つの式なら、選んだ候補で置き換える（別の値に替える）
    const whole = wholeExpression(text) !== undefined;
    return {
      ...outside,
      start: whole ? 0 : from,
      end: whole ? text.length : to,
      typed: "",
      eager: false,
    };
  }
  const source = before.slice(open + 2);
  if (/["'`]/.test(source.replace(CLOSED_STRING, ""))) return undefined;
  const typed = from === to ? (CHAIN_BEFORE.exec(source)?.[0] ?? "") : "";
  const lead = source[source.length - typed.length - 1];
  // 数（1e5 の e5）・呼び出しや添字の結果の先（f().x・list[0].x）は、名前の始まりではない
  if (typed === "" ? /[.]$/.test(source) : lead !== undefined && /[\p{N}.]/u.test(lead))
    return undefined;
  const close = after.indexOf("}}");
  const next = after.indexOf("{{");
  return {
    start: from - typed.length,
    end: to + (typed === "" ? 0 : CHAIN_AFTER.exec(after)![0].length),
    typed,
    inside: true,
    tight: source === "",
    closed: close >= 0 && (next < 0 || close < next),
    eager: typed !== "" || source.trim() === "",
  };
}

/** 候補を入れる字と、入れた後のカーソルの位置（入れた字の先頭から。続けて式を書けるように、式のすぐ後ろ）。 */
export function insertion(spot: Spot, expression: string): { text: string; caret: number } {
  const head = spot.inside ? (spot.tight ? " " : "") : "{{ ";
  const tail = spot.inside && spot.closed ? "" : " }}";
  return { text: `${head}${expression}${tail}`, caret: head.length + expression.length };
}

/** 比べるための形（`?.` と `.` は同じに扱う。大文字・小文字も区別しない）。 */
const plain = (text: string) => text.replaceAll("?", "").toLowerCase();

/**
 * 打ってある名前に合う候補（前から合うもの → 途中の項目の名前から合うもの・説明で合うもの）。
 * 途中は、`.` の後ろから合うものだけ: `filter((d) => d.sta` の `d.sta` を、`record.status` の中の「d.sta」に当てない。
 */
export function matchOptions(options: readonly ExprOption[], typed: string): ExprOption[] {
  const t = plain(typed);
  if (t === "") return [...options];
  const head: ExprOption[] = [];
  const rest: ExprOption[] = [];
  for (const o of options) {
    const e = plain(o.expression);
    if (e.startsWith(t)) head.push(o);
    else if (e.includes(`.${t}`) || o.label.toLowerCase().includes(t)) rest.push(o);
  }
  return [...head, ...rest];
}

const IDENTIFIER = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

/**
 * 値の中をたどる候補: `record?.settings.` まで打ってあれば、そこまでの今の値（`valueOf`）が持つ項目。
 * 候補の一覧に無い、深い所の項目を補う（オブジェクトの項目と、配列の件数だけ）。
 */
export function memberOptions(
  typed: string,
  valueOf: (expression: string) => unknown,
): ExprOption[] {
  const dot = typed.lastIndexOf(".");
  if (dot <= 0) return [];
  const base = typed.slice(0, dot).replace(/\?$/, "");
  const access = typed.slice(base.length, dot + 1);
  const value = valueOf(base);
  if (value === null || typeof value !== "object") return [];
  if (Array.isArray(value)) return [{ expression: `${base}${access}length`, label: "件数" }];
  return Object.keys(value)
    .filter((key) => IDENTIFIER.test(key))
    .map((key) => ({ expression: `${base}${access}${key}`, label: "" }));
}

/** 同じものを指す候補かを見分ける形（「record?.alarms ?? []」と「record.alarms」は同じ）。 */
const target = (expression: string) => plain(expression.replace(/\s*\?\?\s.*$/s, ""));

/** 候補の一覧に、別の候補を足す（同じものを指す候補は、先にあるほうだけにする）。 */
export function addOptions(
  options: readonly ExprOption[],
  more: readonly ExprOption[],
): ExprOption[] {
  const seen = new Set(options.map((o) => target(o.expression)));
  return [...options, ...more.filter((o) => !seen.has(target(o.expression)))];
}

/** 打ち終わっているか（残った候補が、打ってある名前そのものだけ）。 */
export function isComplete(options: readonly ExprOption[], typed: string): boolean {
  return options.length === 1 && plain(options[0]!.expression) === plain(typed);
}
