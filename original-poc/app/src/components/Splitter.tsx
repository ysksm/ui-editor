import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

/** 矢印キーの 1 回で動く大きさ（px）。 */
export const SPLITTER_STEP = 16;

/**
 * 仕切り。大きさを変える区画の端に置く（`side` = 仕切りから見た区画の側。右の区画なら左端、下の区画なら上端に置く）。
 * ドラッグ・矢印キー（16px ずつ。仕切りが動く向き）・Home/End（最小・最大）で大きさを変え、ダブルクリックで既定の大きさに戻す。
 * size は今表示している大きさ（今の窓に収めたあとの値）。キーもドラッグもそこから動かす
 * （前に広い窓で決めた大きさが残っていても、押した向きに必ず動くように）。範囲へ収めるのは呼び出し側。
 */
export function Splitter({
  side,
  size,
  min,
  max,
  initial,
  label,
  title,
  controls,
  className,
  onResize,
}: {
  side: "right" | "bottom";
  size: number;
  min: number;
  /** 窓の大きさが分からないあいだは Infinity。 */
  max: number;
  /** 既定の大きさ（ダブルクリックで戻る）。 */
  initial: number;
  label: string;
  title: string;
  /** 大きさを変える区画の id。 */
  controls: string;
  className: string;
  onResize: (size: number) => void;
}) {
  // ドラッグの起点（押した位置と、そのときの大きさ）。離すまで持つ
  const drag = useRef<{ at: number; size: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const at = (e: PointerEvent) => (side === "right" ? e.clientX : e.clientY);
  const [grow, shrink] = side === "right" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // 仕切りを離れても動きを受け取り続ける（無い環境では仕切りの上だけ）
    e.currentTarget.setPointerCapture?.(e.pointerId);
    // 文字の選択を始めさせないよう mousedown を止めているので、フォーカスは自分で移す（続けてキーで微調整できる）
    e.currentTarget.focus();
    drag.current = { at: at(e), size };
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    // 区画は右（下）にあるので、左（上）へ動かすほど大きくなる
    if (from) onResize(from.size + from.at - at(e));
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next =
      e.key === grow
        ? size + SPLITTER_STEP
        : e.key === shrink
          ? size - SPLITTER_STEP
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
      className={dragging ? `${className} dragging` : className}
      role="separator"
      aria-orientation={side === "right" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-controls={controls}
      aria-valuenow={size}
      aria-valuemin={min}
      aria-valuemax={Number.isFinite(max) ? max : undefined}
      aria-valuetext={`${size}px`}
      tabIndex={0}
      title={title}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onMouseDown={(e) => e.preventDefault()}
      onDoubleClick={() => onResize(initial)}
      onKeyDown={onKeyDown}
    />
  );
}
