import type { Project } from "@ui-editor/poc-model";
import { loadExample } from "../example";

/**
 * テスト用: 機器を参照する「作業票」を足した題材。作業票が指している機器（dev-002 = コアスイッチ B）は、
 * 参照されているので消せない（ref の既定の restrict）。プレビューで失敗するアクションを起こすのに使う。
 */
export function restrictExample(): Project {
  const project = loadExample();
  project.entities.push({
    id: "Ticket",
    name: "作業票",
    primaryKey: "id",
    displayField: "title",
    fields: [
      { id: "id", type: "id" },
      { id: "title", type: "string", name: "件名", required: true },
      { id: "device", type: "ref", name: "機器", entity: "Device" },
    ],
  });
  project.data.Ticket = [{ id: "tk-001", title: "ファン交換", device: "dev-002" }];
  return project;
}
