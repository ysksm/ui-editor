import { listRecords } from "@ui-editor/poc-datastore";
import type { Container, Entity, Project } from "@ui-editor/poc-model";

type DataRecord = ReturnType<typeof listRecords>[number];

/**
 * 画面・ダイアログが「そのエンティティのレコード 1 件」をパラメータで受け取るときの、見本にできるレコード
 * （「この画面のプレビュー」の見本のレコード・「ここからプレビュー」で渡す値）。受け取らなければ undefined。
 */
export interface SampleRecords {
  /** レコードを受け取るパラメータの名前。 */
  param: string;
  entity: Entity;
  records: DataRecord[];
}

export function sampleRecords(project: Project, container: Container): SampleRecords | undefined {
  const param = Object.entries(container.params ?? {}).find(
    ([, def]) => def.type === "ref" && def.entity === container.entity,
  )?.[0];
  const entity = project.entities.find((e) => e.id === container.entity);
  if (param === undefined || !entity) return undefined;
  return { param, entity, records: listRecords(project, project.data, entity.id) };
}

/** レコードの主キー（見本のレコードの選択肢の値）。 */
export function sampleKey(sample: SampleRecords, record: DataRecord): string {
  return String(record[sample.entity.primaryKey]);
}

/** はじめに選ぶ見本のレコード（先頭。無ければ ""）。 */
export function defaultSample(sample: SampleRecords | undefined): string {
  const first = sample?.records[0];
  return sample && first ? sampleKey(sample, first) : "";
}

/** 見本のレコード（主キー。"" はレコードなし）を、画面・ダイアログに渡すパラメータにする。 */
export function sampleParams(
  sample: SampleRecords | undefined,
  key: string,
): Record<string, unknown> {
  return sample && key ? { [sample.param]: key } : {};
}
