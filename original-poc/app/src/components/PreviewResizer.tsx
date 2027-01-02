import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { PREVIEW_PANE_ID } from "../preview/pane-focus";
import { PREVIEW_WIDTH_DEFAULT, PREVIEW_WIDTH_STEP } from "../state/preview-width";

/**
 * プレビュー区画の左端の仕切り。ドラッグ・←/→（16px ずつ）・Home/End（最小・最大）で区画の幅を変え、
 * ダブルクリックで既定の幅に戻す。
 * width は今表示している幅（今の窓に収めたあとの値）。キーもドラッグもそこから動かす
 * （前に広い窓で決めた幅が残っていても、押した向きに必ず動くように）。範囲へ収めるのは呼び出し側。
 */
export function PreviewResizer({
  width,
  min,
  max,
  onResize,
}: {
  width: number;
  min: number;
  /** 窓の幅が分からないあいだは Infinity。 */
  max: number;
  onResize: (width: number) => void;
}) {
  // ドラッグの起点（押した位置と、そのときの幅）。離すまで持つ
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // 仕切りを離れても動きを受け取り続ける（無い環境では仕切りの上だけ）
    e.currentTarget.setPointerCapture?.(e.pointerId);
    // 文字の選択を始めさせないよう mousedown を止めているので、フォーカスは自分で移す（続けてキーで微調整できる）
    e.currentTarget.focus();
    drag.current = { x: e.clientX, width };
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    // 区画は右にあるので、左へ動かすほど広くなる
    if (from) onResize(from.width + from.x - e.clientX);
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next =
      e.key === "ArrowLeft"
        ? width + PREVIEW_WIDTH_STEP
        : e.key === "ArrowRight"
          ? width - PREVIEW_WIDTH_STEP
          : e.key === "Home"
            ? min
            : e.key === "End" && Number.isFinite(max)
              ? max
              : null;
    if (next === null) return;
    e.preventDefault();
    onResize(next);
  };

  return (
    <div
      className={dragging ? "preview-resizer dragging" : "preview-resizer"}
      role="separator"
      aria-orientation="vertical"
      aria-label="プレビューの幅"
      aria-controls={PREVIEW_PANE_ID}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={Number.isFinite(max) ? max : undefined}
      aria-valuetext={`${width}px`}
      tabIndex={0}
      title="ドラッグでプレビューの幅を変える（←/→ キーでも。ダブルクリックで既定の幅）"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onMouseDown={(e) => e.preventDefault()}
      onDoubleClick={() => onResize(PREVIEW_WIDTH_DEFAULT)}
      onKeyDown={onKeyDown}
    />
  );
}
