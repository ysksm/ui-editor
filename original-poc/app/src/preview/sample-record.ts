import { listRecords } from "@ui-editor/poc-datastore";
import type { Container, Entity, Project } from "@ui-editor/poc-model";

type DataRecord = ReturnType<typeof listRecords>[number];

/**
 * 画面・ダイアログが「そのエンティティのレコード 1 件」をパラメータで受け取るときの、渡せるレコード
 * （画面ビューの「表示するデータ」。フローの「ここからプレビュー」は先頭のものを渡す）。受け取らなければ undefined。
 */
export interface SampleRecords {
  /** レコードを受け取るパラメータの名前。 */
  param: string;
  entity: Entity;
  records: DataRecord[];
}

/** 画面・ダイアログのレコード（`record`）を決めるパラメータ: 扱うエンティティを指す、最初の参照（poc-runtime の scope.ts と同じ決め方）。 */
export function recordParam(container: Container): string | undefined {
  return Object.entries(container.params ?? {}).find(
    ([, def]) => def.type === "ref" && def.entity === container.entity,
  )?.[0];
}

export function sampleRecords(project: Project, container: Container): SampleRecords | undefined {
  const param = recordParam(container);
  const entity = project.entities.find((e) => e.id === container.entity);
  if (param === undefined || !entity) return undefined;
  return { param, entity, records: listRecords(project, project.data, entity.id) };
}

/** レコードの主キー（「表示するデータ」の選択肢の値）。 */
export function sampleKey(sample: SampleRecords, record: DataRecord): string {
  return String(record[sample.entity.primaryKey]);
}

/** レコードの呼び名（「コアスイッチ A（dev-001）」）。 */
export function sampleName(sample: SampleRecords, record: DataRecord): string {
  const key = sampleKey(sample, record);
  return `${String(record[sample.entity.displayField ?? sample.entity.primaryKey] ?? key)}（${key}）`;
}

/** 選んでいるレコードの呼び名。「レコードなし」（""）・見つからないなら undefined。 */
export function chosenName(sample: SampleRecords, key: string): string | undefined {
  const record = key === "" ? undefined : sample.records.find((r) => sampleKey(sample, r) === key);
  return record && sampleName(sample, record);
}

/** はじめに選ぶレコード（先頭。無ければ ""）。 */
export function defaultSample(sample: SampleRecords | undefined): string {
  const first = sample?.records[0];
  return sample && first ? sampleKey(sample, first) : "";
}

/**
 * 「表示するデータ」で選んでいるレコード（主キー。"" はレコードなし）。まだ選んでいない（undefined）か、選んだレコードが
 * サンプルデータに無い（データビューで消した）なら、はじめに選ぶレコード。
 */
export function chosenSample(
  sample: SampleRecords | undefined,
  chosen: string | undefined,
): string {
  if (!sample || chosen === "") return "";
  const found = chosen !== undefined && sample.records.some((r) => sampleKey(sample, r) === chosen);
  return found ? chosen : defaultSample(sample);
}

/** 選んだレコード（主キー。"" はレコードなし）を、画面・ダイアログに渡すパラメータにする。 */
export function sampleParams(
  sample: SampleRecords | undefined,
  key: string,
): Record<string, unknown> {
  return sample && key ? { [sample.param]: key } : {};
}
