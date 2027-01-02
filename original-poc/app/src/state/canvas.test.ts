import { findContainer } from "@ui-editor/poc-model";
import { currentFrame, fireEvent, startAt, type RuntimeState } from "@ui-editor/poc-runtime";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { sampleRecords } from "../preview/sample-record";
import {
  backTo,
  canvasWhere,
  lostFrame,
  openingRuntime,
  recordGone,
  returnTo,
  showsNow,
} from "./canvas";

type Project = ReturnType<typeof loadExample>;
const container = (project: Project, id: string) => findContainer(project, id)!.container;
const fire = (project: Project, rt: RuntimeState, node: string, event: string, payload?: unknown) =>
  fireEvent(project, rt, { frameId: currentFrame(rt)!.id, node, event, payload });
const shown = (rt: RuntimeState | undefined) => rt && currentFrame(rt);

describe("開いた直後の状態", () => {
  it("「表示するデータ」で選んだレコードで開く。選んでいなければ先頭、「レコードなし」なら渡さない", () => {
    const project = loadExample();
    const params = (choices: Record<string, string>) =>
      shown(openingRuntime(project, "deviceDetail", choices))?.params;
    expect(params({})).toEqual({ deviceId: "dev-001" });
    expect(params({ deviceDetail: "dev-003" })).toEqual({ deviceId: "dev-003" });
    expect(params({ deviceDetail: "" })).toEqual({});
    // ほかの画面の選択は関係しない。サンプルデータに無くなったレコードは、先頭に読み替える
    expect(params({ deviceEdit: "dev-003" })).toEqual({ deviceId: "dev-001" });
    expect(params({ deviceDetail: "gone" })).toEqual({ deviceId: "dev-001" });
    expect(openingRuntime(project, "nope", {})).toBeUndefined();
  });
});

describe("中央が今どこを表示しているか", () => {
  it("編集中の画面・別の画面やダイアログ・表示するものなし、を見分ける", () => {
    const project = loadExample();
    const list = startAt(project, "devices");
    expect(canvasWhere(project, list, "devices")).toEqual({ at: "here" });
    expect(showsNow(list, "devices")).toBe(true);
    const dashboard = fire(project, list, "toDashboard", "click");
    expect(canvasWhere(project, dashboard, "devices")).toEqual({
      at: "away",
      kind: "screen",
      name: "ダッシュボード",
    });
    expect(showsNow(dashboard, "devices")).toBe(false);
    const selected = fire(project, list, "table", "rowSelect", { row: project.data.Device![0] });
    const dialog = fire(project, selected, "edit", "click");
    expect(canvasWhere(project, dialog, "devices")).toEqual({
      at: "away",
      kind: "dialog",
      name: "機器の編集",
    });
    // 編集中のダイアログを閉じると、表示するものが無い
    const opened = startAt(project, "deviceEdit", { deviceId: "dev-001" });
    expect(canvasWhere(project, opened, "deviceEdit")).toEqual({ at: "here" });
    const closed = fire(project, opened, "cancel", "click");
    expect(canvasWhere(project, closed, "deviceEdit")).toEqual({ at: "closed" });
    expect(showsNow(null, "devices")).toBe(false);
  });

  it("通ってきた画面・開いているダイアログが、プロジェクトから無くなったことが分かる", () => {
    const project = loadExample();
    const moved = fire(project, startAt(project, "devices"), "toDashboard", "click");
    expect(moved.history.map((f) => f.container)).toEqual(["devices", "dashboard"]);
    expect(lostFrame(project, moved)).toBe(false);
    const without = (id: string) => ({
      ...project,
      screens: project.screens.filter((s) => s.id !== id),
    });
    expect(lostFrame(without("dashboard"), moved)).toBe(true);
    expect(lostFrame(without("devices"), moved)).toBe(true);
    expect(lostFrame(without("deviceDetail"), moved)).toBe(false);
  });
});

describe("編集中の画面・ダイアログの表示へ戻す", () => {
  it("アプリがまだ持っていれば、そこまで戻す（上のダイアログ・進んだ先を捨てる。選択とデータは残す）", () => {
    const project = loadExample();
    const list = startAt(project, "devices");
    const selected = fire(project, list, "table", "rowSelect", { row: project.data.Device![1] });
    const dialog = fire(project, selected, "edit", "click");
    const back = returnTo(project, dialog, "devices", {})!;
    expect(back.dialogs).toEqual([]);
    expect(back.history).toEqual(list.history);
    expect(back.selection).toEqual({ Device: "dev-002" });
    // ログに「キャンセル」は増えない（ダイアログを閉じたときのアクションを走らせない）
    expect(back.log).toBe(dialog.log);
    expect(backTo(dialog, "devices")).toEqual(back);
    expect(backTo(dialog, "dashboard")).toBeUndefined();

    // 別の画面へ進んだ先から戻る
    const detail = fire(project, list, "table", "rowClick", { row: project.data.Device![0] });
    expect(detail.history.map((f) => f.container)).toEqual(["devices", "deviceDetail"]);
    const again = returnTo(project, detail, "devices", {})!;
    expect(again.history.map((f) => f.container)).toEqual(["devices"]);
  });

  it("残っていなければ、データだけ引き継いで開き直す", () => {
    const project = loadExample();
    const opened = startAt(project, "deviceEdit", { deviceId: "dev-001" });
    const renamed = fire(project, opened, "name", "change", { value: "直した名前" });
    const saved = fire(project, renamed, "save", "click");
    expect(saved.dialogs).toEqual([]);
    const again = returnTo(project, saved, "deviceEdit", {})!;
    expect(again.dialogs.map((f) => f.container)).toEqual(["deviceEdit"]);
    expect(again.data).toBe(saved.data);
    // 保存した値で開く（元のサンプルデータは変わらない）
    expect(again.dialogs[0]!.draft).toMatchObject({ name: "直した名前" });
    expect(project.data.Device![0]!.name).toBe("コアスイッチ A");
  });
});

describe("受け取ったレコードが、動かした中の操作で無くなっているか", () => {
  it("削除してから戻ると真。別の画面を表示中・別のレコード・レコードなしは偽", () => {
    const project = loadExample();
    const sample = sampleRecords(project, container(project, "deviceDetail"))!;
    const params = { deviceId: "dev-001" };
    const opened = startAt(project, "deviceDetail", params);
    expect(recordGone(project, opened, "deviceDetail", sample)).toBe(false);
    // 削除 → 削除する: レコードを消して一覧へ進む
    const deleted = fire(project, fire(project, opened, "delete", "click"), "ok", "click");
    expect(currentFrame(deleted)?.container).toBe("devices");
    expect(deleted.data.Device!.map((r) => r.id)).not.toContain("dev-001");
    // 一覧（別の画面）を表示している間は知らせない
    expect(recordGone(project, deleted, "deviceDetail", sample)).toBe(false);
    // 「編集中の画面に戻る」: データは残すので、受け取ったレコードが無い（値が空で出る）
    const back = returnTo(project, deleted, "deviceDetail", {})!;
    expect(currentFrame(back)?.params).toEqual(params);
    expect(recordGone(project, back, "deviceDetail", sample)).toBe(true);
    // アプリの中で一覧から別のレコードを開いていれば、そのレコードで見る
    const other = fire(project, deleted, "table", "rowClick", { row: deleted.data.Device![0] });
    expect(currentFrame(other)?.params).toEqual({ deviceId: "dev-002" });
    expect(recordGone(project, other, "deviceDetail", sample)).toBe(false);
    // レコードを受け取っていない（作成）・レコードを受け取らない画面
    const kept = { ...project, data: deleted.data };
    expect(recordGone(project, startAt(kept, "deviceDetail", {}), "deviceDetail", sample)).toBe(
      false,
    );
    expect(sampleRecords(project, container(project, "devices"))).toBeUndefined();
    expect(recordGone(project, deleted, "devices", undefined)).toBe(false);
  });

  it("サンプルデータにも無いレコードは、動かした中で消したものではない", () => {
    const project = loadExample();
    const sample = sampleRecords(project, container(project, "deviceDetail"))!;
    const missing = startAt(project, "deviceDetail", { deviceId: "dev-999" });
    expect(recordGone(project, missing, "deviceDetail", sample)).toBe(false);
  });
});
