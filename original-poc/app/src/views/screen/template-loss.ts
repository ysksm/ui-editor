import {
  applyTemplate,
  extractTransitions,
  findContainer,
  replacedNodes,
  type Kind,
  type Project,
} from "@ui-editor/poc-model";
import { produce } from "immer";
import { transitionsFrom } from "./remove-node";
import type { TemplateChoice } from "./template-choice";

/** 当てるテンプレート（役割とエンティティ）。 */
export interface TemplateSpec {
  kind: Kind;
  entity: string;
}

/**
 * テンプレートを当てると無くなるもの（確認の文に使う）。当てる前のプロジェクトから決める。
 */
export interface TemplateLoss {
  /** 置き換わる部品（仮の部品でない部品）の id。 */
  replaced: string[];
  /** 置き換わる部品から出ている遷移の数。部品と一緒に消える。 */
  fromReplaced: number;
  /**
   * 仮の部品の遷移のうち、引き継がれずに消える数。
   * 仮の部品はテンプレートの操作ボタンの並びへ引き継がれるが、引き継がれない置き方がある
   * （いちばん上が仮の部品で、その中の本物の Box に入れた仮の部品。一覧を当てたときの、本物の部品の中の仮の表）。
   */
  fromPlaceholders: number;
  /** 当てた後も残る、部品から出ている遷移の数（引き継がれた仮の部品の遷移。テンプレートは遷移を作らない）。 */
  keptFromPlaceholders: number;
}

/**
 * テンプレートを当てると無くなるものを数える。
 * 消える遷移の数は、試しに当てた結果から出す（当てる前後の、この画面・ダイアログから出ている遷移の数の差）。
 * テンプレートは遷移（navigate・openDialog）を作らないので、差がそのまま消える数になる。
 * どの置き方の仮の部品が引き継がれるかを、ここで決め直さない（決め方はパッケージの applyTemplate にある。
 * 部品の id から数えると、引き継がれない仮の部品の遷移が数に入らず、「残ります」と言ったまま消える）。
 */
export function templateLoss(
  project: Project,
  containerId: string,
  spec: TemplateSpec,
): TemplateLoss {
  const ref = findContainer(project, containerId);
  const replaced = ref ? replacedNodes(ref.container) : [];
  const fromReplaced = transitionsFrom(project, containerId, new Set(replaced));
  const leaving = (p: Project) => extractTransitions(p).filter((t) => t.from === containerId);
  let lost = fromReplaced;
  let keptFromPlaceholders = 0;
  try {
    const applied = leaving(produce(project, (d: Project) => applyTemplate(d, containerId, spec)));
    lost = leaving(project).length - applied.length;
    keptFromPlaceholders = applied.filter((t) => t.node !== undefined).length;
  } catch {
    // 当てられないとき（画面やエンティティが無い）は、適用のほうが理由を知らせる。ここでは、分かる数だけ返す
  }
  return {
    replaced,
    fromReplaced,
    fromPlaceholders: Math.max(0, lost - fromReplaced),
    keptFromPlaceholders,
  };
}

/** 確かめてから当てるか: 置き換わる部品がある・引き継がれない仮の部品の遷移がある。 */
export function templateNeedsConfirm(loss: TemplateLoss): boolean {
  return loss.replaced.length > 0 || loss.fromPlaceholders > 0;
}

/** 確認の文（置き換わる部品と、消える遷移の数を言う）。`name` は画面・ダイアログの名前。 */
export function templateConfirmText(name: string, loss: TemplateLoss): string {
  const { replaced, fromReplaced, fromPlaceholders, keptFromPlaceholders } = loss;
  // 「仮の部品（遷移）は残ります」と言うのは、残る遷移があるときだけ（仮の部品が無い画面・引き継げない 1 本しか
  // 無い画面で、残ると言わない。「遷移 3 本も消えます。仮の部品（遷移）は残ります。」は、何か残るように読める）
  const kept = keptFromPlaceholders > 0;
  const placeholders =
    fromPlaceholders > 0
      ? kept
        ? `仮の部品の遷移のうち ${fromPlaceholders} 本も、引き継げずに消えます。ほかの仮の部品（遷移）は残ります。`
        : `仮の部品の遷移 ${fromPlaceholders} 本も、引き継げずに消えます。`
      : kept
        ? "仮の部品（遷移）は残ります。"
        : "";
  return [
    replaced.length > 0
      ? `「${name}」の中身（仮の部品でない部品 ${replaced.length} 個: ${replaced.slice(0, 8).join("、")}${replaced.length > 8 ? " ほか" : ""}）がテンプレートで置き換わります。`
      : `「${name}」にテンプレートを当てます。`,
    fromReplaced > 0 ? `置き換わる部品から出ている遷移 ${fromReplaced} 本も消えます。` : "",
    placeholders,
    "続けますか？（元に戻すで戻せます）",
  ].join("");
}

/** 確認に出したもの（「置き換える」を押した時点で、同じかを確かめる）。 */
export interface TemplateAsk {
  /** 画面・ダイアログの名前（確認の文と、お知らせの文に使う）。 */
  name: string;
  spec: TemplateSpec;
  /** 確認の文（templateConfirmText）。 */
  text: string;
}

/**
 * 確認の「置き換える」を押した時点で、もう一度決め直す（削除の確認の recheck と同じ考え。remove-node.ts）。
 * 確認はフォーカスを閉じ込めないので、開いたまま後ろを変えられる。確認の文で言ったものと違えば、当てない:
 * - 画面・ダイアログが見つからない（消したか、id を変えた。id を変えた後の画面は、別のものとして扱う）。
 * - 別の画面・別のビューへ移っていた（`shown` = 画面ビューが今表示している画面・ダイアログ。ほかのビューなら undefined）。
 *   見えていない画面の中身を置き換えない。
 * - 選んでいる役割・エンティティが、確認を出したときと違う（`chosen` = 今描かれている画面で選んでいるもの。
 *   template-choice.ts。欄に見えているものと違うテンプレートを当てない）。確認を開いたまま別の画面へ行って戻ると、
 *   欄は画面の今の設定に戻るので、自分で選び直していなくても違うことがある。
 * - 置き換わる部品・消える遷移が変わっていた（今のプロジェクトで作った確認の文が、出した文と違う。
 *   確認で言った数と違うものを消さない。文が同じなら、後ろで何かを変えていても当てる）。
 *
 * 当てないときの `again` は、同じ画面でやり直せるか（文でもそう言う。呼んだ側が、やり直す所へフォーカスを移す）。
 * 役割・エンティティを選んでいない間は「テンプレートを適用」が押せないので、先に選ぶように言う。
 */
export function templateRecheck(
  asked: TemplateAsk,
  project: Project,
  containerId: string,
  shown: string | undefined,
  chosen: TemplateChoice | undefined,
): { ok: true } | { ok: false; text: string; again: boolean } {
  const retry = `${chosen?.kind && chosen.entity ? "" : "役割とエンティティを選んで、"}もう一度、テンプレートを適用してください`;
  const no = (why: string, again: boolean) => ({
    ok: false as const,
    text: `${why}、テンプレートを当てていません${again ? `。${retry}` : ""}`,
    again,
  });
  if (!findContainer(project, containerId))
    return no(`「${asked.name}」が見つからない（id を変えたか、削除しました）ので`, false);
  if (shown !== containerId || !chosen) return no(`「${asked.name}」を表示していないので`, false);
  if (chosen.kind !== asked.spec.kind || chosen.entity !== asked.spec.entity)
    return no("役割かエンティティが、確認を出したときと違うので", true);
  // 名前は、確認を出したときのもので比べる（後ろで名前を変えただけなら、置き換わるものは同じ）
  const now = templateConfirmText(asked.name, templateLoss(project, containerId, asked.spec));
  return now === asked.text ? { ok: true } : no(`「${asked.name}」の中身が変わったので`, true);
}
