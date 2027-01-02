import {
  addContainer,
  deleteContainer,
  extractTransitions,
  renameContainerId,
  type Project,
} from "@ui-editor/poc-model";
import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import {
  placeAfterRename,
  placeOfSelection,
  placeOnEnter,
  renamedContainer,
  resolveScreenPlace,
  selectionAfterRename,
} from "./screen-place";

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

describe("画面・ダイアログの id の変更", () => {
  const edited = (recipe: (d: Project) => void) => produce(project, recipe);

  it("id だけが変わった画面・ダイアログを、前後のプロジェクトから読み取る（元に戻した向きも）", () => {
    const screen = edited((d) => renameContainerId(d, "deviceDetail", "deviceInfo"));
    expect(renamedContainer(project, screen)).toEqual({ from: "deviceDetail", to: "deviceInfo" });
    expect(renamedContainer(screen, project)).toEqual({ from: "deviceInfo", to: "deviceDetail" });
    const dialog = edited((d) => renameContainerId(d, "deviceDelete", "confirmDelete"));
    expect(renamedContainer(project, dialog)).toEqual({
      from: "deviceDelete",
      to: "confirmDelete",
    });
  });

  it("id の変更でない編集（名前・追加・削除・入れ替え・重複）は拾わない", () => {
    expect(renamedContainer(project, project)).toBeUndefined();
    // 画面の中身・名前だけの編集
    expect(
      renamedContainer(
        project,
        edited((d) => void (d.screens[0]!.name = "ホーム")),
      ),
    ).toBeUndefined();
    // 追加・削除（数が変わる）
    expect(
      renamedContainer(
        project,
        edited((d) => void addContainer(d, "screen")),
      ),
    ).toBeUndefined();
    expect(
      renamedContainer(
        project,
        edited((d) => deleteContainer(d, "deviceDetail")),
      ),
    ).toBeUndefined();
    // 数は同じでも、途中の 1 つを消して 1 つ足した（並びがずれて 2 か所が変わる）
    expect(
      renamedContainer(
        project,
        edited((d) => {
          deleteContainer(d, "devices");
          addContainer(d, "screen");
        }),
      ),
    ).toBeUndefined();
    // 2 つの id を入れ替えた・2 か所を同時に変えた（どれがどれになったかを決めない）
    expect(
      renamedContainer(
        project,
        edited((d) => {
          d.screens[0]!.id = "devices";
          d.screens[1]!.id = "dashboard";
        }),
      ),
    ).toBeUndefined();
    expect(
      renamedContainer(
        project,
        edited((d) => {
          d.screens[0]!.id = "home";
          d.dialogs[0]!.id = "form";
        }),
      ),
    ).toBeUndefined();
    // 既にある id と同じにした（重複。検証でエラーになる形）は、id の変更として扱わない
    expect(
      renamedContainer(
        project,
        edited((d) => void (d.screens[0]!.id = "devices")),
      ),
    ).toBeUndefined();
  });

  it("覚えた場所と選択を、新しい id へ付け替える（部品はそのまま。ほかの画面・ほかの種類の選択は変えない）", () => {
    const renamed = { from: "deviceDetail", to: "deviceInfo" };
    expect(placeAfterRename({ container: "deviceDetail", node: "status" }, renamed)).toEqual({
      container: "deviceInfo",
      node: "status",
    });
    expect(placeAfterRename({ container: "deviceDetail" }, renamed)).toEqual({
      container: "deviceInfo",
    });
    const other = { container: "devices", node: "edit" };
    expect(placeAfterRename(other, renamed)).toBe(other);
    expect(placeAfterRename(null, renamed)).toBeNull();

    expect(selectionAfterRename({ kind: "container", id: "deviceDetail" }, renamed)).toEqual({
      kind: "container",
      id: "deviceInfo",
    });
    expect(
      selectionAfterRename({ kind: "node", container: "deviceDetail", node: "status" }, renamed),
    ).toEqual({ kind: "node", container: "deviceInfo", node: "status" });
    const others = [
      { kind: "container", id: "devices" },
      { kind: "node", container: "devices", node: "edit" },
      { kind: "entity", id: "Device" },
      { kind: "data", entity: "Device", id: "dev-001" },
      null,
    ] as const;
    for (const sel of others) expect(selectionAfterRename(sel, renamed)).toBe(sel);
  });
});
