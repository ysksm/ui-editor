import { describe, expect, it } from "vitest";
import { edgePath, edgeShifts, labelWidth, type Box } from "./route";

const box = (x: number, y: number): Box => ({ x, y, width: 100, height: 70 });

describe("edgePath（フロー図の線）", () => {
  it("右にある相手へは、右の点から左の点へ。ラベルは真ん中", () => {
    expect(edgePath(box(0, 0), box(200, 40), "次へ", 0)).toEqual({
      path: "M100,35 C150,35 150,75 197,75",
      label: { x: 150, y: 55 },
      arrow: { x: 200, y: 75, into: 1 },
    });
  });

  it("左へ戻る線は、左の辺から右の辺へ、行きの線より下に引く", () => {
    const go = edgePath(box(0, 0), box(200, 0), "次へ", 0);
    const back = edgePath(box(200, 0), box(0, 0), "戻る", 0);
    expect(back).toEqual({
      path: "M200,57 C150,57 150,57 103,57",
      label: { x: 150, y: 57 },
      arrow: { x: 100, y: 57, into: -1 },
    });
    // ラベル（高さ 18px）が重ならないだけ離れる
    expect(back.label.y - go.label.y).toBeGreaterThan(18);
  });

  it("ずらすと、真ん中（ラベル）だけが動く（両端は動かない）", () => {
    const edge = edgePath(box(0, 0), box(200, 0), "次へ", 48);
    expect(edge.label).toEqual({ x: 150, y: 83 });
    expect(edge.path).toBe("M100,35 C125,35 125,83 150,83 C175,83 175,35 197,35");
    expect(edge.arrow).toEqual({ x: 200, y: 35, into: 1 });
  });

  it("上下に並ぶ相手と自分自身へは、右を回して、右から入れる", () => {
    const down = edgePath(box(0, 0), box(20, 200), "次へ", 0);
    expect(down.path.startsWith("M100,35 ")).toBe(true);
    expect(down.arrow).toEqual({ x: 120, y: 221, into: -1 });
    // ラベルはノードの右に出る
    expect(down.label.x - labelWidth("次へ") / 2).toBeGreaterThan(120);
    const self = edgePath(box(0, 0), box(0, 0), "次へ", 0);
    expect(self.arrow).toEqual({ x: 100, y: 49, into: -1 });
    expect(self.label.x - labelWidth("次へ") / 2).toBeGreaterThan(100);
  });
});

describe("edgeShifts（ラベルが重ならないずらし方）", () => {
  const shifts = (boxes: Record<string, Box>, edges: [string, string, string][]) =>
    edgeShifts(
      new Map(Object.entries(boxes)),
      edges.map(([source, target, label]) => ({ source, target, label })),
    );

  it("行きと戻りが 1 本ずつなら、どちらもずらさない", () => {
    const two = { a: box(0, 0), b: box(200, 0) };
    expect(
      shifts(two, [
        ["a", "b", "次へ"],
        ["b", "a", "戻る"],
      ]),
    ).toEqual([0, 0]);
  });

  it("同じ向きの線が重なるときは、空いている所へ、下・上の順にずらす", () => {
    const two = { a: box(0, 0), b: box(200, 0) };
    expect(
      shifts(two, [
        ["a", "b", "編集"],
        ["a", "b", "詳しく"],
        ["a", "b", "次へ"],
      ]),
    ).toEqual([0, 24, -24]);
  });

  it("間に入りきらないラベルは、ノードの上下へ出す", () => {
    const two = { a: box(0, 0), b: box(200, 0) };
    // ノードの高さの半分（35px）とラベルの高さの半分より離れる
    expect(shifts(two, [["a", "b", "とても長いボタンの名前です"]])).toEqual([48]);
  });

  it("間にあるほかのノードの裏を通らない", () => {
    const three = { a: box(0, 0), mid: box(200, 0), b: box(400, 0) };
    const [shift] = shifts(three, [["a", "b", "次へ"]]);
    expect(Math.abs(shift!)).toBeGreaterThan(35);
  });

  it("どこにも空きが無ければ、ずらさない（ラベルを遠くへ飛ばさない）", () => {
    const wall = Object.fromEntries(
      Array.from({ length: 13 }, (_, i) => [`w${i}`, box(100, (i - 6) * 70)]),
    );
    expect(shifts({ a: box(0, 0), b: box(200, 0), ...wall }, [["a", "b", "次へ"]])).toEqual([0]);
  });

  it("図に無い相手は飛ばす", () => {
    expect(shifts({ a: box(0, 0) }, [["a", "gone", "次へ"]])).toEqual([0]);
  });
});
