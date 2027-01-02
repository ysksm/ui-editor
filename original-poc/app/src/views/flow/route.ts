import type { Position } from "@ui-editor/poc-model";

/** フロー図の線の引き方（図の座標。描画によらない計算だけ）。 */

export interface Box extends Position {
  width: number;
  height: number;
}

/** 左へ戻る線を、行きの線（つなぐ点の高さ）より下げる幅。ラベルが上下に並ぶ高さ。 */
const BACK = 22;
/** 上下に並ぶ相手・自分自身へ、右を回して入る線の、点からの離れ。 */
const MOUTH = 14;
/** ラベルの高さと、ずらす刻み（styles.css の .flow-edge-label）。 */
const LABEL = { height: 18, step: 24 };
/** 矢印の先までは線を引かない（太い線が、矢印の先からはみ出さないように）。 */
const TIP = 3;

/** ラベルの幅の見積もり（11px の文字・左右の余白・上限）。 */
export const labelWidth = (text: string): number =>
  Math.min(220, 12 + [...text].reduce((sum, c) => sum + (c > "\u00ff" ? 11 : 6.5), 0));

/** 3 次のベジエ曲線（出る所・2 つの制御点・入る所）。 */
type Cubic = readonly [Position, Position, Position, Position];

interface Route {
  line: readonly Cubic[];
  /** ラベルを置く所（線の真ん中）。 */
  label: Position;
  /** 矢印の向き（右へ入る = 1、左へ入る = -1）。 */
  into: 1 | -1;
}

/**
 * 向き合う辺どうしを結ぶ線。右にある相手へは、右の点から左の点へ。左へ戻る線は、左の辺から右の辺へ、少し下に引く。
 * 上下に並ぶ相手と自分自身へは、右の点から出て、右を回して右の辺へ入れる。
 * 真ん中（ラベルを置く所）を、`shift` だけ下へずらす。
 */
function route(from: Box, to: Box, text: string, shift: number): Route {
  const right = (b: Box) => b.x + b.width;
  const middle = (b: Box) => b.y + b.height / 2;
  const ahead = to.x >= right(from);
  if (ahead || right(to) <= from.x) {
    const down = ahead ? 0 : BACK;
    const a = { x: ahead ? right(from) : from.x, y: middle(from) + down };
    const b = { x: ahead ? to.x : right(to), y: middle(to) + down };
    const label = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + shift };
    const line = shift === 0 ? [level(a, b)] : [level(a, label), level(label, b)];
    return { line, label, into: ahead ? 1 : -1 };
  }
  const a = { x: right(from), y: middle(from) };
  const b = { x: right(to), y: middle(to) + (middle(to) > middle(from) ? -MOUTH : MOUTH) };
  const label = {
    x: Math.max(a.x, b.x) + labelWidth(text) / 2 + LABEL.step / 2,
    y: (a.y + b.y) / 2 + shift,
  };
  const [c, d] = [a, b].map((end) => ({ x: label.x, y: (end.y + label.y) / 2 })) as [
    Position,
    Position,
  ];
  return {
    line: [
      [a, { x: (a.x + label.x) / 2, y: a.y }, c, label],
      [label, d, { x: (b.x + label.x) / 2, y: b.y }, b],
    ],
    label,
    into: -1,
  };
}

/** 水平に出て、水平に入る曲線。 */
function level(a: Position, b: Position): Cubic {
  const x = (a.x + b.x) / 2;
  return [a, { x, y: a.y }, { x, y: b.y }, b];
}

function pointAt([a, b, c, d]: Cubic, t: number): Position {
  const s = 1 - t;
  const mix = (k: "x" | "y") =>
    s ** 3 * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t ** 3 * d[k];
  return { x: mix("x"), y: mix("y") };
}

export interface EdgePath {
  path: string;
  label: Position;
  /** 矢印の先と、向き。 */
  arrow: Position & { into: 1 | -1 };
}

export function edgePath(from: Box, to: Box, text: string, shift: number): EdgePath {
  const { line, label, into } = route(from, to, text, shift);
  const at = ({ x, y }: Position) => `${x},${y}`;
  const end = line.at(-1)![3];
  const curves = line.map(([, b, c, d]) => {
    const to = d === end ? { x: d.x - into * TIP, y: d.y } : d;
    return `C${at(b)} ${at(c)} ${at(to)}`;
  });
  return { path: `M${at(line[0]![0])} ${curves.join(" ")}`, label, arrow: { ...end, into } };
}

/** 試すずらし方（小さい順）。 */
const SHIFTS = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6].map((n) => n * LABEL.step);
/** 線がノードの裏を通るかを見る所（曲線の中の割合）。 */
const STEPS = [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95];

/**
 * 線ごとの、真ん中のずらし方。ラベルがノードにもほかのラベルにも重ならず、線がほかのノードの裏を通らない、
 * いちばん小さいずらし方を選ぶ（無ければ、ラベルだけでも重ならないもの。それも無ければ、ずらさない）。
 * 同じ向きの 2 本目からは後で決める（行きと戻りの 1 本目を、どちらもまっすぐ引けるように）。
 */
export function edgeShifts(
  boxes: ReadonlyMap<string, Box>,
  edges: readonly { source: string; target: string; label: string }[],
): number[] {
  const labels: Box[] = [];
  const same = new Map<string, number>();
  const order = edges
    .map((edge, index) => {
      const pair = JSON.stringify([edge.source, edge.target]);
      const nth = same.get(pair) ?? 0;
      same.set(pair, nth + 1);
      return { edge, index, nth };
    })
    .sort((a, b) => a.nth - b.nth);
  const shifts = edges.map(() => 0);
  for (const { edge, index } of order) {
    const text = edge.label;
    const [from, to] = [boxes.get(edge.source), boxes.get(edge.target)];
    if (!from || !to) continue;
    const width = labelWidth(text);
    const labelBox = (shift: number): Box => {
      const { x, y } = route(from, to, text, shift).label;
      return { x: x - width / 2, y: y - LABEL.height / 2, width, height: LABEL.height };
    };
    const readable = (shift: number) => {
      const box = labelBox(shift);
      return ![...boxes.values(), ...labels].some((other) => overlaps(box, other));
    };
    const passes = (shift: number) => {
      const points = route(from, to, text, shift).line.flatMap((c) =>
        STEPS.map((t) => ({ ...pointAt(c, t), width: 0, height: 0 })),
      );
      return [...boxes.values()].every(
        (box) => box === from || box === to || !points.some((p) => overlaps(p, box)),
      );
    };
    const shift = SHIFTS.find((s) => readable(s) && passes(s)) ?? SHIFTS.find(readable) ?? 0;
    labels.push(labelBox(shift));
    shifts[index] = shift;
  }
  return shifts;
}

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
