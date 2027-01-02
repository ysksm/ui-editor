import {
  addTransition,
  extractTransitions,
  findContainer,
  findTransition,
  setFlowPosition,
  setFlowPositions,
} from "@ui-editor/poc-model";
import { currentFrame } from "@ui-editor/poc-runtime";
import { ReactFlowProvider, type EdgeTypes, type NodeTypes } from "@xyflow/react";
import { useCallback, useMemo } from "react";
import { flushSync } from "react-dom";
import { Diagram, spoken, useArrange } from "../layout/Diagram";
import { DiagramOverview } from "../layout/DiagramOverview";
import { useDiagramView } from "../layout/useDiagramView";
import { useEditor } from "../state/store";
import { useAddContainer } from "./flow/add-container";
import { ContainerList } from "./flow/ContainerList";
import { ContainerNode, type ContainerFlowNode } from "./flow/ContainerNode";
import { ContainerPanel } from "./flow/ContainerPanel";
import { flowAutoPositions, flowGraph } from "./flow/graph";
import { TransitionEdge, type TransitionFlowEdge } from "./flow/TransitionEdge";
import { TransitionPanel } from "./flow/TransitionPanel";
import { focusOutline } from "./screen/outline-focus";

const nodeTypes: NodeTypes = { container: ContainerNode };
const edgeTypes: EdgeTypes = { transition: TransitionEdge };

/** フロービュー（FR-FLOW）: 画面・ダイアログの一覧、フロー図、選んだもののパネル。 */
export function FlowView() {
  return (
    <ReactFlowProvider>
      <FlowEditor />
    </ReactFlowProvider>
  );
}

function FlowEditor() {
  const project = useEditor((s) => s.project);
  const issues = useEditor((s) => s.issues);
  const selection = useEditor((s) => s.selection);
  const edit = useEditor((s) => s.edit);
  const select = useEditor((s) => s.select);
  const setOverlay = useEditor((s) => s.setOverlay);
  const openInScreenView = useEditor((s) => s.openInScreenView);
  const selectedContainer = selection?.kind === "container" ? selection.id : undefined;
  const selectedTransition = selection?.kind === "transition" ? selection.key : undefined;
  const ref = selectedContainer ? findContainer(project, selectedContainer) : undefined;
  const transition = selectedTransition ? findTransition(project, selectedTransition) : undefined;

  const graph = useMemo(() => flowGraph(project, issues), [project, issues]);
  // プレビュー中なら、今いる画面とたどった遷移を強調する（FR-RUN-05）
  const runtime = useEditor((s) => (s.previewOpen ? s.runtime : null));
  const highlight = useMemo(() => {
    if (!runtime) return undefined;
    return {
      current: currentFrame(runtime)?.container,
      visited: new Set([
        ...runtime.trail.flatMap((t) => [t.from, t.to]),
        ...runtime.history.map((f) => f.container),
      ]),
      keys: new Set(runtime.trail.map((t) => t.key)),
      last: runtime.trail.at(-1)?.key,
    };
  }, [runtime]);
  // 選んだ画面・ダイアログ（遷移なら、出ていく側）のノード
  const from = transition?.from;
  const shown = useMemo(
    () =>
      selection?.kind === "container"
        ? selection
        : selection?.kind === "transition" && from !== undefined
          ? { id: from }
          : undefined,
    [selection, from],
  );
  // 図の幅が変わったら全体を合わせ直し、現在地・図の外で選んだものが視界の外なら入れる
  const view = useDiagramView(shown, highlight?.current);
  const arrange = useArrange(view);
  const nodes = useMemo<ContainerFlowNode[]>(
    () =>
      graph.nodes.map((n) => {
        const selected = n.id === selectedContainer;
        return {
          id: n.id,
          type: "container",
          position: n.position,
          data: {
            ...n.data,
            selected,
            current: n.id === highlight?.current,
            visited: highlight?.visited.has(n.id) ?? false,
          },
          selected,
          ...spoken(n.data.kind === "dialog" ? "ダイアログ" : "画面", n.data.name),
        };
      }),
    [graph, selectedContainer, highlight],
  );
  const nameOf = useCallback(
    (id: string) => findContainer(project, id)?.container.name ?? id,
    [project],
  );
  const edges = useMemo<TransitionFlowEdge[]>(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        type: "transition",
        source: e.source,
        target: e.target,
        data: highlight
          ? {
              ...e.data,
              visited: highlight.keys.has(e.id),
              last: e.id === highlight.last,
              next: e.source === highlight.current && !e.data.transition.onClose,
            }
          : e.data,
        selected: e.id === selectedTransition,
        ...spoken("遷移", `${nameOf(e.source)} → ${nameOf(e.target)}（${e.data.label}）`),
      })),
    [graph, nameOf, selectedTransition, highlight],
  );

  const add = useAddContainer();

  return (
    <div className="flow-view">
      <div className="view-toolbar">
        <button className="primary" onClick={() => add("screen")}>
          ＋ 画面
        </button>
        <button className="primary" onClick={() => add("dialog")}>
          ＋ ダイアログ
        </button>
        <button
          onClick={() =>
            arrange("フロー図を整列", (d) => setFlowPositions(d, flowAutoPositions(project)))
          }
          disabled={project.screens.length + project.dialogs.length === 0}
        >
          整列
        </button>
        <button onClick={() => setOverlay("generate")} disabled={project.entities.length === 0}>
          ER から画面を生成…
        </button>
        <span className="legend">
          <span>→ 画面遷移</span>
          <span>⇢ ダイアログの呼び出し（破線）</span>
        </span>
      </div>
      <div className="flow-body">
        <ContainerList project={project} selected={selectedContainer} />
        <Diagram<ContainerFlowNode, TransitionFlowEdge>
          className="flow-canvas"
          label="フロー図"
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          view={view}
          nameOf={nameOf}
          onMoved={(id, position) =>
            edit("画面・ダイアログを移動", (d) => setFlowPosition(d, id, position))
          }
          onPick={(id) => select({ kind: "container", id })}
          onOpen={(id) => {
            flushSync(() => openInScreenView(id));
            focusOutline();
          }}
          onPickEdge={(edge) => select({ kind: "transition", key: edge.id })}
          onClear={() => select(null)}
          onConnect={(from, to) => {
            let key = "";
            if (edit("遷移を追加", (d) => void (key = addTransition(d, from, to))))
              select({ kind: "transition", key });
          }}
        >
          {project.screens.length + project.dialogs.length === 0 && (
            <p className="canvas-empty muted">「＋ 画面」「＋ ダイアログ」で作ってください</p>
          )}
        </Diagram>
        {ref ? (
          <ContainerPanel key={ref.container.id} project={project} info={ref} />
        ) : transition ? (
          // key は、遷移の番号（key の末尾）を除いたもの: アクションを並べ替えても、パネルを作り直さない
          <TransitionPanel
            key={transition.key.slice(0, transition.key.lastIndexOf(":"))}
            project={project}
            transition={transition}
          />
        ) : (
          <FlowOverview />
        )}
      </div>
    </div>
  );
}

/** 何も選んでいないときの、右のパネル。 */
function FlowOverview() {
  const project = useEditor((s) => s.project);
  const issues = useEditor((s) => s.issues);
  const transitions = extractTransitions(project);
  const placeholders = transitions.filter((t) => t.placeholder).length;
  const entry = project.entry ?? project.screens[0]?.id;
  return (
    <DiagramOverview
      title="フロー図"
      counts={[
        ["画面", project.screens.length],
        ["ダイアログ", project.dialogs.length],
        ["遷移", `${transitions.length}${placeholders > 0 ? `（仮の部品 ${placeholders}）` : ""}`],
        ["最初の画面", project.screens.find((s) => s.id === entry)?.name ?? "ありません"],
      ]}
      issues={issues.filter((i) => ["screens", "dialogs", "entry"].includes(String(i.path[0])))}
    >
      <li>画面・ダイアログか線を押す: ここで編集する</li>
      <li>画面・ダイアログをダブルクリックする: 中身を画面ビューで開く</li>
      <li>
        右の点から相手へドラッグする（点と相手を続けて押してもよい）: 遷移と、仮のボタンを作る
      </li>
    </DiagramOverview>
  );
}
