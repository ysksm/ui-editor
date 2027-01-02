import { listRecords } from "@ui-editor/poc-datastore";
import { findContainer, type ContainerKind, type Project } from "@ui-editor/poc-model";
import { currentFrame, startAt, type RuntimeState } from "@ui-editor/poc-runtime";
import {
  chosenSample,
  sampleKey,
  sampleParams,
  sampleRecords,
  type SampleRecords,
} from "../preview/sample-record";

/**
 * 画面ビューの中央（「この画面のプレビュー」）に何を出すか。純関数。
 *
 * - ふだん（「選ぶ」）は、開いている画面・ダイアログを「表示するデータ」で開いた直後の状態を出す。これは持たずに、
 *   そのつど作る（プロジェクトを直せば、そのまま変わる）。
 * - 「動かす」にすると、その状態からアプリ（ストアの runtime。ほかのビューの区画と同じもの）を始めて、中央に出す。
 *   「選ぶ」に戻しても、見えているものは変えない（動かした状態のまま、部品を選んで直せる）。
 */

/** 「表示するデータ」で選んだレコード（画面・ダイアログの id → 主キー。"" は「レコードなし」）。 */
export type SampleChoices = Readonly<Record<string, string>>;

/** その画面・ダイアログを、「表示するデータ」で開いた直後の実行状態。 */
export function openingRuntime(
  project: Project,
  container: string,
  choices: SampleChoices,
): RuntimeState | undefined {
  const c = findContainer(project, container)?.container;
  if (!c) return undefined;
  const sample = sampleRecords(project, c);
  return startAt(
    project,
    container,
    sampleParams(sample, chosenSample(sample, choices[container])),
  );
}

/** その画面・ダイアログが、アプリのいちばん手前に出ているか。 */
export function showsNow(runtime: RuntimeState | null, container: string): boolean {
  return runtime !== null && currentFrame(runtime)?.container === container;
}

/**
 * アプリが通ってきた（開いたまま持っている）画面・ダイアログまで戻した実行状態。持っていなければ undefined。
 * 上に開いたダイアログと、進んだ先は捨てる。選択・入力中の値・変えたデータはそのまま。
 * poc-runtime の back は使わない: ダイアログの「キャンセルしたとき」のアクションまで走ってしまう。
 */
export function backTo(runtime: RuntimeState, container: string): RuntimeState | undefined {
  const dialog = runtime.dialogs.findIndex((f) => f.container === container);
  if (dialog >= 0) return { ...runtime, dialogs: runtime.dialogs.slice(0, dialog + 1) };
  const screen = runtime.history.findLastIndex((f) => f.container === container);
  if (screen >= 0)
    return { ...runtime, history: runtime.history.slice(0, screen + 1), dialogs: [] };
  return undefined;
}

/**
 * その画面・ダイアログの表示へ戻す（「編集中の画面に戻る」「もう一度開く」）。動かして変えたデータは残す。
 * アプリがまだ持っていれば、そこまで戻す（backTo）。持っていなければ、データだけ引き継いで開き直す。
 */
export function returnTo(
  project: Project,
  runtime: RuntimeState,
  container: string,
  choices: SampleChoices,
): RuntimeState | undefined {
  return (
    backTo(runtime, container) ??
    openingRuntime({ ...project, data: runtime.data }, container, choices)
  );
}

/** アプリが持っている画面・ダイアログが、プロジェクトから無くなったか（消した・id を変えた）。 */
export function lostFrame(project: Project, runtime: RuntimeState): boolean {
  return [...runtime.history, ...runtime.dialogs].some((f) => !findContainer(project, f.container));
}

/** アプリが、編集中の画面・ダイアログから見て、今どこを表示しているか。 */
export type CanvasWhere =
  /** 編集中の画面・ダイアログ。 */
  | { at: "here" }
  /** アプリの中で進んだ、別の画面・ダイアログ。 */
  | { at: "away"; kind: ContainerKind; name: string }
  /** 表示するものが無い（編集中のダイアログを閉じた）。 */
  | { at: "closed" };

export function canvasWhere(
  project: Project,
  runtime: RuntimeState,
  container: string,
): CanvasWhere {
  const frame = currentFrame(runtime);
  if (!frame) return { at: "closed" };
  if (frame.container === container) return { at: "here" };
  const name = findContainer(project, frame.container)?.container.name ?? frame.container;
  return { at: "away", kind: frame.kind, name };
}

/**
 * 編集中の画面・ダイアログが受け取ったレコードが、アプリの中の操作（削除）で無くなっているか
 * （サンプルデータにはあるのに、アプリのデータに無い）。無くなると値が空で出るので、なぜ空かを帯で知らせる。
 * 見るのは、表示中のフレームが受け取ったレコード（ふつうは「表示するデータ」。アプリの中で一覧へ進んで、
 * 別のレコードで同じ画面を開いていることもある）。レコードを受け取っていない（作成）なら false。
 */
export function recordGone(
  project: Project,
  runtime: RuntimeState,
  container: string,
  sample: SampleRecords | undefined,
): boolean {
  const frame = currentFrame(runtime);
  if (!sample || frame?.container !== container) return false;
  const key = frame.params[sample.param];
  if (key === undefined || key === null || key === "") return false;
  const has = (records: SampleRecords["records"]) =>
    records.some((r) => sampleKey(sample, r) === String(key));
  return has(sample.records) && !has(listRecords(project, runtime.data, sample.entity.id));
}
