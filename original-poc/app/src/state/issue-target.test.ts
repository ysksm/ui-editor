import {
  createEmptyProject,
  extractTransitions,
  type Action,
  type Project,
} from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { issueTarget } from "./issue-target";

/** 開くビューと選ぶもの（パネルが移る欄 = goal は、別に調べる）。 */
function opens(...args: Parameters<typeof issueTarget>) {
  const target = issueTarget(...args);
  return target && { view: target.view, selection: target.selection };
}

describe("issueTarget", () => {
  const project = loadExample();
  it("問題の場所から開くビューと選ぶものを決める", () => {
    expect(opens(project, { path: ["entities", 0, "fields", 1, "type"] })).toEqual({
      view: "er",
      selection: { kind: "entity", id: "Device", field: "name" },
    });
    expect(opens(project, { path: ["data", "Device", 0, "alarms", 1, "level"] })).toEqual({
      view: "data",
      selection: { kind: "data", entity: "Device" },
    });
    // 部品の問題は、画面ビューでその部品を選ぶ
    expect(opens(project, { path: ["dialogs", 1, "root", "id"] })).toEqual({
      view: "screen",
      selection: { kind: "node", container: "deviceDelete", node: "body" },
    });
    expect(opens(project, { path: ["layout", "er", "X"] })).toEqual({
      view: "er",
      selection: null,
    });
    // 最初の画面の指定は、その画面（無い画面を指しているときは、選ぶものが無い）
    expect(opens(project, { path: ["entry"] })).toEqual({
      view: "flow",
      selection: { kind: "container", id: "dashboard" },
    });
    expect(opens({ ...project, entry: "nope" }, { path: ["entry"] })).toEqual({
      view: "flow",
      selection: null,
    });
    // 遷移のアクションを指す問題は、その遷移を開く
    expect(
      opens(project, { path: ["screens", 0, "root", "children", 3, "events", "click", 0] }),
    ).toEqual({
      view: "flow",
      selection: { kind: "transition", key: "dashboard:toDevices:click:0" },
    });
  });

  it("部品の項目（文言・選択肢の行・表示条件）は、画面ビューでその部品", () => {
    expect(
      opens(project, { path: ["screens", 2, "root", "children", 2, "props", "text"] }),
    ).toEqual({
      view: "screen",
      selection: { kind: "node", container: "deviceDetail", node: "status" },
    });
    expect(
      opens(project, {
        path: ["dialogs", 0, "root", "children", 3, "props", "options", 0, "label"],
      }),
    ).toEqual({
      view: "screen",
      selection: { kind: "node", container: "deviceEdit", node: "status" },
    });
    expect(
      opens(project, {
        path: ["screens", 1, "root", "children", 1, "children", 0, "visible"],
      }),
    ).toEqual({ view: "screen", selection: { kind: "node", container: "devices", node: "edit" } });
  });

  it("遷移のアクション自身の項目（to・dialog・params・when）は、その遷移", () => {
    const edit = ["screens", 1, "root", "children", 1, "children", 0, "events", "click", 0];
    for (const rest of [["dialog"], ["params"], ["params", "deviceId"], ["when"]])
      expect(opens(project, { path: [...edit, ...rest] })).toEqual({
        view: "flow",
        selection: { kind: "transition", key: "devices:edit:click:0" },
      });
    expect(
      opens(project, {
        path: ["screens", 0, "root", "children", 3, "events", "click", 0, "to"],
      }),
    ).toEqual({
      view: "flow",
      selection: { kind: "transition", key: "dashboard:toDevices:click:0" },
    });
  });

  it("部品の、遷移でないアクションは、画面ビューでその部品", () => {
    // 機器の編集の name の change = setDraft
    expect(
      opens(project, {
        path: ["dialogs", 0, "root", "children", 1, "events", "change", 0, "field"],
      }),
    ).toEqual({
      view: "screen",
      selection: { kind: "node", container: "deviceEdit", node: "name" },
    });
    // 削除の確認の ok の click = deleteRecord・closeDialog・navigate: 1・2 番目は部品、3 番目（navigate）は遷移
    const ok = ["dialogs", 1, "root", "children", 1, "children", 0, "events", "click"];
    expect(opens(project, { path: [...ok, 0, "match", "id"] })).toEqual({
      view: "screen",
      selection: { kind: "node", container: "deviceDelete", node: "ok" },
    });
    expect(opens(project, { path: [...ok, 2, "to"] })).toEqual({
      view: "flow",
      selection: { kind: "transition", key: "deviceDelete:ok:click:2" },
    });
    // その種類が発火しないイベントの下も、部品
    expect(
      opens(project, { path: ["screens", 0, "root", "children", 3, "events", "change"] }),
    ).toEqual({
      view: "screen",
      selection: { kind: "node", container: "dashboard", node: "toDevices" },
    });
  });

  /** 機器一覧の edit の openDialog に onClose（ok: setState と navigate、cancel: openDialog）を足した題材。 */
  function withOnClose(): Project {
    const p = loadExample();
    const open = p.screens[1]!.root!.children![1]!.children![0]!.events!.click![0] as Extract<
      Action,
      { type: "openDialog" }
    >;
    open.onClose = {
      ok: [
        { type: "setState", path: "nope", value: "{{ 1 }}" },
        { type: "navigate", to: "dashboard" },
      ],
      cancel: [{ type: "openDialog", dialog: "deviceDelete" }],
    };
    return p;
  }

  it("onClose の中: 遷移は自分の遷移、遷移でないアクションは部品（外側の openDialog の遷移にしない）", () => {
    const p = withOnClose();
    const open = ["screens", 1, "root", "children", 1, "children", 0, "events", "click", 0];
    const keys = extractTransitions(p)
      .filter((t) => t.node === "edit")
      .map((t) => t.key);
    expect(keys).toEqual([
      "devices:edit:click:0",
      "devices:edit:click:0/onClose/ok/1",
      "devices:edit:click:0/onClose/cancel/0",
    ]);
    // 中の遷移そのもの・その項目
    expect(opens(p, { path: [...open, "onClose", "ok", 1] })).toEqual({
      view: "flow",
      selection: { kind: "transition", key: "devices:edit:click:0/onClose/ok/1" },
    });
    expect(opens(p, { path: [...open, "onClose", "ok", 1, "to"] })).toEqual({
      view: "flow",
      selection: { kind: "transition", key: "devices:edit:click:0/onClose/ok/1" },
    });
    expect(opens(p, { path: [...open, "onClose", "cancel", 0, "dialog"] })).toEqual({
      view: "flow",
      selection: { kind: "transition", key: "devices:edit:click:0/onClose/cancel/0" },
    });
    // 中の、遷移でないアクション
    expect(opens(p, { path: [...open, "onClose", "ok", 0, "path"] })).toEqual({
      view: "screen",
      selection: { kind: "node", container: "devices", node: "edit" },
    });
    // 外側の openDialog 自身の項目は、外側の遷移のまま
    expect(opens(p, { path: [...open, "params", "deviceId"] })).toEqual({
      view: "flow",
      selection: { kind: "transition", key: "devices:edit:click:0" },
    });
  });

  it("添字は要素ごとに比べる（click の 1 番目と 10 番目を取り違えない）", () => {
    const p = loadExample();
    const node = p.screens[0]!.root!.children![3]!;
    node.events!.click = [
      { type: "back" },
      { type: "navigate", to: "devices" },
      ...Array.from({ length: 8 }, (): Action => ({ type: "back" })),
      { type: "setState", path: "nope", value: 1 },
    ];
    const click = ["screens", 0, "root", "children", 3, "events", "click"];
    expect(opens(p, { path: [...click, 1, "to"] })).toEqual({
      view: "flow",
      selection: { kind: "transition", key: "dashboard:toDevices:click:1" },
    });
    expect(opens(p, { path: [...click, 10, "path"] })).toEqual({
      view: "screen",
      selection: { kind: "node", container: "dashboard", node: "toDevices" },
    });
  });

  it("画面・ダイアログそのものと、開いたとき（mount）のアクション", () => {
    expect(opens(project, { path: ["screens", 2, "entity"] })).toEqual({
      view: "flow",
      selection: { kind: "container", id: "deviceDetail" },
    });
    // 受け取るパラメータと state は、画面ビューの「画面の設定」にある（state は、先頭の画面で開く）
    expect(opens(project, { path: ["dialogs", 0, "params", "deviceId", "entity"] })).toEqual({
      view: "screen",
      selection: { kind: "container", id: "deviceEdit" },
    });
    expect(opens(project, { path: ["state", "selection"] })).toEqual({
      view: "screen",
      selection: { kind: "container", id: "dashboard" },
    });
    expect(opens(createEmptyProject(), { path: ["state", "selection"] })).toBeUndefined();
    // どこからも遷移してこない画面（警告）
    expect(opens(project, { path: ["screens", 1] })).toEqual({
      view: "flow",
      selection: { kind: "container", id: "devices" },
    });
    const p = loadExample();
    p.screens[0]!.events = {
      mount: [
        { type: "setState", path: "nope", value: 1 },
        { type: "navigate", to: "devices" },
      ],
    };
    // mount の遷移でないアクション → その画面の設定（画面ビュー）
    expect(opens(p, { path: ["screens", 0, "events", "mount", 0, "path"] })).toEqual({
      view: "screen",
      selection: { kind: "container", id: "dashboard" },
    });
    // mount の遷移 → その遷移
    expect(opens(p, { path: ["screens", 0, "events", "mount", 1, "to"] })).toEqual({
      view: "flow",
      selection: { kind: "transition", key: "dashboard::mount:1" },
    });
    // 無い画面
    expect(opens(project, { path: ["screens", 9, "root", "id"] })).toEqual({
      view: "flow",
      selection: null,
    });
  });

  it("goal: 部品・遷移から先の path（パネルが、その欄へ移る）。部品でも遷移でもない問題には無い", () => {
    const goal = (...path: (string | number)[]) => issueTarget(project, { path })?.goal;
    const status = ["screens", 2, "root", "children", 2];
    expect(goal(...status, "props", "text")).toEqual(["props", "text"]);
    expect(goal(...status, "events", "click", 1, "value")).toEqual(["events", "click", 1, "value"]);
    const toDevices = ["screens", 0, "root", "children", 3, "events", "click", 0];
    expect(goal(...toDevices, "params", "id")).toEqual(["params", "id"]);
    expect(goal(...toDevices)).toEqual([]);
    expect(goal("entities", 0, "id")).toBeUndefined();
    expect(goal("screens", 0, "path")).toBeUndefined();
    expect(goal("dialogs", 0, "params", "deviceId", "entity")).toEqual([
      "params",
      "deviceId",
      "entity",
    ]);
    expect(goal("state", "selection")).toEqual(["state", "selection"]);
    const p = loadExample();
    p.screens[0]!.events = { mount: [{ type: "setState", path: "nope", value: 1 }] };
    expect(issueTarget(p, { path: ["screens", 0, "events", "mount", 0, "path"] })?.goal).toEqual([
      "events",
      "mount",
      0,
      "path",
    ]);
  });
});
