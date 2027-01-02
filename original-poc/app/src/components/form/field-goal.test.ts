import { afterEach, describe, expect, it } from "vitest";
import { closestField, fieldControl } from "./field-goal";

afterEach(() => {
  document.body.innerHTML = "";
});

const panel = (...fields: string[]) => {
  document.body.innerHTML = fields.map((f) => `<input data-field="${f}" />`).join("");
  return document.body;
};

describe("closestField（行き先の path に、いちばん近い欄）", () => {
  const path = ["events", "click", 0, "params", "deviceId"];

  it("その場所の欄 → 1 つ外側（アクションの行）→ … の順に探す", () => {
    const all = panel("events.click[0]", "events.click[0].params.deviceId", "id");
    expect(closestField(all, path)!.dataset.field).toBe("events.click[0].params.deviceId");
    const row = panel("events.click[1]", "events.click[0]");
    expect(closestField(row, path)!.dataset.field).toBe("events.click[0]");
    // 値の中の場所 → その値の欄
    expect(closestField(panel("props.text"), ["props", "text", "a", 1])!.dataset.field).toBe(
      "props.text",
    );
  });

  it("無ければ undefined。書き方は渡せる", () => {
    expect(closestField(panel("id"), path)).toBeUndefined();
    expect(closestField(null, path)).toBeUndefined();
    expect(closestField(panel("id"), [])).toBeUndefined();
    expect(closestField(panel("b|a"), ["b", "a", "x"], (p) => p.join("|"))!.dataset.field).toBe(
      "b|a",
    );
    expect(fieldControl(panel("id"), undefined)).toBeUndefined();
  });
});
