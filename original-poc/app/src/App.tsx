import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { openOverlay } from "./commands/open-overlay";
import { isPaletteKey } from "./commands/shortcuts";
import { ConfirmDialog } from "./components/ConfirmDialog";
import {
  commitFocusedDraft,
  editorModalOpen,
  escapeIsFree,
  isCommittedField,
  leavesUndoToBrowser,
  rewindsCommittedField,
  typesText,
} from "./components/form/draft";
import { GenerateDialog } from "./components/GenerateDialog";
import { Header } from "./components/Header";
import { NoticeBar } from "./components/NoticeBar";
import { Palette } from "./components/palette/Palette";
import { ShortcutsDialog } from "./components/palette/ShortcutsDialog";
import { BottomPanel } from "./components/panel/BottomPanel";
import { PreviewResizer } from "./components/PreviewResizer";
import { StatusBar } from "./components/StatusBar";
import { ViewErrorBoundary } from "./components/ViewErrorBoundary";
import { ViewNav } from "./components/ViewNav";
import { PreviewPane } from "./preview/PreviewPane";
import { fileActions } from "./state/file-actions";
import { clampPreviewWidth, previewWidthRange } from "./state/preview-width";
import { useEditor, useEditorStore, type ViewId } from "./state/store";
import { SeedDialog } from "./views/data/SeedDialog";
import { DataView } from "./views/DataView";
import { ErView } from "./views/ErView";
import { FlowView } from "./views/FlowView";
import { ScreenView } from "./views/ScreenView";

const VIEW_COMPONENTS: Record<ViewId, () => React.JSX.Element> = {
  er: ErView,
  data: DataView,
  flow: FlowView,
  screen: ScreenView,
};

export function App() {
  const view = useEditor((s) => s.view);
  const previewOpen = useEditor((s) => s.previewOpen);
  useShortcuts();
  usePickEscape();
  useSinglePress();
  const View = VIEW_COMPONENTS[view];
  return (
    <div className="app">
      <Header />
      <NoticeBar />
      <Body pane={previewOpen ? <PreviewPane /> : null}>
        <ViewNav />
        <main className="main" key={view}>
          <ViewErrorBoundary>
            <View />
          </ViewErrorBoundary>
        </main>
      </Body>
      <BottomPanel />
      <StatusBar />
      <OpenDialog />
      <ConfirmDialog />
    </div>
  );
}

/** どのビューからも開けるダイアログ（「探して開く」・ショートカットの一覧・画面とサンプルデータの生成）。 */
function OpenDialog() {
  const overlay = useEditor((s) => s.overlay);
  const project = useEditor((s) => s.project);
  const setOverlay = useEditor((s) => s.setOverlay);
  const close = () => setOverlay(null);
  switch (overlay) {
    case "palette":
      return <Palette onClose={close} />;
    case "shortcuts":
      return <ShortcutsDialog onClose={close} />;
    case "generate":
      return <GenerateDialog onClose={close} />;
    case "seed":
      return <SeedDialog project={project} onClose={close} />;
    case null:
      return null;
  }
}

/**
 * ビュー切替・メイン・プレビュー区画の並び。区画の幅（仕切りで変える）を見るのはここだけにして、
 * 中身は外から受け取る（ドラッグで幅が変わるたびに、ビューや区画の中身を描き直さないように）。
 */
function Body({ pane, children }: { pane: ReactNode; children: ReactNode }) {
  const chosen = useEditor((s) => s.previewWidth);
  const setPreviewWidth = useEditor((s) => s.setPreviewWidth);
  const [ref, bodyWidth] = useWidth<HTMLDivElement>();
  // 決めた幅（ストア）は書き換えず、表示のときに今の窓へ収める（窓を広げれば元の幅に戻る）
  const range = previewWidthRange(bodyWidth);
  const width = clampPreviewWidth(chosen, bodyWidth);
  // 区画の有無で子の並び（children・仕切り・区画の 3 つの位置）を変えない。
  // 変えると、開閉のたびにビュー（children）が作り直されて、スクロール位置・図の表示位置・「表示するデータ」の選択が消える
  return (
    <div
      className={pane ? "body with-preview" : "body"}
      ref={ref}
      style={pane ? ({ "--preview-width": `${width}px` } as CSSProperties) : undefined}
    >
      {children}
      {pane ? (
        <PreviewResizer
          width={width}
          min={range.min}
          max={range.max}
          onResize={(next) => {
            const to = clampPreviewWidth(next, bodyWidth);
            // 幅が動かない操作（上限での ← など）では、決めた幅を書き換えない
            if (to !== width) setPreviewWidth(to);
          }}
        />
      ) : null}
      {pane}
    </div>
  );
}

/** 要素の幅（px）を測って追う。レイアウトの無い環境（単体テスト）では 0 のまま。 */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/**
 * Cmd/Ctrl + Z（元に戻す）・Shift + Cmd/Ctrl + Z / Ctrl + Y（やり直す）・Cmd/Ctrl + S（保存）・
 * Cmd/Ctrl + K（探して開く）・?（ショートカットの一覧）。キーの書き方は commands/shortcuts.ts。
 * 打ちかけの欄・複数行の欄・プレビューの中の欄では、Z / Y はブラウザの文字の取り消しに任せる（draft.ts）。
 * エディタのモーダルが開いている間は、Z / Y でエディタの履歴を動かさない。
 */
function useShortcuts() {
  const store = useEditorStore();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.isComposing && isPaletteKey(e)) {
        e.preventDefault();
        // もう一度押したら閉じる。ほかのモーダルが開いている間は、何もしない
        if (e.repeat) return;
        if (store.getState().overlay === "palette") store.getState().setOverlay(null);
        else if (!editorModalOpen()) openOverlay(store, "palette");
        return;
      }
      if (e.key === "?" && !e.ctrlKey && !e.metaKey && !typesText(e.target) && !editorModalOpen()) {
        e.preventDefault();
        openOverlay(store, "shortcuts");
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        // 打ちかけの欄は確定してから保存する（保存したファイルに打った文字が入るように）
        const asked = store.getState().confirm;
        commitFocusedDraft();
        if (store.getState().confirm !== asked) {
          // 確定が確認（id の変更など）を開いた。まだ入っていない変更を「保存しました」と言わない
          store.getState().setNotice({
            kind: "info",
            text: "保存していません。確認に答えてから、もう一度保存してください",
          });
          return;
        }
        void fileActions(store).save(e.shiftKey);
        return;
      }
      if (key !== "z" && key !== "y") return;
      if (leavesUndoToBrowser(e.target)) return;
      // モーダル（確認・「ER から画面を生成…」など）の間は何もしない。ブラウザにも渡さない
      // （モーダルの下でプロジェクトが変わる・ブラウザの取り消しが後ろの欄へ向かう、のどちらも起こさない）
      if (editorModalOpen()) {
        e.preventDefault();
        return;
      }
      const redo = key === "y" || e.shiftKey;
      // 確定済みの欄で、エディタにやり直すものが無ければブラウザに任せる
      // （打ちかけを取り消して確定済みに戻った欄で、取り消した文字をやり直しで戻せるように）
      if (redo && isCommittedField(e.target) && store.getState().history.future.length === 0)
        return;
      e.preventDefault();
      if (redo) store.getState().redo();
      else store.getState().undo();
    };
    // ブラウザの取り消しが、ほかの確定済みの欄に届いたら止める（その欄の表示だけが保存値とずれるため）
    const onBeforeInput = (e: InputEvent) => {
      if (rewindsCommittedField(e)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeinput", onBeforeInput);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeinput", onBeforeInput);
    };
  }, [store]);
}

/**
 * Esc で、プレビューの「部品を選ぶ」を切に戻す。
 * モーダルが開いている間・打ちかけの欄にいる間（その Escape は値を戻す）は何もしない（draft.ts の escapeIsFree）。
 * capture で受ける: 欄の Escape の処理が先に走ると、欄が打ちかけだったことが分からなくなる。
 */
function usePickEscape() {
  const store = useEditorStore();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (store.getState().picking && escapeIsFree(e)) store.getState().setPicking(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [store]);
}

/**
 * 押したままの Enter では、ボタンを 1 回だけ押す（キーの繰り返しでは押さない）。
 * 行の ×・「削除」を長めに押しただけで、同じ位置に来た次の行まで続けて消えるのを防ぐ。
 * 押し続けて動かすためのボタン（`data-repeat`。部品を並べ替える ↑ ↓）は、繰り返しでも押す。
 * プレビューの中のアプリのボタンには手を出さない（書き出したアプリと同じ、ブラウザの動きのまま）。
 */
function useSinglePress() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !e.repeat || !(e.target instanceof Element)) return;
      if (e.target.closest("button:not([data-repeat])") && !e.target.closest(".pv-frame"))
        e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}
