import { describe, expect, it } from "vitest";
import { frameBand } from "./frame-band";

const ref = { type: "ref", entity: "Device", required: true } as const;

describe("フレームの帯のパラメータ", () => {
  it("生の JSON ではなく「名前: 値」の札にする", () => {
    expect(frameBand({ deviceId: "dev-001" }, { deviceId: ref })).toEqual({
      chips: [{ name: "deviceId", text: "deviceId: dev-001", full: "deviceId: dev-001" }],
      missing: [],
    });
    expect(frameBand({}, undefined)).toEqual({ chips: [], missing: [] });
  });

  it("長い値は省略し、全文を別に持つ（title 用）", () => {
    const long = "devices-list-screen-with-a-long-identifier";
    const [chip] = frameBand({ from: long }, { from: { type: "string" } }).chips;
    expect(chip!.text).toBe("from: devices-list-screen-with…");
    expect(chip!.full).toBe(`from: ${long}`);
    // 上限ちょうどは省略しない
    const exact = "x".repeat(24);
    expect(frameBand({ a: exact }, undefined).chips[0]!.text).toBe(`a: ${exact}`);
  });

  it("文字列でない値は JSON の形で出す。定義に無い値も出す", () => {
    const band = frameBand({ page: 2, on: false, ids: ["a", "b"], extra: { k: 1 } }, {});
    expect(band.chips.map((c) => c.text)).toEqual([
      "page: 2",
      "on: false",
      'ids: ["a","b"]',
      'extra: {"k":1}',
    ]);
    expect(band.missing).toEqual([]);
  });

  it("必須のパラメータが空（渡していない・undefined・null・空文字）なら missing に入れ、札にはしない", () => {
    expect(frameBand({}, { deviceId: ref })).toEqual({ chips: [], missing: ["deviceId"] });
    for (const empty of [undefined, null, ""]) {
      expect(frameBand({ deviceId: empty }, { deviceId: ref })).toEqual({
        chips: [],
        missing: ["deviceId"],
      });
    }
    // 0 や false は値として扱う
    expect(frameBand({ n: 0 }, { n: { type: "number", required: true } }).missing).toEqual([]);
  });

  it("必須でないパラメータが空なら「（空）」の札にする（作成の形で開いたフォームなど）", () => {
    const band = frameBand(
      { deviceId: undefined, tab: "alarms" },
      { deviceId: { type: "ref", entity: "Device" }, tab: { type: "string" }, other: ref },
    );
    expect(band.chips.map((c) => c.text)).toEqual(["deviceId: （空）", "tab: alarms"]);
    expect(band.missing).toEqual(["other"]);
  });
});
