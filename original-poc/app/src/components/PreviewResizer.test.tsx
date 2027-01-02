import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PreviewResizer } from "./PreviewResizer";

afterEach(cleanup);

function setup(props: Partial<Parameters<typeof PreviewResizer>[0]> = {}) {
  const onResize = vi.fn();
  render(<PreviewResizer width={400} min={320} max={552} onResize={onResize} {...props} />);
  return { onResize, sep: screen.getByRole("separator", { name: "プレビューの幅" }) };
}

describe("プレビュー区画の仕切り", () => {
  it("縦の仕切りとして、今の幅と範囲を伝える。Tab で届く", () => {
    const { sep } = setup();
    expect(sep.getAttribute("aria-orientation")).toBe("vertical");
    expect(sep.getAttribute("aria-valuenow")).toBe("400");
    expect(sep.getAttribute("aria-valuemin")).toBe("320");
    expect(sep.getAttribute("aria-valuemax")).toBe("552");
    expect(sep.getAttribute("aria-valuetext")).toBe("400px");
    expect(sep.getAttribute("aria-controls")).toBe("preview-pane");
    expect(sep.tabIndex).toBe(0);
    expect(sep.title).toContain("ドラッグ");
  });

  it("← で 16px 広く、→ で 16px 狭く、Home / End で最小・最大にする（表示している幅から動かす）", () => {
    const { sep, onResize } = setup();
    fireEvent.keyDown(sep, { key: "ArrowLeft" });
    expect(onResize).toHaveBeenLastCalledWith(416);
    fireEvent.keyDown(sep, { key: "ArrowRight" });
    expect(onResize).toHaveBeenLastCalledWith(384);
    fireEvent.keyDown(sep, { key: "Home" });
    expect(onResize).toHaveBeenLastCalledWith(320);
    fireEvent.keyDown(sep, { key: "End" });
    expect(onResize).toHaveBeenLastCalledWith(552);
    expect(onResize).toHaveBeenCalledTimes(4);
    // ほかのキーでは動かさず、既定の動きも止めない
    expect(fireEvent.keyDown(sep, { key: "Tab" })).toBe(true);
    expect(fireEvent.keyDown(sep, { key: "ArrowUp" })).toBe(true);
    expect(onResize).toHaveBeenCalledTimes(4);
    // 幅を変えるキーは、ページのスクロールなどの既定の動きを止める
    expect(fireEvent.keyDown(sep, { key: "ArrowLeft" })).toBe(false);
  });

  it("窓の幅が分からないあいだ（上限なし）は、最大を伝えず、End では動かさない", () => {
    const { sep, onResize } = setup({ max: Number.POSITIVE_INFINITY });
    expect(sep.hasAttribute("aria-valuemax")).toBe(false);
    fireEvent.keyDown(sep, { key: "End" });
    expect(onResize).not.toHaveBeenCalled();
    fireEvent.keyDown(sep, { key: "ArrowLeft" });
    expect(onResize).toHaveBeenLastCalledWith(416);
  });

  it("ダブルクリックで既定の幅（400px）に戻す", () => {
    const { sep, onResize } = setup({ width: 520 });
    fireEvent.doubleClick(sep);
    expect(onResize).toHaveBeenLastCalledWith(400);
  });

  it("ドラッグ: 押した位置から左へ動かした分だけ広く、右へ動かした分だけ狭くする。離したら追わない", () => {
    const { sep, onResize } = setup();
    // 押していないあいだの動きは無視する
    fireEvent.pointerMove(sep, { clientX: 600 });
    expect(onResize).not.toHaveBeenCalled();
    fireEvent.pointerDown(sep, { button: 0, clientX: 700, pointerId: 1 });
    expect(sep.className).toContain("dragging");
    expect(document.activeElement).toBe(sep);
    fireEvent.pointerMove(sep, { clientX: 640, pointerId: 1 });
    expect(onResize).toHaveBeenLastCalledWith(460);
    fireEvent.pointerMove(sep, { clientX: 730, pointerId: 1 });
    expect(onResize).toHaveBeenLastCalledWith(370);
    fireEvent.pointerUp(sep, { pointerId: 1 });
    expect(sep.className).not.toContain("dragging");
    fireEvent.pointerMove(sep, { clientX: 500, pointerId: 1 });
    expect(onResize).toHaveBeenCalledTimes(2);
    // 左ボタン以外では始めない
    fireEvent.pointerDown(sep, { button: 2, clientX: 700, pointerId: 1 });
    fireEvent.pointerMove(sep, { clientX: 600, pointerId: 1 });
    expect(onResize).toHaveBeenCalledTimes(2);
    // 文字の選択を始めさせない
    expect(fireEvent.mouseDown(sep)).toBe(false);
  });
});
