import {
  extractTransitions,
  findContainer,
  type Issue,
  type IssuePath,
  type Project,
  type Transition,
} from "@ui-editor/poc-model";
import { issueNode } from "./issue-node";
import type { Place } from "./store";

/**
 * path がその遷移（遷移のアクションそのものか、そのアクション自身の項目）を指すなら、遷移から先の path
 * （`to`・`dialog`・`params.<名前>`・`when` など。遷移そのものなら空）。指していなければ undefined。
 * path は要素ごとに前から比べる（文字列につなぐと、`…click.1` と `…click.10` が紛れる）。
 * 遷移の path に続く残りが `onClose` で始まるものは、その遷移のものにしない: openDialog の onClose の中は、
 * 別の遷移（自分の path で当たる）か、遷移でないアクション（部品のパネルで直す）。
 */
export function transitionRest(
  t: Pick<Transition, "path">,
  path: IssuePath,
): IssuePath | undefined {
  if (t.path.length > path.length || !t.path.every((p, i) => p === path[i])) return undefined;
  const rest = path.slice(t.path.length);
  return rest[0] === "onClose" ? undefined : rest;
}

/** path が指す遷移（入れ子の遷移 = onClose の中の遷移は、いちばん内側のもの）。 */
function transitionAt(project: Project, path: IssuePath): Transition | undefined {
  let found: Transition | undefined;
  for (const t of extractTransitions(project))
    if (transitionRest(t, path) && (!found || t.path.length > found.path.length)) found = t;
  return found;
}

/**
 * 検証の問題の場所（path）から、開くビューと選ぶものを決める。
 * 画面・ダイアログの中の問題は: 遷移（仮の部品のままの遷移・遷移先が無いなど）→ フロービューでその遷移。
 * 部品（文言・表示条件・遷移でないアクションなど）→ 画面ビューでその部品（欄は部品のパネルにある）。
 * 受け取るパラメータ・画面を開いたときのアクション → 画面ビューでその画面の設定。
 * 画面・ダイアログそのもの（id・名前・path・役割・エンティティ）→ フロービューでその画面
 * （役割とエンティティは「テンプレートを適用」でしか変えられないので、画面ビューへは送らない）。
 * state → 画面ビューの、先頭の画面の設定（state はプロジェクト全体で 1 つで、どの画面の設定にも同じものが出る）。
 */
export function issueTarget(project: Project, issue: Pick<Issue, "path">): Place | undefined {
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
    if (t)
      return {
        view: "flow",
        selection: { kind: "transition", key: t.key },
        goal: issue.path.slice(t.path.length),
      };
    const at = issueNode(project, issue.path);
    if (at)
      return {
        view: "screen",
        selection: { kind: "node", container: at.container.id, node: at.node.id },
        goal: at.rest,
      };
    const container = (head === "screens" ? project.screens : project.dialogs)[a];
    if (!container) return { view: "flow", selection: null };
    const selection = { kind: "container", id: container.id } as const;
    return b === "params" || b === "events"
      ? { view: "screen", selection, goal: issue.path.slice(2) }
      : { view: "flow", selection };
  }
  if (head === "state") {
    const first = project.screens[0] ?? project.dialogs[0];
    return (
      first && {
        view: "screen",
        selection: { kind: "container", id: first.id },
        goal: issue.path,
      }
    );
  }
  if (head === "layout") {
    return { view: a === "er" ? "er" : "flow", selection: null };
  }
  if (head === "entry") {
    // 最初の画面の指定（参照の一覧から）。無い画面を指しているとき（検証のエラー）は、選ぶものが無い
    const entry = project.entry !== undefined && findContainer(project, project.entry);
    return {
      view: "flow",
      selection: entry ? { kind: "container", id: entry.container.id } : null,
    };
  }
  return undefined;
}
