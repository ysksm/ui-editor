import { describe, expect, it } from "vitest";
import {
  clampPanelHeight,
  defaultPanelHeight,
  PANEL_HEIGHT_DEFAULT,
  PANEL_HEIGHT_MIN,
  panelHeightRange,
} from "./panel-size";

describe("下のパネルの高さの範囲", () => {
  it("上限は、全体の 6 割と、上に残す高さ（250px）を引いた残りの小さいほう", () => {
    expect(panelHeightRange(900)).toEqual({ min: 96, max: 540 });
    // 低い窓では、本体に残すほうが効く
    expect(panelHeightRange(500)).toEqual({ min: 96, max: 250 });
  });

  it("とても低い窓でも、上限は下限より低くならない", () => {
    expect(panelHeightRange(300)).toEqual({ min: 96, max: 96 });
  });

  it("全体の高さが分からない（0・数でない）ときは、上限を掛けない", () => {
    expect(panelHeightRange(0).max).toBe(Number.POSITIVE_INFINITY);
    expect(panelHeightRange(Number.NaN).max).toBe(Number.POSITIVE_INFINITY);
    expect(clampPanelHeight(900, 0)).toBe(900);
  });

  it("表示する高さは、決めた高さを今の範囲へ収めたもの", () => {
    expect(clampPanelHeight(200, 900)).toBe(200);
    expect(clampPanelHeight(800, 900)).toBe(540);
    expect(clampPanelHeight(10, 900)).toBe(PANEL_HEIGHT_MIN);
    expect(clampPanelHeight(180.6, 900)).toBe(181);
    expect(clampPanelHeight(Number.NaN, 1000)).toBe(PANEL_HEIGHT_DEFAULT);
  });

  it("決めていなければ、全体の 2 割（200px まで）。低い窓で、本体を狭くしすぎない", () => {
    expect([1200, 900, 700, 600, 400].map(defaultPanelHeight)).toEqual([200, 180, 140, 120, 96]);
    expect(defaultPanelHeight(0)).toBe(PANEL_HEIGHT_DEFAULT);
    expect(clampPanelHeight(null, 700)).toBe(140);
    // とても低い窓では、範囲のほうが効く
    expect(clampPanelHeight(null, 300)).toBe(PANEL_HEIGHT_MIN);
  });
});
