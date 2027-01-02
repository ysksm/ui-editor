import type { Project, ReferenceTarget } from "@ui-editor/poc-model";
import { renamedContainer, renamedId } from "./screen-place";

/**
 * 「使われている所」で調べている相手を、id の変更（画面・ダイアログ・エンティティ・属性。その元に戻す・やり直すも）に
 * 付いていかせる（変わらなければ、同じ物を返す）。使われている所を見てから id を変えたときに、一覧が消えないように。
 */
export function targetAfterEdit(
  target: ReferenceTarget | null,
  before: Project,
  after: Project,
): ReferenceTarget | null {
  if (!target) return target;
  if ("container" in target) {
    const renamed = renamedContainer(before, after);
    return target.container === renamed?.from ? { container: renamed.to } : target;
  }
  const renamed = renamedId(before.entities, after.entities);
  const entity = target.entity === renamed?.from ? renamed.to : target.entity;
  if (target.field === undefined) return entity === target.entity ? target : { entity };
  const fields = (project: Project, id: string) =>
    project.entities.find((e) => e.id === id)?.fields ?? [];
  const moved = renamedId(fields(before, target.entity), fields(after, entity));
  const field = target.field === moved?.from ? moved.to : target.field;
  return entity === target.entity && field === target.field ? target : { entity, field };
}
