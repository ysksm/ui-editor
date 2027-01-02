import { flushSync } from "react-dom";
import { openOverlay } from "../commands/open-overlay";
import { shortcutText, withShortcut } from "../commands/shortcuts";
import { focusCanvasMode, focusPreviewPane, PREVIEW_TOGGLE_ID } from "../preview/pane-focus";
import { useFileActions } from "../state/file-actions";
import { entryText } from "../state/history";
import { useEditor, useEditorStore, useScreenPlace } from "../state/store";
import { useCommitField } from "./form/useCommitField";
import { MenuButton } from "./MenuButton";
import { PANEL_ID, togglePanelFrom } from "./panel/panel-focus";

/**
 * ヘッダー（1 段）。操作だけを置く。今の状態（ファイル名・保存していない変更・検証の件数・選んでいるもの）は、
 * 下端のステータスバーに出す（StatusBar.tsx）。
 */
export function Header() {
  const store = useEditorStore();
  const name = useEditor((s) => s.project.name);
  const edit = useEditor((s) => s.edit);
  const past = useEditor((s) => s.history.past);
  const future = useEditor((s) => s.history.future);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const historyOpen = useEditor((s) => s.panelTab === "history");
  const togglePanel = useEditor((s) => s.togglePanel);
  const actions = useFileActions();
  // 確定（フォーカスが外れる・Enter）で名前を変える。空・空白だけの違いは黙って元の名前に戻す
  const nameField = useCommitField({
    value: name,
    onCommit: (text) => {
      const v = text.trim();
      if (v && v !== name) edit("プロジェクト名を変更", (d) => void (d.name = v));
      else nameField.reset();
    },
  });

  return (
    <header className="header">
      <span className="brand">Original PoC</span>
      <input className="project-name" aria-label="プロジェクト名" {...nameField.inputProps} />
      <div className="toolbar" role="toolbar" aria-label="ファイル">
        <MenuButton
          label="ファイル"
          items={[
            { label: "新規", onSelect: actions.newProject, title: "空のプロジェクトを作る" },
            { label: "開く", onSelect: actions.open, title: "*.poc.json を選んで開く" },
            {
              label: "題材を開く",
              onSelect: actions.openExample,
              title: "見本のプロジェクト（機器の設定＆モニタリング）を開く",
            },
            {
              label: "名前を付けて保存",
              onSelect: () => void actions.save(true),
              ...withShortcut("saveAs", "別のファイルに保存する"),
            },
          ]}
        />
        <button
          onClick={() => void actions.save(false)}
          {...withShortcut("save", "ファイルに保存する（まだ無ければ、保存先を選ぶ）")}
        >
          保存
        </button>
      </div>
      <div className="toolbar" role="toolbar" aria-label="コード">
        <button
          onClick={() => void actions.exportCode()}
          title="Vite + React + TypeScript のアプリとして書き出す（フォルダを選ぶ。選べないブラウザでは zip）"
        >
          コードを書き出す
        </button>
      </div>
      <div className="toolbar" role="toolbar" aria-label="履歴">
        <button
          onClick={undo}
          disabled={past.length === 0}
          {...withShortcut(
            "undo",
            past.length ? `元に戻す: ${entryText(past.at(-1)!)}` : "元に戻す",
          )}
        >
          ↶ 元に戻す
        </button>
        <button
          onClick={redo}
          disabled={future.length === 0}
          {...withShortcut(
            "redo",
            future.length ? `やり直す: ${entryText(future[0]!)}` : "やり直す",
          )}
        >
          ↷ やり直す
        </button>
        <button
          aria-pressed={historyOpen}
          aria-controls={historyOpen ? PANEL_ID : undefined}
          title="これまでの編集の一覧を、下のパネルに開く・閉じる（行を押すと、その時点へ戻る）"
          onClick={(e) => togglePanelFrom(e, () => togglePanel("history"))}
        >
          履歴
        </button>
      </div>
      <button
        className="find"
        onClick={() => openOverlay(store, "palette")}
        {...withShortcut("palette", "画面・エンティティ・部品・操作を、名前で探して開く")}
      >
        探す <kbd>{shortcutText("palette")}</kbd>
      </button>
      <PreviewToggle />
    </header>
  );
}

/** 「▶ プレビュー」: 右の区画を開く・閉じる。画面ビューでは区画を出さず、中央を「動かす」「選ぶ」に切り替える。 */
function PreviewToggle() {
  const inScreenView = useEditor((s) => s.view === "screen");
  const on = useEditor((s) => (s.view === "screen" ? s.running : s.previewOpen));
  const nothingToRun = useScreenPlace() === undefined && inScreenView;
  const togglePreview = useEditor((s) => s.togglePreview);
  const setRunning = useEditor((s) => s.setRunning);
  const toggle = () => (inScreenView ? setRunning(!on) : togglePreview());
  return (
    <button
      className="preview-toggle"
      id={PREVIEW_TOGGLE_ID}
      aria-pressed={on}
      disabled={nothingToRun}
      title={
        inScreenView
          ? "編集中の画面から、アプリとして動かす（中央の「動かす」と同じ。もう一度押すと「選ぶ」に戻る）"
          : "アプリを動かすプレビューを、右に開く・閉じる"
      }
      onClick={(e) => {
        // キーボードで始めたとき（click の detail が 0）は、プレビューへフォーカスを移す
        // （このボタンに残ると、プレビューの操作まで Tab を何十回も押すことになる）。マウスでは動かさない
        if (on || e.detail !== 0) return toggle();
        flushSync(toggle);
        if (inScreenView) focusCanvasMode();
        else focusPreviewPane();
      }}
    >
      ▶ プレビュー
    </button>
  );
}
