import type { Project } from "@ui-editor/poc-model";
import { back, type RuntimeState } from "@ui-editor/poc-runtime";
import type { MouseEvent } from "react";
import { flushSync } from "react-dom";
import { firstScreen } from "../state/preview-sync";
import { useEditor } from "../state/store";
import { focusOutline, swallowEnterRepeat } from "../views/screen/outline-focus";
import { AppTools, useAppBands } from "./AppTools";
import { DeviceFrames } from "./DeviceFrames";
import { focusPreviewToggle, PREVIEW_HEADING_ID, PREVIEW_PANE_ID } from "./pane-focus";

/**
 * プレビュー（FR-RUN-01・02・06）の区画。ER・データ・フローのビューの右に出す（画面ビューでは、中央で動かす = Canvas.tsx）。
 * 最初の画面から始め、部品を押して遷移を辿る。ダイアログは画面の上に重ね、閉じると呼び出し元に戻る。
 * フロー図は同じランタイムの状態で現在地を強調する。
 */
export function PreviewPane() {
  const project = useEditor((s) => s.project);
  const runtime = useEditor((s) => s.runtime);
  const setRuntime = useEditor((s) => s.setRuntime);
  const restart = useEditor((s) => s.restartPreview);
  const toggle = useEditor((s) => s.togglePreview);
  const picking = useEditor((s) => s.picking);
  const setPicking = useEditor((s) => s.setPicking);
  const setRunning = useEditor((s) => s.setRunning);
  const openInScreenView = useEditor((s) => s.openInScreenView);
  const bands = useAppBands();
  if (!runtime) return null;
  const canBack = runtime.dialogs.length > 0 || runtime.history.length > 1;
  const goBack = () => setRuntime(back(project, runtime));
  const close = (e: MouseEvent) => {
    toggle(false);
    // キーボードで閉じたら（click の detail が 0）、開くボタンへ戻す
    if (e.detail === 0) focusPreviewToggle();
  };
  /** ここの中身を直しに行く: 画面ビューの中央を「選ぶ」にして開く。続きは、そこで選べる（「部品を選ぶ」は切に戻す）。 */
  const edit = (container: string, node?: string) => {
    flushSync(() => {
      setPicking(false);
      setRunning(false);
      openInScreenView(container, node);
    });
    // 画面ビューではこの区画が消えるので、フォーカスは開いた画面の木へ移す
    focusOutline();
    swallowEnterRepeat();
  };

  return (
    <aside className="preview-pane" id={PREVIEW_PANE_ID} aria-label="プレビュー">
      {/*
        1 段目は見出し・移動（戻る・最初から）・「部品を選ぶ」・×（いつも右端）、2 段目はデータの操作とログ（下のパネルに出す）。
        Tab の順は × → 1 段目 → 2 段目（× だけ見た目より先。開いてすぐ閉じられるように）。
      */}
      <div className="preview-toolbar">
        <div className="preview-toolbar-head">
          {/* tabIndex: キーボードで開いたときにフォーカスを受ける（Tab の順には入れない。区画そのものには付けない → pane-focus.ts） */}
          <strong id={PREVIEW_HEADING_ID} tabIndex={-1}>
            プレビュー
          </strong>
          {/* × は DOM では見出しのすぐ後（区画に入って Tab 1 回で届く）。見た目は CSS の order で 1 段目の右端 */}
          <button
            className="link close"
            onClick={close}
            aria-label="プレビューを閉じる"
            title="プレビューを閉じる（状態は残り、もう一度開くと続きから動かせる）"
          >
            ×
          </button>
          <div className="preview-toolbar-nav">
            <button
              onClick={goBack}
              disabled={!canBack}
              aria-label="戻る"
              title="前の画面に戻る（ダイアログが開いていれば閉じる）"
            >
              ← 戻る
            </button>
            <button
              onClick={restart}
              title="最初の画面からやり直す（プレビューで変えたデータ・選択・入力も元に戻る）"
            >
              最初から
            </button>
            <button
              aria-pressed={picking}
              title="入にしてプレビューの中を押すと、アクションを動かす代わりに、その部品を画面ビューで選ぶ（1 つ選ぶか、Esc で切に戻る）"
              onClick={() => setPicking(!picking)}
            >
              部品を選ぶ
            </button>
          </div>
        </div>
        <div className="preview-toolbar-ops">
          <AppTools />
        </div>
      </div>
      {/* 帯は装置の枠の外（中身と一緒に流れない）。出ている間だけ枠が低くなる */}
      {bands.length > 0 && <div className="preview-bands">{bands}</div>}
      <DeviceFrames
        project={project}
        runtime={runtime}
        onRuntime={setRuntime}
        empty={<p className="muted">{noScreenText(project, runtime)}</p>}
        picking={picking}
        onPick={edit}
        // × は最前面のダイアログにだけ出る（生成したアプリのダイアログの × と同じく、キャンセルで閉じる）
        onClose={goBack}
        // 名前に「編集」「ダイアログ」などを入れない（QA は、フレームの中のボタンをそれらの部分一致で引く）
        link={(frame) => ({
          label: "画面ビューで開く",
          title: "画面ビューで開く（ここの中身を直しに行く）",
          onClick: () => edit(frame.container),
        })}
      />
    </aside>
  );
}

/** 画面の層に出すフレームが無いときの文。 */
function noScreenText(project: Project, runtime: RuntimeState): string {
  // 「ここからプレビュー」でダイアログから始めた: 下の画面は無い
  if (runtime.dialogs.length > 0) return "下の画面はありません（このダイアログだけを開いています）";
  return firstScreen(project) !== undefined
    ? "表示する画面がありません（「最初から」で最初の画面から始められます）"
    : "最初の画面がありません（フローで画面を作ってください）";
}
