import { checkProject, type Issue, type Project } from "@ui-editor/poc-model";
import { checkExpressions } from "@ui-editor/poc-runtime";

/**
 * 検証の結果: 参照・整合性（poc-model）と、式そのものの誤り（poc-runtime。model は式の中身を調べない）。
 * エラーを先に、警告を後に並べる（それぞれの中では、調べた順のまま）。
 */
export function projectIssues(project: Project): Issue[] {
  const all = [...checkProject(project), ...checkExpressions(project)];
  return [
    ...all.filter((i) => i.severity === "error"),
    ...all.filter((i) => i.severity !== "error"),
  ];
}
