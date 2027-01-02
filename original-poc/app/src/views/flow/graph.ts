import {
  containers,
  extractTransitions,
  type ContainerKind,
  type Issue,
  type Position,
  type Project,
  type Transition,
} from "@ui-editor/poc-model";
import { autoLayout } from "../../layout/dagre";
import { edgeShifts, labelWidth } from "./route";

export const CONTAINER_WIDTH = 190;
export const CONTAINER_HEIGHT = 70;

export interface FlowNodeData extends Record<string, unknown> {
  id: string;
  name: string;
  kind: ContainerKind;
  entry: boolean;
  /** 出ていく遷移のうち仮の部品のままのもの。 */
  placeholders: number;
  outgoing: number;
  /** 検証の問題の件数（エラー・警告）。 */
  errors: number;
  warnings: number;
  /** 選んでいるか。 */
  selected?: boolean;
  /** プレビューで今いる画面・ダイアログ。 */
  current?: boolean;
  /** プレビューでたどった画面・ダイアログ。 */
  visited?: boolean;
}

export interface FlowEdgeData extends Record<string, unknown> {
  transition: Transition;
  label: string;
  /** 線の真ん中（ラベル）を、上下にずらす量（ラベルが重ならないように。route.ts）。 */
  shift: number;
  /** プレビューでたどった遷移（last は最後にたどったもの）。 */
  visited?: boolean;
  last?: boolean;
  /** プレビューで今いる画面・ダイアログから出ている遷移。 */
  next?: boolean;
}

export interface FlowGraph {
  nodes: { id: string; position: Position; data: FlowNodeData }[];
  edges: { id: string; source: string; target: string; data: FlowEdgeData }[];
}

/** 線に出すトリガーの説明。 */
export function triggerLabel(t: Transition): string {
  const what =
    t.event === "mount"
      ? "画面を開いたとき"
      : t.event === "rowClick"
        ? `行クリック（${t.node}）`
        : t.event === "rowSelect"
          ? `行の選択（${t.node}）`
          : (t.label ?? `${t.event}（${t.node}）`);
  return t.onClose ? `${what} → ${t.onClose.dialog} を閉じたら（${t.onClose.result}）` : what;
}

export function flowGraph(project: Project, issues: readonly Issue[]): FlowGraph {
  const refs = containers(project);
  const transitions = extractTransitions(project);
  const entry = project.entry ?? project.screens[0]?.id;
  const issueCounts = new Map<string, { errors: number; warnings: number }>();
  for (const i of issues) {
    const [head, index] = i.path;
    if ((head === "screens" || head === "dialogs") && typeof index === "number") {
      const c = (head === "screens" ? project.screens : project.dialogs)[index];
      if (!c) continue;
      const n = issueCounts.get(c.id) ?? { errors: 0, warnings: 0 };
      if (i.severity === "error") n.errors++;
      else n.warnings++;
      issueCounts.set(c.id, n);
    }
  }
  const saved = project.layout?.flow ?? {};
  const missing = refs.some((r) => !saved[r.container.id]);
  const auto = missing ? flowAutoPositions(project) : {};
  const nodes = refs.map((r) => {
    const out = transitions.filter((t) => t.from === r.container.id);
    return {
      id: r.container.id,
      position: saved[r.container.id] ?? auto[r.container.id] ?? { x: 0, y: 0 },
      data: {
        id: r.container.id,
        name: r.container.name,
        kind: r.kind,
        entry: r.container.id === entry,
        placeholders: out.filter((t) => t.placeholder).length,
        outgoing: out.length,
        errors: issueCounts.get(r.container.id)?.errors ?? 0,
        warnings: issueCounts.get(r.container.id)?.warnings ?? 0,
      },
    };
  });
  const boxes = new Map(
    nodes.map((n) => [n.id, { ...n.position, width: CONTAINER_WIDTH, height: CONTAINER_HEIGHT }]),
  );
  const lines = transitions
    .filter((t) => boxes.has(t.from) && boxes.has(t.to))
    .map((t) => ({ transition: t, source: t.from, target: t.to, label: triggerLabel(t) }));
  const shifts = edgeShifts(boxes, lines);
  return {
    nodes,
    edges: lines.map(({ transition, source, target, label }, i) => ({
      id: transition.key,
      source,
      target,
      data: { transition, label, shift: shifts[i]! },
    })),
  };
}

/** すべての画面・ダイアログを自動配置した位置（「整列」用）。最初の画面が左に来る。 */
export function flowAutoPositions(project: Project): Record<string, Position> {
  const refs = containers(project);
  const transitions = extractTransitions(project);
  return autoLayout(
    refs.map((r) => ({ id: r.container.id, width: CONTAINER_WIDTH, height: CONTAINER_HEIGHT })),
    transitions.map((t) => ({ source: t.from, target: t.to })),
    {
      nodesep: 40,
      // 隣どうしの間に、いちばん長いラベルが（つなぐ点を避けて）入るように
      ranksep: Math.max(110, ...transitions.map((t) => labelWidth(triggerLabel(t)) + 16)),
    },
  );
}

/** 新しい画面・ダイアログを置く位置（既存のノードの下）。 */
export function nextContainerPosition(project: Project): Position {
  const positions = flowGraph(project, []).nodes.map((n) => n.position);
  if (positions.length === 0) return { x: 40, y: 40 };
  return {
    x: Math.min(...positions.map((p) => p.x)),
    y: Math.max(...positions.map((p) => p.y)) + CONTAINER_HEIGHT + 40,
  };
}
