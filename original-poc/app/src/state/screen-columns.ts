/**
 * 画面ビューの左の列（画面の一覧と木）と右の列（部品・画面の設定）の幅。仕切りで変える。表示の好みなので、
 * プロジェクトのファイルには書かない（ブラウザに覚える → ui-prefs.ts）。
 * ストアが持つのは利用者が決めた値で、今の窓に合わせて収めるのは表示のとき（窓を広げれば元の幅に戻る）。
 */

/** 左の列の既定の幅と、いちばん狭い幅（px）。 */
export const OUTLINE_WIDTH_DEFAULT = 240;
export const OUTLINE_WIDTH_MIN = 200;
/** 右の列の既定の幅（TextInput・NumberInput のほかは、部品のパネルの見出しが 1 段に収まる）と、いちばん狭い幅（px）。 */
export const INSPECTOR_WIDTH_DEFAULT = 340;
export const INSPECTOR_WIDTH_MIN = 280;

/** 左右を広げても中央に残す幅: プレビューの中身の最小幅 360 + 枠の線 2 + 左右の余白 20。 */
const CANVAS_RESERVE = 360 + 2 + 20;

export interface ColumnWidth {
  /** 表示する幅（今の窓に収めたあとの値）。 */
  width: number;
  min: number;
  /** 窓の幅が分からないあいだは Infinity。 */
  max: number;
}

/**
 * 今の画面ビューの幅での、左右の列の幅と、仕切りを動かせる範囲。片方を動かしても、もう片方は動かさない
 * （上限は「中央に残す幅と、もう片方の今の幅」を引いた残り）。窓が狭くて両方は入らないときは、左を先に縮める。
 * どちらも下限より狭くはしない（残りは中央が縮む）。幅が分からない（0。測る前・レイアウトの無い環境）なら上限なし。
 */
export function screenColumns(
  viewWidth: number,
  chosen: { outline: number; inspector: number },
): { outline: ColumnWidth; inspector: ColumnWidth } {
  const room = viewWidth > 0 ? viewWidth - CANVAS_RESERVE : Number.POSITIVE_INFINITY;
  const column = (wanted: number, initial: number, min: number, other: number): ColumnWidth => {
    const max = Math.max(min, Math.floor(room - other));
    const w = Number.isFinite(wanted) ? Math.round(wanted) : initial;
    return { width: Math.min(max, Math.max(min, w)), min, max };
  };
  const inspector = (other: number) =>
    column(chosen.inspector, INSPECTOR_WIDTH_DEFAULT, INSPECTOR_WIDTH_MIN, other);
  const outline = column(
    chosen.outline,
    OUTLINE_WIDTH_DEFAULT,
    OUTLINE_WIDTH_MIN,
    inspector(OUTLINE_WIDTH_MIN).width,
  );
  return { outline, inspector: inspector(outline.width) };
}
