import type { RuntimeState } from "@ui-editor/poc-runtime";

/**
 * prev から next へ進めた操作（部品のイベント・戻る）で記録された失敗の文。
 * ログの行は番号（seq）を持ち、足された行の番号は prev.seq 以上になる。ログは件数の上限で古い行を捨てるので、
 * 行数の差では数えない（上限に達した後は、足されても行数が変わらない）。
 */
export function newFailures(prev: RuntimeState, next: RuntimeState): string[] {
  return next.log.filter((l) => l.seq >= prev.seq && l.level === "error").map((l) => l.message);
}

/** 帯に出す 1 行（先頭の失敗。ほかにもあれば件数を添える）。 */
export function failureText(messages: readonly string[]): string {
  const [first = "", ...rest] = messages;
  return rest.length > 0 ? `${first}（ほか ${rest.length} 件）` : first;
}
