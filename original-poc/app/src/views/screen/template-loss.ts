import {
  extractTransitions,
  findContainer,
  replacedNodes,
  type Project,
} from "@ui-editor/poc-model";

/** テンプレートを当てると変わるもの（確認の文に使う）。当てる前のプロジェクトから決める。 */
export interface TemplateLoss {
  /** 置き換わる部品（仮の部品でない部品）の id。 */
  replaced: string[];
  /** 置き換わる部品から出ている遷移の数。部品と一緒に消える。 */
  gone: number;
  /** 仮の部品から出ている遷移の数。テンプレートの操作ボタンの並び（仮の表なら、一覧の表）へ移って残る。 */
  kept: number;
}

/** テンプレートを当てると変わるものを数える。画面を開いたときの遷移は、変わらないので数えない。 */
export function templateLoss(project: Project, containerId: string): TemplateLoss {
  const ref = findContainer(project, containerId);
  const leaving = extractTransitions(project).filter(
    (t) => t.from === containerId && t.node !== undefined,
  );
  const kept = leaving.filter((t) => t.placeholder).length;
  return { replaced: ref ? replacedNodes(ref.container) : [], gone: leaving.length - kept, kept };
}

/** 確かめてから当てるか: 置き換わる部品がある。 */
export function templateNeedsConfirm(loss: TemplateLoss): boolean {
  return loss.replaced.length > 0;
}

/** 確認の文（置き換わる部品と、消える遷移の数を言う）。`name` は画面・ダイアログの名前。 */
export function templateConfirmText(name: string, { replaced, gone, kept }: TemplateLoss): string {
  return [
    `「${name}」の中身（仮の部品でない部品 ${replaced.length} 個: ${replaced.slice(0, 8).join("、")}${replaced.length > 8 ? " ほか" : ""}）がテンプレートで置き換わります。`,
    gone > 0 ? `置き換わる部品から出ている遷移 ${gone} 本も消えます。` : "",
    // 残る遷移が無い画面では言わない（「遷移 3 本も消えます。仮の部品（遷移）は残ります。」は、何か残るように読める）
    kept > 0 ? "仮の部品（遷移）は残ります。" : "",
    "続けますか？（元に戻すで戻せます）",
  ].join("");
}
