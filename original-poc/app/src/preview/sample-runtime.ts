import { listRecords } from "@ui-editor/poc-datastore";
import {
  findContainer,
  type Container,
  type ContainerKind,
  type Project,
} from "@ui-editor/poc-model";
import { currentFrame, startAt, type RuntimeState } from "@ui-editor/poc-runtime";
import { sampleKey, type SampleRecords } from "./sample-record";

/**
 * 「この画面のプレビュー」の実行状態を、いつ作り直すか・今どこを表示しているか・どう戻るか。
 * 編集のたびに作り直すと、プレビューの中の選択・入力中の値・開いたダイアログが消える。作り直すのは、
 * 始めるときに写したもの（下の SampleDeps）が変わったときと、表示している画面が無くなったときだけにする。
 */
export interface SampleDeps {
  /** 画面・渡したパラメータ・役割・エンティティ・パラメータの定義・開いたときのアクション（値で比べる）。 */
  key: string;
  /** サンプルデータ・エンティティの定義・state の初期値（参照で比べる。文言などの編集では変わらない）。 */
  data: Project["data"];
  entities: Project["entities"];
  state: Project["state"];
}

export function sampleDeps(
  project: Project,
  container: Container,
  params: Readonly<Record<string, unknown>>,
): SampleDeps {
  return {
    key: JSON.stringify([
      container.id,
      params,
      container.kind ?? null,
      container.entity ?? null,
      container.params ?? null,
      // 画面を開いたときのアクションは始めるときにしか走らない（直したら、始め直さないと見えない）
      ("events" in container ? container.events?.mount : undefined) ?? null,
    ]),
    data: project.data,
    entities: project.entities,
    state: project.state,
  };
}

/** 持っている実行状態を作り直すか（deps は今のプロジェクトのもの）。 */
export function sampleStale(
  held: { runtime: RuntimeState; deps: SampleDeps },
  deps: SampleDeps,
  project: Project,
): boolean {
  const was = held.deps;
  if (
    was.key !== deps.key ||
    was.data !== deps.data ||
    was.entities !== deps.entities ||
    was.state !== deps.state
  )
    return true;
  // プレビューの中で進んだ先の画面が無くなった（元に戻すで、その画面を作る前に戻ったなど）
  const frame = currentFrame(held.runtime);
  return frame !== undefined && !findContainer(project, frame.container);
}

/** 今どこを表示しているか。 */
export type SampleWhere =
  /** 編集中の画面・ダイアログ。 */
  | { at: "here" }
  /** プレビューの中で進んだ、別の画面・ダイアログ。 */
  | { at: "away"; kind: ContainerKind; name: string }
  /** 表示するものが無い（編集中のダイアログを閉じた）。 */
  | { at: "closed" };

export function sampleWhere(
  project: Project,
  runtime: RuntimeState,
  container: string,
): SampleWhere {
  const frame = currentFrame(runtime);
  if (!frame) return { at: "closed" };
  if (frame.container === container) return { at: "here" };
  const name = findContainer(project, frame.container)?.container.name ?? frame.container;
  return { at: "away", kind: frame.kind, name };
}

/**
 * 編集中の画面・ダイアログの表示へ戻す（「この画面に戻る」「もう一度開く」）。プレビューで変えたデータは残す。
 * 履歴に残っていれば、そこまで戻す（上に開いたダイアログ・進んだ先を捨てる。選択・入力中の値もそのまま）。
 * poc-runtime の back は使わない: ダイアログの「キャンセルしたとき」のアクションまで走ってしまう。
 * 残っていなければ、データだけ引き継いで開き直す。
 */
export function returnToSample(
  project: Project,
  runtime: RuntimeState,
  container: string,
  params: Readonly<Record<string, unknown>>,
): RuntimeState {
  const dialog = runtime.dialogs.findIndex((f) => f.container === container);
  if (dialog >= 0) return { ...runtime, dialogs: runtime.dialogs.slice(0, dialog + 1) };
  const screen = runtime.history.findLastIndex((f) => f.container === container);
  if (screen >= 0)
    return { ...runtime, history: runtime.history.slice(0, screen + 1), dialogs: [] };
  return startAt({ ...project, data: runtime.data }, container, params);
}

/**
 * 編集中の画面・ダイアログが受け取ったレコードが、プレビューの中の操作（削除）で無くなっているか
 * （サンプルデータにはあるのに、プレビューのデータに無い）。無くなると値が空で出るので、なぜ空かを帯で知らせる。
 * 見るのは、表示中のフレームが受け取ったレコード（ふつうは「表示するデータ」。プレビューの中で一覧へ進んで、
 * 別のレコードで同じ画面を開いていることもある）。レコードを受け取っていない（作成）なら false。
 */
export function sampleRecordGone(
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
