import { removeNode } from "@ui-editor/poc-model";
import { flushSync } from "react-dom";
import { editorModalOpen } from "../../components/form/draft";
import { resolveScreenPlace } from "../../state/screen-place";
import { useEditorStore, type EditorStore } from "../../state/store";
import { focusSelectedRow, swallowEnterRepeat } from "./outline-focus";
import {
  confirmText,
  needsConfirm,
  recheck,
  removalOf,
  removedText,
  type Removal,
} from "./remove-node";

/**
 * 部品を消す（パネルの × と、木の行の Delete / Backspace が、同じ道を通る）。
 *
 * - 遷移の無い葉は、すぐ消す。子を持つ・遷移が出ている・いちばん上の部品は、一緒に消えるものの数を示して確かめる。
 * - 確認はフォーカスを閉じ込めないので、開いたまま後ろを変えられる。「削除する」を押した時点のプロジェクトで決め直し、
 *   確認で言った数と違えば、消さずに知らせる。後ろで別の画面・別のビューへ移っていたときも、消さずに知らせる
 *   （見えていない画面の部品を消さない）。
 * - 消した後は、近くの部品を選び（消す前の木から決める）、消したことと戻し方をお知らせに出す。
 * - キーボードで始めた削除と、確認を経た削除は、消した後に選んだ行へフォーカスを移す
 *   （押したボタンがパネルごと消える・確認のボタンが消えるので、移さないと body に落ちる）。
 *   マウスで × を押して、すぐ消えたときは移さない（ポインタの操作の続きを妨げない）。
 * - 確認の「削除する」を Enter で押したままにしたときの繰り返しは、消しても消さなくても、離すまで止める。
 *   移った先が行なら行が無視するが、選んでいる行が無いとき（いちばん上の部品を消した・消さなかったが、
 *   別の画面を表示している）は「部品を追加」の選ぶ欄へ移るので、そこへ届かせない。
 * - エディタのモーダル（確認など）が開いている間は、何もしない。モーダルはフォーカスを閉じ込めないので、
 *   後ろの × や木の行までキーボードで来られる（見えないまま消さない。履歴のショートカットと同じ扱い）。
 */
export function useRemoveNode(containerId: string): (nodeId: string, byKeyboard: boolean) => void {
  const store = useEditorStore();
  return (nodeId, byKeyboard) => {
    if (editorModalOpen()) return;
    const state = store.getState();
    const asked = removalOf(state.project, containerId, nodeId);
    if (!asked) return;
    if (!needsConfirm(asked)) {
      remove(store, containerId, asked, byKeyboard);
      return;
    }
    state.requestConfirm(confirmText(asked), "削除する", () => {
      const s = store.getState();
      // 画面ビューが今表示している画面・ダイアログ（ほかのビューなら無し）
      const shown =
        s.view === "screen"
          ? resolveScreenPlace(s.project, s.selection, s.screenPlace)?.container
          : undefined;
      const now = recheck(asked, s.project, containerId, shown);
      if (now.ok) remove(store, containerId, now.removal, true);
      else {
        flushSync(() =>
          store.getState().setNotice({ kind: "error", text: now.text, about: "project" }),
        );
        focusSelectedRow();
      }
      swallowEnterRepeat();
    });
  };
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
