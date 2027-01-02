import type { IssuePath, Project } from "@ui-editor/poc-model";
import type { Patch } from "immer";
import { issueNode } from "./issue-node";

/**
 * その編集が変えた所の名前（「機器詳細 › model」「機器」など）。履歴の一覧と、元に戻したときの知らせに出す。
 * 変えた所が 1 つの画面・ダイアログ・エンティティに収まらない編集（画面を作った・エンティティの id を変えた・
 * 図の整列など）は undefined。
 *
 * 編集の差分（immer のパッチ）の場所の、共通する先頭から読む。部品を消した・並べ替えたときは、親の `children` までが
 * 共通になるので、親の部品の名前になる（後ろへ詰めた別の部品の名前にしない）。
 */
export function editPlace(
  before: Project,
  after: Project,
  patches: readonly Patch[],
): string | undefined {
  const path = commonPath(patches.map((p) => p.path));
  return placeName(after, path) ?? placeName(before, path);
}

/** path の先頭の、全部に共通する部分。 */
function commonPath(paths: readonly IssuePath[]): IssuePath {
  const [first, ...rest] = paths;
  if (!first) return [];
  let n = first.length;
  for (const path of rest) {
    let i = 0;
    while (i < n && i < path.length && path[i] === first[i]) i++;
    n = i;
  }
  return first.slice(0, n);
}

function placeName(project: Project, path: IssuePath): string | undefined {
  const [head, at] = path;
  if ((head === "screens" || head === "dialogs") && typeof at === "number") {
    const node = issueNode(project, path);
    if (node) return `${node.container.name} › ${node.node.id}`;
    return project[head][at]?.name;
  }
  if (head === "entities" && typeof at === "number") return project.entities[at]?.name;
  if (head === "data") return project.entities.find((e) => e.id === at)?.name;
  return undefined;
}
