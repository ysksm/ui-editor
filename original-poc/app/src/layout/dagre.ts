import dagre from "@dagrejs/dagre";
import type { Position } from "@ui-editor/poc-model";

export interface LayoutNode {
  id: string;
  width: number;
  height: number;
}

interface LayoutOptions {
  nodesep?: number;
  ranksep?: number;
}

const MARGIN = 20;

/**
 * dagre で左から右へ自動配置する。返すのは各ノードの左上の座標（整数）。
 * 配置は描画の中でも走るので、例外は外へ出さない（dagre が配置できなければ格子に並べる）。
 */
export function autoLayout(
  nodes: readonly LayoutNode[],
  edges: readonly { source: string; target: string }[],
  options: LayoutOptions = {},
): Record<string, Position> {
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({
    rankdir: "LR",
    nodesep: options.nodesep ?? 50,
    ranksep: options.ranksep ?? 120,
    marginx: MARGIN,
    marginy: MARGIN,
  });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of nodes) g.setNode(n.id, { width: n.width, height: n.height });
  // 同じ組（source → target）の線は 1 本にまとめる。配置に平行な線は要らず、
  // 複数あると dagre.layout が例外を投げる形がある（同じ遷移先へのボタンが 2 つ、など）
  const pairs = new Set<string>();
  edges.forEach((e, i) => {
    if (e.source === e.target || !g.hasNode(e.source) || !g.hasNode(e.target)) return;
    const pair = JSON.stringify([e.source, e.target]);
    if (pairs.has(pair)) return;
    pairs.add(pair);
    g.setEdge(e.source, e.target, {}, `e${i}`);
  });
  try {
    dagre.layout(g);
  } catch {
    return gridLayout(nodes, options);
  }
  const out: Record<string, Position> = {};
  for (const n of nodes) {
    const p = g.node(n.id) as { x?: number; y?: number } | undefined;
    const x = Math.round((p?.x ?? NaN) - n.width / 2);
    const y = Math.round((p?.y ?? NaN) - n.height / 2);
    // 座標が出なかったノードが 1 つでもあれば、全体を格子にする（図が壊れた座標で描かれないように）
    if (!Number.isFinite(x) || !Number.isFinite(y)) return gridLayout(nodes, options);
    out[n.id] = { x, y };
  }
  return out;
}

/** 入力の順に格子へ並べる（先頭が左上）。dagre が配置できなかったときの代わり。 */
export function gridLayout(
  nodes: readonly LayoutNode[],
  options: LayoutOptions = {},
): Record<string, Position> {
  const columns = Math.max(1, Math.ceil(Math.sqrt(nodes.length)));
  const cellWidth = Math.max(0, ...nodes.map((n) => n.width)) + (options.ranksep ?? 120);
  const cellHeight = Math.max(0, ...nodes.map((n) => n.height)) + (options.nodesep ?? 50);
  const out: Record<string, Position> = {};
  nodes.forEach((n, i) => {
    out[n.id] = {
      x: MARGIN + (i % columns) * cellWidth,
      y: MARGIN + Math.floor(i / columns) * cellHeight,
    };
  });
  return out;
}
