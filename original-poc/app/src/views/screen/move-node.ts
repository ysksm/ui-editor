import {
  addNode,
  findContainer,
  findNode,
  moveNodeInto,
  parentOf,
  type Node,
  type Project,
} from "@ui-editor/poc-model";

/** 部品の移し方。 */
export type MoveKind = "out" | "prev" | "next" | "wrap";

export interface MoveChoice {
  kind: MoveKind;
  /** メニューの文（行き先の id を入れる）。 */
  label: string;
  /** 今の場所ではできない理由（できるなら undefined）。 */
  blocked: string | undefined;
}

/** いちばん上の部品でできない理由（並べる所が無い）。 */
const AT_ROOT = "いちばん上の部品です";

/** 木の中での部品の周り（親・祖父・前後の兄弟）。部品が無ければ undefined。 */
function around(root: Node | undefined, id: string) {
  if (!findNode(root, id)) return undefined;
  const parent = parentOf(root, id);
  const siblings = parent?.children ?? [];
  const index = siblings.findIndex((n) => n.id === id);
  return {
    parent,
    index,
    grand: parent && parentOf(root, parent.id),
    prev: siblings[index - 1],
    next: siblings[index + 1],
    last: index === siblings.length - 1,
  };
}

/**
 * 部品の移し方の選択肢。いつも同じ 4 つを同じ並びで出し、できないものは、理由を付けて選べなくする
 * （出たり消えたりすると、何ができる部品なのかが分からない）。
 * - 外へ出す: 親の Box のすぐ後ろへ（親がいちばん上の部品のとき・自分がいちばん上の部品のときは、できない）。
 * - 前の Box の中へ: すぐ前の兄弟が Box のとき、その末尾へ。
 * - 次の Box の中へ: すぐ後ろの兄弟が Box のとき、その先頭へ。
 * - 包む: 同じ場所に Box を作って、その中へ（いちばん上の部品は、できない）。
 */
export function moveChoices(root: Node | undefined, id: string): MoveChoice[] {
  const at = around(root, id);
  const inRoot = at?.parent ? undefined : AT_ROOT;
  const prevBox = at?.prev?.type === "Box" ? at.prev : undefined;
  const nextBox = at?.next?.type === "Box" ? at.next : undefined;
  return [
    {
      kind: "out",
      label: at?.parent && at.grand ? `外へ出す（${at.parent.id} の後ろへ）` : "外へ出す",
      blocked: inRoot ?? (at?.grand ? undefined : "これより外はありません"),
    },
    {
      kind: "prev",
      label: prevBox ? `前の Box（${prevBox.id}）の中へ` : "前の Box の中へ",
      blocked: inRoot ?? (prevBox ? undefined : "前が Box ではありません"),
    },
    {
      kind: "next",
      label: nextBox ? `次の Box（${nextBox.id}）の中へ` : "次の Box の中へ",
      blocked: inRoot ?? (nextBox ? undefined : "次が Box ではありません"),
    },
    { kind: "wrap", label: "Box で包む", blocked: inRoot },
  ];
}

/** 履歴に出す操作の名前（`edit` の失敗の文は「<名前>できませんでした」）。 */
export function moveLabel(kind: MoveKind): string {
  return kind === "wrap" ? "部品を包む Box を追加" : "部品を移動";
}

/**
 * 部品を移す（`edit` の中で呼ぶ。場所は、その時点の木から決め直す）。
 * 部品の id は変わらないので、選択はそのまま同じ部品に付いていく。包むのは 1 回の編集（元に戻す 1 回で戻る）。
 */
export function applyMove(draft: Project, containerId: string, id: string, kind: MoveKind): void {
  const at = around(findContainer(draft, containerId)?.container.root, id);
  const blocked = new Error("この場所ではできません");
  if (!at?.parent) throw blocked;
  if (kind === "wrap") {
    const box = addNode(draft, containerId, "Box", { parent: at.parent.id, index: at.index });
    moveNodeInto(draft, containerId, id, box);
    return;
  }
  if (kind === "out") {
    if (!at.grand) throw blocked;
    const after = at.grand.children!.findIndex((n) => n.id === at.parent!.id) + 1;
    moveNodeInto(draft, containerId, id, at.grand.id, after);
    return;
  }
  const box = kind === "prev" ? at.prev : at.next;
  if (box?.type !== "Box") throw blocked;
  // 前の Box へは末尾、次の Box へは先頭（木の中で、元の場所のすぐ隣になる）
  moveNodeInto(draft, containerId, id, box.id, kind === "next" ? 0 : undefined);
}

/** 兄弟の中での並べ替えができない理由（できるなら undefined）。端と、いちばん上の部品ではできない。 */
export function stepBlocked(
  root: Node | undefined,
  id: string,
): { up: string | undefined; down: string | undefined } {
  const at = around(root, id);
  if (!at?.parent) return { up: AT_ROOT, down: AT_ROOT };
  return {
    up: at.index > 0 ? undefined : "いちばん前です",
    down: at.last ? "いちばん後ろです" : undefined,
  };
}

/** 複製できない理由（できるなら undefined）。 */
export function copyBlocked(root: Node | undefined, id: string): string | undefined {
  return around(root, id)?.parent ? undefined : AT_ROOT;
}
