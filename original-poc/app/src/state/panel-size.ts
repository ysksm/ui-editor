/**
 * 下のパネル（検証の結果・プレビューのログ・編集の履歴・使われている所）のタブと高さ。表示の好みなので、プロジェクトのファイルには書かない
 * （ブラウザに覚える → ui-prefs.ts）。ストアが持つのは利用者が決めた値で、今の窓に収めるのは表示のとき。
 */

export const PANEL_TABS = ["issues", "log", "history", "references"] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

/** 既定の高さ（px）の上限。見出しと、行が 6 つほど。 */
export const PANEL_HEIGHT_DEFAULT = 200;
/** エディタ全体に対する、既定の高さの割合（低い窓で、本体を狭くしすぎないように）。 */
const DEFAULT_RATIO = 0.2;
/** いちばん低い高さ（px）。見出しと、行が 2 つ。 */
export const PANEL_HEIGHT_MIN = 96;

/** エディタ全体に対する高さの割合の上限。 */
const MAX_RATIO = 0.6;
/** パネルを高くしても、その上に残す高さ（ヘッダーと、本体の 200px ほど）。 */
const ABOVE_RESERVE = 250;

/**
 * 今のエディタ全体の高さで、パネルに使える高さの範囲（低い窓でも、上限は下限より低くしない）。
 * 全体の高さが分からない（0。測る前・レイアウトの無い環境）なら上限なし。
 */
export function panelHeightRange(appHeight: number): { min: number; max: number } {
  if (!(appHeight > 0)) return { min: PANEL_HEIGHT_MIN, max: Number.POSITIVE_INFINITY };
  const max = Math.floor(Math.min(appHeight * MAX_RATIO, appHeight - ABOVE_RESERVE));
  return { min: PANEL_HEIGHT_MIN, max: Math.max(PANEL_HEIGHT_MIN, max) };
}

/** 既定の高さ: 全体の 2 割（200px まで）。全体の高さが分からなければ 200px。 */
export function defaultPanelHeight(appHeight: number): number {
  if (!(appHeight > 0)) return PANEL_HEIGHT_DEFAULT;
  return Math.max(
    PANEL_HEIGHT_MIN,
    Math.min(PANEL_HEIGHT_DEFAULT, Math.round(appHeight * DEFAULT_RATIO)),
  );
}

/** 表示する高さ: 利用者が決めた高さを、今の範囲へ収める（決めていない = null・数でないなら、既定の高さ）。 */
export function clampPanelHeight(height: number | null, appHeight: number): number {
  const { min, max } = panelHeightRange(appHeight);
  const h =
    height !== null && Number.isFinite(height) ? Math.round(height) : defaultPanelHeight(appHeight);
  return Math.min(max, Math.max(min, h));
}
