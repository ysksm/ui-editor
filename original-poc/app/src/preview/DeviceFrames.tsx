import { findContainer, type Project } from "@ui-editor/poc-model";
import {
  currentFrame,
  fireEvent,
  scopeFor,
  type Frame,
  type RuntimeState,
} from "@ui-editor/poc-runtime";
import type { ReactNode } from "react";
import { frameBand } from "./frame-band";
import { NodeMarks } from "./NodeMarks";
import { NodeView, type Fire } from "./NodeView";

/** フレームの帯の右に出すボタン（「画面ビューで開く」「この画面を編集」）。 */
export interface FrameLink {
  label: string;
  title: string;
  onClick: () => void;
}

/**
 * 装置の枠と、その中で動いているアプリ（プレビューの区画と、画面ビューの中央で共通）。
 * ダイアログは画面の上に重ねる。
 *
 * 装置の枠（.preview-device）はスクロールしない。画面のフレームはその中の層（.preview-scroll）で送り、
 * ダイアログの暗幕は枠いっぱいに重ねる（下へ送ってから開いたダイアログも、見えている枠の中央に出る）。
 * 下の画面が無いダイアログ（それだけを開いた）の背景には、`alone` を付ける。
 */
export function DeviceFrames({
  project,
  runtime,
  onRuntime,
  empty,
  selected,
  picking,
  onPick,
  onMenu,
  onClose,
  link,
}: {
  project: Project;
  runtime: RuntimeState;
  onRuntime: (runtime: RuntimeState) => void;
  /** 画面が無いときに、画面の層に出すもの。 */
  empty: ReactNode;
  /** そのフレームの画面で選んでいる部品（枠を出す）。 */
  selected?: ((container: string) => string | undefined) | undefined;
  /** 中を押したら、アクションを動かす代わりに部品を選ぶか。 */
  picking: boolean;
  onPick: (container: string, node: string) => void;
  /** 部品を選ぶ間に、中の部品を右クリックした。 */
  onMenu?: ((container: string, node: string, box: DOMRect) => void) | undefined;
  /** 最前面のダイアログを閉じる（渡したときだけ、帯に × を出す）。 */
  onClose?: (() => void) | undefined;
  /** 最前面のフレームの帯に出すボタン。 */
  link: (frame: Frame) => FrameLink | undefined;
}) {
  const screen = runtime.history.at(-1);
  const top = currentFrame(runtime);
  const view = (frame: Frame) => {
    const node = selected?.(frame.container);
    return (
      <>
        <FrameView
          project={project}
          runtime={runtime}
          frame={frame}
          active={top === frame}
          onRuntime={onRuntime}
          onClose={top === frame && frame !== screen ? onClose : undefined}
          link={top === frame ? link(frame) : undefined}
        />
        <NodeMarks
          project={project}
          container={frame.container}
          selected={node}
          picking={picking}
          onPick={(id) => onPick(frame.container, id)}
          onMenu={onMenu && ((id, box) => onMenu(frame.container, id, box))}
        />
      </>
    );
  };
  return (
    <div className="preview-device">
      {/* 画面を移ったら作り直す（先頭から見せる） */}
      <div className="preview-scroll" key={screen ? `${screen.id}:${screen.container}` : "none"}>
        {screen ? view(screen) : empty}
      </div>
      {runtime.dialogs.map((d, i) => (
        <div
          className={`preview-dialog-backdrop${!screen && i === 0 ? " alone" : ""}`}
          key={`${d.id}:${d.container}`}
        >
          <div
            className="preview-dialog"
            role="dialog"
            aria-label={findContainer(project, d.container)?.container.name ?? d.container}
          >
            {view(d)}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * 1 つの画面・ダイアログ（フレーム）を描く。部品を押すと fireEvent の結果を onRuntime に渡す。
 * 上の帯（.pv-frame-title）はエディタ側の枠で、名前と渡されたパラメータを 1 行で出す（frame-band.ts）。
 */
function FrameView({
  project,
  runtime,
  frame,
  active,
  onRuntime,
  onClose,
  link,
}: {
  project: Project;
  runtime: RuntimeState;
  frame: Frame;
  active: boolean;
  onRuntime: (runtime: RuntimeState) => void;
  /** 帯の右端の ×（渡したときだけ出す）。 */
  onClose: (() => void) | undefined;
  /** 帯の右のボタン（渡したときだけ出す）。 */
  link: FrameLink | undefined;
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
  const kind = ref.kind === "screen" ? "画面" : "ダイアログ";
  return (
    <section
      className={`pv-frame pv-frame-${ref.kind}`}
      aria-label={`${kind}: ${ref.container.name}`}
    >
      <header className="pv-frame-title">
        <span className={`kind-badge kind-${ref.kind}`}>{kind}</span>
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
            title={`${missingText(band.missing)}。必須のパラメータに値が入っていません。ここへ来る遷移の「渡す値」（画面ビューでは「表示するデータ」も）を確かめてください`}
          >
            {missingText(band.missing)}
          </span>
        )}
        {link && (
          // 枠が狭い間は記号だけを出す（名前は aria-label と title）
          <button
            className="link pv-frame-open"
            onClick={link.onClick}
            aria-label={link.label}
            title={link.title}
          >
            <span aria-hidden="true">↗</span>
            <span className="pv-frame-open-text">{link.label}</span>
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

const missingText = (missing: readonly string[]) => `${missing.join("・")} が渡されていません`;
