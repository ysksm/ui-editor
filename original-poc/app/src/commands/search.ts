/** 「探して開く」で、打った語から引く（純関数）。 */

/** 引く相手の文字と、その重み（名前は重く、置き場所は軽く）。 */
export interface SearchText {
  text: string | undefined;
  weight: number;
}

/** 大文字と小文字・全角と半角・ひらがなとカタカナの違いを無くす。 */
export function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** 打った文を、空白で区切った語に分ける。 */
export const searchTerms = (query: string): string[] =>
  normalize(query).split(/\s+/).filter(Boolean);

/**
 * 打った語をすべて含むなら、合い方の点（大きいほど良い）。含まない語が 1 つでもあれば undefined。
 * 語ごとに、いちばん良く合う文字の点を足す。
 */
export function searchScore(
  terms: readonly string[],
  texts: readonly SearchText[],
): number | undefined {
  let total = 0;
  for (const term of terms) {
    let best = 0;
    for (const { text, weight } of texts)
      if (text) best = Math.max(best, weight * termScore(term, text));
    if (best === 0) return undefined;
    total += best;
  }
  return total;
}

/** 1 つの語の合い方: 同じ > 先頭 > 単語の先頭（deviceDetail の detail）> 途中 > 飛び飛び（英数字の語だけ）> 無し（0）。 */
function termScore(term: string, text: string): number {
  const t = normalize(text);
  if (t === term) return 100;
  if (t.startsWith(term)) return 80;
  if (wordsOf(text).some((w) => w.startsWith(term))) return 60;
  if (t.includes(term)) return 40;
  return /^[a-z0-9]{2,}$/.test(term) && isSubsequence(term, t) ? 10 : 0;
}

/** 英数字の id を、記号と大文字の前で単語に分ける（deviceDetail → device・detail）。 */
const wordsOf = (text: string): string[] =>
  text
    .split(/[^\p{L}\p{N}]+|(?<=[a-z0-9])(?=[A-Z])/u)
    .filter(Boolean)
    .map(normalize);

function isSubsequence(term: string, text: string): boolean {
  let i = 0;
  for (const c of text) if (c === term[i]) i++;
  return i === term.length;
}
