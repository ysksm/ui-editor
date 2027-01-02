import {
  describeReferences,
  findReferences,
  type Project,
  type ReferenceTarget,
} from "@ui-editor/poc-model";

/**
 * 名前（id）を変えるときの確認。構造の参照（`rewritten` に書いたもの）は書き換えるが、
 * 式の中の参照は書き換わらないので、あれば示して確かめる（FR-ER-08）。無ければ、すぐ変える。
 */
export function confirmExpressions(
  project: Project,
  target: ReferenceTarget,
  requestConfirm: (text: string, okLabel: string, onOk: () => void) => void,
  what: string,
  run: () => void,
  rewritten = "フィールド・画面・アクションなど",
): void {
  const exprs = findReferences(project, target).filter((r) => r.expression);
  if (exprs.length === 0) {
    run();
    return;
  }
  requestConfirm(
    `${what}と、参照（${rewritten}）は書き換えますが、次の式は書き換わりません（あとで直してください）:\n${describeReferences(exprs)}`,
    "変える",
    run,
  );
}
