import { formatPath, type Issue } from "@ui-editor/poc-model";
import type { ReactElement } from "react";
import { togglePanelFrom } from "../components/panel/panel-focus";
import { previewStale, promotionErrors } from "../state/preview-sync";
import { useEditor, useEditorStore } from "../state/store";
import { failureText } from "./failure";
import { PreviewBand } from "./PreviewBand";

/**
 * 動いているアプリ（ストアの runtime）のデータの操作とログのボタン。区画と、画面ビューの中央（「動かす」の間）で使う。
 * ボタンの名前は QA・テストが使うので変えない（見える文字を縮めたものは aria-label に元の名前）。
 */
export function AppTools() {
  const store = useEditorStore();
  const unchanged = useEditor((s) => s.runtime?.data === s.project.data);
  const logged = useEditor((s) => s.runtime?.log.length ?? 0);
  const edit = useEditor((s) => s.edit);
  const setNotice = useEditor((s) => s.setNotice);
  const requestConfirm = useEditor((s) => s.requestConfirm);
  const resetData = useEditor((s) => s.resetPreviewData);
  const showLog = useEditor((s) => s.panelTab === "log");
  const unread = useEditor((s) => s.previewUnread) && !showLog;
  const togglePanel = useEditor((s) => s.togglePanel);
  /**
   * プレビューのデータをサンプルデータにする（サンプルデータが後から変わっていれば、確かめてから = `confirmed`）。
   */
  const saveData = (confirmed = false) => {
    const now = store.getState();
    if (!now.runtime) return;
    const data = now.runtime.data;
    const stale = previewStale(now.project, now.runtime, now.previewBase);
    // プレビューが読んだ後にエンティティの定義が変わっていると（属性・エンティティの id を変えた・属性を消した）、プレビューの
    // データは古い形のまま。入れるとサンプルデータが検証エラーになるので、置き換えずに理由と戻し方を知らせる（確認も出さない）
    const misfit = promotionErrors(now.project, data);
    if (misfit.length > 0) {
      // 今のプレビューのデータと定義についての知らせ。どちらかが変わったら（読み直す・データをリセット・定義を戻す）消える
      setNotice({ kind: "error", text: misfitText(misfit, stale), about: "preview-data" });
      return;
    }
    // プレビューが読んだ後のサンプルデータの変更（データビューでの編集など）を上書きするので、先に確かめる
    if (stale && !confirmed) {
      requestConfirm(
        "サンプルデータは、このプレビューが読み込んだ後に変わっています。プレビューのデータで置き換えると、その変更は無くなります。置き換えますか？（元に戻すで戻せます）",
        "置き換える",
        () => saveData(true),
      );
      return;
    }
    // ● が付くだけだと何が起きたか分からないので、結果と戻し方を知らせる
    if (edit("プレビューのデータをサンプルデータにする", (d) => void (d.data = data)))
      setNotice({ kind: "info", text: "サンプルデータを置き換えました（元に戻すで戻せます）" });
  };
  return (
    <>
      <button
        onClick={resetData}
        title="プレビューで変えたデータを、今のサンプルデータに戻す（選択も外れる。画面はそのまま）"
      >
        データをリセット
      </button>
      <button
        className="preview-save-data"
        disabled={unchanged}
        aria-label="このデータをサンプルデータにする"
        title="プレビューで変えたデータを、プロジェクトのサンプルデータとして保存する（元に戻すで戻せる）。データを変えるまでは押せない"
        onClick={() => saveData()}
      >
        サンプルデータにする
      </button>
      {/* 未読の失敗の印は CSS の点で描く（文字も幅も変えない。名前は「ログ（n）」のまま） */}
      <button
        className={unread ? "preview-log-toggle has-unread" : "preview-log-toggle"}
        aria-pressed={showLog}
        title={`実行したアクションとデータの変化の記録を、下のパネルに開く・閉じる${unread ? "（まだ見ていない失敗があります）" : ""}`}
        onClick={(e) => togglePanelFrom(e, () => togglePanel("log"))}
      >
        ログ（{logged}）
      </button>
    </>
  );
}

/**
 * 動いているアプリについての帯（サンプルデータが変わった・アクションが失敗した）。出すものが無ければ空。
 * 実行状態はサンプルデータの写しで動く。写した後にサンプルデータが変わったら、ストアが追いかける（state/preview-sync.ts）。
 * アプリもデータを変えていて追いかけられないときだけ、帯で知らせる（どちらを残すかは利用者が決める）。
 */
export function useAppBands(): ReactElement[] {
  const stale = useEditor((s) => !!s.runtime && previewStale(s.project, s.runtime, s.previewBase));
  const reloadData = useEditor((s) => s.reloadPreviewData);
  const failure = useEditor((s) => s.previewFailure);
  const dismissFailure = useEditor((s) => s.dismissPreviewFailure);
  const bands: ReactElement[] = [];
  if (stale)
    bands.push(
      <PreviewBand
        key="stale"
        tone="warn"
        text="サンプルデータが変わりました"
        title="サンプルデータが、このプレビューが読み込んだ後に変わりました（データビューでの編集・元に戻すなど）。プレビューは自分で変えたデータを持っているので、そのまま動かしています"
        action={{
          label: "読み直す",
          title:
            "プレビューのデータを、今のサンプルデータに置き換える（プレビューで変えたデータは無くなる。画面・選択・入力中の値はそのまま）",
          onClick: reloadData,
        }}
      />,
    );
  if (failure.length > 0)
    bands.push(
      <PreviewBand
        key="failure"
        tone="failure"
        text={failureText(failure)}
        title={failure.join("\n")}
        onDismiss={dismissFailure}
      />,
    );
  return bands;
}

/**
 * プレビューのデータをサンプルデータにできないときの知らせ（promotionErrors）。合わない所の例と、先にすることを言う。
 * 帯（サンプルデータが変わりました）が出ていればその「読み直す」、出ていなければ「データをリセット」
 * （どちらも、プレビューのデータを今のサンプルデータにする）。
 */
function misfitText(errors: readonly Issue[], stale: boolean): string {
  const first = errors[0]!;
  const more = errors.length > 1 ? `。ほか ${errors.length - 1} 件` : "";
  const how = stale
    ? "先に、プレビューの帯の「読み直す」で今のサンプルデータを読み込んでください"
    : "先に、プレビューの「データをリセット」で今のサンプルデータに戻してください";
  return `サンプルデータにできません。プレビューのデータが、今のエンティティの定義に合いません（${formatPath(first.path)}: ${first.message}${more}）。${how}（プレビューで変えたデータは無くなります）`;
}
