import type { MouseEvent } from "react";
import { flushSync } from "react-dom";

/** 下のパネルを開閉したときのフォーカスの移し先（プレビュー区画の pane-focus.ts と同じ考え）。 */

/** 下のパネルの id（仕切り・開くボタンの aria-controls に使う）。 */
export const PANEL_ID = "bottom-panel";
/** ステータスバーの検証の件数のボタンの id。 */
export const PANEL_TOGGLE_ID = "issues-toggle";

/** 最後に下のパネルを開いたボタン（検証の件数・履歴・プレビューの「ログ」・パネルの「使われている所」）。キーボードで閉じたら、ここへ戻す。 */
let opener: HTMLElement | null = null;

/**
 * 下のパネルを開く・閉じるボタン（「使われている所」は、中身も替える）の操作。
 * キーボードで開いたとき（click の detail が 0）は、開いたタブへフォーカスを移す
 * （次の Tab で、そのタブの中身へ進む）。マウスでは動かさない。
 */
export function togglePanelFrom(e: MouseEvent<HTMLElement>, toggle: () => void): void {
  opener = e.currentTarget;
  if (e.detail !== 0) {
    toggle();
    return;
  }
  flushSync(toggle);
  // 閉じたとき（タブが無い）は、押したボタンに残る
  focusPanelTab();
}

/** 下のパネルを開いて、開いたタブへフォーカスを移す（「探して開く」から）。閉じたら、今フォーカスのある所へ戻す。 */
export function openPanelHere(open: () => void): void {
  const at = document.activeElement;
  if (at instanceof HTMLElement && at !== document.body) opener = at;
  flushSync(open);
  focusPanelTab();
}

function focusPanelTab(): void {
  document.querySelector<HTMLElement>(`#${PANEL_ID} [role="tab"][aria-selected="true"]`)?.focus();
}

/** キーボードで閉じたとき: 開いたボタンへ戻す（もう無ければ、検証の件数のボタンへ）。 */
export function focusPanelOpener(): void {
  (opener?.isConnected ? opener : document.getElementById(PANEL_TOGGLE_ID))?.focus();
}
