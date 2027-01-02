import {
  addNode,
  applyTemplate,
  BUILTIN_NODE_TYPES,
  findContainer,
  findNode,
  KIND_LABELS,
  KINDS,
  type ContainerRef,
  type Kind,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import { currentFrame, startAt, type RuntimeState } from "@ui-editor/poc-runtime";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import { describeAction } from "../components/actions/describe";
import { editorModalOpen } from "../components/form/draft";
import { ExprHelpContext } from "../components/form/expr-help";
import { isComposingKey } from "../components/form/useCommitField";
import { openingScope } from "../expr/scope";
import { failureText, newFailures } from "../preview/failure";
import { NodeMarks } from "../preview/NodeMarks";
import { PreviewBand } from "../preview/PreviewBand";
import { FrameView } from "../preview/PreviewPane";
import {
  chosenName,
  defaultSample,
  sampleKey,
  sampleName,
  sampleParams,
  sampleRecords,
  type SampleRecords,
} from "../preview/sample-record";
import {
  returnToSample,
  sampleDeps,
  sampleRecordGone,
  sampleStale,
  sampleWhere,
  type SampleDeps,
} from "../preview/sample-runtime";
import { useStartPreviewAt } from "../preview/start-here";
import { resolveScreenPlace } from "../state/screen-place";
import { samplePreviewShown, useEditor, useEditorStore, useScreenPlace } from "../state/store";
import { useAddContainer } from "./flow/add-container";
import { ContainerList } from "./flow/ContainerList";
import { addPlaces, chosenAdd, NODE_TYPE_LABELS } from "./screen/add-place";
import { nodeChecks, treeReasons, type NodeChecks } from "./screen/node-check";
import { nodeHelp, type Opening } from "./screen/node-help";
import { NodePanel } from "./screen/NodePanel";
import { nodePlace, rowBeside, rowKeeper } from "./screen/outline";
import {
  focusPanelField,
  focusSelectedRow,
  focusTemplateApply,
  outlineRows,
  swallowEnterRepeat,
} from "./screen/outline-focus";
import { shownTemplateChoice, showTemplateChoice } from "./screen/template-choice";
import {
  templateConfirmText,
  templateLoss,
  templateNeedsConfirm,
  templateRecheck,
} from "./screen/template-loss";
import { useRemoveNode } from "./screen/useRemoveNode";

/**
 * 画面ビュー（D3・FR-GEN-04）: 画面・ダイアログに役割とエンティティを設定してテンプレートを当てる。
 * 中身（ノードの木）の部品を選んで編集し（FR-UI-01・02）、その画面だけのプレビューで確かめる。
 *
 * ビュー全体では縦に流さない。上に設定、その下の列（木・部品の編集・この画面のプレビュー）は列ごとにスクロールする。
 * 列の数は編集域の幅で決める（styles.css）。3 列を保てない幅と、プレビューを畳んでいる間は、
 * 木とパネルの 2 列にして「この画面のプレビュー」を下に回す。
 *
 * 開く画面・部品は、選択だけでは決めない: ほかのビューで別のものを選んで戻っても、最後に開いていた
 * 画面・部品を開く（state/screen-place.ts）。
 *
 * 確定した値の誤り（検証のエラー・式の誤り・評価できなかった注記）は、画面ごとに 1 回まとめて（screen/node-check.ts）、
 * 木の行の印（⚠）と、部品のパネルの欄の下に出す。式の欄には、打ちかけの式の結果と候補も出す（screen/node-help.ts）。
 * どちらも、「表示するデータ」で画面を開いた直後の値で評価する（expr/scope.ts）。
 *
 * 木はキーボードでも使える: Tab で止まる行は 1 つ（選んでいる部品）で、行の上では ↑ ↓ で隣の行を選び、
 * Enter でパネルの欄へ移り、Delete / Backspace で消す（消し方はパネルの × と同じ。screen/useRemoveNode.ts）。
 */
export function ScreenView() {
  const project = useEditor((s) => s.project);
  const place = useScreenPlace();
  const add = useAddContainer();
  const ref = place ? findContainer(project, place.container) : undefined;
  return (
    <div className="screen-view">
      <div className="screen-body">
        <div className="screen-list">
          <ContainerList project={project} selected={ref?.container.id} />
          {/* 一覧（nav）の外に置く。フロービューの「＋ 画面」「＋ ダイアログ」と同じ操作 */}
          <div className="container-add">
            <button onClick={() => add("screen")} title="画面を 1 つ足して、ここで開く">
              ＋ 画面
            </button>
            <button onClick={() => add("dialog")} title="ダイアログを 1 つ足して、ここで開く">
              ＋ ダイアログ
            </button>
          </div>
        </div>
        {ref ? (
          <ScreenEditor
            key={ref.container.id}
            project={project}
            info={ref}
            selectedNode={place?.node}
          />
        ) : (
          <p className="placeholder muted">
            左の「＋ 画面」「＋
            ダイアログ」で作ると、ここで中身を作れます（フロービューでも作れます）。
          </p>
        )}
      </div>
    </div>
  );
}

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

function ScreenEditor({
  project,
  info,
  selectedNode,
}: {
  project: Project;
  info: ContainerRef;
  selectedNode: string | undefined;
}) {
  const edit = useEditor((s) => s.edit);
  const select = useEditor((s) => s.select);
  const requestConfirm = useEditor((s) => s.requestConfirm);
  const sampleOpen = useEditor(samplePreviewShown);
  const startHere = useStartPreviewAt();
  const c = info.container;
  const remove = useRemoveNode(c.id);
  const rowRef = useRowFocusHandoff();
  // 表示するデータ（「この画面のプレビュー」で選ぶレコード）。「ここからプレビュー」でも同じレコードを渡すので、ここに持つ
  const sample = useMemo(() => sampleRecords(project, c), [project, c]);
  const [chosenId, setSampleId] = useState(() => defaultSample(sample));
  // 選んでいたレコードがサンプルデータから無くなったら（データビューで消した・区画のデータをサンプルデータにした）、
  // 今あるレコード（先頭。無ければ「レコードなし」）へ選び直す。古い id のままだと、選択の表示（レコードなし）と、
  // プレビュー・「ここからプレビュー」に渡る値（消えた id）が食い違う。この描画の残りも、選び直した値で進める
  let sampleId = chosenId;
  if (sample && chosenId !== "" && !sample.records.some((r) => sampleKey(sample, r) === chosenId)) {
    sampleId = defaultSample(sample);
    setSampleId(sampleId);
  }
  // データを選べなかった画面で選べるようになったら（テンプレートを当てて、レコードを受け取るパラメータができた）、
  // 先頭を選び直す。選べる間は触らない（「レコードなし・作成」を選んだのを、編集のたびに上書きしない）
  const hasSample = sample !== undefined;
  const [hadSample, setHadSample] = useState(hasSample);
  if (hadSample !== hasSample) {
    setHadSample(hasSample);
    if (sample) setSampleId(defaultSample(sample));
  }
  const params = sampleParams(sample, sampleId);
  // 式の評価に使う値 = 今のプロジェクトと表示するデータで、この画面を開いた直後の値（プレビューの今の状態は使わない）。
  // 部品ごとの誤りと、式の欄の結果で使う。作り直すのは、プロジェクト・画面・表示するデータが変わったとき
  const opening = useMemo<Opening>(
    () => ({
      scope: openingScope(project, c, sampleParams(sample, sampleId)),
      where: sample
        ? `表示するデータ: ${chosenName(sample, sampleId) ?? "レコードなし"}`
        : "開いた直後の値",
    }),
    [project, c, sample, sampleId],
  );
  const issues = useEditor((s) => s.issues);
  const checks = useMemo(
    () => nodeChecks(project, c, issues, sample, sampleId, opening.scope),
    [project, c, issues, sample, sampleId, opening],
  );
  const node = useMemo(
    () => (selectedNode ? findNode(c.root, selectedNode) : undefined),
    [c, selectedNode],
  );
  const help = useMemo(
    () => node && nodeHelp(project, c, node, opening),
    [project, c, node, opening],
  );
  const [kind, setKind] = useState<Kind | "">(c.kind ?? "");
  const [entity, setEntity] = useState(c.entity ?? project.entities[0]?.id ?? "");
  // 今選んでいる役割とエンティティを、実体の外に置く（テンプレートの確認の「置き換える」を押した時点の決め直しが読む。
  // この実体は画面・ビューを切り替えると作り直されるので、確認を出した実体の値は当てにできない。screen/template-choice.ts）
  const store = useEditorStore();
  useLayoutEffect(() => showTemplateChoice(c.id, { kind, entity }), [c.id, kind, entity]);
  const noEntities = project.entities.length === 0;

  // 選んだ部品の行を、木の列だけを送って見える位置にする。選び直したとき・足したときと、
  // 並べ替え・移動で木の中の場所が変わったとき（文言などの編集では動かさない）。jsdom には無いので ?.
  const outlineRef = useRef<HTMLElement>(null);
  const place = selectedNode ? nodePlace(c.root, selectedNode) : undefined;
  useEffect(() => {
    outlineRef.current
      ?.querySelector(".outline-row.selected")
      ?.scrollIntoView?.({ block: "nearest" });
  }, [selectedNode, place]);
  // 木の表示域の大きさが変わって（プレビュー区画・「この画面のプレビュー」の開閉、窓の大きさ）、見えていた選択行が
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

  const apply = () => {
    if (!kind || !entity) return;
    const spec = { kind, entity };
    const run = () =>
      edit(`テンプレート（${KIND_LABELS[kind]}）を適用`, (d) => applyTemplate(d, c.id, spec));
    // 置き換わる部品と、一緒に消える遷移（フローの矢印が減る）の数を言ってから確かめる（screen/template-loss.ts）
    const loss = templateLoss(project, c.id, spec);
    if (!templateNeedsConfirm(loss)) {
      run();
      return;
    }
    const asked = { name: c.name, spec, text: templateConfirmText(c.name, loss) };
    requestConfirm(asked.text, "置き換える", () => {
      // 確認はフォーカスを閉じ込めないので、開いたまま後ろを変えられる。押した時点のプロジェクトで決め直し、
      // 確認で言ったものと違えば、当てずに知らせる（削除の確認と同じ。screen/useRemoveNode.ts）
      const s = store.getState();
      const shown =
        s.view === "screen"
          ? resolveScreenPlace(s.project, s.selection, s.screenPlace)?.container
          : undefined;
      const now = templateRecheck(asked, s.project, c.id, shown, shownTemplateChoice(c.id));
      if (now.ok) {
        run();
        return;
      }
      s.setNotice({ kind: "error", text: now.text, about: "project" });
      if (!now.again) return;
      // やり直せるとき（同じ画面を表示している）は、「テンプレートを適用」へフォーカスを移す（body に落とさない）。
      // 「置き換える」を Enter で押したままだと、繰り返しが移った先のボタンを押して、確認が開き直るので、離すまで止める
      focusTemplateApply();
      swallowEnterRepeat();
    });
  };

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
    // 行が扱うキーは、既定の動き（↑ ↓・Space は木のスクロール）を止める。端の行でも、モーダルが開いている間も
    e.preventDefault();
    // エディタのモーダルが開いている間は、何もしない（確認はフォーカスを取らないので、後ろの行でキーを押せる）
    if (editorModalOpen()) return;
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
    <div className="screen-editor">
      <section className="screen-settings" aria-label="役割とエンティティ">
        <div className="screen-heading">
          <h3>
            <span className={`kind-badge kind-${info.kind}`}>
              {info.kind === "screen" ? "画面" : "ダイアログ"}
            </span>{" "}
            {c.name} <code className="muted">{c.id}</code>
          </h3>
          {/* 名前に「▶ プレビュー」の並びを入れない（QA は、ヘッダーのボタンをその部分一致で引く）。
              編集域が狭い間は記号だけを出す（名前は aria-label と title） */}
          <button
            className="start-here"
            aria-label="ここからプレビュー"
            title={`ここからプレビュー（右のプレビューを、この${info.kind === "screen" ? "画面" : "ダイアログ"}から始める。閉じていれば開く${sample ? "。渡すレコードは「この画面のプレビュー」の「表示するデータ」" : ""}）`}
            onClick={(e) => startHere(e, c.id, params)}
          >
            <span aria-hidden="true">▷</span>
            <span className="start-here-text">ここからプレビュー</span>
          </button>
        </div>
        <div className="settings-row">
          <label>
            役割{" "}
            <select
              aria-label="役割"
              value={kind}
              onChange={(e) => setKind(e.target.value as Kind | "")}
            >
              <option value="">（選んでください）</option>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            エンティティ{" "}
            <select
              aria-label="エンティティ"
              value={entity}
              onChange={(e) => setEntity(e.target.value)}
            >
              {project.entities.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}（{e.id}）
                </option>
              ))}
            </select>
          </label>
          <button className="primary template-apply" onClick={apply} disabled={!kind || !entity}>
            テンプレートを適用
          </button>
        </div>
        <p className="muted small">
          今の設定: {c.kind ? KIND_LABELS[c.kind] : "役割なし"}
          {c.entity ? ` / ${c.entity}` : ""}
          {noEntities && "（テンプレートは、ER ビューでエンティティを作ると使えます）"}
        </p>
        {c.params && Object.keys(c.params).length > 0 && (
          <p className="small">
            パラメータ:{" "}
            {Object.entries(c.params).map(([name, def]) => (
              <code key={name} className="param-chip">
                {name}: {def.type}
                {def.entity ? `<${def.entity}>` : ""}
                {def.required ? "（必須）" : ""}
              </code>
            ))}
          </p>
        )}
      </section>
      <div className={sampleOpen ? "screen-columns sample-open" : "screen-columns"}>
        <section className="node-outline" aria-label="中身" ref={outlineRef}>
          <h4>
            中身（ノードの木）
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
              {noEntities
                ? "フロー図で遷移を引いてください。テンプレートは、ER ビューでエンティティを作ると使えます。"
                : "役割とエンティティを選んでテンプレートを適用するか、フロー図で遷移を引いてください。"}
            </p>
          )}
        </section>
        {node && help ? (
          <ExprHelpContext.Provider value={help}>
            <NodePanel
              // 部品を選び直したら入力欄を作り直す（前の部品の値が残らないように）
              key={node.id}
              project={project}
              container={c}
              node={node}
              check={checks.get(node.id)}
            />
          </ExprHelpContext.Provider>
        ) : (
          <section className="node-panel muted small" aria-label="部品の編集">
            {c.root
              ? "中身の木で部品を選ぶと、ここで文言・バインディング・イベントを編集できます。"
              : "部品がまだありません。中身の「＋ 部品を追加…」で足すと、ここで文言・バインディング・イベントを編集できます。"}
          </section>
        )}
        <SamplePreview
          project={project}
          info={info}
          open={sampleOpen}
          sample={sample}
          sampleId={sampleId}
          onSampleId={setSampleId}
          params={params}
          selectedNode={selectedNode}
        />
      </div>
    </div>
  );
}

function summary(node: Node): string {
  const p = node.props ?? {};
  const s =
    p.label ??
    p.text ??
    (node.type === "Table" ? p.rows : undefined) ??
    (node.type === "Box" ? p.direction : undefined);
  return typeof s === "string" ? s : "";
}

function Outline({
  project,
  node,
  selected,
  tabStop,
  checks,
  onSelect,
  onRowKey,
  rowRef,
}: {
  project: Project;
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
  const about = summary(node);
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
        const text = `${event} → ${actions.map((a) => describeAction(project, a)).join(" / ")}`;
        return (
          // イベントの説明も 1 行。押すとその部品を選ぶ（マウス用の近道。Tab でも ↑ ↓ でも止まらない。キーボードは行から選ぶ）
          <div
            key={event}
            className="outline-event muted small"
            title={text}
            onClick={() => onSelect(node.id)}
          >
            {text}
          </div>
        );
      })}
      {node.children?.length ? (
        <ul>
          {node.children.map((c) => (
            <Outline
              key={c.id}
              project={project}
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

/** 「この画面のプレビュー」が持つ状態（実行状態・直前の操作の失敗・何から始めたか）。 */
interface SampleHeld {
  runtime: RuntimeState;
  failure: readonly string[];
  deps: SampleDeps;
}

const NO_FAILURE: readonly string[] = [];

/**
 * その画面だけのプレビュー。レコードを使う画面は、表示するデータを選ぶ。
 * 畳んでいる間は見出しだけを出す（region は残す）。実行状態はここに持つので、開き直しても続きから見える。
 *
 * 実行状態は編集のたびには作り直さない（プレビューの中の選択・入力中の値・開いたダイアログを残す）。
 * 作り直すのは、始めるときに写したものが変わったときだけ（preview/sample-runtime.ts）。
 * プレビューの中で別の画面へ進んだ・ダイアログを閉じた・アクションが失敗した・表示しているレコードを削除したときは、
 * 見出しと枠の間に帯で知らせる。
 */
function SamplePreview({
  project,
  info,
  open,
  sample,
  sampleId,
  onSampleId,
  params,
  selectedNode,
}: {
  project: Project;
  info: ContainerRef;
  open: boolean;
  /** 表示するデータに選べるレコード（レコードを受け取らない画面なら undefined）。 */
  sample: SampleRecords | undefined;
  /** 選んでいるレコード（主キー。"" はレコードなし）。 */
  sampleId: string;
  onSampleId: (id: string) => void;
  /** 選んでいるレコードから作った、この画面に渡すパラメータ。 */
  params: Record<string, unknown>;
  /** 木で選んでいる部品（プレビューの同じ部品に枠を出す）。 */
  selectedNode: string | undefined;
}) {
  const setOpen = useEditor((s) => s.setSamplePreviewOpen);
  const select = useEditor((s) => s.select);
  const picking = useEditor((s) => s.picking);
  const setPicking = useEditor((s) => s.setPicking);
  // 利用者がまだ切り替えていない（自動で畳んでいる）なら、畳んでいる理由を添える
  const auto = useEditor((s) => s.samplePreviewOpen === null);
  const bodyId = useId();
  const c = info.container;
  const deps = sampleDeps(project, c, params);
  const begin = (): SampleHeld => ({
    runtime: startAt(project, c.id, params),
    failure: NO_FAILURE,
    deps,
  });
  const [held, setHeld] = useState(begin);
  let now = held;
  if (sampleStale(held, deps, project)) {
    // 描いている途中で作り直す（古い実行状態で 1 回描いてから直す、をしない）
    now = begin();
    setHeld(now);
  }
  const { runtime, failure } = now;
  /** プレビューの中の操作の結果を入れる。その操作で失敗が記録されていれば帯に出す（うまくいけば消える）。 */
  const advance = (next: RuntimeState) => {
    const failed = newFailures(runtime, next);
    setHeld({ ...now, runtime: next, failure: failed.length > 0 ? failed : NO_FAILURE });
  };
  /** 編集中の画面・ダイアログの表示へ戻す（プレビューで変えたデータは残す）。 */
  const comeBack = () =>
    setHeld({
      ...now,
      runtime: returnToSample(project, runtime, c.id, params),
      failure: NO_FAILURE,
    });
  const where = sampleWhere(project, runtime, c.id);
  // 編集中の画面に居るのに、受け取ったレコードがプレビューの中の操作（削除）で無くなっている: 値が空で出る
  const gone = sampleRecordGone(project, runtime, c.id, sample);
  const frame = currentFrame(runtime);
  // 選択の枠は、表示中のフレームが編集中の画面のときだけ（プレビューの中で別の画面へ進んでいたら出さない）
  const marked = frame?.container === c.id ? selectedNode : undefined;
  return (
    <section
      className={open ? "sample-preview" : "sample-preview collapsed"}
      aria-label="この画面のプレビュー"
    >
      <h4>
        <button
          className="sample-toggle"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          title={open ? "このプレビューを畳む" : "このプレビューを開く"}
          onClick={() => setOpen(!open)}
        >
          <span className="sample-toggle-mark" aria-hidden="true">
            {open ? "▾" : "▸"}
          </span>
          この画面のプレビュー
        </button>
        {!open && auto && (
          // 編集域が狭いと 1 行に収めて省略するので、全文を title にも入れる
          <span
            className="sample-note muted small"
            title="右の「プレビュー」を開いている間は畳んでいます"
          >
            右の「プレビュー」を開いている間は畳んでいます
          </span>
        )}
        {open && (
          <button
            className="pick-toggle"
            aria-pressed={picking}
            title="入にすると、プレビューの中を押したときに、アクションを動かす代わりにその部品を木で選ぶ（Esc で切に戻る）"
            onClick={() => setPicking(!picking)}
          >
            部品を選ぶ
          </button>
        )}
        {open && sample && (
          <label className="sample-data">
            <span>表示するデータ</span>
            <select
              aria-label="表示するデータ"
              title="この画面が受け取るレコード。式の結果も、このデータで出す"
              value={sampleId}
              onChange={(e) => onSampleId(e.target.value)}
            >
              <option value="">（レコードなし・作成）</option>
              {sample.records.map((r) => {
                const id = sampleKey(sample, r);
                return (
                  <option key={id} value={id}>
                    {sampleName(sample, r)}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        {open && (
          // ヘッダーの「↷ やり直す」（編集のやり直し）と紛れないよう、区画と同じ「最初から」にする
          <button
            className="link"
            title="このプレビューを最初の状態に戻す"
            onClick={() => setHeld(begin())}
          >
            最初から
          </button>
        )}
      </h4>
      {open && (where.at !== "here" || gone || failure.length > 0) && (
        // 帯は枠の外（中身と一緒に流れない）。畳んでいる間は出さない
        <div className="preview-bands">
          {where.at === "away" && (
            <PreviewBand
              tone="info"
              text={`${where.kind === "screen" ? "画面" : "ダイアログ"}「${where.name}」を表示中`}
              title={`このプレビューの中で、${where.kind === "screen" ? "画面" : "ダイアログ"}「${where.name}」へ進みました`}
              action={{
                label: "この画面に戻る",
                title: `「${c.name}」の表示に戻る（プレビューで変えたデータは残る）`,
                onClick: comeBack,
              }}
            />
          )}
          {where.at === "closed" && (
            <PreviewBand
              tone="info"
              text="ダイアログを閉じました"
              action={{
                label: "もう一度開く",
                title: `「${c.name}」をもう一度開く（プレビューで変えたデータは残る。「最初から」はデータも元に戻す）`,
                onClick: comeBack,
              }}
            />
          )}
          {gone && (
            // ボタンの名前は「最初から」（見出し）・「元に戻す」（ヘッダー）と紛れないものにする（テスト・QA がそれらで引く）
            <PreviewBand
              tone="warn"
              text="このプレビューで削除済みのレコードです"
              title="ここに表示するレコードは、このプレビューの中の操作で削除されています（サンプルデータには残っています）。そのため、値が空で表示されます"
              action={{
                label: "最初の状態に戻す",
                title:
                  "このプレビューを最初の状態に戻す（プレビューで変えたデータも元に戻る。見出しの「最初から」と同じ）",
                onClick: () => setHeld(begin()),
              }}
            />
          )}
          {failure.length > 0 && (
            <PreviewBand
              tone="failure"
              text={failureText(failure)}
              title={failure.join("\n")}
              onDismiss={() => setHeld({ ...now, failure: NO_FAILURE })}
            />
          )}
        </div>
      )}
      {open && (
        <div className="sample-device" id={bodyId}>
          {frame ? (
            <>
              <FrameView
                project={project}
                runtime={runtime}
                frame={frame}
                active
                onRuntime={advance}
              />
              {/* 選択の枠と「部品を選ぶ」の面。どちらも要らない間は置かない */}
              {(marked !== undefined || picking) && (
                <NodeMarks
                  project={project}
                  container={frame.container}
                  selected={marked}
                  picking={picking}
                  onPick={(node) => select({ kind: "node", container: frame.container, node })}
                />
              )}
            </>
          ) : (
            // 編集中のダイアログを閉じた（このプレビューには下の画面が無い）。開き直すのは上の帯から
            <p className="muted sample-empty">上の「もう一度開く」で開き直せます</p>
          )}
        </div>
      )}
    </section>
  );
}
