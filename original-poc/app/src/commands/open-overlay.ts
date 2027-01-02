import { commitFocusedDraft } from "../components/form/draft";
import type { EditorStore, Overlay } from "../state/store";

/**
 * ダイアログ（「探して開く」・ショートカットの一覧）を、どこからでも開く。打ちかけの欄は、先に確定する
 * （⌘S と同じ。開いた先でプロジェクトを引く・変えるときに、打った文字が入っているように）。
 * 確定が確認（id の変更など）を開いたら、そちらに答えてもらう。
 */
export function openOverlay(store: EditorStore, overlay: Overlay): void {
  const asked = store.getState().confirm;
  commitFocusedDraft();
  if (store.getState().confirm === asked) store.getState().setOverlay(overlay);
}
