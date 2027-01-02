import type { ContainerRef, Node, Project } from "@ui-editor/poc-model";
import { back, currentFrame, type RuntimeState } from "@ui-editor/poc-runtime";
import { Fragment, useLayoutEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import { AppTools, useAppBands } from "../../preview/AppTools";
import { DeviceFrames } from "../../preview/DeviceFrames";
import { focusCanvasMode } from "../../preview/pane-focus";
import { PreviewBand } from "../../preview/PreviewBand";
import { sampleKey, sampleName, type SampleRecords } from "../../preview/sample-record";
import { canvasWhere, openingRuntime, recordGone, returnTo } from "../../state/canvas";
import { useEditor } from "../../state/store";
import { Crumbs } from "./Crumbs";
import { focusOutline, focusSelectedRow, swallowEnterRepeat } from "./outline-focus";

const KINDS = { screen: "画面", dialog: "ダイアログ" } as const;

/**
 * 画面ビューの中央: 編集中の画面・ダイアログを、「表示するデータ」で描く。
 *
 * 「選ぶ」の間は、押すとその部品を選ぶ（アプリは動かない。右クリックなら、部品のメニューも開く）。「動かす」にすると、見えている状態から、アプリとして動く
 * （動くのはストアの runtime = ほかのビューの区画と同じアプリ）。「選ぶ」に戻しても、動かした状態のまま残る
 * （開いたダイアログや入力中の画面の部品を、そのまま選んで直せる）。何を出すかは state/canvas.ts が決める。
 *
 * 「動かす」の間は、3 つの合図で知らせる: 切り替えの色・枠の色・ステータスバーの色と文。
 */
export function Canvas({
  project,
  info,
  trail,
  selectedNode,
  sample,
  sampleId,
  onMenu,
}: {
  project: Project;
  info: ContainerRef;
  /** 選んでいる部品までの道のり（選んでいなければ空）。 */
  trail: readonly Node[];
  selectedNode: string | undefined;
  /** 「表示するデータ」に選べるレコード（レコードを受け取らない画面なら undefined）。 */
  sample: SampleRecords | undefined;
  /** 選んでいるレコード（主キー。"" はレコードなし）。 */
  sampleId: string;
  /** 部品のメニューを開く（開く部品は、先に選んである）。 */
  onMenu: (container: string, node: string, box: DOMRect) => void;
}) {
  const c = info.container;
  const kind = KINDS[info.kind];
  const select = useEditor((s) => s.select);
  const samples = useEditor((s) => s.samples);
  const setSample = useEditor((s) => s.setSample);
  const running = useEditor((s) => s.running);
  const setRunning = useEditor((s) => s.setRunning);
  const live = useEditor((s) => (s.canvasLive ? s.runtime : null));
  const operate = useEditor((s) => s.operateCanvas);
  const restart = useEditor((s) => s.restartCanvas);
  const appBands = useAppBands();
  const opening = useMemo(() => openingRuntime(project, c.id, samples), [project, c.id, samples]);
  const handoff = useFocusHandoff();
  const runtime = live ?? opening;
  if (!runtime) return null;

  const advance = (next: RuntimeState | undefined) => next && operate(runtime, next);
  const comeBack = () => advance(returnTo(project, runtime, c.id, samples));
  const where = canvasWhere(project, runtime, c.id);
  const choose = (container: string, node?: string) =>
    select(
      node === undefined ? { kind: "container", id: container } : { kind: "node", container, node },
    );

  const bands = [
    // 「動かす」の間は出さない（画面を移るたびに枠が上下に動くので。どの画面かは、枠の中の帯に出ている）
    where.at === "away" && !running && (
      <PreviewBand
        key="away"
        tone="info"
        text={`${KINDS[where.kind]}「${where.name}」を表示中`}
        title={`動かして、${KINDS[where.kind]}「${where.name}」へ進んだままです`}
        action={{
          label: `編集中の${kind}に戻る`,
          title: `「${c.name}」の表示に戻る（動かして変えたデータは残る）`,
          onClick: comeBack,
        }}
      />
    ),
    where.at === "closed" && (
      <PreviewBand
        key="closed"
        tone="info"
        text="ダイアログを閉じました"
        action={{
          label: "もう一度開く",
          title: `「${c.name}」をもう一度開く（動かして変えたデータは残る）`,
          onClick: comeBack,
        }}
      />
    ),
    // 編集中の画面に居るのに、受け取ったレコードが、動かした操作（削除）で無くなっている: 値が空で出る
    recordGone(project, runtime, c.id, sample) && (
      <PreviewBand
        key="gone"
        tone="warn"
        text="このプレビューで削除済みのレコードです"
        title="ここに表示するレコードは、動かした中の操作で削除されています（サンプルデータには残っています）。そのため、値が空で表示されます"
        action={{
          label: "最初の状態に戻す",
          title: `「${c.name}」を開いた直後に戻す（動かして変えたデータも元に戻る）`,
          onClick: restart,
        }}
      />
    ),
    ...(live ? appBands : []),
  ].filter(Boolean);

  return (
    <section
      className={running ? "canvas running" : "canvas"}
      aria-label="この画面のプレビュー"
      {...handoff}
    >
      <div className="canvas-heading">
        <h3>
          <span className={`kind-badge kind-${info.kind}`}>{kind}</span>{" "}
          {/* 部品を選んでいる間は、押すと画面（ダイアログ）だけを選ぶ（パンくずの先頭） */}
          {trail.length > 0 ? (
            <button
              className="link heading-name"
              title={`部品の選択を外して、${kind}「${c.name}」を選ぶ（${kind}の設定が右に出る）`}
              onClick={() => choose(c.id)}
            >
              {c.name}
            </button>
          ) : (
            <span className="heading-name" title={c.name}>
              {c.name}
            </span>
          )}{" "}
          <code className="muted" title={c.id}>
            {c.id}
          </code>
        </h3>
        <Crumbs trail={trail} onSelect={(node) => choose(c.id, node)} />
      </div>
      <div className="canvas-tools">
        <div className="canvas-mode" role="group" aria-label="中央を押したときの動き">
          <button
            aria-pressed={!running}
            title="中を押すと、その部品を選ぶ（アプリは動かない）"
            onClick={() => setRunning(false)}
          >
            選ぶ
          </button>
          <button
            aria-pressed={running}
            title="見えている状態から、アプリとして動かす（Esc で「選ぶ」に戻る。一覧・中身・右の設定は、動かしたまま使える）"
            onClick={() => setRunning(true)}
          >
            動かす
          </button>
        </div>
        {/* key: モードを替えたとき、別の道具に同じ要素を使い回さない（フォーカスが、意味の違うボタンに残らないように） */}
        {running ? (
          <Fragment key="running">
            <button
              onClick={() => advance(back(project, runtime))}
              disabled={runtime.dialogs.length === 0 && runtime.history.length < 2}
              aria-label="戻る"
              title="前の画面に戻る（ダイアログが開いていれば閉じる）"
            >
              ← 戻る
            </button>
            <button
              onClick={restart}
              title={`「${c.name}」を開いた直後からやり直す（動かして変えたデータ・選択・入力も元に戻る）`}
            >
              最初から
            </button>
            <AppTools />
          </Fragment>
        ) : live ? (
          <Fragment key="kept">
            <span className="muted small">動かした状態のまま</span>
            <button
              onClick={restart}
              title={`「${c.name}」を開いた直後に戻す（動かして変えたデータ・選択・入力も元に戻る）`}
            >
              最初の状態に戻す
            </button>
          </Fragment>
        ) : (
          sample && (
            <label className="sample-data">
              <span>表示するデータ</span>
              <select
                aria-label="表示するデータ"
                title={`この${kind}が受け取るレコード。式の結果も、このデータで出す`}
                value={sampleId}
                onChange={(e) => setSample(c.id, e.target.value)}
              >
                <option value="">（レコードなし・作成）</option>
                {sample.records.map((r) => {
                  const key = sampleKey(sample, r);
                  return (
                    <option key={key} value={key}>
                      {sampleName(sample, r)}
                    </option>
                  );
                })}
              </select>
            </label>
          )
        )}
      </div>
      {bands.length > 0 && <div className="preview-bands">{bands}</div>}
      <DeviceFrames
        project={project}
        runtime={runtime}
        onRuntime={advance}
        // 編集中のダイアログを閉じた（下の画面が無い）。開き直すのは上の帯から
        empty={
          !currentFrame(runtime) && <p className="muted">上の「もう一度開く」で開き直せます</p>
        }
        selected={(container) => (container === c.id ? selectedNode : undefined)}
        picking={!running}
        onPick={(container, node) => {
          // 選んだ部品の行へフォーカスも移す（続けて ↑ ↓ で隣の部品、Enter でパネルの欄、Delete で削除）
          flushSync(() => choose(container, node));
          focusSelectedRow();
          swallowEnterRepeat();
        }}
        onMenu={(container, node, box) => {
          flushSync(() => choose(container, node));
          onMenu(container, node, box);
        }}
        onClose={running ? () => advance(back(project, runtime)) : undefined}
        link={(frame) =>
          frame.container === c.id
            ? undefined
            : {
                label: `この${KINDS[frame.kind]}を編集`,
                title: `編集する${KINDS[frame.kind]}を、ここに出ているものに替える（表示はこのまま）`,
                onClick: () => {
                  flushSync(() => {
                    setRunning(false);
                    choose(frame.container);
                  });
                  // このボタンは消えるので、開いた画面の木へ移す
                  focusOutline();
                  swallowEnterRepeat();
                },
              }
        }
      />
    </section>
  );
}

/**
 * 見出し・道具・帯のボタンは、押すと（Esc でモードを替えても）自分が消えるものがある。フォーカスを持ったまま消えたら、
 * body に落とさずに「選ぶ｜動かす」へ移す。返すものを、中央の要素に付ける。
 * 枠の中（アプリの部品）では何もしない: 画面が替わった後の Tab は、替わった画面の先頭から続く。
 */
function useFocusHandoff() {
  const last = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!last.current || last.current.isConnected) return;
    last.current = null;
    if (document.activeElement === document.body) focusCanvasMode();
  });
  return {
    onFocus: (e: { target: Element }) => {
      last.current = e.target.closest(".preview-device") ? null : e.target;
    },
  };
}
