import {
  extractTransitions,
  type Issue,
  type IssuePath,
  type Project,
  type Transition,
} from "@ui-editor/poc-model";
import { issueNode } from "./issue-node";
import type { Selection, ViewId } from "./store";

/**
 * path が指す遷移: 遷移のアクションそのものか、そのアクション自身の項目（`….to`・`….dialog`・`….params.<名前>`・`….when` など）。
 * path は要素ごとに前から比べる（文字列につなぐと、`…click.1` と `…click.10` が紛れる）。
 * 遷移の path に続く残りが `onClose` で始まるものは、その遷移のものにしない: openDialog の onClose の中は、
 * 別の遷移（自分の path で当たる）か、遷移でないアクション（部品のパネルで直す）。
 */
function transitionAt(project: Project, path: IssuePath): Transition | undefined {
  let found: Transition | undefined;
  for (const t of extractTransitions(project)) {
    if (t.path.length > path.length || !t.path.every((p, i) => p === path[i])) continue;
    if (path[t.path.length] === "onClose") continue;
    if (!found || t.path.length > found.path.length) found = t;
  }
  return found;
}

/**
 * 検証の問題の場所（path）から、開くビューと選ぶものを決める。
 * 画面・ダイアログの中の問題は: 遷移（仮の部品のままの遷移・遷移先が無いなど）→ フロービューでその遷移。
 * 部品（文言・表示条件・遷移でないアクションなど）→ 画面ビューでその部品（欄は部品のパネルにある）。
 * 画面・ダイアログそのもの（id・名前・path・役割・エンティティ・パラメータ・開いたときのアクション）→ フロービューでその画面
 * （役割とエンティティは「テンプレートを適用」でしか変えられないので、画面ビューへは送らない）。
 */
export function issueTarget(
  project: Project,
  issue: Pick<Issue, "path">,
): { view: ViewId; selection: Selection } | undefined {
  const [head, a, b, c] = issue.path;
  if (head === "entities" && typeof a === "number") {
    const entity = project.entities[a];
    if (!entity) return { view: "er", selection: null };
    const field = b === "fields" && typeof c === "number" ? entity.fields[c]?.id : undefined;
    return { view: "er", selection: { kind: "entity", id: entity.id, field } };
  }
  if (head === "data" && typeof a === "string") {
    return { view: "data", selection: { kind: "data", entity: a } };
  }
  if ((head === "screens" || head === "dialogs") && typeof a === "number") {
    const t = transitionAt(project, issue.path);
    if (t) return { view: "flow", selection: { kind: "transition", key: t.key } };
    const at = issueNode(project, issue.path);
    if (at)
      return {
        view: "screen",
        selection: { kind: "node", container: at.container.id, node: at.node.id },
      };
    const container = (head === "screens" ? project.screens : project.dialogs)[a];
    return { view: "flow", selection: container ? { kind: "container", id: container.id } : null };
  }
  if (head === "layout") {
    return { view: a === "er" ? "er" : "flow", selection: null };
  }
  if (head === "entry") return { view: "flow", selection: null };
  return undefined;
}
