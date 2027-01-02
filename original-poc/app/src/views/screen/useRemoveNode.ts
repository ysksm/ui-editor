import { removeNode } from "@ui-editor/poc-model";
import { useCallback } from "react";
import { flushSync } from "react-dom";
import { useEditorStore, type EditorStore } from "../../state/store";
import { focusSelectedRow, swallowEnterRepeat } from "./outline-focus";
import { confirmText, needsConfirm, removalOf, removedText, type Removal } from "./remove-node";

/**
 * 部品を消す（パネルの ×・木の行の Delete / Backspace・部品のメニューの「削除」が、同じ道を通る）。
 *
 * - 遷移の無い葉は、すぐ消す。子を持つ・遷移が出ている・いちばん上の部品は、一緒に消えるものの数を示して確かめる。
 * - 消した後は、近くの部品を選び（消す前の木から決める）、消したことと戻し方をお知らせに出す。
 * - キーボードで始めた削除と、確認を経た削除は、消した後に選んだ行へフォーカスを移す
 *   （押したボタンがパネルごと消える・確認のボタンが消えるので、移さないと body に落ちる）。
 *   マウスで × を押して、すぐ消えたときは移さない（ポインタの操作の続きを妨げない）。
 * - 確認の「削除する」を Enter で押したままにしたときの繰り返しは、離すまで止める。移った先が行なら行が無視するが、
 *   いちばん上の部品を消したとき（選んでいる行が無い）は「＋ 部品を追加…」のボタンへ移るので、そこへ届かせない。
 */
export function useRemoveNode(containerId: string): (nodeId: string, byKeyboard: boolean) => void {
  const store = useEditorStore();
  return useCallback(
    (nodeId, byKeyboard) => {
      const state = store.getState();
      const asked = removalOf(state.project, containerId, nodeId);
      if (!asked) return;
      if (!needsConfirm(asked)) {
        remove(store, containerId, asked, byKeyboard);
        return;
      }
      state.requestConfirm(confirmText(asked), "削除する", () => {
        remove(store, containerId, asked, true);
        swallowEnterRepeat();
      });
    },
    [store, containerId],
  );
}

function remove(store: EditorStore, containerId: string, r: Removal, thenFocus: boolean): void {
  const run = () => {
    const s = store.getState();
    if (!s.edit("部品を削除", (d) => removeNode(d, containerId, r.node))) return;
    s.select(
      r.next === undefined
        ? { kind: "container", id: containerId }
        : { kind: "node", container: containerId, node: r.next },
    );
    // プロジェクトを変えた後に出す（相手のあるお知らせは、出た後のプロジェクトの変更で消える。元に戻す・次の編集で消える）
    s.setNotice({ kind: "info", text: removedText(r), about: "project" });
  };
  if (!thenFocus) {
    run();
    return;
  }
  flushSync(run);
  focusSelectedRow();
}
