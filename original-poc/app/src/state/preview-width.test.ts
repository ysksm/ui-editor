import { describe, expect, it } from "vitest";
import {
  clampPreviewWidth,
  PREVIEW_WIDTH_DEFAULT,
  PREVIEW_WIDTH_MIN,
  previewWidthRange,
} from "./preview-width";

describe("プレビュー区画の幅の範囲", () => {
  it("上限は、本体の 6 割と、編集域を残せる幅の小さいほう", () => {
    // 1100: 6 割は 660、編集域を残すと 1100 - 548 = 552
    expect(previewWidthRange(1100)).toEqual({ min: 320, max: 552 });
    // 1400 と 1920 は 6 割のほうが小さい
    expect(previewWidthRange(1400)).toEqual({ min: 320, max: 840 });
    expect(previewWidthRange(1920)).toEqual({ min: 320, max: 1152 });
    expect(previewWidthRange(1024).max).toBe(476);
  });

  it("狭い窓でも、上限は下限より小さくならない", () => {
    expect(previewWidthRange(800)).toEqual({ min: 320, max: 320 });
    expect(previewWidthRange(200)).toEqual({ min: 320, max: 320 });
  });

  it("本体の幅が分からない（0・数でない）ときは、窓による上限を掛けない", () => {
    expect(previewWidthRange(0)).toEqual({ min: 320, max: Number.POSITIVE_INFINITY });
    expect(previewWidthRange(Number.NaN).max).toBe(Number.POSITIVE_INFINITY);
    expect(clampPreviewWidth(900, 0)).toBe(900);
    expect(clampPreviewWidth(100, 0)).toBe(PREVIEW_WIDTH_MIN);
  });

  it("表示する幅は、決めた幅を今の本体の幅の範囲へ収めたもの", () => {
    expect(clampPreviewWidth(PREVIEW_WIDTH_DEFAULT, 1400)).toBe(400);
    expect(clampPreviewWidth(1000, 1920)).toBe(1000);
    // 広い窓で決めた幅は、狭い窓では上限まで。窓を戻せば元の幅（決めた値は変えない）
    expect(clampPreviewWidth(1000, 1100)).toBe(552);
    expect(clampPreviewWidth(10, 1400)).toBe(320);
    expect(clampPreviewWidth(480.4, 1100)).toBe(480);
    expect(clampPreviewWidth(Number.NaN, 1400)).toBe(PREVIEW_WIDTH_DEFAULT);
  });
});
