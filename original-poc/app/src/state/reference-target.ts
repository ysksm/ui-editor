import { findContainer, type Project, type ReferenceTarget } from "@ui-editor/poc-model";
import { renamedContainer, renamedId } from "./screen-place";

/** 名前 → 値のまとまり（state・パラメータ）の、名前の変更（並びは変わらない）。 */
function renamedKey(before: object | undefined, after: object | undefined, key: string): string {
  const names = (o: object | undefined) => Object.keys(o ?? {}).map((id) => ({ id }));
  const renamed = renamedId(names(before), names(after));
  return renamed?.from === key ? renamed.to : key;
}

/**
 * 「使われている所」で調べている相手を、id・名前の変更（画面・ダイアログ・パラメータ・state・エンティティ・属性。
 * その元に戻す・やり直すも）に付いていかせる（変わらなければ、同じ物を返す）。使われている所を見てから id を変えたときに、一覧が消えないように。
 */
export function targetAfterEdit(
  target: ReferenceTarget | null,
  before: Project,
  after: Project,
): ReferenceTarget | null {
  if (!target) return target;
  if ("state" in target) {
    const state = renamedKey(before.state, after.state, target.state);
    return state === target.state ? target : { state };
  }
  if ("container" in target) {
    const renamed = renamedContainer(before, after);
    const container = target.container === renamed?.from ? renamed.to : target.container;
    if (target.param === undefined) return container === target.container ? target : { container };
    const params = (project: Project, id: string) => findContainer(project, id)?.container.params;
    const param = renamedKey(
      params(before, target.container),
      params(after, container),
      target.param,
    );
    return container === target.container && param === target.param ? target : { container, param };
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
