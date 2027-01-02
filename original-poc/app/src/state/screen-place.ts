import {
  containers,
  findContainer,
  findNode,
  findTransition,
  type Project,
} from "@ui-editor/poc-model";
import type { Selection } from "./store";

/** 画面ビューで開く場所（画面・ダイアログと、その中で選んでいる部品）。 */
export interface ScreenPlace {
  container: string;
  node?: string | undefined;
}

type Containers = Pick<Project, "screens" | "dialogs">;

/**
 * 選択が画面ビューの場所を指していれば、その場所（画面・ダイアログ／部品／遷移 = 遷移元の画面とトリガーの部品）。
 * ER・データの選択と、何も選んでいないときは undefined。無くなったもの（画面・部品・遷移）は確かめない。
 */
export function placeOfSelection(
  project: Containers,
  selection: Selection,
): ScreenPlace | undefined {
  if (selection?.kind === "container") return { container: selection.id };
  if (selection?.kind === "node") return { container: selection.container, node: selection.node };
  if (selection?.kind === "transition") {
    const t = findTransition(project, selection.key);
    // 画面を開いたとき（mount）の遷移にはトリガーの部品が無い
    return t ? { container: t.from, node: t.node } : undefined;
  }
  return undefined;
}

/**
 * 画面ビューへ入るときの場所（無くなったものは確かめない）。
 * 選択が場所を指していればそこ、指していなければ最後に開いていた場所（remembered）。
 * ただし、選択が画面・ダイアログだけを指していて（フロービューでその画面のノードを選んだ）、最後に開いていた場所が
 * 同じ画面・ダイアログの部品を持っていれば、その部品を足す（同じ画面に戻るのに、編集中の部品を選び直させない）。
 * 画面ビューにいる間の選択（`select`）には使わない: 一覧で開いている画面を押し直したら、部品の選択は外れる。
 */
export function placeOnEnter(
  project: Containers,
  selection: Selection,
  remembered: ScreenPlace | null,
): ScreenPlace | null {
  const place = placeOfSelection(project, selection);
  if (!place) return remembered;
  if (
    selection?.kind === "container" &&
    remembered?.container === place.container &&
    remembered.node !== undefined
  )
    return { container: place.container, node: remembered.node };
  return place;
}

/** その場所が今のプロジェクトにあるか確かめる。画面が無ければ undefined、部品だけ無ければ画面だけにする。 */
function existing(project: Containers, place: ScreenPlace | null | undefined) {
  if (!place) return undefined;
  const ref = findContainer(project, place.container);
  if (!ref) return undefined;
  const node = place.node !== undefined && findNode(ref.container.root, place.node);
  return node ? { container: place.container, node: place.node } : { container: place.container };
}

/**
 * 画面ビューで開く場所を決める。
 * 選択が場所を指していればそこ（画面・ダイアログだけを指していて、最後に開いていた場所が同じ画面の部品を
 * 持っていれば、その部品も = placeOnEnter）。指していなければ（ほかのビューで別のものを選んだ・何も選んでいない）、
 * 最後に開いていた場所（remembered）。どちらも無ければ先頭の画面（無ければ先頭のダイアログ）。
 */
export function resolveScreenPlace(
  project: Containers,
  selection: Selection,
  remembered: ScreenPlace | null,
): ScreenPlace | undefined {
  const first = project.screens[0]?.id ?? project.dialogs[0]?.id;
  return (
    existing(project, placeOnEnter(project, selection, remembered)) ??
    existing(project, remembered) ??
    (first === undefined ? undefined : { container: first })
  );
}

/** id の変更（from → to）。 */
export interface IdRename {
  from: string;
  to: string;
}

/**
 * id の変更を、変わる前と後の並びから読み取る（id の変更でなければ undefined）。
 * id の変更（その元に戻す・やり直すも）は、並びも数も変えず、1 か所の id だけを変える。
 * だから、同じ位置で id が違う所がちょうど 1 つあり、古い id がもう無く、新しい id が前には無かったときだけ拾う。
 * 追加・削除は数が変わるので拾わない（1 回の編集で「消して足す」操作は無い。追加・削除・id の変更は別々の編集）。
 */
export function renamedId(
  before: readonly { id: string }[],
  after: readonly { id: string }[],
): IdRename | undefined {
  if (before === after || before.length !== after.length) return undefined;
  const at = before.flatMap((b, i) => (b.id === after[i]!.id ? [] : [i]));
  if (at.length !== 1) return undefined;
  const from = before[at[0]!]!.id;
  const to = after[at[0]!]!.id;
  return after.some((a) => a.id === from) || before.some((b) => b.id === to)
    ? undefined
    : { from, to };
}

/** 画面・ダイアログの id の変更（フローのパネルでの変更と、その元に戻す・やり直す）を読み取る。 */
export function renamedContainer(before: Containers, after: Containers): IdRename | undefined {
  if (before.screens === after.screens && before.dialogs === after.dialogs) return undefined;
  if (before.screens.length !== after.screens.length) return undefined;
  const all = (p: Containers) => containers(p).map((r) => r.container);
  return renamedId(all(before), all(after));
}

/** 画面・ダイアログの id の変更に合わせて、場所を付け替える（その画面を指していなければ、同じ物を返す）。 */
export function placeAfterRename(place: ScreenPlace | null, renamed: IdRename): ScreenPlace | null {
  return place?.container === renamed.from ? { ...place, container: renamed.to } : place;
}

/**
 * 画面・ダイアログの id の変更に合わせて、選択（その画面・ダイアログか、その中の部品）を付け替える。
 * ほかの選択は同じ物を返す（遷移の key は、編集のたびに選び直す決まりのまま）。
 */
export function selectionAfterRename(selection: Selection, renamed: IdRename): Selection {
  if (selection?.kind === "container" && selection.id === renamed.from)
    return { ...selection, id: renamed.to };
  if (selection?.kind === "node" && selection.container === renamed.from)
    return { ...selection, container: renamed.to };
  return selection;
}
