import { flushSync } from "react-dom";
import { focusPreviewPane, PREVIEW_TOGGLE_ID } from "../preview/pane-focus";
import { useFileActions } from "../state/file-actions";
import { useEditor } from "../state/store";
import { unlessEditorModal } from "./form/draft";
import { useCommitField } from "./form/useCommitField";

export function Header() {
  const name = useEditor((s) => s.project.name);
  const edit = useEditor((s) => s.edit);
  const file = useEditor((s) => s.file);
  const dirty = useEditor((s) => s.dirty);
  const past = useEditor((s) => s.history.past);
  const future = useEditor((s) => s.history.future);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const issues = useEditor((s) => s.issues);
  const toggleIssues = useEditor((s) => s.toggleIssues);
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

  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.length - errors;

  return (
    <header className="header">
      <span className="brand">Original PoC</span>
      <input className="project-name" aria-label="プロジェクト名" {...nameField.inputProps} />
      <div className="toolbar" role="toolbar" aria-label="ファイル">
        <button onClick={actions.newProject}>新規</button>
        <button onClick={actions.open}>開く</button>
        <button onClick={actions.openExample}>題材を開く</button>
        <button onClick={() => void actions.save(false)}>保存</button>
        <button onClick={() => void actions.save(true)}>名前を付けて保存</button>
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
          title={past.length ? `元に戻す: ${past.at(-1)!.label}` : "元に戻す"}
        >
          ↶ 元に戻す
        </button>
        <button
          onClick={unlessEditorModal(redo)}
          disabled={future.length === 0}
          title={future.length ? `やり直す: ${future[0]!.label}` : "やり直す"}
        >
          ↷ やり直す
        </button>
      </div>
      {/* 右の組。幅が足りなければ、まとまって次の段の右端へ回る（「▶ プレビュー」と検証の件数を切らない） */}
      <div className="header-end">
        {/* 省略されるのはファイル名だけ（全文は title）。未保存の ● は隣の決まった場所に出して、いつも見せる */}
        <span
          className="file-name"
          title={
            file ? (file.handle ? `${file.name}（上書き保存できます）` : file.name) : undefined
          }
        >
          <span>{file?.name ?? "（未保存）"}</span>
        </span>
        <span className="dirty-slot">
          {dirty && (
            <span className="dirty" aria-label="未保存の変更あり" title="未保存の変更あり">
              ●
            </span>
          )}
        </span>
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
        <button
          className={`issues-badge ${errors ? "has-errors" : warnings ? "has-warnings" : ""}`}
          onClick={() => toggleIssues()}
          aria-label={`検証: エラー ${errors} 件・警告 ${warnings} 件`}
        >
          エラー {errors}・警告 {warnings}
        </button>
      </div>
    </header>
  );
}
