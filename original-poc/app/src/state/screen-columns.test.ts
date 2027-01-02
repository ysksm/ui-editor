import { describe, expect, it } from "vitest";
import {
  INSPECTOR_WIDTH_DEFAULT,
  INSPECTOR_WIDTH_MIN,
  OUTLINE_WIDTH_DEFAULT,
  OUTLINE_WIDTH_MIN,
  screenColumns,
} from "./screen-columns";

const DEFAULTS = { outline: OUTLINE_WIDTH_DEFAULT, inspector: INSPECTOR_WIDTH_DEFAULT };
/** 中央に残す幅（プレビューの中身の最小幅 360 + 枠と余白 22）。 */
const CANVAS = 382;

describe("画面ビューの左右の列の幅", () => {
  it("入るあいだは、決めた幅のまま。上限は、中央ともう片方を引いた残り", () => {
    const { outline, inspector } = screenColumns(1192, DEFAULTS);
    expect(outline).toEqual({ width: 240, min: 200, max: 1192 - CANVAS - 340 });
    expect(inspector).toEqual({ width: 340, min: 280, max: 1192 - CANVAS - 240 });
  });

  it("両方は入らない窓では、左から縮める。どちらも下限より狭くはしない（残りは中央が縮む）", () => {
    const narrow = screenColumns(936, DEFAULTS);
    expect([narrow.outline.width, narrow.inspector.width]).toEqual([214, 340]);
    const tight = screenColumns(880, DEFAULTS);
    expect([tight.outline.width, tight.inspector.width]).toEqual([OUTLINE_WIDTH_MIN, 298]);
    const tiny = screenColumns(700, DEFAULTS);
    expect([tiny.outline.width, tiny.inspector.width]).toEqual([
      OUTLINE_WIDTH_MIN,
      INSPECTOR_WIDTH_MIN,
    ]);
  });

  it("幅がまだ分からないあいだ（0）は上限なし。読めない値は既定の幅にする", () => {
    const { outline, inspector } = screenColumns(0, { outline: 600, inspector: Number.NaN });
    expect(outline).toEqual({ width: 600, min: 200, max: Number.POSITIVE_INFINITY });
    expect(inspector.width).toBe(INSPECTOR_WIDTH_DEFAULT);
  });
});
