import {
  addTransition,
  findContainer,
  findTransition,
  setFlowPosition,
  setFlowPositions,
} from "@ui-editor/poc-model";
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { currentFrame } from "@ui-editor/poc-runtime";
import { useEffect, useMemo } from "react";
import { FIT_VIEW } from "../layout/diagram-view";
import { useDiagramView } from "../layout/useDiagramView";
import { useEditor } from "../state/store";
import { useAddContainer } from "./flow/add-container";
import { ContainerList } from "./flow/ContainerList";
import { ContainerNode, type ContainerFlowNode } from "./flow/ContainerNode";
import { ContainerPanel } from "./flow/ContainerPanel";
import { flowAutoPositions, flowGraph } from "./flow/graph";
import { TransitionEdge, type TransitionFlowEdge } from "./flow/TransitionEdge";
import { TransitionPanel } from "./flow/TransitionPanel";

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
  const derivedNodes = useMemo<ContainerFlowNode[]>(
    () =>
      graph.nodes.map((n) => ({
        id: n.id,
        type: "container",
        position: n.position,
        data: highlight
          ? { ...n.data, current: n.id === highlight.current, visited: highlight.visited.has(n.id) }
          : n.data,
        selected: n.id === selectedContainer,
      })),
    [graph, selectedContainer, highlight],
  );
  // ドラッグ中の位置はローカルに持ち、ドラッグ終了でプロジェクトに書く（履歴は 1 回だけ）
  const [nodes, setNodes, onNodesChange] = useNodesState<ContainerFlowNode>(derivedNodes);
  useEffect(() => setNodes(derivedNodes), [derivedNodes, setNodes]);
  const edges = useMemo<TransitionFlowEdge[]>(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        type: "transition",
        source: e.source,
        target: e.target,
        data: highlight
          ? { ...e.data, visited: highlight.keys.has(e.id), last: e.id === highlight.last }
          : e.data,
        selected: e.id === selectedTransition,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
      })),
    [graph, selectedTransition, highlight],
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
          onClick={() => {
            if (edit("フロー図を整列", (d) => setFlowPositions(d, flowAutoPositions(project))))
              view.fitAll();
          }}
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
          <span className="muted">
            ノードの右の点から別のノードへドラッグすると遷移（仮のボタン）を作れる
          </span>
        </span>
      </div>
      <div className="flow-body">
        <ContainerList project={project} selected={selectedContainer} />
        <div className="flow-canvas" aria-label="フロー図">
          <ReactFlow<ContainerFlowNode, TransitionFlowEdge>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onNodeDragStop={(_, node) =>
              edit("画面・ダイアログを移動", (d) => setFlowPosition(d, node.id, node.position))
            }
            onNodeClick={(_, node) => {
              view.keeper.pressed();
              select({ kind: "container", id: node.id });
            }}
            onEdgeClick={(_, edge) => {
              view.keeper.pressed();
              select({ kind: "transition", key: edge.id });
            }}
            onPaneClick={() => select(null)}
            onConnect={(c) => {
              if (!c.source || !c.target) return;
              let key = "";
              if (edit("遷移を追加", (d) => void (key = addTransition(d, c.source, c.target))))
                select({ kind: "transition", key });
            }}
            {...view.flowProps}
            fitView
            fitViewOptions={FIT_VIEW}
            minZoom={0.2}
            deleteKeyCode={null}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={16} size={1} />
            <Controls showInteractive={false} {...view.controlsProps} />
          </ReactFlow>
          {project.screens.length + project.dialogs.length === 0 && (
            <p className="canvas-empty muted">「＋ 画面」「＋ ダイアログ」で作ってください</p>
          )}
        </div>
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
          <aside className="inspector muted" aria-label="選んだものの編集">
            画面・ダイアログや遷移の線を選ぶと、ここで編集できます。
          </aside>
        )}
      </div>
    </div>
  );
}
