import { extractTransitions } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { placeOfSelection, placeOnEnter, resolveScreenPlace } from "./screen-place";

const project = loadExample();
const transition = (from: string, node: string | undefined) =>
  extractTransitions(project).find((t) => t.from === from && t.node === node)!;

describe("画面ビューで開く場所", () => {
  it("選択が画面・部品なら、その場所", () => {
    expect(resolveScreenPlace(project, { kind: "container", id: "devices" }, null)).toEqual({
      container: "devices",
    });
    expect(
      resolveScreenPlace(
        project,
        { kind: "node", container: "deviceDetail", node: "delete" },
        null,
      ),
    ).toEqual({ container: "deviceDetail", node: "delete" });
  });

  it("選択が遷移なら、遷移元の画面とトリガーの部品", () => {
    const t = transition("deviceDetail", "delete");
    expect(placeOfSelection(project, { kind: "transition", key: t.key })).toEqual({
      container: "deviceDetail",
      node: "delete",
    });
    // 覚えている場所より、選んだ遷移が先
    expect(
      resolveScreenPlace(
        project,
        { kind: "transition", key: t.key },
        { container: "devices", node: "edit" },
      ),
    ).toEqual({ container: "deviceDetail", node: "delete" });
  });

  it("ほかのビューの選択（ER・データ）や選択なしでは、最後に開いていた場所", () => {
    const remembered = { container: "deviceDetail", node: "status" };
    expect(resolveScreenPlace(project, { kind: "data", entity: "Alarm" }, remembered)).toEqual(
      remembered,
    );
    expect(resolveScreenPlace(project, { kind: "entity", id: "Device" }, remembered)).toEqual(
      remembered,
    );
    expect(resolveScreenPlace(project, null, remembered)).toEqual(remembered);
  });

  it("覚えた画面が無くなっていたら先頭の画面、部品だけ無くなっていたら画面だけ", () => {
    expect(resolveScreenPlace(project, null, { container: "gone", node: "x" })).toEqual({
      container: "dashboard",
    });
    expect(resolveScreenPlace(project, null, { container: "devices", node: "gone" })).toEqual({
      container: "devices",
    });
    // 選択が無くなった物を指しているときも同じ（覚えた場所 → 先頭の順に探す）
    expect(
      resolveScreenPlace(project, { kind: "container", id: "gone" }, { container: "devices" }),
    ).toEqual({ container: "devices" });
    expect(resolveScreenPlace(project, { kind: "transition", key: "gone" }, null)).toEqual({
      container: "dashboard",
    });
  });

  it("同じ画面・ダイアログだけを選んで戻ったら、最後に選んでいた部品を残す（画面ビューへ入るときの場所）", () => {
    const remembered = { container: "deviceDetail", node: "status" };
    const same = { kind: "container", id: "deviceDetail" } as const;
    expect(placeOnEnter(project, same, remembered)).toEqual(remembered);
    expect(resolveScreenPlace(project, same, remembered)).toEqual(remembered);
    // 覚えた場所が画面だけ（部品を選んでいなかった）なら、画面だけ
    expect(placeOnEnter(project, same, { container: "deviceDetail" })).toEqual({
      container: "deviceDetail",
    });
    // 別の画面を選んで戻ったら、その画面（部品は足さない）
    const other = { kind: "container", id: "devices" } as const;
    expect(placeOnEnter(project, other, remembered)).toEqual({ container: "devices" });
    expect(resolveScreenPlace(project, other, remembered)).toEqual({ container: "devices" });
    // 部品・遷移を選んで戻ったら、今までどおりその場所（同じ画面でも、覚えた部品にはしない）
    expect(
      placeOnEnter(project, { kind: "node", container: "deviceDetail", node: "model" }, remembered),
    ).toEqual({ container: "deviceDetail", node: "model" });
    const t = transition("deviceDetail", "delete");
    expect(placeOnEnter(project, { kind: "transition", key: t.key }, remembered)).toEqual({
      container: "deviceDetail",
      node: "delete",
    });
    // 選択が場所を指さなければ（ER・データ・選択なし・無くなった遷移）、覚えた場所
    expect(placeOnEnter(project, { kind: "entity", id: "Device" }, remembered)).toBe(remembered);
    expect(placeOnEnter(project, null, remembered)).toBe(remembered);
    expect(placeOnEnter(project, { kind: "transition", key: "gone" }, remembered)).toBe(remembered);
    expect(placeOnEnter(project, null, null)).toBeNull();
    // 覚えた部品がもう無ければ、画面だけにする（無くなったものを確かめるのは resolveScreenPlace）
    const gone = { container: "deviceDetail", node: "gone" };
    expect(placeOnEnter(project, same, gone)).toEqual(gone);
    expect(resolveScreenPlace(project, same, gone)).toEqual({ container: "deviceDetail" });
  });

  it("画面が無ければ先頭のダイアログ、何も無ければ undefined", () => {
    expect(resolveScreenPlace({ screens: [], dialogs: project.dialogs }, null, null)).toEqual({
      container: project.dialogs[0]!.id,
    });
    expect(resolveScreenPlace({ screens: [], dialogs: [] }, null, null)).toBeUndefined();
  });
});
