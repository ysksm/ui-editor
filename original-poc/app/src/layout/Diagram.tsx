import type { Project } from "@ui-editor/poc-model";
import {
  Background,
  Controls,
  ReactFlow,
  useNodesState,
  useStore,
  useStoreApi,
  type AriaLabelConfig,
  type Edge,
  type EdgeTypes,
  type HandleType,
  type Node,
  type NodeTypes,
  type OnConnectEnd,
  type XYPosition,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { editorModalOpen } from "../components/form/draft";
import { useEditorStore } from "../state/store";
import { focusOpened } from "../views/open-focus";
import { swallowEnterRepeat } from "../views/screen/outline-focus";
import { FIT_VIEW } from "./diagram-view";
import type { DiagramViewProps } from "./useDiagramView";

/** つなぎ始めた点（右の点 = source なら、そこから出す。左の点 = target なら、そこへ入れる）。 */
interface From {
  nodeId: string;
  type: HandleType;
}

/** 図の部品の、読み上げの説明とボタンの名前（React Flow の既定は英語）。 */
const LABELS: Partial<AriaLabelConfig> = {
  "node.a11yDescription.default":
    "Space で選ぶ。Enter で選んで編集へ移る。選んだものは矢印キーで動かせる",
  "node.a11yDescription.ariaLiveMessage": ({ x, y }) => `動かしました（${x}, ${y}）`,
  "edge.a11yDescription.default": "Space で選ぶ。Enter で選んで編集へ移る",
  "controls.ariaLabel": "図の大きさ",
  "controls.zoomIn.ariaLabel": "拡大",
  "controls.zoomOut.ariaLabel": "縮小",
  "controls.fitView.ariaLabel": "全体を表示",
};

/** ノード・線の、読み上げの種類と名前（React Flow の既定は、英語の "node"・"Edge from …"）。 */
export const spoken = (kind: string, name: string) => ({
  ariaLabel: name,
  domAttributes: { "aria-roledescription": kind },
});

/** 点の上で起きたことなら、その点（ノードの中にあるので、ノードを押したことにもなる）。 */
const handleAt = (e: MouseEvent) => (e.target as Element).closest(".react-flow__handle");

/** 窓の中のその位置にあるノードの id。 */
function nodeAt(x: number, y: number): string | undefined {
  for (const el of document.elementsFromPoint(x, y)) {
    const node = el.closest<HTMLElement>(".react-flow__node");
    if (node) return node.dataset.id;
  }
  return undefined;
}

/**
 * 測ってある寸法を引き継ぐ。引き継がないと、選び直すたびに、測り直すまでの一瞬ノードが消えて、
 * 続けて押した 2 回目（ダブルクリック）が届かない。
 */
function keepSizes<N extends Node>(next: readonly N[], now: readonly N[]): N[] {
  const sizes = new Map(now.map((n) => [n.id, n.measured]));
  return next.map((n) => {
    const measured = sizes.get(n.id);
    return measured ? { ...n, measured } : n;
  });
}

/**
 * ER 図・フロー図に共通の図（React Flow）。`<ReactFlowProvider>` の中で使う。
 * - 何を選んでいるかは、渡すもの（`data.selected`）だけで決まる。React Flow の中の選択は使わない
 *   （つなぐ点を押しただけ・ほかのノードを動かしただけでも、変わってしまうため）。
 * - ノードを動かす: 途中の位置はここで持ち、終わったとき（マウスなら放したとき、矢印キーなら離したとき）だけ
 *   `onMoved`（履歴は 1 回）。
 * - つなぐ: 右の点から相手へドラッグするか、点と相手を続けて押す。相手は、点でなくても、ノードのどこでもよい。
 * - キーボード: ノード・線の上で、Space なら選ぶ。Enter なら、選んで右のパネルへ移る。
 * - 点は、図の倍率によらず、画面の上で同じ大きさ（styles.css の `--unzoom`）。
 */
export function Diagram<N extends Node, E extends Edge>({
  className,
  label,
  nodes: given,
  edges,
  nodeTypes,
  edgeTypes,
  view,
  nameOf,
  onMoved,
  onPick,
  onOpen,
  onPickEdge,
  onClear,
  onConnect,
  children,
}: {
  className: string;
  label: string;
  nodes: N[];
  edges: E[];
  nodeTypes: NodeTypes;
  edgeTypes: EdgeTypes;
  view: DiagramViewProps;
  /** 案内に出す、ノードの名前。 */
  nameOf: (id: string) => string;
  onMoved: (id: string, position: XYPosition) => void;
  onPick: (id: string) => void;
  /** ノードをダブルクリックした。 */
  onOpen?: (id: string) => void;
  onPickEdge: (edge: E) => void;
  onClear: () => void;
  onConnect: (from: string, to: string) => void;
  /** 図の上に重ねるもの。 */
  children?: ReactNode;
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<N>(given);
  useEffect(() => setNodes((now) => keepSizes(given, now)), [given, setNodes]);

  const editor = useEditorStore();
  const store = useStoreApi();
  const canvas = useRef<HTMLDivElement>(null);
  /** 押して、相手を待っている点（React Flow が持つ）。 */
  const waiting = useStore((s) => s.connectionClickStartHandle);
  const dragging = useStore((s) => s.connection.inProgress);
  /** つなぐドラッグが終わった直後か（放した所に続いて届く click で、選んだものを外さない）。 */
  const justDragged = useRef(false);
  /** 矢印キーで動かしたノードが、まだ書いていないまま残っているか。 */
  const nudged = useRef(false);

  const stopWaiting = () => store.setState({ connectionClickStartHandle: null });
  const connect = (from: string, to: string) => {
    stopWaiting();
    onConnect(from, to);
  };
  const join = ({ nodeId, type }: From, other: string) => {
    if (other === nodeId) return;
    if (type === "source") connect(nodeId, other);
    else connect(other, nodeId);
  };
  // 点から離れて放しても、ノードの上ならつなぐ（点の近くで放したものは、React Flow がつないでいる）
  const onConnectEnd: OnConnectEnd = (e, { isValid, fromHandle }) => {
    justDragged.current = true;
    const at = "changedTouches" in e ? e.changedTouches[0] : e;
    const to = !isValid && fromHandle && at ? nodeAt(at.clientX, at.clientY) : undefined;
    if (fromHandle && to !== undefined) join(fromHandle, to);
  };

  /**
   * 次の click が、続けて押した 2 回目なのに図の外に当たったら、押したノードのダブルクリックとして扱う
   * （狭いビューでは、選ぶと右のパネルが広がり、押した所に重なることがある。パネルの中のものを押させない）。
   */
  const expectSecond = (id: string) =>
    window.addEventListener(
      "click",
      (e) => {
        const box = canvas.current;
        if (e.detail < 2 || !box || box.contains(e.target as Element)) return;
        e.preventDefault();
        e.stopPropagation();
        onOpen?.(id);
      },
      { capture: true, once: true },
    );
  /** 図の中で選ぶ（選んだものは見えているので、表示位置は動かさない）。 */
  const pick = (choose: () => void) => {
    view.keeper.pressed();
    choose();
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const at = e.target as HTMLElement | SVGElement;
    const { id } = at.dataset;
    const isNode = at.matches(".react-flow__node");
    const edge = at.matches(".react-flow__edge") ? edges.find((one) => one.id === id) : undefined;
    if (id === undefined || !(isNode || edge)) return;
    // 動かすのは React Flow（選んでいるノードだけ）
    if (isNode && e.key.startsWith("Arrow")) nudged.current = true;
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    flushSync(() => pick(() => (edge ? onPickEdge(edge) : onPick(id))));
    if (e.key !== "Enter") return;
    focusOpened(editor.getState().view);
    swallowEnterRepeat();
  };
  /** 矢印キーで動かした位置を書く。 */
  const settle = () => {
    if (!nudged.current) return;
    nudged.current = false;
    for (const { id, position } of nodes) {
      const was = given.find((n) => n.id === id)?.position;
      if (was && (was.x !== position.x || was.y !== position.y)) onMoved(id, position);
    }
  };

  // 相手を待っている間は、Esc か、図の外を押すとやめる
  const isWaiting = waiting !== null;
  useEffect(() => {
    if (!isWaiting) return;
    const stop = () => store.setState({ connectionClickStartHandle: null });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || editorModalOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      stop();
    };
    const onPress = (e: PointerEvent) => {
      if (!canvas.current?.contains(e.target as Element)) stop();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPress, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPress, true);
    };
  }, [isWaiting, store]);

  return (
    <div
      className={className}
      aria-label={label}
      ref={canvas}
      onPointerDownCapture={() => {
        justDragged.current = false;
        view.hold();
      }}
      onKeyDown={onKeyDown}
      onKeyUp={(e) => e.key.startsWith("Arrow") && settle()}
      onBlur={settle}
    >
      <ReactFlow<N, E>
        className={isWaiting || dragging ? "connecting" : undefined}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={(changes) => onNodesChange(changes.filter((c) => c.type !== "select"))}
        onNodeDragStop={(_, node) => onMoved(node.id, node.position)}
        onNodeClick={(e, node) => {
          if (justDragged.current) return;
          const handle = handleAt(e);
          if (!waiting) {
            // 点を押したのは、つなぎ始め。ノードは選ばない
            if (handle) return;
            pick(() => onPick(node.id));
            expectSecond(node.id);
            return;
          }
          // 向きの合う点どうしは、React Flow がつないでいる。同じ向きの点（右どうし）なら、相手のノードとしてつなぐ
          if (handle && !handle.classList.contains(waiting.type)) return;
          stopWaiting();
          join(waiting, node.id);
        }}
        onNodeDoubleClick={(e, node) => {
          if (!handleAt(e)) onOpen?.(node.id);
        }}
        onEdgeClick={(_, edge) => {
          stopWaiting();
          pick(() => onPickEdge(edge));
        }}
        onPaneClick={() => {
          if (waiting) stopWaiting();
          else if (!justDragged.current) onClear();
        }}
        onConnect={({ source, target }) => connect(source, target)}
        onConnectEnd={onConnectEnd}
        {...view.flowProps}
        fitView
        fitViewOptions={FIT_VIEW}
        minZoom={0.2}
        ariaLabelConfig={LABELS}
        deleteKeyCode={null}
        elementsSelectable={false}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        // Space は、図を動かすのに使わない（使うと、右のプレビューを Space で送れない。図は、そのままドラッグで動く）
        panActivationKeyCode={null}
        proOptions={{ hideAttribution: true }}
      >
        <HandleScale />
        <Background gap={16} size={1} />
        <Controls showInteractive={false} {...view.controlsProps} />
      </ReactFlow>
      {children}
      {waiting && (
        <div className="connect-hint" role="status">
          <span>
            {waiting.type === "source"
              ? `${nameOf(waiting.nodeId)} からつなぐ先を押してください`
              : `${nameOf(waiting.nodeId)} へつなぐ元を押してください`}
          </span>
          <button onClick={stopWaiting} title="つなぐのをやめる（Esc）">
            やめる
          </button>
        </div>
      )}
    </div>
  );
}

/** 図の倍率の逆数を CSS に渡す（縮めた図でも、点が画面の上で小さくならないように）。 */
function HandleScale() {
  const element = useStore((s) => s.domNode);
  const unzoom = useStore((s) => 1 / s.transform[2]);
  useLayoutEffect(() => {
    element?.style.setProperty("--unzoom", String(unzoom));
  }, [element, unzoom]);
  return null;
}

/** 「整列」: 図を並べ直して全体を見せ、並びが変わったら、元に戻せることを知らせる。 */
export function useArrange(view: DiagramViewProps) {
  const store = useEditorStore();
  return (label: string, recipe: (draft: Project) => void) => {
    const { project, edit, setNotice } = store.getState();
    if (!edit(label, recipe)) return;
    view.fitAll();
    if (store.getState().project !== project)
      setNotice({
        kind: "info",
        text: "図を並べ直しました（元に戻すで戻せます）",
        about: "project",
      });
  };
}
