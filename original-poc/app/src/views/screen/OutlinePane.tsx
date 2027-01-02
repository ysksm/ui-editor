import {
  eventLabel,
  findNode,
  parentOf,
  type Container,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { flushSync } from "react-dom";
import { nodeShortcut, type NodeShortcut } from "../../commands/shortcuts";
import { briefAction, describeAction } from "../../components/actions/describe";
import { isComposingKey } from "../../components/form/useCommitField";
import { NodeHoverContext, useHoveredNode } from "../../preview/node-hover";
import { useEditor } from "../../state/store";
import { AddNode } from "./AddNode";
import { nodeTrail } from "./Crumbs";
import { copyBlocked, moveChoices, type MoveKind } from "./move-node";
import { useNodeActions } from "./node-actions";
import { treeReasons, type NodeChecks } from "./node-check";
import { nodePlace, nodeSummary, rowKeeper, shownNodes } from "./outline";
import {
  focusPanelField,
  focusSelectedRow,
  outlineRows,
  swallowEnterRepeat,
} from "./outline-focus";
import { useRowDrag, type RowDrag } from "./useRowDrag";

/** 木の行が扱うキー（行そのものにフォーカスがあり、修飾キーを押していないとき）。 */
const ROW_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  " ",
  "Enter",
]);

const NONE_CLOSED: readonly string[] = [];

/**
 * 木の行が、フォーカスを持ったまま消えたとき（部品を足したのを元に戻した・別の Box へ移したのを元に戻した）に、
 * フォーカスを body に落とさない。返す ref を行に付ける。消えた描画の後に、選んでいる行（無ければ
 * 「＋ 部品を追加…」）へ移す。body に落ちたままだと、木に入り直すまで行のキーが効かない。
 * 形は、パネルの欄の引き取り（NodePanel.tsx の useFocusHandoff）と同じ。
 */
function useRowFocusHandoff() {
  /** フォーカスを持ったまま外された行。 */
  const lost = useRef<HTMLElement | null>(null);
  // 付け外しのたびに呼ばれるので、いつも同じ関数にする（描画のたびに変わると、そのたびに外したことになる）
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    // 開発時（StrictMode）は、出ている要素の ref を外して付け直す。付け直されたら、消えていない
    if (lost.current === el) lost.current = null;
    // 後始末は、要素を DOM から外す前に呼ばれる（フォーカスがまだ行にある）
    return () => {
      if (document.activeElement === el) lost.current = el;
    };
  }, []);
  useLayoutEffect(() => {
    const el = lost.current;
    lost.current = null;
    // 本当に消えて、フォーカスが行き場を失ったときだけ（ほかの所にいるフォーカスは奪わない）
    if (el && !el.isConnected && document.activeElement === document.body) focusSelectedRow();
  });
  return ref;
}

/**
 * 画面ビューの左の列の下側: 中身（ノードの木）と「＋ 部品を追加…」。
 *
 * 木の作法は WAI-ARIA の tree に合わせる: Tab で止まる行は 1 つ（選んでいる部品）で、↑ ↓・Home・End で見えている行を選び、
 * → で Box を開くか中へ、← で畳むか親へ、Enter でパネルの欄へ移る。Box の前の印（▾）を押しても、畳む・開く。
 * 組み替えも行の上でできる: 修飾キーつきの矢印などと、右クリック（Shift+F10）のメニュー（NodeMenu.tsx）、ドラッグ（useRowDrag.tsx）。
 * 誤り（検証のエラー・式の誤り）のある部品の行には、印（⚠）を付ける（畳んだ Box には、中の部品の分も）。
 */
export function OutlinePane({
  project,
  container: c,
  selectedNode,
  checks,
  id,
  onMenu,
}: {
  project: Project;
  container: Container;
  selectedNode: string | undefined;
  checks: NodeChecks;
  /** 左の仕切りが指す id。 */
  id: string;
  /** 部品のメニューを開く（開く部品は、先に選んである）。 */
  onMenu: (node: string, box: DOMRect) => void;
}) {
  const select = useEditor((s) => s.select);
  const setNodesOpen = useEditor((s) => s.setNodesOpen);
  const setNotice = useEditor((s) => s.setNotice);
  const actions = useNodeActions(c.id);
  const hover = useContext(NodeHoverContext);
  const rowRef = useRowFocusHandoff();

  // 畳んでいる Box。選んだ部品が中に隠れていたら（中央・「探して開く」・元に戻すで選んだ）、その Box は開いておく。
  // 隠れた行が 1 度も出ないように、開いたことにして描いてから、ストアの側も開く
  const folded = useEditor((s) => s.closedNodes[c.id] ?? NONE_CLOSED);
  const { closed, hiding } = useMemo(() => {
    const above = selectedNode ? nodeTrail(c.root, selectedNode).slice(0, -1) : [];
    const hiding = above.map((n) => n.id).filter((id) => folded.includes(id));
    return { closed: new Set(folded.filter((id) => !hiding.includes(id))), hiding };
  }, [c.root, selectedNode, folded]);
  useEffect(() => {
    if (hiding.length > 0) setNodesOpen(c.id, hiding, true);
  }, [c.id, hiding, setNodesOpen]);

  // 選んだ部品の行を、木の列だけを送って見える位置にする。選び直したとき・足したときと、
  // 並べ替え・移動で木の中の場所が変わったとき（文言などの編集では動かさない）。jsdom には無いので ?.
  const outlineRef = useRef<HTMLElement>(null);
  const place = selectedNode ? nodePlace(c.root, selectedNode) : undefined;
  useEffect(() => {
    outlineRef.current
      ?.querySelector(".outline-row.selected")
      ?.scrollIntoView?.({ block: "nearest" });
  }, [selectedNode, place]);
  // 木の表示域の大きさが変わって（下のパネルの開閉、窓の大きさ）、見えていた選択行が
  // 外へ出たら、見える位置へ戻す。自分でスクロールして外した行は戻さない（outline.ts の rowKeeper）
  const hasRoot = c.root !== undefined;
  useEffect(() => {
    const list = [...(outlineRef.current?.children ?? [])].find((el) => el.tagName === "UL");
    if (!list || typeof ResizeObserver === "undefined") return;
    const row = () => list.querySelector(".outline-row.selected");
    const keeper = rowKeeper({
      visible: () => {
        const el = row();
        if (!el) return "none";
        const r = el.getBoundingClientRect();
        const view = list.getBoundingClientRect();
        if (r.bottom <= view.top || r.top >= view.bottom) return "none";
        return r.top >= view.top - 0.5 && r.bottom <= view.bottom + 0.5 ? "all" : "part";
      },
      size: () => `${list.clientWidth}x${list.clientHeight}`,
      reveal: () => row()?.scrollIntoView?.({ block: "nearest" }),
    });
    const observer = new ResizeObserver(keeper.resized);
    observer.observe(list);
    list.addEventListener("scroll", keeper.scrolled, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", keeper.scrolled);
    };
  }, [selectedNode, place, hasRoot]);

  const list = useRef<HTMLUListElement>(null);
  const { drag, grab, ghost } = useRowDrag({ root: c.root, closed, list, onDrop: actions.drop });
  // 引いている間は、どの行の上にいても、引いている部品を中央で光らせておく。
  // 終わったときと、木が消えるとき（画面・ビューを替えた）に、光らせたままにしない
  const dragged = drag?.node.id;
  useEffect(() => {
    if (dragged) hover?.setState({ at: { container: c.id, node: dragged, from: "tree" } });
    return () => hover?.setState({ at: null });
  }, [hover, c.id, dragged]);

  // Tab で木に入ったときに止まる行は 1 つ: 選んでいる部品。選んでいなければ、いちばん上の部品
  const tabStop = (selectedNode !== undefined && findNode(c.root, selectedNode)) || c.root;
  const choose = (node: string) => select({ kind: "node", container: c.id, node });
  const setOpen = (node: Node, open: boolean) => {
    // 選んでいる部品が中に隠れるなら、畳む Box のほうを選ぶ
    if (!open && selectedNode !== undefined && findNode(node, selectedNode)) choose(node.id);
    setNodesOpen(c.id, [node.id], open);
  };
  const openMenu = (node: string, box: DOMRect) => {
    flushSync(() => choose(node));
    onMenu(node, box);
  };
  /** 修飾キーつきの組み替え・削除・メニュー（行そのものにフォーカスがあるとき）。扱ったら true。 */
  const onNodeKey = (e: KeyboardEvent<HTMLElement>, node: string): boolean => {
    const shortcut = nodeShortcut(e.nativeEvent);
    if (!shortcut) return false;
    e.preventDefault();
    if (shortcut === "nodeUp" || shortcut === "nodeDown") {
      actions.step(node, shortcut === "nodeUp" ? -1 : 1);
      return true;
    }
    // ほかは、押したままの繰り返しでは動かさない（続けて消す・何段も外へ出す、を防ぐ）
    if (e.repeat) return true;
    if (shortcut === "nodeMenu") openMenu(node, e.currentTarget.getBoundingClientRect());
    else if (shortcut === "nodeRemove") actions.remove(node, true);
    else {
      const kind = MOVES[shortcut];
      const blocked = kind
        ? moveChoices(c.root, node).find((m) => m.kind === kind)?.blocked
        : copyBlocked(c.root, node);
      // できないときは、理由を言う（メニューなら見えている）
      if (blocked) setNotice({ kind: "info", text: `${node}: ${blocked}`, about: "project" });
      else if (kind) actions.move(node, kind);
      else actions.duplicate(node);
    }
    return true;
  };
  /** 木の行のキー操作（行そのものにフォーカスがあるとき）。 */
  const onRowKey = (e: KeyboardEvent<HTMLElement>, node: Node) => {
    if (e.target !== e.currentTarget || isComposingKey(e) || onNodeKey(e, node.id)) return;
    // ほかの修飾キーつき（ブラウザ・エディタのショートカット）と、行が扱わないキーは、何もしない
    if (e.ctrlKey || e.metaKey || e.altKey || !ROW_KEYS.has(e.key)) return;
    // 行が扱うキーは、既定の動き（↑ ↓・Space は木のスクロール）を止める。端の行でも
    e.preventDefault();
    // 行は、木に見えている順の番号で指す（id が重複した木でも、見えている順に 1 行ずつ進む）
    const rows = outlineRows(e.currentTarget);
    const shown = shownNodes(c.root, closed);
    const at = rows.indexOf(e.currentTarget);
    const go = (to: number) => {
      const next = shown[to];
      if (!next || to === at) return;
      // 選んだ描画を済ませてから、その行へ移す（見える位置へ送るのは、上の effect）。
      // 選択が変わっても行は作り直されないので、その行そのものへ移せる
      flushSync(() => choose(next.id));
      const row = rows[to];
      if (row?.isConnected) row.focus({ preventScroll: true });
      else focusSelectedRow();
    };
    const inside = (node.children?.length ?? 0) > 0;
    switch (e.key) {
      case "ArrowUp":
        return go(at - 1);
      case "ArrowDown":
        return go(at + 1);
      case "Home":
        return go(0);
      case "End":
        return go(shown.length - 1);
      case "ArrowRight":
        if (!inside) return;
        return closed.has(node.id) ? setOpen(node, true) : go(at + 1);
      case "ArrowLeft":
        if (inside && !closed.has(node.id)) return setOpen(node, false);
        return go(shown.findIndex((n) => n.children?.includes(node)));
      // 押したままの繰り返しは扱わない: × や確認の「削除する」を Enter で押したままにすると、
      // 消した後にフォーカスが移った行へ繰り返しが届き、パネルの欄へ進んで、その欄を確定してしまう
      case " ":
        if (!e.repeat) choose(node.id);
        return;
      case "Enter":
        if (e.repeat) return;
        // パネルは部品ごとに作り直すので、選んだ描画を済ませてから欄へ移す
        flushSync(() => choose(node.id));
        focusPanelField();
        // 押したままの繰り返しは、移った先の欄に届く。離すまで止める（欄の Enter は、確定してフォーカスを外す）
        swallowEnterRepeat();
        return;
    }
  };
  /** ポインタの下の行の部品（行と、そのイベントの説明）。 */
  const nodeUnder = (e: MouseEvent) =>
    (e.target as Element)
      .closest(".outline-row, .outline-event")
      ?.closest<HTMLElement>("[data-row]")?.dataset.row;

  return (
    <section className="node-outline" id={id} aria-label="中身" ref={outlineRef}>
      <h4>
        中身
        <AddNode container={c.id} root={c.root} selected={selectedNode} />
      </h4>
      {c.root ? (
        <ul
          role="tree"
          aria-label="中身"
          ref={list}
          onPointerDown={(e) => {
            const id = nodeUnder(e);
            const node = id === undefined ? undefined : findNode(c.root, id);
            // いちばん上の部品は、動かす先が無い。開閉の印は、押すだけ
            if (!node || !parentOf(c.root, node.id)) return;
            if (!(e.target as Element).closest(".outline-twisty")) grab(e, node);
          }}
          onMouseOver={(e) => {
            if (dragged) return;
            const node = nodeUnder(e);
            hover?.setState({ at: node ? { container: c.id, node, from: "tree" } : null });
          }}
          onMouseLeave={() => !dragged && hover?.setState({ at: null })}
          onContextMenu={(e) => {
            const node = nodeUnder(e);
            // 行の外では、ブラウザのメニューのまま
            if (!node) return;
            e.preventDefault();
            openMenu(node, new DOMRect(e.clientX, e.clientY));
          }}
        >
          <Outline
            node={c.root}
            level={1}
            at={0}
            of={1}
            tree={{
              project,
              container: c.id,
              entity: c.entity,
              selected: selectedNode,
              tabStop,
              closed,
              checks,
              drag,
              choose,
              setOpen,
              onRowKey,
              rowRef,
            }}
          />
        </ul>
      ) : (
        <p className="muted small">
          中身がありません。上の「＋ 部品を追加…」で部品を足すか、
          {project.entities.length === 0
            ? "フロー図で遷移を引いてください。テンプレートは、ER ビューでエンティティを作ると使えます。"
            : "右の設定で役割とエンティティを選んでテンプレートを適用するか、フロー図で遷移を引いてください。"}
        </p>
      )}
      {ghost}
    </section>
  );
}

/** 部品を別の Box へ移す・包むキーの、移し方。 */
const MOVES: Partial<Record<NodeShortcut, MoveKind>> = {
  nodeOut: "out",
  nodeInto: "prev",
  nodeWrap: "wrap",
};

/** 木の全部の行で同じもの。 */
interface Tree {
  project: Project;
  container: string;
  /** 画面・ダイアログのエンティティ（下書きを変えるアクションの、項目の名前を引く）。 */
  entity: string | undefined;
  selected: string | undefined;
  /** Tab で止まる行の部品（木に 1 つ。ほかの行へは、行の上のキーで移る）。 */
  tabStop: Node | undefined;
  /** 畳んでいる Box。 */
  closed: ReadonlySet<string>;
  /** 部品ごとの誤り（検証のエラーか式の誤りがある部品の行に、印を付ける）。 */
  checks: NodeChecks;
  /** 引いている行と、入る場所。 */
  drag: RowDrag | null;
  choose: (id: string) => void;
  setOpen: (node: Node, open: boolean) => void;
  onRowKey: (e: KeyboardEvent<HTMLElement>, node: Node) => void;
  /** 行に付ける ref（フォーカスを持ったまま消えた行の、フォーカスの引き取り）。 */
  rowRef: (el: HTMLElement | null) => (() => void) | undefined;
}

/**
 * 部品 1 つの行と、その中（Box の子）。
 *
 * 読み上げには、行（treeitem）だけを並べて、段と位置を `aria-level`・`aria-posinset` で伝える（入れ子の ul・li は見た目のため）。
 * イベントの説明は、行の説明（`aria-describedby`）として読まれる。
 */
function Outline({
  node,
  level,
  at,
  of,
  line,
  tree,
}: {
  node: Node;
  level: number;
  /** 兄弟の中での番号（0 から）と、兄弟の数。 */
  at: number;
  of: number;
  /** 引いている行が入る位置の線を、この部品の前・後ろに引く。 */
  line?: "before" | "after" | undefined;
  tree: Tree;
}) {
  const eventsId = useId();
  const children = node.children ?? [];
  const open = children.length > 0 ? !tree.closed.has(node.id) : undefined;
  const about = nodeSummary(node);
  const reasons = [
    ...treeReasons(node, tree.checks.get(node.id)),
    ...(open === false ? hiddenReasons(children, tree.checks) : []),
  ];
  // 中央でポインタが載っている部品の行（畳んだ Box の中なら、その Box の行）を光らせる。
  // 中央には、木と別の画面が出ていることもある（ダイアログの下の画面）
  const lit = useHoveredNode(
    (h) =>
      h?.from === "canvas" &&
      h.container === tree.container &&
      (h.node === node.id || (open === false && findNode(node, h.node) !== undefined)),
  );
  const events = Object.entries(node.events ?? {});
  const selected = tree.selected === node.id;
  const classes = [
    "outline-row",
    node.placeholder && "placeholder",
    selected && "selected",
    lit && "lit",
    tree.drag?.node.id === node.id && "dragged",
    tree.drag?.place?.parent === node.id && "drop-into",
  ];
  const drop = tree.drag?.place?.parent === node.id ? tree.drag.place.index : undefined;
  return (
    <li role="none" data-row={node.id} className={line && `drop-${line}`}>
      {/* 行は 1 行に収める（id は残し、要約を先に省略する）。省略した全文は title で読める。
          要約の内側の span は、幅が 1 文字ぶんも無いときに切れ端を出さないために CSS が隠す。
          開閉の印（▾ ▸）と誤りの印（⚠）は CSS で描く（行の文字は変えない。QA・テストは行を文字で引く）。理由は title */}
      <div
        ref={tree.rowRef}
        className={classes.filter(Boolean).join(" ")}
        role="treeitem"
        aria-level={level}
        aria-posinset={at + 1}
        aria-setsize={of}
        aria-expanded={open}
        aria-selected={selected}
        aria-describedby={events.map((_, i) => `${eventsId}-${i}`).join(" ") || undefined}
        tabIndex={tree.tabStop === node ? 0 : -1}
        onClick={() => tree.choose(node.id)}
        onKeyDown={(e) => tree.onRowKey(e, node)}
      >
        {open !== undefined && (
          <span
            className="outline-twisty"
            aria-hidden="true"
            title={open ? "畳む（←）" : "開く（→）"}
            onClick={(e) => {
              // 畳む・開くだけで、その部品は選ばない
              e.stopPropagation();
              tree.setOpen(node, !open);
            }}
          />
        )}
        <code className="outline-type">{node.type}</code>
        <span className="outline-id" title={node.id}>
          {node.id}
        </span>
        <span className="outline-summary" title={about || undefined}>
          <span>{about}</span>
        </span>
        {reasons.length > 0 && (
          <span
            className="outline-issue"
            role="img"
            aria-label="誤りあり"
            title={reasons.join("\n")}
          />
        )}
        {node.placeholder && <span className="placeholder-count">仮</span>}
      </div>
      {events.map(([event, actions], i) => {
        const label = eventLabel(event);
        const full = actions.map(
          (a, i) => `${i + 1}. ${describeAction(tree.project, a, tree.entity)}`,
        );
        return (
          // イベントの説明も 1 行。押すとその部品を選ぶ（マウス用の近道。Tab でも ↑ ↓ でも止まらない。キーボードは行から選ぶ）
          <div
            key={event}
            id={`${eventsId}-${i}`}
            className="outline-event muted small"
            aria-hidden="true"
            title={[label, ...full].join("\n")}
            onClick={() => tree.choose(node.id)}
          >
            {label} {actions.map((a) => briefAction(tree.project, a)).join("、")}
          </div>
        );
      })}
      {open && (
        <ul role="none">
          {children.map((c, i) => (
            <Outline
              // id が重複していても（検証エラーの状態）、key は重ねない
              key={`${c.id}/${children.slice(0, i).filter((n) => n.id === c.id).length}`}
              node={c}
              level={level + 1}
              at={i}
              of={children.length}
              line={
                drop === i
                  ? "before"
                  : drop === i + 1 && drop === children.length
                    ? "after"
                    : undefined
              }
              tree={tree}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/** 畳んだ Box の中にある誤り（「部品の id: 理由」）。 */
function hiddenReasons(nodes: readonly Node[], checks: NodeChecks): string[] {
  return nodes.flatMap((n) => [
    ...treeReasons(n, checks.get(n.id)).map((reason) => `${n.id}: ${reason}`),
    ...hiddenReasons(n.children ?? [], checks),
  ]);
}
