import {
  containers,
  extractTransitions,
  walkNodes,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import type { ScreenPlace } from "./screen-place";
import type { EditorState, Selection } from "./store";

/**
 * id の変更を、変わる前と後のプロジェクトから読み取り、選択や、画面ビューが覚えたもの（最後に開いていた場所・
 * 畳んだ Box・「表示するデータ」）を付いていかせる。
 *
 * どれも id で覚えているので、付け替えないと、id の変更を元に戻した・やり直したときに、開いていたパネルが閉じ、
 * 画面ビューが先頭の画面を開く。元に戻す・やり直すは差分を当てるだけで、何をした編集かを持たないので、前後を見比べる。
 */

type Containers = Pick<Project, "screens" | "dialogs">;
type Renamable = Pick<Project, "entities" | "screens" | "dialogs">;

/** id の変更（from → to）。 */
export interface IdRename {
  from: string;
  to: string;
}

/** 1 手の編集で変わった id（1 手で変わるのは 1 つだけ）。 */
export type Rename = IdRename &
  (
    | { kind: "container" }
    | { kind: "node"; container: string }
    | { kind: "entity" }
    | { kind: "field"; entity: string }
  );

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

/** 中身の変わったものが 1 つだけのとき、その変わる前と後（部品・属性の id は、その画面・エンティティの中だけのもの）。 */
function onlyChanged<T extends { id: string }>(
  before: readonly T[],
  after: readonly T[],
): [T, T] | undefined {
  if (before === after || before.length !== after.length) return undefined;
  const changed = before.flatMap((b, i) => (b === after[i] ? [] : [[b, after[i]!] as [T, T]]));
  return changed.length === 1 && changed[0]![0].id === changed[0]![1].id ? changed[0] : undefined;
}

function nodesOf(root: Node | undefined): Node[] {
  const nodes: Node[] = [];
  if (root) walkNodes(root, [], (n) => void nodes.push(n));
  return nodes;
}

/** 前後のプロジェクトを見比べて、変わった id を読み取る（id の変更でなければ undefined）。 */
export function renameBetween(before: Renamable, after: Renamable): Rename | undefined {
  const container = renamedContainer(before, after);
  if (container) return { kind: "container", ...container };
  const entity = renamedId(before.entities, after.entities);
  if (entity) return { kind: "entity", ...entity };
  const screen =
    onlyChanged(before.screens, after.screens) ?? onlyChanged(before.dialogs, after.dialogs);
  const node = screen && renamedId(nodesOf(screen[0].root), nodesOf(screen[1].root));
  if (node) return { kind: "node", container: screen[1].id, ...node };
  const owner = onlyChanged(before.entities, after.entities);
  const field = owner && renamedId(owner[0].fields, owner[1].fields);
  return field && { kind: "field", entity: owner[1].id, ...field };
}

/** 画面ビューの場所を付け替える（変わったものを指していなければ、同じ物を返す）。 */
export function placeAfterRename<P extends ScreenPlace>(place: P, rename: Rename): P {
  if (rename.kind === "container" && place.container === rename.from)
    return { ...place, container: rename.to };
  if (rename.kind === "node" && place.container === rename.container && place.node === rename.from)
    return { ...place, node: rename.to };
  return place;
}

/** 選択を付け替える（変わったものを指していなければ、同じ物を返す）。 */
export function selectionAfterRename(
  selection: Selection,
  rename: Rename,
  before: Containers,
  after: Containers,
): Selection {
  const { kind, from, to } = rename;
  switch (selection?.kind) {
    case "container":
      return kind === "container" && selection.id === from ? { ...selection, id: to } : selection;
    case "node":
      return placeAfterRename(selection, rename);
    case "transition": {
      // key は、遷移元とトリガーの部品の id から作る。id の変更では、遷移の並びも数も変わらない
      if (kind !== "container" && kind !== "node") return selection;
      const at = extractTransitions(before).findIndex((t) => t.key === selection.key);
      const key = extractTransitions(after)[at]?.key;
      return key === undefined || key === selection.key ? selection : { ...selection, key };
    }
    case "entity":
      if (kind === "entity" && selection.id === from) return { ...selection, id: to };
      return kind === "field" && selection.id === rename.entity && selection.field === from
        ? { ...selection, field: to }
        : selection;
    case "data":
      return kind === "entity" && selection.entity === from
        ? { ...selection, entity: to }
        : selection;
    default:
      return selection;
  }
}

/** id → 値のまとまりの、id を付け替える（覚えた値が無ければ、同じ物を返す）。 */
function keyAfterRename<T>(
  record: Readonly<Record<string, T>>,
  { from, to }: IdRename,
): Readonly<Record<string, T>> {
  if (!Object.hasOwn(record, from)) return record;
  const { [from]: value, ...others } = record;
  return { ...others, [to]: value as T };
}

type Following = Pick<EditorState, "selection" | "screenPlace" | "closedNodes" | "samples">;

/** 1 手の編集（元に戻す・やり直すも）で変わった id に、選択と、画面ビューが覚えたものを付いていかせる。 */
export function followRename(s: Following, before: Project, after: Project): Partial<Following> {
  const rename = renameBetween(before, after);
  if (!rename) return {};
  const closed = rename.kind === "node" ? s.closedNodes[rename.container] : undefined;
  return {
    selection: selectionAfterRename(s.selection, rename, before, after),
    screenPlace: s.screenPlace && placeAfterRename(s.screenPlace, rename),
    ...(rename.kind === "container" && {
      closedNodes: keyAfterRename(s.closedNodes, rename),
      samples: keyAfterRename(s.samples, rename),
    }),
    ...(rename.kind === "node" &&
      closed && {
        closedNodes: {
          ...s.closedNodes,
          [rename.container]: closed.map((id) => (id === rename.from ? rename.to : id)),
        },
      }),
  };
}
