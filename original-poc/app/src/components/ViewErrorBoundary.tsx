import { Component, useLayoutEffect, useState, type ReactNode } from "react";
import { browserStorage, reloadKeepingWork, writeAutosave } from "../state/autosave";
import { entryText } from "../state/history";
import { useEditor, useEditorStore } from "../state/store";
import { unlessEditorModal } from "./form/draft";

/**
 * ビューが描画中に例外を投げても、エディタ全体を白くしない（ヘッダーとビュー切替は残り、メインに理由を出す）。
 * プロジェクトが変わったら（元に戻す・ほかの編集・開く）、描き直してみる。
 */
export function ViewErrorBoundary({ children }: { children: ReactNode }) {
  const project = useEditor((s) => s.project);
  return (
    <ErrorBoundary resetKey={project} fallback={(error) => <ViewError error={error} />}>
      {children}
    </ErrorBoundary>
  );
}

function ViewError({ error }: { error: Error }) {
  const store = useEditorStore();
  const past = useEditor((s) => s.history.past);
  const undo = useEditor((s) => s.undo);
  // 案内を出した時点で、今の内容を自動保存へ書いておく（自動保存は編集の少し後なので、その前に読み直しても残るように）。
  // 書けない環境（localStorage が使えない・容量超過）では、「復元されます」と案内しない
  const [kept, setKept] = useState(true);
  useLayoutEffect(() => setKept(writeAutosave(store, browserStorage())), [store]);
  return (
    <section className="view-error" role="alert" aria-label="ビューを表示できませんでした">
      <h2>このビューを表示できませんでした</h2>
      <pre className="view-error-reason">{error.message}</pre>
      <p>
        直前の編集が原因なら、「元に戻す」で表示できる状態に戻せます。作業中の内容は残っていて、ほかのビュー（左の切替）とファイルの操作（保存・開く）はそのまま使えます。
      </p>
      {kept ? (
        <p className="muted small">
          直らないときは再読み込みしてください（作業中の内容は自動保存から復元されますが、元に戻すの履歴は消えます）。
        </p>
      ) : (
        <p className="warn-text">
          このブラウザでは自動保存に書けないので、再読み込みすると、保存していない変更と元に戻すの履歴が消えます。直らないときは、先に「保存」でファイルに保存してから再読み込みし、「開く」でそのファイルを開いてください。
        </p>
      )}
      <div className="view-error-actions">
        {/* 確認（「再読み込み」が開く）の間は、後ろのこのボタンからも履歴を動かさない */}
        <button
          className="primary"
          onClick={unlessEditorModal(undo)}
          disabled={past.length === 0}
          title={
            past.length ? `元に戻す: ${entryText(past.at(-1)!)}` : "元に戻せる編集がありません"
          }
        >
          元に戻す
        </button>
        {/* 今の内容を自動保存へ書いてから読み直す。書けなければ、保存していない変更を捨ててよいか確かめる */}
        <button
          onClick={() => reloadKeepingWork(store, browserStorage(), () => window.location.reload())}
        >
          再読み込み
        </button>
      </div>
    </section>
  );
}

interface BoundaryProps {
  /** エラーを出している間にこれが変わったら、描き直してみる。 */
  resetKey: unknown;
  fallback: (error: Error) => ReactNode;
  children: ReactNode;
}

interface BoundaryState {
  error: Error | null;
}

/** エラー境界（クラスでしか書けない）。 */
class ErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidUpdate(prevProps: BoundaryProps, prevState: BoundaryState) {
    // 前からエラーを出していて resetKey が変わったときだけ消す
    // （React の key にすると、編集のたびにビューごと作り直されてフォーカスや図の状態が飛ぶ）
    if (prevState.error && this.state.error && prevProps.resetKey !== this.props.resetKey)
      this.setState({ error: null });
  }

  override render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children;
  }
}
