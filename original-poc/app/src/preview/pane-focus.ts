/**
 * プレビューを始めた・やめたときのフォーカスの移し先。
 * キーボードで開いたら区画の見出しへ、キーボードで閉じたらヘッダーの「▶ プレビュー」へ移す
 * （開いても元のボタンに残ると、区画の操作まで Tab を何十回も押すことになる。閉じて body に落ちると先頭からになる）。
 *
 * 移し先は区画（aside）そのものにしない。区画をフォーカスできる要素にすると、中の押せない所（画面の文字・余白）の
 * クリックでも区画がフォーカスを取り、キーでの画面の送り（↓・PageDown）と Tab の続きが、押した場所からではなくなる。
 */

/** 区画（aside）の id。仕切りの aria-controls に使う。 */
export const PREVIEW_PANE_ID = "preview-pane";
/** 区画の見出し（「プレビュー」）の id。キーボードで開いたときのフォーカスの移し先。 */
export const PREVIEW_HEADING_ID = "preview-heading";
/** ヘッダーの「▶ プレビュー」の id。 */
export const PREVIEW_TOGGLE_ID = "preview-toggle";

/** 区画の見出しへ移す（次の Tab は、すぐ隣の「プレビューを閉じる」から）。 */
export function focusPreviewPane(): void {
  document.getElementById(PREVIEW_HEADING_ID)?.focus();
}

export function focusPreviewToggle(): void {
  document.getElementById(PREVIEW_TOGGLE_ID)?.focus();
}

/** 画面ビューの中央の「選ぶ｜動かす」の、今のほうへ移す（次の Tab は、そのモードの道具から）。 */
export function focusCanvasMode(): void {
  document.querySelector<HTMLElement>('.canvas-mode [aria-pressed="true"]')?.focus();
}
