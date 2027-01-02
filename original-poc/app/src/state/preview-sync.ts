import {
  checkProject,
  findContainer,
  formatIssue,
  type Issue,
  type Project,
} from "@ui-editor/poc-model";
import { start, type RuntimeState } from "@ui-editor/poc-runtime";

/** サンプルデータ（プロジェクトのもの・プレビューが持つ写し）。 */
export type PreviewData = RuntimeState["data"];

/**
 * プレビュー区画の実行状態と、プロジェクトのつながり。
 * プレビューはサンプルデータの写しで動き、元は書き換えない（architecture.md 6 章）。写しを取った後に
 * サンプルデータが変わると古くなるので、どのデータから始めたか（base）を覚えておき、編集のたびに追いかける。
 */
export interface PreviewLink {
  runtime: RuntimeState | null;
  /** runtime がデータを取った時点の project.data（参照で比べる）。 */
  base: PreviewData | null;
  /** 最初の画面から始めたまま、区画でまだ何も操作していないか。 */
  untouched: boolean;
  /**
   * 区画のデータをサンプルデータにした（昇格した）ときに、置き換えられたほうのサンプルデータ。
   * 昇格の後は区画もサンプルデータに付いていくが、昇格そのものを元に戻したときは付いていかない（区画の変更を残す）。
   * その見分けに使う（意味があるのは、区画のデータがサンプルデータそのものである間だけ）。
   */
  prior?: PreviewData | null;
}

/** 最初の画面（entry、無ければ先頭の画面。poc-runtime の start と同じ決め方）。無ければ undefined。 */
export function firstScreen(project: Project): string | undefined {
  const entry = project.entry ?? project.screens[0]?.id;
  return entry !== undefined && findContainer(project, entry) ? entry : undefined;
}

/**
 * プロジェクトが変わった（編集・元に戻す・やり直す）ときに、区画の実行状態を追いかけさせる。
 * 区画を閉じている間も実行状態は残るので、閉じている間の編集もここで拾う。
 *
 * - まだ何も操作していない区画: 表示する画面ができた・見ていた画面が無くなった（消した・id を変えた）ら、最初の画面から始め直す。
 * - サンプルデータが変わった: 区画がデータを変えていなければ、データだけを新しい物に差し替える（画面・選択・入力中の値は残す）。
 *   区画のデータをサンプルデータにした（昇格した）後も、区画とサンプルデータは同じ物なので、続く変更に付いていく。
 *   ただし、昇格そのものを元に戻したときは付いていかない（付いていくと、区画の変更が黙って消える）。
 *   区画が自分だけの変更を持っていたら、勝手には差し替えない（区画が帯で知らせる → previewStale）。
 *
 * before は、変わる前の project.data（区画のデータがサンプルデータそのものだったか = 昇格の後かを見る）。
 */
export function followProject(link: PreviewLink, next: Project, before: PreviewData): PreviewLink {
  const { runtime, base } = link;
  if (!runtime) return link;
  if (link.untouched && lostItsScreen(runtime, next))
    return { runtime: start(next), base: next.data, untouched: true };
  if (next.data === base) return link;
  // 昇格（このデータをサンプルデータにする）の直後は、プロジェクトが区画のデータそのものを持つ。
  // ここで base を取り直さない: 取り直すと、昇格を元に戻したときに区画の変更まで黙って消える。
  // 置き換えられたほうのサンプルデータは覚えておく（下で、昇格を元に戻したことを見分ける）
  if (next.data === runtime.data) return next.data === before ? link : { ...link, prior: before };
  if (runtime.data === base)
    return { ...link, runtime: { ...runtime, data: next.data }, base: next.data };
  // ここからは、区画が自分の変更を持っている。元に戻す・やり直すは値を複製するので、参照が違うだけで中身は同じことがある
  if (sameData(next.data, base)) return { ...link, base: next.data };
  // 昇格をやり直した（中身が区画のデータと同じになった）: 昇格と同じ
  if (sameData(next.data, runtime.data))
    return { ...link, runtime: { ...runtime, data: next.data }, prior: before };
  // 昇格の後（区画のデータはサンプルデータそのもの = 区画の変更はサンプルデータに入っている）に、サンプルデータが変わった:
  // 区画も付いていく（データビューでの編集と、その元に戻す・やり直す）。base は動かさない。
  // 昇格そのものを元に戻したとき（昇格で置き換えた中身に戻った）は付いていかない: 区画の変更を残し、
  // サンプルデータが base と違えば帯で知らせる（previewStale）。
  // 見分けは中身でする（上の sameData(next.data, base) も同じ）ので、データビューで手で昇格の前と同じ中身に
  // 戻したときも、元に戻したときと同じ扱いになる（区画の変更は区画に残る）
  if (runtime.data === before && !(link.prior && sameData(next.data, link.prior)))
    return { ...link, runtime: { ...runtime, data: next.data } };
  return link;
}

/**
 * state の定義（名前と初期値）が変わったときに、動いているアプリの state を追いかけさせる:
 * 足した名前は初期値で入れ、消した名前は外す。初期値を変えた名前は、動かして値を変えていなければ、新しい初期値にする
 * （変えていれば、動かした値を残す。「データをリセット」で初期値に戻る）。
 */
export function followState(
  runtime: RuntimeState,
  before: Project["state"],
  next: Project["state"],
): RuntimeState {
  if (before === next) return runtime;
  const now = runtime.state;
  const state = Object.fromEntries(
    Object.entries(next).map(([key, initial]) => {
      const moved = Object.hasOwn(now, key) && !sameData(now[key], before[key]);
      // 初期値は写しで渡す（凍ったプロジェクトの値をそのまま持たせない。poc-runtime の start と同じ）
      return [key, moved ? now[key]! : structuredClone(initial)];
    }),
  );
  return sameData(state, now) ? runtime : { ...runtime, state };
}

/**
 * 区画の操作（部品のイベント・戻る）の後の base。区画のデータがサンプルデータそのものだった所から、その操作でデータを
 * 変えたなら、区画の変更はそのサンプルデータからのものになる（昇格の後に区画でもう一度データを変えたとき。
 * 取り直さないと、サンプルデータは変わっていないのに previewStale が真になる）。
 * データを変えない操作では取り直さない: 昇格 → 画面を移る → 昇格を元に戻す、で区画の変更を残すため（followProject）。
 */
export function baseAfterOperation(
  link: Pick<PreviewLink, "runtime" | "base">,
  next: RuntimeState,
  data: PreviewData,
): PreviewData | null {
  return link.runtime?.data === data && next.data !== data ? data : link.base;
}

/** 表示する画面が無かった所に最初の画面ができたか、持っているフレームの画面が無くなったか。 */
function lostItsScreen(runtime: RuntimeState, next: Project): boolean {
  const frames = [...runtime.history, ...runtime.dialogs];
  if (frames.length === 0) return firstScreen(next) !== undefined;
  return frames.some((f) => !findContainer(next, f.container));
}

/**
 * サンプルデータが、区画が読んだ後に変わったままか。followProject が先に追いかけているので、
 * 真になるのは区画も自分の変更を持っているとき（どちらを残すかは利用者が決める）。
 */
export function previewStale(
  project: Project,
  runtime: RuntimeState,
  base: PreviewData | null,
): boolean {
  return project.data !== base && project.data !== runtime.data;
}

/**
 * 区画のデータをサンプルデータにする（昇格する）と増える検証エラー（増えなければ空）。
 *
 * 区画が読んだ後にエンティティの定義を変える（属性・エンティティの id を変える、属性を消す）と、サンプルデータは
 * 新しい形に書き換わるが、区画のデータは古い形のまま残る。そのまま昇格すると、サンプルデータが古い形に戻って
 * 検証エラーになる（定義に無い項目の値はデータビューの表に出ないので、気づきにくく直しにくい）。昇格の前に、これで確かめる。
 *
 * エラーの種類（レコードの位置を除いた場所と文）ごとの件数で比べる: 今のサンプルデータにもある種類のエラーは、
 * その件数までは昇格のせいではない（区画でレコードを足す・消すと位置がずれるので、位置では比べない）。
 * 全体の件数では比べない（昇格でほかのエラーが減るときに、新しいエラーを見逃す）。
 */
export function promotionErrors(project: Project, data: PreviewData): Issue[] {
  if (data === project.data) return [];
  const errors = (p: Project) => checkProject(p).filter((i) => i.severity === "error");
  const kind = (i: Issue) => formatIssue(i).replace(/\[\d+\]/g, "[]");
  const known = new Map<string, number>();
  for (const i of errors(project)) known.set(kind(i), (known.get(kind(i)) ?? 0) + 1);
  return errors({ ...project, data }).filter((i) => {
    const left = known.get(kind(i)) ?? 0;
    if (left > 0) known.set(kind(i), left - 1);
    return left === 0;
  });
}

/** JSON の値として同じ中身か（同じ参照の枝は読まない）。 */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => sameData(v, b[i]));
  }
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(
    (k) =>
      Object.hasOwn(b, k) &&
      sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}
