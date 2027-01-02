import { findContainer, formatPath, type Issue, type Project } from "@ui-editor/poc-model";
import {
  back,
  currentFrame,
  fireEvent,
  scopeFor,
  type Frame,
  type RuntimeState,
} from "@ui-editor/poc-runtime";
import type { MouseEvent } from "react";
import { firstScreen, previewStale, promotionErrors } from "../state/preview-sync";
import { useEditor, useEditorStore, useScreenPlace } from "../state/store";
import { failureText } from "./failure";
import { frameBand } from "./frame-band";
import { NodeMarks } from "./NodeMarks";
import { NodeView, type Fire } from "./NodeView";
import { focusPreviewToggle, PREVIEW_HEADING_ID, PREVIEW_PANE_ID } from "./pane-focus";
import { PreviewBand } from "./PreviewBand";

/**
 * プレビュー（FR-RUN-01・02・06）。最初の画面から始め、部品を押して遷移を辿る。
 * ダイアログは画面の上に重ね、閉じると呼び出し元に戻る。フロー図は同じランタイムの状態で現在地を強調する。
 *
 * 装置の枠（.preview-device）はスクロールしない。画面のフレームはその中の層（.preview-scroll）で送り、
 * ダイアログの暗幕は枠いっぱいに重ねる（下へ送ってから開いたダイアログも、見えている枠の中央に出る）。
 *
 * 実行状態はサンプルデータの写しで動く。写した後にサンプルデータが変わったら、ストアが追いかける（state/preview-sync.ts）。
 * 区画もデータを変えていて追いかけられないときと、アクションが失敗したときは、ツールバーと装置の枠の間に帯で知らせる。
 */
export function PreviewPane() {
  const store = useEditorStore();
  const project = useEditor((s) => s.project);
  const runtime = useEditor((s) => s.runtime);
  const setRuntime = useEditor((s) => s.setRuntime);
  const edit = useEditor((s) => s.edit);
  const setNotice = useEditor((s) => s.setNotice);
  const requestConfirm = useEditor((s) => s.requestConfirm);
  const restart = useEditor((s) => s.restartPreview);
  const resetData = useEditor((s) => s.resetPreviewData);
  const reloadData = useEditor((s) => s.reloadPreviewData);
  const base = useEditor((s) => s.previewBase);
  const failure = useEditor((s) => s.previewFailure);
  const dismissFailure = useEditor((s) => s.dismissPreviewFailure);
  const unread = useEditor((s) => s.previewUnread);
  const showLog = useEditor((s) => s.previewLogOpen);
  const setShowLog = useEditor((s) => s.setPreviewLogOpen);
  const toggle = useEditor((s) => s.togglePreview);
  const picking = useEditor((s) => s.picking);
  const setPicking = useEditor((s) => s.setPicking);
  const openInScreenView = useEditor((s) => s.openInScreenView);
  // 選択の枠を出すのは、画面ビューを開いている間（木で選んだ部品が見えているとき）だけ
  const inScreenView = useEditor((s) => s.view === "screen");
  const place = useScreenPlace();
  if (!runtime) return null;
  const screen = runtime.history.at(-1);
  const top = currentFrame(runtime);
  const canBack = runtime.dialogs.length > 0 || runtime.history.length > 1;
  const goBack = () => setRuntime(back(project, runtime));
  // サンプルデータが、区画が読んだ後に変わっていて、区画も自分の変更を持っている（どちらを残すかは利用者が決める）
  const stale = previewStale(project, runtime, base);
  /**
   * 区画のデータをサンプルデータにする。ボタンを押したときと、確認で「置き換える」を押したときの両方で、
   * その時点のストアの状態を読んで決める（確認を開いている間も、キーボードでは後ろの区画やエンティティの定義を
   * 変えられる。確認を開いた時点のデータを閉じ込めると、古いデータ・古い形で置き換えてしまう）。
   */
  const saveData = (confirmed = false) => {
    const now = store.getState();
    // 置き換えるものが無い（確認の後ろで「読み直す」「データをリセット」を押した）: 何もしない。
    // edit は何も変わらなくても true を返すので、ここで抜けないと「置き換えました」と言ってしまう
    if (!now.runtime || now.runtime.data === now.project.data) return;
    const data = now.runtime.data;
    const staleNow = previewStale(now.project, now.runtime, now.previewBase);
    // 区画が読んだ後にエンティティの定義が変わっていると（属性・エンティティの id を変えた・属性を消した）、区画のデータは
    // 古い形のまま。入れるとサンプルデータが検証エラーになるので、置き換えずに理由と戻し方を知らせる（確認も出さない）
    const misfit = promotionErrors(now.project, data);
    if (misfit.length > 0) {
      // 今の区画のデータと定義についての知らせ。どちらかが変わったら（読み直す・データをリセット・定義を戻す）消える
      setNotice({ kind: "error", text: misfitText(misfit, staleNow), about: "preview-data" });
      return;
    }
    // 区画が読んだ後のサンプルデータの変更（データビューでの編集など）を上書きするので、先に確かめる
    if (staleNow && !confirmed) {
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
  const close = (e: MouseEvent) => {
    toggle(false);
    // キーボードで閉じたら（click の detail が 0）、開くボタンへ戻す
    if (e.detail === 0) focusPreviewToggle();
  };
  /** フレームに重ねる層（選択の枠・「部品を選ぶ」の面）。どちらも要らない間は置かない。 */
  const marks = (frame: Frame) => {
    const selected = inScreenView && place?.container === frame.container ? place.node : undefined;
    if (selected === undefined && !picking) return null;
    return (
      <NodeMarks
        project={project}
        container={frame.container}
        selected={selected}
        picking={picking}
        // 区画から選んだら、画面ビューを開いてその画面・部品を選ぶ
        onPick={(node) => openInScreenView(frame.container, node)}
      />
    );
  };
  /** 最前面のフレームの帯に出す「画面ビューで開く」。 */
  const openTop = (frame: Frame) =>
    top === frame ? () => openInScreenView(frame.container) : undefined;

  return (
    <aside className="preview-pane" id={PREVIEW_PANE_ID} aria-label="プレビュー">
      {/*
        1 段目は見出し・移動（戻る・最初から）・「部品を選ぶ」・×（いつも右端）、2 段目はデータの操作とログ。
        Tab の順は × → 1 段目 → 2 段目（× だけ見た目より先。開いてすぐ閉じられるように）。
        ボタンの名前は QA・テストが使うので変えない（見える文字を縮めたものは aria-label に元の名前）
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
              title="入にすると、プレビューの中を押したときに、アクションを動かす代わりにその部品を画面ビューで選ぶ（Esc で切に戻る）"
              onClick={() => setPicking(!picking)}
            >
              部品を選ぶ
            </button>
          </div>
        </div>
        <div className="preview-toolbar-ops">
          <button
            onClick={resetData}
            title="プレビューで変えたデータを、今のサンプルデータに戻す（選択も外れる。画面はそのまま）"
          >
            データをリセット
          </button>
          <button
            className="preview-save-data"
            disabled={runtime.data === project.data}
            aria-label="このデータをサンプルデータにする"
            title="プレビューで変えたデータを、プロジェクトのサンプルデータとして保存する（元に戻すで戻せる）。データを変えるまでは押せない"
            onClick={() => saveData()}
          >
            サンプルデータにする
          </button>
          {/* 未読の失敗の印は CSS の点で描く（文字も幅も変えない。名前は「ログ（n）」のまま） */}
          <button
            className={unread && !showLog ? "preview-log-toggle has-unread" : "preview-log-toggle"}
            aria-pressed={showLog}
            title={`実行したアクションとデータの変化の記録を開く・閉じる${unread && !showLog ? "（まだ見ていない失敗があります）" : ""}`}
            onClick={() => setShowLog(!showLog)}
          >
            ログ（{runtime.log.length}）
          </button>
        </div>
      </div>
      {(stale || failure.length > 0) && (
        // 帯は装置の枠の外（中身と一緒に流れない）。出ている間だけ枠が低くなる
        <div className="preview-bands">
          {stale && (
            <PreviewBand
              tone="warn"
              text="サンプルデータが変わりました"
              title="サンプルデータが、このプレビューが読み込んだ後に変わりました（データビューでの編集・元に戻すなど）。プレビューは自分で変えたデータを持っているので、そのまま動かしています"
              action={{
                label: "読み直す",
                title:
                  "プレビューのデータを、今のサンプルデータに置き換える（プレビューで変えたデータは無くなる。画面・選択・入力中の値はそのまま）",
                onClick: reloadData,
              }}
            />
          )}
          {failure.length > 0 && (
            <PreviewBand
              tone="failure"
              text={failureText(failure)}
              title={failure.join("\n")}
              onDismiss={dismissFailure}
            />
          )}
        </div>
      )}
      <div className="preview-device">
        <div className="preview-scroll">
          {screen ? (
            <>
              <FrameView
                project={project}
                runtime={runtime}
                frame={screen}
                active={top === screen}
                onRuntime={setRuntime}
                onOpenInScreen={openTop(screen)}
              />
              {marks(screen)}
            </>
          ) : (
            <p className="muted">{noScreenText(project, runtime)}</p>
          )}
        </div>
        {runtime.dialogs.map((d) => (
          <div className="preview-dialog-backdrop" key={d.id}>
            <div className="preview-dialog" role="dialog" aria-label={nameOf(project, d.container)}>
              <FrameView
                project={project}
                runtime={runtime}
                frame={d}
                active={top === d}
                onRuntime={setRuntime}
                // × は最前面のダイアログにだけ出す（生成したアプリのダイアログの × と同じく、キャンセルで閉じる）
                onClose={top === d ? goBack : undefined}
                onOpenInScreen={openTop(d)}
              />
              {marks(d)}
            </div>
          </div>
        ))}
      </div>
      {showLog && <LogView runtime={runtime} />}
    </aside>
  );
}

/**
 * 1 つの画面・ダイアログ（フレーム）を描く。部品を押すと fireEvent の結果を onRuntime に渡す。
 * 上の帯（.pv-frame-title）はエディタ側の枠で、名前と渡されたパラメータを 1 行で出す（frame-band.ts）。
 */
export function FrameView({
  project,
  runtime,
  frame,
  active,
  onRuntime,
  onClose,
  onOpenInScreen,
}: {
  project: Project;
  runtime: RuntimeState;
  frame: Frame;
  active: boolean;
  onRuntime: (runtime: RuntimeState) => void;
  /** 帯の右端の ×（渡したときだけ出す）。 */
  onClose?: (() => void) | undefined;
  /** 帯の右の「画面ビューで開く」（渡したときだけ出す。区画の最前面のフレーム用）。 */
  onOpenInScreen?: (() => void) | undefined;
}) {
  const ref = findContainer(project, frame.container);
  if (!ref) {
    return (
      // 消したのか id を変えたのかは、ここからは分からない（どちらでも、実行状態は古い id を持ったまま）
      <p className="pv-error">
        {`「${frame.container}」が見つかりません（id を変えたか、削除しました）。「最初から」でやり直してください。`}
      </p>
    );
  }
  const fire: Fire = (node, event, payload, locals) => {
    // 古い（奥の）フレームは押せない
    if (!active) return;
    onRuntime(fireEvent(project, runtime, { frameId: frame.id, node, event, payload, locals }));
  };
  const scope = scopeFor(project, runtime, frame);
  const band = frameBand(frame.params, ref.container.params);
  return (
    <section
      className={`pv-frame pv-frame-${ref.kind}`}
      aria-label={`${ref.kind === "screen" ? "画面" : "ダイアログ"}: ${ref.container.name}`}
    >
      <header className="pv-frame-title">
        <span className={`kind-badge kind-${ref.kind}`}>
          {ref.kind === "screen" ? "画面" : "ダイアログ"}
        </span>
        <span className="pv-frame-name" title={ref.container.name}>
          {ref.container.name}
        </span>
        {band.chips.length > 0 && (
          // 札は 1 行に収め、入らない分は省略する（全文は title）
          <span className="pv-frame-params" title={band.chips.map((c) => c.full).join("\n")}>
            {band.chips.map((c) => (
              <code key={c.name} className="pv-frame-param" title={c.full}>
                {c.text}
              </code>
            ))}
          </span>
        )}
        {band.missing.length > 0 && (
          // 帯が狭いと省略されるので、title は本文（どのパラメータか）から始める
          <span
            className="pv-frame-missing"
            title={`${missingText(band.missing)}。必須のパラメータに値が入っていません。ここへ来る遷移の「渡す値」（「この画面のプレビュー」では「表示するデータ」）を確かめてください`}
          >
            {missingText(band.missing)}
          </span>
        )}
        {onOpenInScreen && (
          // 名前に「編集」「ダイアログ」などを入れない（QA は、フレームの中のボタンをそれらの部分一致で引く）。
          // 区画が狭い間は記号だけを出す（名前は aria-label と title）
          <button
            className="link pv-frame-open"
            onClick={onOpenInScreen}
            aria-label="画面ビューで開く"
            title="画面ビューで開く（ここの中身を直しに行く）"
          >
            <span aria-hidden="true">↗</span>
            <span className="pv-frame-open-text">画面ビューで開く</span>
          </button>
        )}
        {onClose && (
          <button
            className="link close pv-frame-close"
            onClick={onClose}
            aria-label="閉じる"
            title="閉じる（キャンセルと同じ。生成したアプリの × と同じ動き）"
          >
            ×
          </button>
        )}
      </header>
      <div className="pv-frame-body">
        {ref.container.root ? (
          <NodeView node={ref.container.root} ctx={{ project, runtime, scope, fire }} />
        ) : (
          <p className="muted">
            {
              "中身がありません（画面ビューの「＋ 部品を追加…」で部品を足すか、フロー図で遷移を引くと仮のボタンが置かれます）"
            }
          </p>
        )}
      </div>
    </section>
  );
}

function LogView({ runtime }: { runtime: RuntimeState }) {
  return (
    <ol className="preview-log" aria-label="ログ" reversed>
      {[...runtime.log].reverse().map((l) => (
        <li key={l.seq} className={`log-${l.level}`}>
          {l.container && <code className="muted">{l.container}</code>} {l.message}
        </li>
      ))}
    </ol>
  );
}

function nameOf(project: Project, id: string): string {
  return findContainer(project, id)?.container.name ?? id;
}

const missingText = (missing: readonly string[]) => `${missing.join("・")} が渡されていません`;

/**
 * 区画のデータをサンプルデータにできないときの知らせ（promotionErrors）。合わない所の例と、先にすることを言う。
 * 帯（サンプルデータが変わりました）が出ていればその「読み直す」、出ていなければ「データをリセット」
 * （どちらも、区画のデータを今のサンプルデータにする）。
 */
function misfitText(errors: readonly Issue[], stale: boolean): string {
  const first = errors[0]!;
  const more = errors.length > 1 ? `。ほか ${errors.length - 1} 件` : "";
  const how = stale
    ? "先に、プレビューの帯の「読み直す」で今のサンプルデータを読み込んでください"
    : "先に、プレビューの「データをリセット」で今のサンプルデータに戻してください";
  return `サンプルデータにできません。プレビューのデータが、今のエンティティの定義に合いません（${formatPath(first.path)}: ${first.message}${more}）。${how}（プレビューで変えたデータは無くなります）`;
}

/** 画面の層に出すフレームが無いときの文。 */
function noScreenText(project: Project, runtime: RuntimeState): string {
  // 「ここからプレビュー」でダイアログから始めた: 下の画面は無い
  if (runtime.dialogs.length > 0) return "下の画面はありません（このダイアログだけを開いています）";
  return firstScreen(project) !== undefined
    ? "表示する画面がありません（「最初から」で最初の画面から始められます）"
    : "最初の画面がありません（フローで画面を作ってください）";
}
