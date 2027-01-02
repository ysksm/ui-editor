import { flushSync } from "react-dom";
import { focusPreviewPane, PREVIEW_TOGGLE_ID } from "../preview/pane-focus";
import { useFileActions } from "../state/file-actions";
import { entryText } from "../state/history";
import { useEditor } from "../state/store";
import { unlessEditorModal } from "./form/draft";
import { useCommitField } from "./form/useCommitField";
import { MenuButton } from "./MenuButton";
import { PANEL_ID, togglePanelFrom } from "./panel/panel-focus";

/**
 * ヘッダー（1 段）。操作だけを置く。今の状態（ファイル名・保存していない変更・検証の件数・選んでいるもの）は、
 * 下端のステータスバーに出す（StatusBar.tsx）。
 */
export function Header() {
  const name = useEditor((s) => s.project.name);
  const edit = useEditor((s) => s.edit);
  const past = useEditor((s) => s.history.past);
  const future = useEditor((s) => s.history.future);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const historyOpen = useEditor((s) => s.panelTab === "history");
  const togglePanel = useEditor((s) => s.togglePanel);
  const previewOpen = useEditor((s) => s.previewOpen);
  const togglePreview = useEditor((s) => s.togglePreview);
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
              title: "別のファイルに保存する",
            },
          ]}
        />
        <button onClick={() => void actions.save(false)}>保存</button>
      </div>
      <div className="toolbar" role="toolbar" aria-label="コード">
        <button
          onClick={() => void actions.exportCode()}
          title="Vite + React + TypeScript のアプリとして書き出す（フォルダを選ぶ。選べないブラウザでは zip）"
        >
          コードを書き出す
        </button>
      </div>
      {/* モーダルが開いている間は、ボタンからも履歴を動かさない（ショートカットと同じ → draft.ts） */}
      <div className="toolbar" role="toolbar" aria-label="履歴">
        <button
          onClick={unlessEditorModal(undo)}
          disabled={past.length === 0}
          title={past.length ? `元に戻す: ${entryText(past.at(-1)!)}` : "元に戻す"}
        >
          ↶ 元に戻す
        </button>
        <button
          onClick={unlessEditorModal(redo)}
          disabled={future.length === 0}
          title={future.length ? `やり直す: ${entryText(future[0]!)}` : "やり直す"}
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
        className="preview-toggle"
        id={PREVIEW_TOGGLE_ID}
        aria-pressed={previewOpen}
        onClick={(e) => {
          // キーボードで開いたとき（click の detail が 0）は、区画の見出しへフォーカスを移す
          // （このボタンに残ると、区画の操作まで Tab を何十回も押すことになる）。マウスでは動かさない
          if (!previewOpen && e.detail === 0) {
            flushSync(() => togglePreview());
            focusPreviewPane();
          } else togglePreview();
        }}
      >
        ▶ プレビュー
      </button>
    </header>
  );
}
