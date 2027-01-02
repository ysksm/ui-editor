import { actionFieldOf } from "../../state/issue-node";
import type { IssuePath } from "@ui-editor/poc-model";

/** 検証のエラー 1 つ: アクション（の並び）から先の場所と、文。 */
export interface ActionProblem {
  rest: IssuePath;
  text: string;
}

/** 欄の鍵（`to`・`params.<名前>`）→ 欄の下に出す誤りと、検証の行から来たときの行き先の印。 */
export type FieldAt = (key: string) => { problem: string | undefined; "data-field": string };

/** 1 つのアクションの欄の、誤りと行き先の印。`field` は、そのアクションの印（`events.click[0]`）。 */
export const fieldsOf =
  (field: string, problems: readonly ActionProblem[]): FieldAt =>
  (key) => ({
    problem:
      problems
        .filter((p) => actionFieldOf(p.rest) === key)
        .map((p) => p.text)
        .join("\n") || undefined,
    "data-field": `${field}.${key}`,
  });

/** `at` の下の誤りだけを、そこから先の場所にして返す。 */
export const problemsUnder = (problems: readonly ActionProblem[], at: IssuePath): ActionProblem[] =>
  problems
    .filter((p) => at.every((key, i) => p.rest[i] === key))
    .map((p) => ({ ...p, rest: p.rest.slice(at.length) }));
