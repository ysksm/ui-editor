import {
  addNode,
  BUILTIN_NODE_TYPES,
  eventLabel,
  findNode,
  type Container,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { briefAction, describeAction } from "../../components/actions/describe";
import { isComposingKey } from "../../components/form/useCommitField";
import { useEditor } from "../../state/store";
import { addPlaces, chosenAdd, NODE_TYPE_LABELS } from "./add-place";
import { treeReasons, type NodeChecks } from "./node-check";
import { nodePlace, nodeSummary, rowBeside, rowKeeper } from "./outline";
import {
  focusPanelField,
  focusSelectedRow,
  outlineRows,
  swallowEnterRepeat,
} from "./outline-focus";
import { useRemoveNode } from "./useRemoveNode";

/** 木の行が扱うキー（行そのものにフォーカスがあるとき）。 */
const ROW_KEYS = new Set(["ArrowUp", "ArrowDown", " ", "Enter", "Delete", "Backspace"]);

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
 * キーボードでも使える: Tab で止まる行は 1 つ（選んでいる部品）で、行の上では ↑ ↓ で隣の行を選び、
 * Enter でパネルの欄へ移り、Delete / Backspace で消す（消し方はパネルの × と同じ。useRemoveNode.ts）。
 * 誤り（検証のエラー・式の誤り）のある部品の行には、印（⚠）を付ける。
 */
export function OutlinePane({
  project,
  container: c,
  selectedNode,
  checks,
  id,
}: {
  project: Project;
  container: Container;
  selectedNode: string | undefined;
  checks: NodeChecks;
  /** 左の仕切りが指す id。 */
  id: string;
}) {
  const edit = useEditor((s) => s.edit);
  const select = useEditor((s) => s.select);
  const remove = useRemoveNode(c.id);
  const rowRef = useRowFocusHandoff();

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

  // 「部品を追加」で足した部品が入る場所（今の選択から決まる。screen/add-place.ts）
  const places = addPlaces(c.root, selectedNode);
  // Tab で木に入ったときに止まる行は 1 つ: 選んでいる部品。選んでいなければ、いちばん上の部品
  const tabStop =
    selectedNode !== undefined && findNode(c.root, selectedNode) ? selectedNode : c.root?.id;
  const choose = (node: string) => select({ kind: "node", container: c.id, node });
  /** 木の行のキー操作（行そのものにフォーカスがあるとき）。 */
  const onRowKey = (e: KeyboardEvent<HTMLElement>, id: string) => {
    if (e.target !== e.currentTarget) return;
    // 修飾キーつき（ブラウザ・エディタのショートカット）・変換中・行が扱わないキーは、何もしない
    if (e.ctrlKey || e.metaKey || e.altKey || isComposingKey(e) || !ROW_KEYS.has(e.key)) return;
    // 行が扱うキーは、既定の動き（↑ ↓・Space は木のスクロール）を止める。端の行でも
    e.preventDefault();
    switch (e.key) {
      case "ArrowUp":
      case "ArrowDown": {
        const step = e.key === "ArrowUp" ? -1 : 1;
        // 行は、木に見えている順の番号で指す（id が重複した木でも、見えている順に 1 行ずつ進む）
        const rows = outlineRows(e.currentTarget);
        const at = rows.indexOf(e.currentTarget);
        const next = rowBeside(c.root, at, step);
        if (next === undefined) return;
        // 選んだ描画を済ませてから、隣の行へ移す（見える位置へ送るのは、上の effect）。
        // 選択が変わっても行は作り直されないので、隣の行そのものへ移せる
        flushSync(() => choose(next));
        const to = rows[at + step];
        if (to?.isConnected) to.focus({ preventScroll: true });
        else focusSelectedRow();
        return;
      }
      // 押したままの繰り返しは扱わない: × や確認の「削除する」を Enter で押したままにすると、
      // 消した後にフォーカスが移った行へ繰り返しが届き、パネルの欄へ進んで、その欄を確定してしまう
      case " ":
        if (!e.repeat) choose(id);
        return;
      case "Enter":
        if (e.repeat) return;
        // パネルは部品ごとに作り直すので、選んだ描画を済ませてから欄へ移す
        flushSync(() => choose(id));
        focusPanelField();
        // 押したままの繰り返しは、移った先の欄に届く。離すまで止める（欄の Enter は、確定してフォーカスを外す）
        swallowEnterRepeat();
        return;
      case "Delete":
      case "Backspace":
        // 押したままの繰り返しでは消さない（続けて、選び直された隣の部品まで消さないように）
        if (!e.repeat) remove(id, true);
        return;
    }
  };

  return (
    <section className="node-outline" id={id} aria-label="中身" ref={outlineRef}>
      <h4>
        中身
        {/* 足した部品が入る場所を、組の見出しに出す（開く前にも読めるように、同じ文を title にも）。
            ふつうは 1 組。いちばん上でない Box を選んでいるときだけ、中と後ろの 2 組 */}
        <select
          aria-label="部品を追加"
          title={places.map((place) => place.label).join("／")}
          value=""
          onChange={(e) => {
            const chosen = chosenAdd(e.target.value, places);
            if (!chosen) return;
            const { type, place } = chosen;
            let id = "";
            let added = false;
            // 足す → 描画 → 選ぶ、の順に分ける。足したのと同じ描画で選び直すと、前の部品のパネルの欄が
            // 「プロジェクトが変わって消えた」ことになり、弾かれた打ちかけが、お知らせなしで捨てられる（CommitInput）
            flushSync(() => {
              added = edit(
                `${type} を追加`,
                (d) =>
                  void (id = addNode(d, c.id, type, {
                    parent: place.parent,
                    index: place.index,
                  })),
              );
            });
            if (!added) return;
            flushSync(() => choose(id));
            // 足した部品の行へ移す（続けて ↑ ↓・Enter・Delete が使える。選ぶ欄に残すと、次のキーがまた部品を足す）
            focusSelectedRow();
          }}
        >
          <option value="">＋ 部品を追加…</option>
          {places.map((place) => (
            <optgroup key={place.prefix} label={place.label}>
              {BUILTIN_NODE_TYPES.map((t) => (
                <option key={t} value={`${place.prefix}${t}`}>
                  {NODE_TYPE_LABELS[t]}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </h4>
      {c.root ? (
        <ul>
          <Outline
            project={project}
            entity={c.entity}
            node={c.root}
            selected={selectedNode}
            tabStop={tabStop}
            checks={checks}
            onSelect={choose}
            onRowKey={onRowKey}
            rowRef={rowRef}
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
    </section>
  );
}

function Outline({
  project,
  entity,
  node,
  selected,
  tabStop,
  checks,
  onSelect,
  onRowKey,
  rowRef,
}: {
  project: Project;
  /** 画面・ダイアログのエンティティ（下書きを変えるアクションの、項目の名前を引く）。 */
  entity: string | undefined;
  node: Node;
  selected: string | undefined;
  /** Tab で止まる行の部品（木に 1 つ。ほかの行へは、行の上の ↑ ↓ で移る）。 */
  tabStop: string | undefined;
  /** 部品ごとの誤り（検証のエラーか式の誤りがある部品の行に、印を付ける）。 */
  checks: NodeChecks;
  onSelect: (id: string) => void;
  /** 行のキー操作（↑ ↓・Space・Enter・Delete / Backspace）。 */
  onRowKey: (e: KeyboardEvent<HTMLElement>, id: string) => void;
  /** 行に付ける ref（フォーカスを持ったまま消えた行の、フォーカスの引き取り）。 */
  rowRef: (el: HTMLElement | null) => (() => void) | undefined;
}) {
  const about = nodeSummary(node);
  const reasons = treeReasons(node, checks.get(node.id));
  return (
    <li>
      {/* 行は 1 行に収める（id は残し、要約を先に省略する）。省略した全文は title で読める。
          要約の内側の span は、幅が 1 文字ぶんも無いときに切れ端を出さないために CSS が隠す。
          誤りの印（⚠）は CSS で描く（行の文字は変えない。QA・テストは行を文字で引く）。理由は title */}
      <div
        ref={rowRef}
        className={`outline-row${node.placeholder ? " placeholder" : ""}${selected === node.id ? " selected" : ""}`}
        role="button"
        tabIndex={tabStop === node.id ? 0 : -1}
        aria-pressed={selected === node.id}
        onClick={() => onSelect(node.id)}
        onKeyDown={(e) => onRowKey(e, node.id)}
      >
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
      {Object.entries(node.events ?? {}).map(([event, actions]) => {
        const label = eventLabel(event);
        const full = actions.map((a, i) => `${i + 1}. ${describeAction(project, a, entity)}`);
        return (
          // イベントの説明も 1 行。押すとその部品を選ぶ（マウス用の近道。Tab でも ↑ ↓ でも止まらない。キーボードは行から選ぶ）
          <div
            key={event}
            className="outline-event muted small"
            title={[label, ...full].join("\n")}
            onClick={() => onSelect(node.id)}
          >
            {label} {actions.map((a) => briefAction(project, a)).join("、")}
          </div>
        );
      })}
      {node.children?.length ? (
        <ul>
          {node.children.map((c) => (
            <Outline
              key={c.id}
              project={project}
              entity={entity}
              node={c}
              selected={selected}
              tabStop={tabStop}
              checks={checks}
              onSelect={onSelect}
              onRowKey={onRowKey}
              rowRef={rowRef}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
