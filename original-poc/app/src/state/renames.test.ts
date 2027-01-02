import {
  addContainer,
  addField,
  addNode,
  deleteContainer,
  deleteField,
  extractTransitions,
  findNode,
  moveNode,
  renameContainerId,
  renameEntityId,
  renameField,
  renameNodeId,
  updateContainer,
  type Project,
} from "@ui-editor/poc-model";
import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import {
  followRename,
  placeAfterRename,
  renameBetween,
  renamedContainer,
  selectionAfterRename,
  type Rename,
} from "./renames";
import type { Selection } from "./store";

const project = loadExample();
const edited = (recipe: (d: Project) => void) => produce(project, recipe);

describe("画面・ダイアログの id の変更", () => {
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
});

describe("1 手の編集で変わった id", () => {
  const changes: [string, (d: Project) => void, Rename][] = [
    [
      "画面",
      (d) => renameContainerId(d, "deviceDetail", "deviceInfo"),
      { kind: "container", from: "deviceDetail", to: "deviceInfo" },
    ],
    [
      "ダイアログの部品",
      (d) => renameNodeId(d, "deviceEdit", "save", "store"),
      { kind: "node", container: "deviceEdit", from: "save", to: "store" },
    ],
    [
      "いちばん上の部品",
      (d) => renameNodeId(d, "devices", "page", "main"),
      { kind: "node", container: "devices", from: "page", to: "main" },
    ],
    [
      "エンティティ（ほかのエンティティの入れ子の相手も書き換わる）",
      (d) => renameEntityId(d, "Alarm", "Alert"),
      { kind: "entity", from: "Alarm", to: "Alert" },
    ],
    [
      "属性（画面のアクションも書き換わる）",
      (d) => renameField(d, "Device", "name", "label"),
      { kind: "field", entity: "Device", from: "name", to: "label" },
    ],
  ];

  it.each(changes)("%s: 前後を見比べて読み取る（元に戻した向きも）", (_, recipe, rename) => {
    const after = edited(recipe);
    expect(renameBetween(project, after)).toEqual(rename);
    expect(renameBetween(after, project)).toEqual({ ...rename, from: rename.to, to: rename.from });
  });

  it.each<[string, (d: Project) => void]>([
    ["部品の追加", (d) => void addNode(d, "devices", "Text")],
    ["部品の並べ替え", (d) => moveNode(d, "devices", "edit", 1)],
    ["部品の値", (d) => void (findNode(d.screens[1]!.root, "title")!.props!.text = "一覧")],
    ["画面の名前", (d) => updateContainer(d, "devices", { name: "一覧" })],
    ["画面の削除", (d) => deleteContainer(d, "deviceDetail")],
    ["属性の追加", (d) => void addField(d, "Device")],
    ["属性の削除", (d) => deleteField(d, "Device", "model")],
    ["データ", (d) => void (d.data.Device![0]!.name = "A")],
    ["何も変えない", () => {}],
  ])("%s は、id の変更ではない", (_, recipe) => {
    const after = edited(recipe);
    expect(renameBetween(project, after)).toBeUndefined();
    expect(renameBetween(after, project)).toBeUndefined();
  });

  /** id を変えた後の選択（選択がほかのものを指していれば、同じ物のまま）。 */
  const follow = (selection: Selection, recipe: (d: Project) => void) => {
    const after = edited(recipe);
    return selectionAfterRename(selection, renameBetween(project, after)!, project, after);
  };
  const screen = changes[0]![1];

  it("画面の場所は、画面の id にも部品の id にも付いていく（ほかの画面の、同じ id の部品は変えない）", () => {
    const rename = changes[0]![2];
    expect(placeAfterRename({ container: "deviceDetail", node: "status" }, rename)).toEqual({
      container: "deviceInfo",
      node: "status",
    });
    expect(placeAfterRename({ container: "deviceDetail" }, rename)).toEqual({
      container: "deviceInfo",
    });
    const node: Rename = { kind: "node", container: "devices", from: "title", to: "heading" };
    expect(placeAfterRename({ container: "devices", node: "title" }, node)).toEqual({
      container: "devices",
      node: "heading",
    });
    for (const place of [
      { container: "dashboard", node: "title" },
      { container: "devices", node: "edit" },
      { container: "devices" },
    ])
      expect(placeAfterRename(place, node)).toBe(place);
  });

  it("選択（画面・部品・遷移・エンティティ・属性・データ）も、新しい id へ付いていく", () => {
    expect(follow({ kind: "container", id: "deviceDetail" }, screen)).toEqual({
      kind: "container",
      id: "deviceInfo",
    });
    expect(follow({ kind: "node", container: "deviceDetail", node: "status" }, screen)).toEqual({
      kind: "node",
      container: "deviceInfo",
      node: "status",
    });
    // 遷移の key は、遷移元の画面とトリガーの部品の id から作る
    const key = extractTransitions(project).find((t) => t.node === "delete")!.key;
    expect(key).toMatch(/^deviceDetail:delete:/);
    expect(follow({ kind: "transition", key }, screen)).toEqual({
      kind: "transition",
      key: key.replace("deviceDetail", "deviceInfo"),
    });
    expect(
      follow({ kind: "transition", key }, (d) =>
        renameNodeId(d, "deviceDetail", "delete", "remove"),
      ),
    ).toEqual({ kind: "transition", key: key.replace("delete", "remove") });
    const entity = changes[3]![1];
    expect(follow({ kind: "entity", id: "Alarm", field: "level" }, entity)).toEqual({
      kind: "entity",
      id: "Alert",
      field: "level",
    });
    expect(follow({ kind: "data", entity: "Alarm", id: "alm-001" }, entity)).toEqual({
      kind: "data",
      entity: "Alert",
      id: "alm-001",
    });
    expect(follow({ kind: "entity", id: "Device", field: "name" }, changes[4]![1])).toEqual({
      kind: "entity",
      id: "Device",
      field: "label",
    });
  });

  it("変わったものを指していない選択は、同じ物のまま", () => {
    const other = extractTransitions(project).find((t) => t.from === "devices")!;
    for (const selection of [
      { kind: "container", id: "devices" },
      { kind: "node", container: "devices", node: "edit" },
      { kind: "transition", key: other.key },
      { kind: "transition", key: "gone" },
      { kind: "entity", id: "Device", field: "model" },
      { kind: "data", entity: "Device", id: "dev-001" },
      null,
    ] as Selection[])
      for (const [, recipe] of changes) expect(follow(selection, recipe)).toBe(selection);
  });

  it("畳んだ Box と「表示するデータ」も付いていく（ほかの画面のものは変えない）", () => {
    const s = {
      selection: null,
      screenPlace: null,
      closedNodes: { devices: ["toolbar"], deviceDetail: ["toolbar", "page"] },
      samples: { deviceDetail: "dev-003", deviceEdit: "dev-002" },
    };
    expect(followRename(s, project, edited(screen))).toMatchObject({
      closedNodes: { devices: ["toolbar"], deviceInfo: ["toolbar", "page"] },
      samples: { deviceInfo: "dev-003", deviceEdit: "dev-002" },
    });
    const node = edited((d) => renameNodeId(d, "deviceDetail", "toolbar", "buttons"));
    const followed = followRename(s, project, node);
    expect(followed.closedNodes).toEqual({
      devices: ["toolbar"],
      deviceDetail: ["buttons", "page"],
    });
    expect(followed).not.toHaveProperty("samples");
    // id の変更でなければ、何も変えない
    expect(followRename(s, project, project)).toEqual({});
  });
});
