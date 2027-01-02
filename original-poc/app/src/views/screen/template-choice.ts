import type { Kind } from "@ui-editor/poc-model";

/** 画面の設定で選んでいる役割とエンティティ（役割は、選んでいなければ ""）。 */
export interface TemplateChoice {
  kind: Kind | "";
  entity: string;
}

/**
 * いま描かれている画面・ダイアログで選んでいる役割とエンティティ（画面・ダイアログの id ごと）。
 * テンプレートの確認の「置き換える」を押した時点の決め直し（template-loss.ts の templateRecheck）が読む。
 *
 * 画面ビューの中身（ScreenEditor）は、画面・ビューを切り替えるたびに作り直され、選んでいるものは、その実体の
 * state にある。確認の「置き換える」は、確認を出したときの実体の関数を呼ぶので、その実体の値を読むと、
 * 確認を開いたまま別の画面へ行って戻った後の選択を見逃す（欄に見えているものと違うテンプレートが当たる）。
 * それで、描かれている実体が自分の値をここに置き、決め直しは、今描かれているものを読む。
 */
const shown = new Map<string, TemplateChoice>();

/** 描かれている間、選んでいるものを置く。返す関数で片づける（useLayoutEffect から呼ぶ）。 */
export function showTemplateChoice(containerId: string, choice: TemplateChoice): () => void {
  shown.set(containerId, choice);
  return () => {
    // 同じ画面を後から描いた実体が置いたものは、消さない
    if (shown.get(containerId) === choice) shown.delete(containerId);
  };
}

/** 今描かれている画面・ダイアログで選んでいるもの（描かれていなければ undefined）。 */
export function shownTemplateChoice(containerId: string): TemplateChoice | undefined {
  return shown.get(containerId);
}
