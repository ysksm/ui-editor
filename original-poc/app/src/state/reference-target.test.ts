import {
  deleteParam,
  deleteStateKey,
  renameContainerId,
  renameParam,
  renameStateKey,
  type Project,
  type ReferenceTarget,
} from "@ui-editor/poc-model";
import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { targetAfterEdit } from "./reference-target";

describe("「使われている所」の相手を、名前の変更に付いていかせる", () => {
  const edited = (p: Project, recipe: (d: Project) => void): Project => produce(p, recipe);
  const before = edited(loadExample(), (d) => void (d.state = { keyword: "", page: 1 }));
  const after = (recipe: (d: Project) => void, target: ReferenceTarget) =>
    targetAfterEdit(target, before, edited(before, recipe));

  it("パラメータ: 名前・画面の id の変更に付いていく。ほかの画面の同じ名前には付いていかない", () => {
    const param: ReferenceTarget = { container: "deviceDetail", param: "deviceId" };
    expect(after((d) => renameParam(d, "deviceDetail", "deviceId", "id"), param)).toEqual({
      container: "deviceDetail",
      param: "id",
    });
    expect(after((d) => renameContainerId(d, "deviceDetail", "detail"), param)).toEqual({
      container: "detail",
      param: "deviceId",
    });
    expect(after((d) => renameParam(d, "deviceEdit", "deviceId", "id"), param)).toBe(param);
    // 消したら、相手はそのまま（一覧が「もうありません」と出す）
    expect(after((d) => deleteParam(d, "deviceDetail", "deviceId"), param)).toBe(param);
  });

  it("state: 名前の変更に付いていく（元に戻すも）", () => {
    const keyword: ReferenceTarget = { state: "keyword" };
    const renamed = edited(before, (d) => renameStateKey(d, "keyword", "q"));
    expect(targetAfterEdit(keyword, before, renamed)).toEqual({ state: "q" });
    expect(targetAfterEdit({ state: "q" }, renamed, before)).toEqual(keyword);
    expect(after((d) => renameStateKey(d, "page", "n"), keyword)).toBe(keyword);
    expect(after((d) => deleteStateKey(d, "keyword"), keyword)).toBe(keyword);
  });
});
