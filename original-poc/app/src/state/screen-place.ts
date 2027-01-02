import { findContainer, findNode, findTransition, type Project } from "@ui-editor/poc-model";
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
