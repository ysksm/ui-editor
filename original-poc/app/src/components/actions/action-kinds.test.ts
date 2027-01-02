import {
  ACTION_LABELS,
  ActionSchema,
  checkProject,
  findContainer,
  findNode,
  type Action,
  type ActionType,
  type Project,
} from "@ui-editor/poc-model";
import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import {
  blankValue,
  changeEntity,
  changeKind,
  changeTarget,
  dialogResults,
  fieldKind,
  followers,
  kindChoices,
  kindNote,
  newAction,
  requiredFields,
  stateKind,
  valueFields,
} from "./action-kinds";

const project = loadExample();
const edit = (p: Project, recipe: (d: Project) => void): Project => produce(p, recipe);
/** 機器一覧の表の行 */
const row = { container: "devices", node: "table", event: "rowClick" };
/** 機器詳細の中のアラームの表の行（行の種類は「アラーム」） */
const alarmRow = { container: "deviceDetail", node: "alarms", event: "rowClick" };
const withAlarms = edit(project, (d) => {
  findNode(findContainer(d, "deviceDetail")!.container.root, "alarms")!.props!.entity = "Alarm";
});
/** 機器詳細のボタン（機器の id をパラメータで受け取る） */
const detail = { container: "deviceDetail", node: "delete", event: "click" };
/** ダッシュボードのボタン（手元にレコードが無い） */
const home = { container: "dashboard", node: "toDevices", event: "click" };
/** 編集フォームの欄とボタン */
const form = { container: "deviceEdit", node: "save", event: "click" };
const formInput = { container: "deviceEdit", node: "name", event: "change" };

const make = (place: typeof row, type: ActionType, p: Project = project) =>
  newAction(p, place, type).action;
const entity = (id: string) => project.entities.find((e) => e.id === id)!;
const unusable = (place: typeof row, p: Project = project) =>
  Object.fromEntries(
    kindChoices(p, place).flatMap((k) => (k.unusable ? [[k.type, k.unusable]] : [])),
  );

describe("kindChoices（足せるアクションの種類）", () => {
  it("すべての種類を、組ごとに並べて、呼び名と 1 行の説明を付ける", () => {
    const all = kindChoices(project, row);
    expect(all.map((k) => k.type).toSorted()).toEqual(Object.keys(ACTION_LABELS).toSorted());
    expect([...new Set(all.map((k) => k.group))]).toEqual(["移動", "値", "データ", "フォーム"]);
    for (const k of all) {
      expect(k.label).toBe(ACTION_LABELS[k.type]);
      expect(k.note).not.toBe("");
      expect(kindNote(k.type)).toBe(k.note);
    }
  });

  it("その場所で使えないものは、理由を付ける（検証で弾かれるものと同じ）", () => {
    expect(unusable(row)).toEqual({
      closeDialog: "ダイアログの中だけで使えます",
      setDraft: "役割がフォームの画面・ダイアログだけで使えます",
      saveDraft: "役割がフォームの画面・ダイアログだけで使えます",
    });
    expect(unusable(form)).toEqual({});
    const empty = edit(project, (d) => {
      d.dialogs = [];
      d.entities = [];
    });
    expect(Object.keys(unusable(home, empty))).toEqual([
      ...["openDialog", "closeDialog", "select", "createRecord", "updateRecord", "deleteRecord"],
      ...["setDraft", "saveDraft"],
    ]);
  });
});

describe("newAction（手元にあるもので埋めて足す）", () => {
  it("足したばかりのアクションは、どこに足しても、保存できる形で、検証のエラーにならない", () => {
    for (const place of [row, detail, home, form, formInput])
      for (const { type, unusable } of kindChoices(project, place)) {
        if (unusable) continue;
        const { action, also } = newAction(project, place, type);
        expect(ActionSchema.safeParse(action).success, `${place.container} ${type}`).toBe(true);
        const next = edit(project, (d) => {
          also?.(d);
          const node = findNode(findContainer(d, place.container)!.container.root, place.node)!;
          node.events = { [place.event]: [action] };
        });
        expect(
          checkProject(next).filter((i) => i.severity === "error"),
          `${place.container} ${type}`,
        ).toEqual([]);
      }
  });

  it("移動: 今の画面とは別の相手。相手が受け取るレコードは、手元のもので埋める", () => {
    expect(make(row, "navigate")).toEqual({ type: "navigate", to: "dashboard" });
    expect(make(row, "openDialog")).toEqual({
      type: "openDialog",
      dialog: "deviceEdit",
      params: { deviceId: "{{ event.row.id }}" },
    });
    expect(make(detail, "openDialog")).toMatchObject({
      params: { deviceId: "{{ params.deviceId }}" },
    });
    expect(make(home, "openDialog")).toEqual({ type: "openDialog", dialog: "deviceEdit" });
    expect(make(form, "closeDialog")).toEqual({ type: "closeDialog", result: "ok" });
    expect(make(form, "back")).toEqual({ type: "back" });
  });

  it("state を変える: 先頭の state と今の初期値。無ければ 1 つ足す。値を変えたときは、変わった値", () => {
    const made = newAction(project, home, "setState");
    expect(made.action).toEqual({ type: "setState", path: "value1", value: "" });
    expect(edit(project, (d) => made.also!(d)).state).toEqual({ value1: "" });
    const withState = edit(project, (d) => {
      d.state = { selection: null, count: 3 };
    });
    expect(newAction(withState, home, "setState")).toEqual({
      action: { type: "setState", path: "count", value: 3 },
    });
    expect(make(formInput, "setState", withState)).toMatchObject({ value: "{{ event.value }}" });
  });

  it("データ: 押した行・要る選択 → 画面のエンティティ → 手元にレコードがあるもの → 先頭、の順に決める", () => {
    expect(make(row, "deleteRecord")).toEqual({
      type: "deleteRecord",
      entity: "Device",
      match: { id: "{{ event.row.id }}" },
    });
    // 機器詳細の中でも、アラームの行を押したのなら、アラーム
    expect(make(alarmRow, "updateRecord", withAlarms)).toEqual({
      type: "updateRecord",
      entity: "Alarm",
      match: { id: "{{ event.row.id }}" },
      set: {},
    });
    expect(make(detail, "updateRecord")).toMatchObject({
      entity: "Device",
      match: { id: "{{ params.deviceId }}" },
    });
    expect(make(row, "select")).toEqual({
      type: "select",
      entity: "Device",
      id: "{{ event.row.id }}",
    });
    // 手元に無ければ、選択を外す・対象は空
    expect(make(home, "select")).toEqual({ type: "select", entity: "Device", id: null });
    expect(make(home, "deleteRecord")).toMatchObject({ match: { id: "" } });
  });

  it("レコードを作る: 入れないと弾かれる項目を、型に合う空の値で。入れ子なら、親のレコードも", () => {
    expect(make(detail, "createRecord")).toEqual({
      type: "createRecord",
      entity: "Device",
      values: { name: "" },
    });
    expect(newAction(project, detail, "createRecord", "Alarm").action).toEqual({
      type: "createRecord",
      entity: "Alarm",
      values: { level: "info", message: "" },
      parent: "{{ params.deviceId }}",
    });
  });

  it("下書き: 主キーでない先頭の項目", () => {
    expect(make(form, "setDraft")).toEqual({ type: "setDraft", field: "name", value: "" });
    expect(make(formInput, "setDraft")).toMatchObject({ value: "{{ event.value }}" });
    expect(make(form, "saveDraft")).toEqual({ type: "saveDraft" });
  });
});

describe("種類・エンティティ・遷移先を変える", () => {
  it("changeKind: 条件と、どちらの種類にもある項目を引き継ぐ", () => {
    const go: Action = {
      type: "navigate",
      to: "deviceDetail",
      params: { deviceId: "dev-002", tab: "x" },
      when: "{{ true }}",
    };
    expect(changeKind(project, row, go, "openDialog").action).toEqual({
      type: "openDialog",
      dialog: "deviceEdit",
      params: { deviceId: "dev-002" },
      when: "{{ true }}",
    });
    const update: Action = {
      type: "updateRecord",
      entity: "Alarm",
      match: { id: "a1", level: "info" },
      set: { message: "x" },
    };
    expect(changeKind(project, row, update, "deleteRecord").action).toEqual({
      type: "deleteRecord",
      entity: "Alarm",
      match: { id: "a1", level: "info" },
    });
    expect(changeKind(project, row, update, "back").action).toEqual({ type: "back" });
  });

  it("changeEntity: 対象は手元のレコードに戻し、入れる値は、新しい方にもある項目だけを残す", () => {
    const update: Action & { entity: string } = {
      type: "updateRecord",
      entity: "Device",
      match: { id: "{{ event.row.id }}" },
      set: { name: "a", ipAddress: "b" },
      when: "{{ true }}",
    };
    expect(changeEntity(project, row, update, "Alarm")).toEqual({
      type: "updateRecord",
      entity: "Alarm",
      match: { id: "" },
      set: {},
      when: "{{ true }}",
    });
    const create: Action & { entity: string } = {
      type: "createRecord",
      entity: "Alarm",
      values: { level: "error", message: "x" },
      parent: "dev-001",
    };
    expect(changeEntity(project, row, create, "Device")).toEqual({
      type: "createRecord",
      entity: "Device",
      values: { name: "" },
    });
  });

  it("changeTarget: 渡す値は、新しい相手にもあるものを残し、足りないレコードを埋める", () => {
    const go = { type: "navigate", to: "devices", when: "{{ true }}" } as const;
    expect(changeTarget(project, row, go, "deviceDetail")).toEqual({
      ...go,
      to: "deviceDetail",
      params: { deviceId: "{{ event.row.id }}" },
    });
    const open: Action & { type: "openDialog" } = {
      type: "openDialog",
      dialog: "deviceEdit",
      params: { deviceId: "dev-003" },
      onClose: { ok: [{ type: "back" }] },
    };
    expect(changeTarget(project, row, open, "deviceDelete")).toEqual({
      ...open,
      dialog: "deviceDelete",
    });
  });
});

describe("項目と state の欄の型", () => {
  it("fieldKind: 列挙は選べる値、入れ子の一覧と知らない項目は、型を決めない", () => {
    const kind = (e: string, f: string) => fieldKind(entity(e).fields.find((x) => x.id === f));
    expect(kind("Device", "name")).toEqual({ type: "string" });
    expect(kind("Device", "status")).toEqual({
      type: "string",
      choices: ["online", "offline", "warning"],
    });
    expect(kind("DeviceSettings", "dhcp")).toEqual({ type: "boolean" });
    expect(kind("DeviceSettings", "cpuMax")).toEqual({ type: "number" });
    expect(kind("Alarm", "occurredAt")).toEqual({ type: "string" });
    expect(kind("Device", "alarms")).toEqual({ type: "any" });
    expect(kind("Device", "nope")).toEqual({ type: "any" });
  });

  it("blankValue: 既定値 → 型に合う空の値（数値は下限より下にしない）", () => {
    expect(blankValue({ id: "a", type: "string", default: "x" })).toBe("x");
    expect(blankValue({ id: "a", type: "string" })).toBe("");
    expect(blankValue({ id: "a", type: "number" })).toBe(0);
    expect(blankValue({ id: "a", type: "number", min: 5 })).toBe(5);
    expect(blankValue({ id: "a", type: "number", min: -5 })).toBe(0);
    expect(blankValue({ id: "a", type: "boolean" })).toBe(false);
    expect(blankValue({ id: "a", type: "enum", values: ["p", "q"] })).toBe("p");
    expect(blankValue(undefined)).toBe("");
  });

  it("valueFields・requiredFields: 入れ子の一覧は除く。必須でも主キーは自動で付くので除く", () => {
    expect(valueFields(entity("Device")).map((f) => f.id)).not.toContain("alarms");
    expect(requiredFields(entity("Alarm")).map((f) => f.id)).toEqual(["level", "message"]);
    expect(valueFields(undefined)).toEqual([]);
  });

  it("stateKind: 初期値の型。初期値が null・無い state では、型を決めない", () => {
    const p = { ...project, state: { n: 1, s: "", b: true, list: [], f: { a: 1 }, none: null } };
    const types = ["n", "s", "b", "list", "f", "f.a", "none", "gone"].map(
      (path) => stateKind(p, path).type,
    );
    expect(types).toEqual([
      ...["number", "string", "boolean", "json", "json", "number"],
      ...["any", "any"],
    ]);
  });
});

describe("ダイアログの結果", () => {
  it("dialogResults: ok・そのダイアログが返すもの・もう続きのあるもの。最後に cancel", () => {
    expect(dialogResults(project, "deviceDelete")).toEqual(["ok", "cancel"]);
    const p = edit(project, (d) => {
      findNode(findContainer(d, "deviceDelete")!.container.root, "ok")!.events!.click!.push({
        type: "closeDialog",
        result: "archived",
      });
    });
    expect(dialogResults(p, "deviceDelete", { cancel: [], old: [] })).toEqual([
      "ok",
      "archived",
      "old",
      "cancel",
    ]);
    expect(dialogResults(p, "deviceEdit")).toEqual(["ok", "cancel"]);
  });

  it("followers: その結果の続きを持つ画面の名前（空の続きは数えない）", () => {
    const p = edit(project, (d) => {
      findNode(findContainer(d, "deviceDetail")!.container.root, "delete")!.events!.click = [
        {
          type: "openDialog",
          dialog: "deviceDelete",
          onClose: { ok: [{ type: "back" }], cancel: [] },
        },
      ];
    });
    expect(followers(p, "deviceDelete", "ok")).toEqual(["機器詳細"]);
    expect(followers(p, "deviceDelete", "cancel")).toEqual([]);
    expect(followers(p, "deviceEdit", "ok")).toEqual([]);
  });
});
