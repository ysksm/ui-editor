import dagre from "@dagrejs/dagre";
import { afterEach, describe, expect, it, vi } from "vitest";
import { autoLayout, gridLayout, type LayoutNode } from "./dagre";

afterEach(() => vi.restoreAllMocks());

const box = (id: string): LayoutNode => ({ id, width: 190, height: 70 });
const edge = (pair: string) => {
  const [source, target] = pair.split(">") as [string, string];
  return { source, target };
};
/** 題材のフロー（画面 3 つ・ダイアログ 2 つ、遷移 7 本）。 */
const NODES = ["dashboard", "devices", "deviceDetail", "deviceEdit", "deviceDelete"].map(box);
const EDGES = [
  "dashboard>devices",
  "devices>deviceEdit",
  "devices>dashboard",
  "devices>deviceDetail",
  "deviceDetail>deviceDelete",
  "deviceDetail>devices",
  "deviceDelete>devices",
].map(edge);
const OPTIONS = { nodesep: 40, ranksep: 110 };

/** ノードの矩形が重なっていないか。 */
function overlaps(nodes: readonly LayoutNode[], pos: Record<string, { x: number; y: number }>) {
  return nodes.some((a, i) =>
    nodes.slice(i + 1).some((b) => {
      const p = pos[a.id]!;
      const q = pos[b.id]!;
      return (
        p.x < q.x + b.width && q.x < p.x + a.width && p.y < q.y + b.height && q.y < p.y + a.height
      );
    }),
  );
}

describe("autoLayout", () => {
  it("左から右へ並べ、全部のノードに整数の座標を返す", () => {
    const pos = autoLayout(NODES, EDGES, OPTIONS);
    expect(Object.keys(pos)).toEqual(NODES.map((n) => n.id));
    for (const p of Object.values(pos)) {
      expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
    }
    expect(pos.dashboard!.x).toBeLessThan(pos.devices!.x);
    expect(pos.devices!.x).toBeLessThan(pos.deviceDetail!.x);
    expect(overlaps(NODES, pos)).toBe(false);
  });

  it("同じ組の線が複数あっても配置できる（機器一覧に、機器詳細・削除の確認へのボタンを足した形）", () => {
    // 機器一覧 → 機器詳細 が 2 本になる。まとめずに dagre に渡すと
    // 「Not possible to find intersection inside of the rectangle」を投げる形
    const layout = vi.spyOn(dagre, "layout");
    const edges = [...EDGES, edge("devices>deviceDetail"), edge("devices>deviceDelete")];
    const pos = autoLayout(NODES, edges, OPTIONS);
    expect(layout).toHaveBeenCalledTimes(1);
    expect(layout.mock.results[0]!.type).toBe("return");
    expect(Object.keys(pos)).toEqual(NODES.map((n) => n.id));
    expect(pos.dashboard!.x).toBeLessThan(pos.devices!.x);
    expect(pos.devices!.x).toBeLessThan(pos.deviceDetail!.x);
    expect(overlaps(NODES, pos)).toBe(false);
    // 平行な線は配置に効かない（1 本のときと同じ結果）
    const once = [...EDGES, edge("devices>deviceDelete")];
    expect(autoLayout(NODES, [...once, ...once, ...once], OPTIONS)).toEqual(
      autoLayout(NODES, once, OPTIONS),
    );
  });

  it("自分への線と、無いノードへの線は無視する", () => {
    const pos = autoLayout(NODES, [...EDGES, edge("devices>devices"), edge("devices>nowhere")]);
    expect(pos).toEqual(autoLayout(NODES, EDGES));
  });

  it("dagre.layout が投げても、格子に並べて返す", () => {
    vi.spyOn(dagre, "layout").mockImplementation(() => {
      throw new Error("Not possible to find intersection inside of the rectangle");
    });
    const pos = autoLayout(NODES, EDGES, OPTIONS);
    expect(pos).toEqual(gridLayout(NODES, OPTIONS));
    expect(overlaps(NODES, pos)).toBe(false);
  });

  it("dagre が座標を出さなかったときも、格子に並べて返す", () => {
    vi.spyOn(dagre, "layout").mockImplementation((g) => g);
    expect(autoLayout(NODES, EDGES, OPTIONS)).toEqual(gridLayout(NODES, OPTIONS));
  });
});

describe("gridLayout", () => {
  it("入力の順に、重ならない格子に並べる（先頭が左上）", () => {
    const pos = gridLayout(NODES, OPTIONS);
    expect(pos.dashboard).toEqual({ x: 20, y: 20 });
    // 5 個は 3 列: 2 個目は右、4 個目は次の段の左
    expect(pos.devices).toEqual({ x: 20 + 190 + 110, y: 20 });
    expect(pos.deviceEdit).toEqual({ x: 20, y: 20 + 70 + 40 });
    expect(overlaps(NODES, pos)).toBe(false);
    expect(gridLayout([])).toEqual({});
  });

  it("大きさの違うノードも重ならない", () => {
    const nodes = [
      { id: "a", width: 230, height: 300 },
      { id: "b", width: 230, height: 60 },
      { id: "c", width: 100, height: 120 },
    ];
    expect(overlaps(nodes, gridLayout(nodes))).toBe(false);
  });
});
