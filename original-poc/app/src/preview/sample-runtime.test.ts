import { applyTemplate, findContainer, updateNodeProps } from "@ui-editor/poc-model";
import { currentFrame, fireEvent, startAt, type RuntimeState } from "@ui-editor/poc-runtime";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { applyEdit, EMPTY_HISTORY } from "../state/history";
import { sampleRecords } from "./sample-record";
import {
  returnToSample,
  sampleDeps,
  sampleRecordGone,
  sampleStale,
  sampleWhere,
} from "./sample-runtime";

type Project = ReturnType<typeof loadExample>;
const container = (project: Project, id: string) => findContainer(project, id)!.container;
const edited = (project: Project, recipe: Parameters<typeof applyEdit>[3]) =>
  applyEdit(project, EMPTY_HISTORY, "編集", recipe)!.project;
const fire = (project: Project, rt: RuntimeState, node: string, event: string, payload?: unknown) =>
  fireEvent(project, rt, { frameId: currentFrame(rt)!.id, node, event, payload });
const hold = (project: Project, id: string, params: Record<string, unknown> = {}) => ({
  runtime: startAt(project, id, params),
  deps: sampleDeps(project, container(project, id), params),
});
const stale = (
  held: ReturnType<typeof hold>,
  project: Project,
  id: string,
  params: Record<string, unknown> = {},
) => sampleStale(held, sampleDeps(project, container(project, id), params), project);

describe("「この画面のプレビュー」の実行状態を作り直すとき", () => {
  it("文言・並びなどの編集では作り直さない", () => {
    const project = loadExample();
    const held = hold(project, "devices");
    const next = edited(project, (d) =>
      updateNodeProps(d, "devices", "toDashboard", { label: "ダッシュボードへ戻る" }),
    );
    expect(stale(held, next, "devices")).toBe(false);
    // ほかの画面の編集でも作り直さない
    const other = edited(project, (d) => void (d.screens[0]!.name = "ホーム"));
    expect(stale(held, other, "devices")).toBe(false);
  });

  it("表示するデータ・役割・エンティティ・パラメータの定義が変わったら作り直す", () => {
    const project = loadExample();
    const held = hold(project, "deviceDetail", { deviceId: "dev-001" });
    expect(stale(held, project, "deviceDetail", { deviceId: "dev-001" })).toBe(false);
    expect(stale(held, project, "deviceDetail", { deviceId: "dev-002" })).toBe(true);
    expect(stale(held, project, "deviceDetail", {})).toBe(true);
    const role = edited(project, (d) =>
      applyTemplate(d, "deviceDetail", { kind: "form", entity: "Device" }),
    );
    expect(stale(held, role, "deviceDetail", { deviceId: "dev-001" })).toBe(true);
    const params = edited(project, (d) => {
      d.screens[2]!.params = { deviceId: { type: "ref", entity: "Device" } };
    });
    expect(stale(held, params, "deviceDetail", { deviceId: "dev-001" })).toBe(true);
  });

  it("画面を開いたときのアクションが変わったら作り直す（始めるときにしか走らないので）", () => {
    const project = loadExample();
    const held = hold(project, "devices");
    const mount = edited(project, (d) => {
      d.screens[1]!.events = { mount: [{ type: "openDialog", dialog: "deviceDelete" }] };
    });
    expect(mount.screens[1]!.id).toBe("devices");
    expect(stale(held, mount, "devices")).toBe(true);
    // ほかの画面の「開いたとき」では作り直さない
    const other = edited(project, (d) => {
      d.screens[0]!.events = { mount: [{ type: "navigate", to: "devices" }] };
    });
    expect(stale(held, other, "devices")).toBe(false);
  });

  it("サンプルデータ・エンティティの定義の参照が変わったら作り直す", () => {
    const project = loadExample();
    const held = hold(project, "devices");
    const data = edited(project, (d) => void (d.data.Device![0]!.model = "CS-9000X"));
    expect(stale(held, data, "devices")).toBe(true);
    const entities = edited(project, (d) => void (d.entities[0]!.name = "装置"));
    expect(stale(held, entities, "devices")).toBe(true);
    expect(stale(held, { ...project, state: { filter: "" } }, "devices")).toBe(true);
  });

  it("プレビューの中で進んだ先の画面が無くなったら作り直す", () => {
    const project = loadExample();
    const held = hold(project, "devices");
    const moved = { ...held, runtime: fire(project, held.runtime, "toDashboard", "click") };
    expect(currentFrame(moved.runtime)?.container).toBe("dashboard");
    expect(stale(moved, project, "devices")).toBe(false);
    const gone = { ...project, screens: project.screens.filter((s) => s.id !== "dashboard") };
    expect(stale(moved, gone, "devices")).toBe(true);
  });
});

describe("「この画面のプレビュー」が今どこを表示しているか", () => {
  it("編集中の画面・別の画面やダイアログ・表示するものなし、を見分ける", () => {
    const project = loadExample();
    const list = startAt(project, "devices");
    expect(sampleWhere(project, list, "devices")).toEqual({ at: "here" });
    const dashboard = fire(project, list, "toDashboard", "click");
    expect(sampleWhere(project, dashboard, "devices")).toEqual({
      at: "away",
      kind: "screen",
      name: "ダッシュボード",
    });
    const selected = fire(project, list, "table", "rowSelect", { row: project.data.Device![0] });
    const dialog = fire(project, selected, "edit", "click");
    expect(sampleWhere(project, dialog, "devices")).toEqual({
      at: "away",
      kind: "dialog",
      name: "機器の編集",
    });
    // 編集中のダイアログを閉じると、表示するものが無い
    const opened = startAt(project, "deviceEdit", { deviceId: "dev-001" });
    expect(sampleWhere(project, opened, "deviceEdit")).toEqual({ at: "here" });
    const closed = fire(project, opened, "cancel", "click");
    expect(sampleWhere(project, closed, "deviceEdit")).toEqual({ at: "closed" });
  });
});

describe("編集中の画面・ダイアログの表示へ戻す", () => {
  it("履歴に残っていれば、そこまで戻す（上のダイアログ・進んだ先を捨てる。選択とデータは残す）", () => {
    const project = loadExample();
    const list = startAt(project, "devices");
    const selected = fire(project, list, "table", "rowSelect", { row: project.data.Device![1] });
    const dialog = fire(project, selected, "edit", "click");
    const back = returnToSample(project, dialog, "devices", {});
    expect(back.dialogs).toEqual([]);
    expect(back.history).toEqual(list.history);
    expect(back.selection).toEqual({ Device: "dev-002" });
    // ログに「キャンセル」は増えない（ダイアログを閉じたときのアクションを走らせない）
    expect(back.log).toBe(dialog.log);

    // 別の画面へ進んだ先から戻る
    const detail = fire(project, list, "table", "rowClick", { row: project.data.Device![0] });
    expect(detail.history.map((f) => f.container)).toEqual(["devices", "deviceDetail"]);
    const again = returnToSample(project, detail, "devices", {});
    expect(again.history.map((f) => f.container)).toEqual(["devices"]);
  });

  it("残っていなければ、データだけ引き継いで開き直す", () => {
    const project = loadExample();
    const opened = startAt(project, "deviceEdit", { deviceId: "dev-001" });
    const renamed = fire(project, opened, "name", "change", { value: "直した名前" });
    const saved = fire(project, renamed, "save", "click");
    expect(saved.dialogs).toEqual([]);
    const again = returnToSample(project, saved, "deviceEdit", { deviceId: "dev-001" });
    expect(again.dialogs.map((f) => f.container)).toEqual(["deviceEdit"]);
    expect(again.data).toBe(saved.data);
    // 保存した値で開く（元のサンプルデータは変わらない）
    expect(again.dialogs[0]!.draft).toMatchObject({ name: "直した名前" });
    expect(project.data.Device![0]!.name).toBe("コアスイッチ A");
  });
});

describe("受け取ったレコードが、プレビューの中の操作で無くなっているか", () => {
  it("プレビューの中で削除してから戻ると真。別の画面を表示中・別のレコード・レコードなしは偽", () => {
    const project = loadExample();
    const sample = sampleRecords(project, container(project, "deviceDetail"))!;
    const params = { deviceId: "dev-001" };
    const opened = startAt(project, "deviceDetail", params);
    expect(sampleRecordGone(project, opened, "deviceDetail", sample)).toBe(false);
    // 削除 → 削除する: レコードを消して一覧へ進む
    const deleted = fire(project, fire(project, opened, "delete", "click"), "ok", "click");
    expect(currentFrame(deleted)?.container).toBe("devices");
    expect(deleted.data.Device!.map((r) => r.id)).not.toContain("dev-001");
    // 一覧（別の画面）を表示している間は知らせない
    expect(sampleRecordGone(project, deleted, "deviceDetail", sample)).toBe(false);
    // 「この画面に戻る」: データは残すので、受け取ったレコードが無い（値が空で出る）
    const back = returnToSample(project, deleted, "deviceDetail", params);
    expect(currentFrame(back)?.params).toEqual(params);
    expect(sampleRecordGone(project, back, "deviceDetail", sample)).toBe(true);
    // プレビューの中で一覧から別のレコードを開いていれば、そのレコードで見る
    const other = fire(project, deleted, "table", "rowClick", { row: deleted.data.Device![0] });
    expect(currentFrame(other)?.params).toEqual({ deviceId: "dev-002" });
    expect(sampleRecordGone(project, other, "deviceDetail", sample)).toBe(false);
    // レコードを受け取っていない（作成）・レコードを受け取らない画面
    const kept = { ...project, data: deleted.data };
    expect(
      sampleRecordGone(project, startAt(kept, "deviceDetail", {}), "deviceDetail", sample),
    ).toBe(false);
    expect(sampleRecords(project, container(project, "devices"))).toBeUndefined();
    expect(sampleRecordGone(project, deleted, "devices", undefined)).toBe(false);
  });

  it("サンプルデータにも無いレコードは、プレビューの中で消したものではない", () => {
    const project = loadExample();
    const sample = sampleRecords(project, container(project, "deviceDetail"))!;
    const missing = startAt(project, "deviceDetail", { deviceId: "dev-999" });
    expect(sampleRecordGone(project, missing, "deviceDetail", sample)).toBe(false);
  });
});
