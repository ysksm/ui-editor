import { PREVIEW_PANE_ID } from "../preview/pane-focus";
import { PREVIEW_WIDTH_DEFAULT } from "../state/preview-width";
import { Splitter } from "./Splitter";

/** プレビュー区画の左端の仕切り（区画の幅を変える）。 */
export function PreviewResizer(props: {
  /** 今表示している幅（今の窓に収めたあとの値）。 */
  width: number;
  min: number;
  /** 窓の幅が分からないあいだは Infinity。 */
  max: number;
  onResize: (width: number) => void;
}) {
  return (
    <Splitter
      side="right"
      className="preview-resizer"
      label="プレビューの幅"
      title="ドラッグでプレビューの幅を変える（←/→ キーでも。ダブルクリックで既定の幅）"
      controls={PREVIEW_PANE_ID}
      size={props.width}
      min={props.min}
      max={props.max}
      initial={PREVIEW_WIDTH_DEFAULT}
      onResize={props.onResize}
    />
  );
}
