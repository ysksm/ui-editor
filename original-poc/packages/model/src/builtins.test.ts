import { describe, expect, it } from "vitest";
import { ACTION_LABELS, eventLabel, NODE_EVENTS } from "./builtins.js";
import { ActionSchema } from "./schema.js";

describe("イベントとアクションの呼び名", () => {
  it("組み込みのイベントには、どれも呼び名がある。知らないイベントは名前のまま", () => {
    for (const event of [...Object.values(NODE_EVENTS).flat(), "mount"])
      expect(eventLabel(event)).toMatch(/とき$/);
    expect(eventLabel("rowClick")).toBe("行を押したとき");
    expect(eventLabel("hover")).toBe("hover");
    expect(eventLabel("toString")).toBe("toString");
  });

  it("アクションの種類には、どれも違う呼び名がある", () => {
    const labels = Object.values(ACTION_LABELS);
    expect(new Set(labels).size).toBe(labels.length);
    // スキーマが受け付けない種類の呼び名は無い
    for (const type of Object.keys(ACTION_LABELS)) {
      const issues = ActionSchema.safeParse({ type }).error?.issues ?? [];
      expect(issues.filter((i) => i.path[0] === "type")).toEqual([]);
    }
  });
});
