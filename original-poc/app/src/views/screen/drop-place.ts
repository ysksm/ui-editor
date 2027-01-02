import {
  findContainer,
  findNode,
  moveNodeInto,
  parentOf,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import { shownNodes } from "./outline";

/** 木の行をドラッグして置く場所: 入る Box と、その中の何番目の前か（動かす前の並びで数える。末尾なら、中の数）。 */
export interface DropPlace {
  parent: string;
  index: number;
}

/** 木に見えている行の、窓の中での上下。 */
export interface RowBox {
  top: number;
  height: number;
  /** 次の行の上（イベントの説明の行も、その部品に含める）。 */
  bottom: number;
}

/** Box の行の、上下の端の割合（「その前」と「中の先頭」。間は「中の末尾」）。 */
const EDGE = 0.25;

/** 高さ `y` が指す場所。`rows` は、見えている行（shownNodes と同じ並び）。 */
function placeAt(
  root: Node,
  closed: ReadonlySet<string>,
  rows: readonly RowBox[],
  y: number,
): DropPlace {
  const shown = shownNodes(root, closed);
  const i = rows.findIndex((row) => y < row.bottom);
  const row = rows[i];
  const node = shown[i] ?? root;
  const end = { parent: node.id, index: node.children?.length ?? 0 };
  // 最後の行より下は、いちばん上の Box の末尾
  if (!row) return end;
  const t = (y - row.top) / row.height;
  const box = node.type === "Box";
  if (box && t >= EDGE && t < 1 - EDGE) return end;
  if (box && t >= EDGE && end.index > 0 && !closed.has(node.id))
    return { parent: node.id, index: 0 };
  const parent = shown.find((n) => n.children?.includes(node));
  // いちばん上の Box の前後には、置く所が無い
  if (!parent) return end;
  const before = box ? t < EDGE : y < (row.top + row.bottom) / 2;
  return { parent: parent.id, index: parent.children!.indexOf(node) + (before ? 0 : 1) };
}

/**
 * 木の中の高さ `y` で放したときに、部品 `id` が入る場所。
 * - Box でない部品の行: 上半分なら、その前。下半分なら、その後ろ。
 * - Box の行: 真ん中なら、中の末尾。上の端なら、その前。下の端なら、中の先頭（中が見えていなければ、その後ろ）。
 * - 最後の行より下: いちばん上の Box の末尾。
 *
 * 動かしても変わらない所と、自分の中では undefined（放しても、何も起きない）。
 */
export function dropPlace(
  root: Node,
  closed: ReadonlySet<string>,
  id: string,
  rows: readonly RowBox[],
  y: number,
): DropPlace | undefined {
  const node = findNode(root, id);
  const from = parentOf(root, id);
  if (!node || !from) return undefined;
  const place = placeAt(root, closed, rows, y);
  if (findNode(node, place.parent)) return undefined;
  const now = from.children!.findIndex((n) => n.id === id);
  const same = place.parent === from.id && (place.index === now || place.index === now + 1);
  return same ? undefined : place;
}

/** 置く場所の文（入る Box を、いつも先に言う）。 */
export function dropLabel(root: Node | undefined, { parent, index }: DropPlace): string {
  const siblings = findNode(root, parent)?.children ?? [];
  if (siblings.length === 0) return `${parent} の中へ`;
  if (index === 0) return `${parent} の中の先頭へ`;
  if (index >= siblings.length) return `${parent} の中の末尾へ`;
  return `${parent} の中、${siblings[index - 1]!.id} の後ろへ`;
}

/** 置いた場所へ移す（`edit` の中で呼ぶ）。 */
export function applyDrop(
  draft: Project,
  containerId: string,
  id: string,
  { parent, index }: DropPlace,
): void {
  const from = parentOf(findContainer(draft, containerId)?.container.root, id);
  const now = from?.children?.findIndex((n) => n.id === id) ?? -1;
  // 同じ Box の中で後ろへ動かすと、自分が抜けるぶん、番号が 1 つ減る
  const shift = from?.id === parent && now < index ? 1 : 0;
  moveNodeInto(draft, containerId, id, parent, index - shift);
}
