import {
  duplicateNode,
  findContainer,
  moveNode,
  parentOf,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import { useMemo } from "react";
import { flushSync } from "react-dom";
import type { MenuItem } from "../../components/Menu";
import { useEditorStore, type EditorStore } from "../../state/store";
import { applyDrop, type DropPlace } from "./drop-place";
import {
  applyMove,
  copyBlocked,
  moveChoices,
  moveLabel,
  stepBlocked,
  type MoveKind,
} from "./move-node";
import { focusSelectedRow } from "./outline-focus";
import { useRemoveNode } from "./useRemoveNode";

/** 部品 1 つを組み替える操作（木の行のキー・メニュー・パネルの見出しが、同じものを使う）。 */
export interface NodeActions {
  /** 兄弟の中で前（-1）・後ろ（+1）へ。端では、何も起きない（履歴も積まれない）。 */
  step: (node: string, by: -1 | 1) => void;
  /** 別の Box へ移す・包む。部品の id は変わらないので、選択はそのまま付いていく。 */
  move: (node: string, kind: MoveKind) => void;
  /** 木の行を引いて置いた場所へ移し、その部品を選ぶ（選んでいない部品も、引いて動かせる）。 */
  drop: (node: string, place: DropPlace) => void;
  /** すぐ後ろに写しを作り、写しを選んで、その行へ移る。 */
  duplicate: (node: string) => void;
  /** 消す（中に部品がある・遷移が出ていれば、確かめてから）。 */
  remove: (node: string, byKeyboard: boolean) => void;
}

export function useNodeActions(container: string): NodeActions {
  const store = useEditorStore();
  const remove = useRemoveNode(container);
  return useMemo(() => {
    const edit = (label: string, recipe: (d: Project) => void) =>
      void store.getState().edit(label, recipe);
    return {
      step: (node, by) => edit("部品を並べ替え", (d) => moveNode(d, container, node, by)),
      move: (node, kind) => edit(moveLabel(kind), (d) => applyMove(d, container, node, kind)),
      drop: (node, place) => {
        const { project } = store.getState();
        const from = parentOf(findContainer(project, container)?.container.root, node);
        const label = from?.id === place.parent ? "部品を並べ替え" : "部品を移動";
        editAndSelect(store, container, label, (d) => {
          applyDrop(d, container, node, place);
          return node;
        });
      },
      duplicate: (node) =>
        editAndSelect(store, container, "部品を複製", (d) => duplicateNode(d, container, node)),
      remove,
    };
  }, [store, container, remove]);
}

/**
 * 部品を作る・動かす編集（追加・複製・ドラッグ）をして、その部品を選び、行へフォーカスを移す
 * （続けて ↑ ↓・Enter・Delete が使える）。`recipe` は、選ぶ部品の id を返す。
 *
 * 編集 → 描画 → 選ぶ、の順に分ける。編集と同じ描画で選び直すと、前の部品のパネルの欄が
 * 「プロジェクトが変わって消えた」ことになり、弾かれた打ちかけが、お知らせなしで捨てられる（CommitInput）。
 */
export function editAndSelect(
  store: EditorStore,
  container: string,
  label: string,
  recipe: (draft: Project) => string,
): void {
  let node = "";
  let done = false;
  flushSync(() => {
    done = store.getState().edit(label, (d) => void (node = recipe(d)));
  });
  if (!done) return;
  flushSync(() => store.getState().select({ kind: "node", container, node }));
  focusSelectedRow();
}

/**
 * 部品のメニューの項目（木の行・プレビューの部品の右クリックと、パネルの見出しの「操作」で同じもの）。
 * いつも同じ項目を同じ並びで出し、できないものには理由を出す。
 */
export function nodeMenuItems(
  root: Node | undefined,
  node: Node,
  actions: NodeActions,
): MenuItem[] {
  const { id } = node;
  const step = stepBlocked(root, id);
  const copy = copyBlocked(root, id);
  const item = (
    label: string,
    blocked: string | undefined,
    shortcut: MenuItem["shortcut"],
    onSelect: () => void,
  ): MenuItem => ({
    group: `${node.type} ${id}`,
    label,
    title: label,
    disabled: blocked !== undefined,
    reason: blocked,
    shortcut,
    onSelect,
  });
  return [
    item("前へ", step.up, "nodeUp", () => actions.step(id, -1)),
    item("後ろへ", step.down, "nodeDown", () => actions.step(id, 1)),
    ...moveChoices(root, id).map((c) =>
      item(c.label, c.blocked, MOVE_SHORTCUTS[c.kind], () => actions.move(id, c.kind)),
    ),
    {
      ...item("複製", copy, "nodeDuplicate", () => actions.duplicate(id)),
      divided: true,
    },
    item("削除", undefined, "nodeRemove", () => actions.remove(id, true)),
  ];
}

const MOVE_SHORTCUTS: Record<MoveKind, MenuItem["shortcut"]> = {
  out: "nodeOut",
  prev: "nodeInto",
  next: undefined,
  wrap: "nodeWrap",
};
