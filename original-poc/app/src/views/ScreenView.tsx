import { findContainer, findNode, type ContainerRef, type Project } from "@ui-editor/poc-model";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ExprHelpContext } from "../components/form/expr-help";
import { Splitter } from "../components/Splitter";
import { useWidth } from "../components/useWidth";
import { createNodeHover, NodeHoverContext } from "../preview/node-hover";
import {
  INSPECTOR_WIDTH_DEFAULT,
  OUTLINE_WIDTH_DEFAULT,
  screenColumns,
  type ColumnWidth,
} from "../state/screen-columns";
import { useEditor, useScreenPlace } from "../state/store";
import { useAddContainer } from "./flow/add-container";
import { ContainerList } from "./flow/ContainerList";
import { Canvas } from "./screen/Canvas";
import { ContainerSettings } from "./screen/ContainerSettings";
import { nodeTrail } from "./screen/Crumbs";
import { nodeChecks } from "./screen/node-check";
import { containerHelp, nodeHelp } from "./screen/node-help";
import { NodeMenu, type NodeMenuAt } from "./screen/NodeMenu";
import { NodePanel } from "./screen/NodePanel";
import { useOpening } from "./screen/opening";
import { OutlinePane } from "./screen/OutlinePane";

/** 左右の仕切りが幅を変える区画の id（`aria-controls`）。 */
const LIST_ID = "screen-list";
const OUTLINE_ID = "screen-outline";
const INSPECTOR_ID = "screen-inspector";

/**
 * 画面ビュー（D3・FR-UI-01・02）。左に構造（画面の一覧と、中身の木）、中央に結果（編集中の画面のプレビュー = Canvas）、
 * 右に選んだものの設定（部品のパネル。画面そのものを選んでいれば、画面の設定）。
 *
 * ビュー全体では送らず、それぞれの中で送る。左右の列の幅は、仕切りで変える。
 *
 * 開く画面・部品は、選択だけでは決めない: ほかのビューで別のものを選んで戻っても、最後に開いていた
 * 画面・部品を開く（state/screen-place.ts）。
 */
export function ScreenView() {
  const project = useEditor((s) => s.project);
  const place = useScreenPlace();
  const info = place ? findContainer(project, place.container) : undefined;
  return (
    <Columns split={info !== undefined}>
      <ScreenList project={project} selected={info?.container.id} />
      {info ? (
        <ScreenEditor project={project} info={info} selectedNode={place?.node} />
      ) : (
        <p className="placeholder muted">
          左の「＋ 画面」「＋
          ダイアログ」で作ると、ここで中身を作れます（フロービューでも作れます）。
        </p>
      )}
    </Columns>
  );
}

/**
 * 三分割の枠。列の幅を見るのはここだけにして、中身は外から受け取る
 * （仕切りを動かすたびに、木・パネル・中央を描き直さないように）。
 *
 * 中身の DOM の順は、一覧 → 木 → 右の列 → 中央（並べるのは CSS）。木で部品を選んだ後の Tab が、
 * 中央のプレビューの欄を通らずに、すぐパネルへ入るように。
 */
function Columns({ split, children }: { split: boolean; children: ReactNode }) {
  const outlineWidth = useEditor((s) => s.outlineWidth);
  const inspectorWidth = useEditor((s) => s.inspectorWidth);
  const setWidths = useEditor((s) => s.setScreenColumns);
  const [ref, viewWidth] = useWidth<HTMLDivElement>();
  // 決めた幅（ストア）は書き換えず、表示のときに今の窓へ収める（窓を広げれば元の幅に戻る）
  const { outline, inspector } = screenColumns(viewWidth, {
    outline: outlineWidth,
    inspector: inspectorWidth,
  });
  const resize = (now: ColumnWidth, set: (width: number) => void) => (next: number) => {
    const to = Math.min(now.max, Math.max(now.min, Math.round(next)));
    // 幅が動かない操作（上限での → など）では、決めた幅を書き換えない
    if (to !== now.width) set(to);
  };
  return (
    <div
      className={split ? "screen-view" : "screen-view no-screens"}
      ref={ref}
      style={
        {
          "--outline-width": `${outline.width}px`,
          "--inspector-width": `${inspector.width}px`,
        } as CSSProperties
      }
    >
      {children}
      {split && (
        <>
          <Splitter
            side="left"
            className="outline-resizer"
            label="左の列の幅"
            title="ドラッグで、画面の一覧と中身の幅を変える（←/→ キーでも。ダブルクリックで既定の幅）"
            controls={`${LIST_ID} ${OUTLINE_ID}`}
            size={outline.width}
            min={outline.min}
            max={outline.max}
            initial={OUTLINE_WIDTH_DEFAULT}
            onResize={resize(outline, (width) => setWidths({ outlineWidth: width }))}
          />
          <Splitter
            side="right"
            className="inspector-resizer"
            label="右の列の幅"
            title="ドラッグで、部品の編集（画面の設定）の幅を変える（←/→ キーでも。ダブルクリックで既定の幅）"
            controls={INSPECTOR_ID}
            size={inspector.width}
            min={inspector.min}
            max={inspector.max}
            initial={INSPECTOR_WIDTH_DEFAULT}
            onResize={resize(inspector, (width) => setWidths({ inspectorWidth: width }))}
          />
        </>
      )}
    </div>
  );
}

/** 左の列の上側: 画面・ダイアログの一覧と、「＋ 画面」「＋ ダイアログ」。 */
function ScreenList({ project, selected }: { project: Project; selected: string | undefined }) {
  const add = useAddContainer();
  const ref = useRef<HTMLDivElement>(null);
  // 一覧は背が低い（中で送る）ので、開いた画面の行を見える所へ送る。jsdom には無いので ?.
  useEffect(() => {
    ref.current
      ?.querySelector('.container-item[aria-pressed="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);
  return (
    <div className="screen-list" id={LIST_ID} ref={ref}>
      <ContainerList project={project} selected={selected} />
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
  );
}

/**
 * 開いている画面・ダイアログの、木・右の列・中央。
 *
 * 確定した値の誤り（検証のエラー・式の誤り・評価できなかった注記）は、画面ごとに 1 回まとめて（screen/node-check.ts）、
 * 木の行の印（⚠）と、部品のパネルの欄の下に出す。式の欄には、打ちかけの式の結果と候補も出す（screen/node-help.ts）。
 * どちらも、「表示するデータ」で画面を開いた直後の値で評価する（expr/scope.ts。中央で動かした状態は使わない）。
 */
function ScreenEditor({
  project,
  info,
  selectedNode,
}: {
  project: Project;
  info: ContainerRef;
  selectedNode: string | undefined;
}) {
  const c = info.container;
  const issues = useEditor((s) => s.issues);
  const { sample, sampleId, opening } = useOpening(project, c);
  const checks = useMemo(
    () => nodeChecks(project, c, issues, sample, sampleId, opening.scope),
    [project, c, issues, sample, sampleId, opening],
  );
  const node = useMemo(
    () => (selectedNode ? findNode(c.root, selectedNode) : undefined),
    [c, selectedNode],
  );
  const help = useMemo(
    () => (node ? nodeHelp(project, c, node, opening) : containerHelp(project, c, opening)),
    [project, c, node, opening],
  );
  const trail = useMemo(
    () => (selectedNode ? nodeTrail(c.root, selectedNode) : []),
    [c.root, selectedNode],
  );
  // 木と中央で共通のもの: ポインタを載せた部品（互いに光らせる）と、部品のメニュー
  const [hover] = useState(createNodeHover);
  const [menu, setMenu] = useState<NodeMenuAt | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  return (
    <NodeHoverContext.Provider value={hover}>
      <OutlinePane
        key={`outline/${c.id}`}
        id={OUTLINE_ID}
        project={project}
        container={c}
        selectedNode={selectedNode}
        checks={checks}
        onMenu={(node, box) => setMenu({ container: c.id, node, box })}
      />
      <ExprHelpContext.Provider value={help}>
        {node ? (
          <NodePanel
            // 部品を選び直したら入力欄を作り直す（前の部品の値が残らないように）
            key={`node/${c.id}/${node.id}`}
            id={INSPECTOR_ID}
            project={project}
            container={c}
            node={node}
            check={checks.get(node.id)}
          />
        ) : (
          <ContainerSettings
            key={`settings/${c.id}`}
            id={INSPECTOR_ID}
            project={project}
            info={info}
          />
        )}
      </ExprHelpContext.Provider>
      {/* 画面を替えても作り直さない（「動かす」の間は、一覧で別の画面を選んでも、動いているアプリをそのまま出す） */}
      <Canvas
        project={project}
        info={info}
        trail={trail}
        selectedNode={selectedNode}
        sample={sample}
        sampleId={sampleId}
        onMenu={(container, node, box) => setMenu({ container, node, box })}
      />
      {menu && <NodeMenu container={c} at={menu} onClose={closeMenu} />}
    </NodeHoverContext.Provider>
  );
}
