import { findContainer } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { defaultSample, sampleKey, sampleParams, sampleRecords } from "./sample-record";

const project = loadExample();
const container = (id: string) => findContainer(project, id)!.container;

describe("表示するデータ", () => {
  it("レコードを受け取る画面・ダイアログは、そのパラメータと先頭のレコードが分かる", () => {
    const detail = sampleRecords(project, container("deviceDetail"))!;
    expect(detail.param).toBe("deviceId");
    expect(detail.records.map((r) => sampleKey(detail, r)).slice(0, 2)).toEqual([
      "dev-001",
      "dev-002",
    ]);
    expect(defaultSample(detail)).toBe("dev-001");
    expect(sampleParams(detail, defaultSample(detail))).toEqual({ deviceId: "dev-001" });
    // ダイアログも同じ
    const del = sampleRecords(project, container("deviceDelete"));
    expect(sampleParams(del, defaultSample(del))).toEqual({ deviceId: "dev-001" });
  });

  it('レコードなし（""）を選んだら、パラメータを渡さない', () => {
    expect(sampleParams(sampleRecords(project, container("deviceDetail")), "")).toEqual({});
  });

  it("レコードを受け取らない画面は、選ぶものなし・パラメータなし", () => {
    const list = sampleRecords(project, container("devices"));
    expect(list).toBeUndefined();
    expect(defaultSample(list)).toBe("");
    expect(sampleParams(list, "dev-001")).toEqual({});
  });
});
