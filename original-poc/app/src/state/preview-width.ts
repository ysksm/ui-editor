/**
 * プレビュー区画の幅（仕切りで変える）。表示の好みなので、プロジェクトのファイルには書かない
 * （ブラウザに覚える → ui-prefs.ts）。
 * ストアが持つのは利用者が決めた値で、今の窓に合わせて収めるのは表示のとき（窓を広げれば元の幅に戻る）。
 */

/** 既定の幅（px）。 */
export const PREVIEW_WIDTH_DEFAULT = 400;
/** いちばん狭い幅（px）。 */
export const PREVIEW_WIDTH_MIN = 320;

/** 本体（ビュー切替・メイン・区画の並び）に対する区画の割合の上限。 */
const MAX_RATIO = 0.6;
/**
 * 区画を広げても編集側に残す幅: ビュー切替 88 + 画面とダイアログの一覧 180 + 編集域 280。
 * 編集域 280px は、画面ビューが木とパネルを縦に積んで使える下限（styles.css の画面ビューの節）。
 */
const EDITOR_RESERVE = 88 + 180 + 280;

export interface PreviewWidthRange {
  min: number;
  /** 本体の幅が分からないときは Infinity（窓による上限を掛けない）。 */
  max: number;
}

/**
 * 今の本体の幅で、区画に使える幅の範囲。上限は「本体の 6 割」と「編集域を残せる幅」の小さいほう
 * （狭い窓でも下限より小さくはしない）。本体の幅が分からない（0。測る前・レイアウトの無い環境）なら上限なし。
 */
export function previewWidthRange(bodyWidth: number): PreviewWidthRange {
  if (!(bodyWidth > 0)) return { min: PREVIEW_WIDTH_MIN, max: Number.POSITIVE_INFINITY };
  const max = Math.floor(Math.min(bodyWidth * MAX_RATIO, bodyWidth - EDITOR_RESERVE));
  return { min: PREVIEW_WIDTH_MIN, max: Math.max(PREVIEW_WIDTH_MIN, max) };
}

/** 表示する幅: 利用者が決めた幅を、今の本体の幅の範囲へ収める（数でなければ既定の幅）。 */
export function clampPreviewWidth(width: number, bodyWidth: number): number {
  const { min, max } = previewWidthRange(bodyWidth);
  const w = Number.isFinite(width) ? Math.round(width) : PREVIEW_WIDTH_DEFAULT;
  return Math.min(max, Math.max(min, w));
}
