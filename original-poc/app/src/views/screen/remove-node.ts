import {
  extractTransitions,
  findContainer,
  findNode,
  parentOf,
  walkNodes,
  type Node,
  type Project,
} from "@ui-editor/poc-model";

/**
 * 部品を消すときに決まること（パネルの × と、木の行の Delete / Backspace が、同じ決め方を使う）。
 * 消す前の木とプロジェクトから決める。
 */
export interface Removal {
  /** 消す部品の id。 */
  node: string;
  /** 画面かダイアログか（確認の文に使う）。 */
  kind: "screen" | "dialog";
  /** 中の部品（子孫）の数。一緒に消える。 */
  inside: number;
  /** その部品か中の部品から出ている遷移の数。一緒に消える。 */
  transitions: number;
  /** いちばん上の部品か（消すと、中身が無くなる）。 */
  root: boolean;
  /** 消した後に選ぶ部品（次の兄弟 → 前の兄弟 → 親）。いちばん上の部品を消したら undefined（画面だけを選ぶ）。 */
  next: string | undefined;
}

/** 部品とその中の部品の id。 */
export function nodeIds(node: Node): Set<string> {
  const ids = new Set<string>();
  walkNodes(node, [], (n) => void ids.add(n.id));
  return ids;
}

/** その画面・ダイアログの、`nodes` のどれかから出ている遷移の数。 */
export function transitionsFrom(
  project: Project,
  containerId: string,
  nodes: ReadonlySet<string>,
): number {
  return extractTransitions(project).filter(
    (t) => t.from === containerId && t.node !== undefined && nodes.has(t.node),
  ).length;
}

/** その部品を消すときに決まること。画面・ダイアログか部品が無ければ undefined。 */
export function removalOf(
  project: Project,
  containerId: string,
  nodeId: string,
): Removal | undefined {
  const ref = findContainer(project, containerId);
  const root = ref?.container.root;
  const node = findNode(root, nodeId);
  if (!ref || !root || !node) return undefined;
  const ids = nodeIds(node);
  const parent = parentOf(root, nodeId);
  const siblings = parent?.children ?? [];
  const at = siblings.findIndex((n) => n.id === nodeId);
  return {
    node: nodeId,
    kind: ref.kind,
    inside: ids.size - 1,
    transitions: transitionsFrom(project, containerId, ids),
    root: root.id === nodeId,
    next: parent && (siblings[at + 1]?.id ?? siblings[at - 1]?.id ?? parent.id),
  };
}

/** 確かめてから消すか: 子を持つ・遷移が出ている・いちばん上の部品。遷移の無い葉は、すぐ消す。 */
export function needsConfirm(r: Removal): boolean {
  return r.inside > 0 || r.transitions > 0 || r.root;
}

/** 確認の文（一緒に消えるものの数を言う）。 */
export function confirmText(r: Removal): string {
  return [
    `${r.node} を削除しますか？`,
    r.inside > 0 ? `中の部品 ${r.inside} 個も消えます。` : "",
    r.transitions > 0 ? `ここから出ている遷移 ${r.transitions} 本も消えます。` : "",
    r.root
      ? `いちばん上の部品なので、この${r.kind === "screen" ? "画面" : "ダイアログ"}の中身が無くなります。`
      : "",
    "（元に戻すで戻せます）",
  ].join("");
}

/** 消した後のお知らせの文（一緒に消えたものがあれば、その数も）。 */
export function removedText(r: Removal): string {
  const also = [
    r.inside > 0 ? `中の部品 ${r.inside} 個` : "",
    r.transitions > 0 ? `遷移 ${r.transitions} 本` : "",
  ].filter(Boolean);
  return `${r.node}${also.length > 0 ? ` と、${also.join("・")}` : " "}を削除しました（元に戻すで戻せます）`;
}

/**
 * 確認の「削除する」を押した時点で、もう一度決め直す。
 * 確認はフォーカスを閉じ込めないので、開いたまま後ろを変えられる。確認の文で言った数と違うものは消さない。
 * 後ろで別の画面・別のビューへ移っていたときも消さない（`shown` = 画面ビューが今表示している画面・ダイアログ。
 * ほかのビューを表示しているなら undefined）: 確認の文には画面の名前が無いので、今見えている画面の部品のことに読める。
 */
export function recheck(
  asked: Removal,
  project: Project,
  containerId: string,
  shown: string | undefined,
): { ok: true; removal: Removal } | { ok: false; text: string } {
  const now = removalOf(project, containerId, asked.node);
  if (!now) return { ok: false, text: `${asked.node} はもうありません（削除していません）` };
  if (shown !== containerId)
    return {
      ok: false,
      text: `${asked.node} のある${now.kind === "screen" ? "画面" : "ダイアログ"}を表示していないので、削除していません`,
    };
  if (
    now.inside !== asked.inside ||
    now.transitions !== asked.transitions ||
    now.root !== asked.root
  )
    return {
      ok: false,
      text: `${asked.node} の中身が変わったので、削除していません。もう一度、削除してください`,
    };
  return { ok: true, removal: now };
}
