import {
  addContainer,
  addStateKey,
  createEmptyProject,
  deleteContainer,
  deleteStateKey,
  extractTransitions,
  formatPath,
  renameContainerId,
  renameEntityId,
  renameField,
  renameNodeId,
  serializeProject,
  setStateValue,
} from "@ui-editor/poc-model";
import { currentFrame, evaluate, fireEvent, scopeFor, startAt } from "@ui-editor/poc-runtime";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { restrictExample } from "../preview/restrict-example.test-util";
import { parseProjectFile } from "./files";
import { HISTORY_LIMIT } from "./history";
import { previewStale, promotionErrors } from "./preview-sync";
import { resolveScreenPlace } from "./screen-place";
import { createEditorStore, type EditorStore } from "./store";

describe("エディタのストア", () => {
  it("編集すると履歴に積み、Undo / Redo で戻せる", () => {
    const store = createEditorStore({ project: loadExample() });
    const original = store.getState().project;
    store.getState().edit("名前を変更", (d) => void (d.name = "A"));
    store.getState().edit("説明を変更", (d) => void (d.description = "B"));
    expect(store.getState().project).toMatchObject({ name: "A", description: "B" });
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().history.past.map((e) => e.label)).toEqual(["名前を変更", "説明を変更"]);

    store.getState().undo();
    store.getState().undo();
    expect(store.getState().project).toEqual(original);
    expect(store.getState().history.future.map((e) => e.label)).toEqual([
      "名前を変更",
      "説明を変更",
    ]);
    store.getState().redo();
    expect(store.getState().project.name).toBe("A");
    // 新しい編集でやり直しの履歴は消える
    store.getState().edit("名前を変更", (d) => void (d.name = "C"));
    expect(store.getState().history.future).toEqual([]);
  });

  it("何も変わらない編集は履歴に積まない", () => {
    const store = createEditorStore({ project: loadExample() });
    store.getState().edit("何もしない", () => {});
    expect(store.getState().history.past).toEqual([]);
    expect(store.getState().dirty).toBe(false);
  });

  it(`履歴は ${HISTORY_LIMIT} 件まで`, () => {
    const store = createEditorStore({ project: createEmptyProject() });
    for (let i = 0; i < HISTORY_LIMIT + 5; i++)
      store.getState().edit(`${i}`, (d) => void (d.name = `n${i}`));
    expect(store.getState().history.past).toHaveLength(HISTORY_LIMIT);
    expect(store.getState().history.past[0]!.label).toBe("5");
  });

  it("編集のたびに検証し直す", () => {
    const store = createEditorStore({ project: loadExample() });
    expect(store.getState().issues).toEqual([]);
    store.getState().edit("entry を壊す", (d) => void (d.entry = "nowhere"));
    expect(store.getState().issues.map((i) => i.path)).toEqual([["entry"]]);
    store.getState().undo();
    expect(store.getState().issues).toEqual([]);
  });

  it("検証には、式そのものの誤りも入る。エラーが先、警告が後", () => {
    const store = createEditorStore({ project: loadExample() });
    store.getState().edit("壊す", (d) => {
      // 警告（無いエンティティ）・式の誤り・参照の誤り
      d.screens[0]!.root!.children![0]!.props!.text = "{{ data.Nope.length }}";
      d.screens[2]!.root!.children![2]!.props!.text = "{{ recrd.name }}";
      d.entry = "nowhere";
    });
    expect(store.getState().issues.map((i) => `${i.severity} ${formatPath(i.path)}`)).toEqual([
      "error entry",
      "error screens[2].root.children[2].props.text",
      "warning screens[0].root.children[0].props.text",
    ]);
    store.getState().undo();
    expect(store.getState().issues).toEqual([]);
  });

  it("プロジェクトを入れ替えると履歴と選択を消す", () => {
    const store = createEditorStore({ project: loadExample() });
    store.getState().edit("x", (d) => void (d.name = "x"));
    store.getState().select({ kind: "entity", id: "Device" });
    store.getState().replaceProject(createEmptyProject(), null);
    expect(store.getState()).toMatchObject({ dirty: false, selection: null, file: null });
    expect(store.getState().history.past).toEqual([]);
  });

  it("画面ビューの左右の列の幅: 片方ずつ変えられ、プロジェクトを入れ替えても保つ。読めない値は入れない", () => {
    const store = createEditorStore({ project: loadExample() });
    const widths = () => [store.getState().outlineWidth, store.getState().inspectorWidth];
    expect(widths()).toEqual([240, 340]);
    store.getState().setScreenColumns({ outlineWidth: 300.4 });
    expect(widths()).toEqual([300, 340]);
    store.getState().setScreenColumns({ inspectorWidth: 400 });
    expect(widths()).toEqual([300, 400]);
    store.getState().setScreenColumns({ outlineWidth: Number.NaN });
    expect(widths()).toEqual([300, 400]);
    store.getState().replaceProject(createEmptyProject(), null);
    expect(widths()).toEqual([300, 400]);
    // ファイルに書く Project には入れない
    expect(JSON.stringify(store.getState().project)).not.toMatch(/outlineWidth|inspectorWidth/);
  });

  it("プレビュー区画の幅は既定で 400px。決めた幅は、プロジェクトを入れ替えても保つ", () => {
    const store = createEditorStore({ project: loadExample() });
    expect(store.getState().previewWidth).toBe(400);
    store.getState().setPreviewWidth(512.4);
    expect(store.getState().previewWidth).toBe(512);
    // 数でない値は入れない
    store.getState().setPreviewWidth(Number.NaN);
    expect(store.getState().previewWidth).toBe(512);
    store.getState().replaceProject(createEmptyProject(), null);
    expect(store.getState().previewWidth).toBe(512);
    expect(JSON.stringify(store.getState().project)).not.toContain("previewWidth");
    // 前に決めた幅（ブラウザに覚えていたもの）から始められる
    expect(
      createEditorStore({ project: loadExample(), previewWidth: 640 }).getState().previewWidth,
    ).toBe(640);
  });

  it("未保存の変更があるときだけ確認を出す", () => {
    const store = createEditorStore({ project: loadExample() });
    let done = 0;
    store.getState().confirmDiscard("破棄？", "破棄", () => done++);
    expect(done).toBe(1);
    store.getState().edit("x", (d) => void (d.name = "x"));
    store.getState().confirmDiscard("破棄？", "破棄", () => done++);
    expect(done).toBe(1);
    expect(store.getState().confirm?.text).toBe("破棄？");
    store.getState().confirm!.onOk();
    expect(done).toBe(2);
  });

  it("画面ビューで最後に開いていた画面・部品を覚える（ほかのビューで別のものを選んでも残る）", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    expect(s().screenPlace).toBeNull();
    s().setView("screen");
    s().select({ kind: "node", container: "deviceDetail", node: "status" });
    expect(s().screenPlace).toEqual({ container: "deviceDetail", node: "status" });
    // データ・ER で別のものを選んでも、覚えた場所は変わらない
    s().setView("data");
    s().select({ kind: "data", entity: "Alarm" });
    s().setView("er");
    s().select({ kind: "entity", id: "Device" });
    expect(s().screenPlace).toEqual({ container: "deviceDetail", node: "status" });
    // フローで選んだ画面は、画面ビューへ切り替えたときに「開く場所」になる（選んだだけでは変えない）
    s().setView("flow");
    s().select({ kind: "container", id: "devices" });
    expect(s().screenPlace).toEqual({ container: "deviceDetail", node: "status" });
    s().setView("screen");
    expect(s().screenPlace).toEqual({ container: "devices" });
    // フローで遷移を選んで画面ビューへ → 遷移元の画面とトリガーの部品
    const t = extractTransitions(s().project).find(
      (x) => x.from === "devices" && x.node === "edit",
    )!;
    s().setView("flow");
    s().select({ kind: "transition", key: t.key });
    s().setView("screen");
    expect(s().screenPlace).toEqual({ container: "devices", node: "edit" });
    // 画面ビューで選択を外しても（null）、覚えた場所は残る
    s().select(null);
    expect(s().screenPlace).toEqual({ container: "devices", node: "edit" });
  });

  it("フローで同じ画面のノードを選んで戻ると、選んでいた部品が残る。画面ビューの中で同じ画面を選び直すと外れる", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    const place = () => resolveScreenPlace(s().project, s().selection, s().screenPlace);
    s().setView("screen");
    s().select({ kind: "node", container: "deviceDetail", node: "status" });
    // フローで、同じ画面のノードを選んで戻る: 部品の選択を残す（選択そのものは付け替えない）
    s().setView("flow");
    s().select({ kind: "container", id: "deviceDetail" });
    expect(s().screenPlace).toEqual({ container: "deviceDetail", node: "status" });
    s().setView("screen");
    expect(s().selection).toEqual({ kind: "container", id: "deviceDetail" });
    expect(s().screenPlace).toEqual({ container: "deviceDetail", node: "status" });
    expect(place()).toEqual({ container: "deviceDetail", node: "status" });
    // もう一度ほかのビューを見て戻っても残る
    s().setView("data");
    s().setView("screen");
    expect(place()).toEqual({ container: "deviceDetail", node: "status" });
    // 画面ビューの一覧で、開いている画面をもう一度押す（select）: 部品の選択が外れる
    s().select({ kind: "container", id: "deviceDetail" });
    expect(s().screenPlace).toEqual({ container: "deviceDetail" });
    expect(place()).toEqual({ container: "deviceDetail" });
    // 外した後は、ほかのビューから戻っても外れたまま
    s().setView("flow");
    s().setView("screen");
    expect(place()).toEqual({ container: "deviceDetail" });
    // 部品を選び直して、フローで別の画面のノードを選んで戻る: その画面（部品なし）
    s().select({ kind: "node", container: "deviceDetail", node: "status" });
    s().setView("flow");
    s().select({ kind: "container", id: "deviceDelete" });
    s().setView("screen");
    expect(s().screenPlace).toEqual({ container: "deviceDelete" });
    expect(place()).toEqual({ container: "deviceDelete" });
  });

  it("プロジェクトを入れ替えると、覚えた場所と「部品を選ぶ」を消す（編集・元に戻すでは消さない）", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    s().setView("screen");
    s().select({ kind: "node", container: "devices", node: "edit" });
    s().setPicking(true);
    s().edit("名前を変更", (d) => void (d.name = "A"));
    s().undo();
    expect(s().screenPlace).toEqual({ container: "devices", node: "edit" });
    expect(s().picking).toBe(true);
    s().replaceProject(loadExample(), null);
    expect(s().screenPlace).toBeNull();
    expect(s().picking).toBe(false);
    // 覚えた場所はプロジェクトのファイルには入らない（ストアの UI の状態）
    expect(JSON.stringify(s().project)).not.toContain("screenPlace");
  });

  it("フローで画面の id を変えても、画面ビューは覚えた画面・部品を開く（選択を外してから戻っても。元に戻す・やり直すにも付いていく）", () => {
    const store = createEditorStore({ project: loadExample(), view: "screen" });
    const s = () => store.getState();
    const opened = () => resolveScreenPlace(s().project, s().selection, s().screenPlace);
    s().select({ kind: "node", container: "deviceDetail", node: "status" });
    // フローで機器詳細を選び、パネルで id を変える（ContainerPanel がすることと同じ: 編集 → 新しい id を選ぶ）
    s().setView("flow");
    s().select({ kind: "container", id: "deviceDetail" });
    s().edit("画面の id を変更", (d) => renameContainerId(d, "deviceDetail", "deviceInfo"));
    expect(s().selection).toEqual({ kind: "container", id: "deviceInfo" });
    expect(s().screenPlace).toEqual({ container: "deviceInfo", node: "status" });
    s().select({ kind: "container", id: "deviceInfo" });
    // 図の余白を押して選択を外す（ER でエンティティを選ぶ、でも同じ）→「画面」: 編集していた画面と部品が開く
    s().select(null);
    s().setView("screen");
    expect(opened()).toEqual({ container: "deviceInfo", node: "status" });
    s().setView("er");
    s().select({ kind: "entity", id: "Device" });
    s().setView("screen");
    expect(opened()).toEqual({ container: "deviceInfo", node: "status" });
    // id の変更を元に戻す・やり直す: 覚えた場所も付いていく（先頭の画面へ飛ばない）
    s().undo();
    expect(s().project.screens.map((c) => c.id)).toContain("deviceDetail");
    expect(s().screenPlace).toEqual({ container: "deviceDetail", node: "status" });
    expect(opened()).toEqual({ container: "deviceDetail", node: "status" });
    s().redo();
    expect(s().screenPlace).toEqual({ container: "deviceInfo", node: "status" });
    expect(opened()).toEqual({ container: "deviceInfo", node: "status" });
  });

  it("id を変えた画面を開いたまま元に戻しても、同じ画面が開いている（選択も新しい id へ付け替える）", () => {
    const store = createEditorStore({ project: loadExample(), view: "flow" });
    const s = () => store.getState();
    const opened = () => resolveScreenPlace(s().project, s().selection, s().screenPlace);
    s().select({ kind: "container", id: "deviceDetail" });
    s().edit("画面の id を変更", (d) => renameContainerId(d, "deviceDetail", "deviceInfo"));
    s().select({ kind: "container", id: "deviceInfo" });
    // そのまま「画面」へ（id を変えた画面が開く）→ 元に戻す
    s().setView("screen");
    expect(opened()).toEqual({ container: "deviceInfo" });
    s().undo();
    expect(s().selection).toEqual({ kind: "container", id: "deviceDetail" });
    expect(opened()).toEqual({ container: "deviceDetail" });
    // 部品を選んでいても同じ（部品はそのまま）
    s().select({ kind: "node", container: "deviceDetail", node: "delete" });
    s().redo();
    expect(s().selection).toEqual({ kind: "node", container: "deviceInfo", node: "delete" });
    expect(opened()).toEqual({ container: "deviceInfo", node: "delete" });
    // ダイアログの id でも同じ
    s().select({ kind: "node", container: "deviceDelete", node: "ok" });
    s().edit("ダイアログの id を変更", (d) =>
      renameContainerId(d, "deviceDelete", "confirmDelete"),
    );
    expect(s().selection).toEqual({ kind: "node", container: "confirmDelete", node: "ok" });
    expect(s().screenPlace).toEqual({ container: "confirmDelete", node: "ok" });
  });

  it("部品・エンティティ・属性の id を変えて元に戻しても、選択が外れない（パネルが閉じない）。何手もまとめて戻しても同じ", () => {
    const store = createEditorStore({ project: loadExample(), view: "screen" });
    const s = () => store.getState();
    const opened = () => resolveScreenPlace(s().project, s().selection, s().screenPlace);
    s().select({ kind: "node", container: "devices", node: "toolbar" });
    s().setNodesOpen("devices", ["toolbar"], false);
    s().edit("部品の id を変更", (d) => renameNodeId(d, "devices", "toolbar", "tools"));
    expect(s().selection).toEqual({ kind: "node", container: "devices", node: "tools" });
    expect(s().closedNodes.devices).toEqual(["tools"]);
    s().edit("部品の id を変更", (d) => renameNodeId(d, "devices", "tools", "buttons"));
    s().stepHistory(-2);
    expect(s().selection).toEqual({ kind: "node", container: "devices", node: "toolbar" });
    expect(opened()).toEqual({ container: "devices", node: "toolbar" });
    expect(s().closedNodes.devices).toEqual(["toolbar"]);
    s().stepHistory(2);
    expect(opened()).toEqual({ container: "devices", node: "buttons" });

    s().setView("er");
    s().select({ kind: "entity", id: "Device", field: "model" });
    s().edit("属性の id を変更", (d) => renameField(d, "Device", "model", "modelName"));
    s().edit("エンティティの id を変更", (d) => renameEntityId(d, "Device", "Machine"));
    expect(s().selection).toEqual({ kind: "entity", id: "Machine", field: "modelName" });
    s().undo();
    expect(s().selection).toEqual({ kind: "entity", id: "Device", field: "modelName" });
    s().undo();
    expect(s().selection).toEqual({ kind: "entity", id: "Device", field: "model" });
  });

  it("id の変更でない編集（ほかの画面の id の変更・追加・削除）では、覚えた場所と選択を付け替えない", () => {
    const store = createEditorStore({ project: loadExample(), view: "screen" });
    const s = () => store.getState();
    const place = { container: "deviceDetail", node: "status" };
    const selection = { kind: "node", container: "deviceDetail", node: "status" } as const;
    s().select(selection);
    s().edit("画面の id を変更", (d) => renameContainerId(d, "devices", "deviceList"));
    s().edit("画面を追加", (d) => void addContainer(d, "screen"));
    s().edit("ダイアログを削除", (d) => deleteContainer(d, "deviceEdit"));
    expect(s().screenPlace).toEqual(place);
    expect(s().selection).toEqual(selection);
    // 覚えた画面そのものを消したら、場所は古い id のまま残す（削除を元に戻すと、また開ける）。開くのは先頭の画面
    s().edit("画面を削除", (d) => deleteContainer(d, "deviceDetail"));
    expect(s().screenPlace).toEqual(place);
    expect(resolveScreenPlace(s().project, null, s().screenPlace)).toEqual({
      container: "dashboard",
    });
    s().undo();
    expect(resolveScreenPlace(s().project, null, s().screenPlace)).toEqual(place);
  });

  it("「ここからプレビュー」: その画面・ダイアログから始める（区画が閉じていれば開く）。ダイアログは下の画面なしで開く", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    expect(s().previewOpen).toBe(false);
    s().startPreviewAt("deviceDelete", { deviceId: "dev-003" });
    expect(s().previewOpen).toBe(true);
    expect(s().runtime!.history).toEqual([]);
    expect(s().runtime!.dialogs.map((d) => d.container)).toEqual(["deviceDelete"]);
    expect(currentFrame(s().runtime!)).toMatchObject({
      container: "deviceDelete",
      params: { deviceId: "dev-003" },
    });
    // 画面から始めると、それまでの履歴・ダイアログは無くなる（その画面が最初の 1 枚）
    s().startPreviewAt("deviceDetail", { deviceId: "dev-002" });
    expect(s().runtime!.dialogs).toEqual([]);
    expect(s().runtime!.history.map((f) => f.container)).toEqual(["deviceDetail"]);
    // 「最初から」は今までどおり最初の画面
    s().restartPreview();
    expect(currentFrame(s().runtime!)?.container).toBe("dashboard");
    // プロジェクトは変えない（履歴にも積まない）
    expect(s().history.past).toEqual([]);
    expect(s().dirty).toBe(false);
  });

  it("「画面ビューで開く」: 画面ビューへ切り替えてその画面を選ぶ。最後に開いていた画面なら、選んでいた部品を選び直す", () => {
    const store = createEditorStore({ project: loadExample(), view: "screen" });
    const s = () => store.getState();
    s().select({ kind: "node", container: "deviceDetail", node: "status" });
    s().setView("flow");
    s().select({ kind: "entity", id: "Alarm" });
    // 同じ画面: 部品の選択を保つ
    s().openInScreenView("deviceDetail");
    expect(s().view).toBe("screen");
    expect(s().selection).toEqual({ kind: "node", container: "deviceDetail", node: "status" });
    // 別の画面: 画面だけを選ぶ
    s().openInScreenView("devices");
    expect(s().selection).toEqual({ kind: "container", id: "devices" });
    expect(s().screenPlace).toEqual({ container: "devices" });
    // 部品を指定すれば、その部品（プレビューの「部品を選ぶ」）
    s().setView("data");
    s().openInScreenView("dashboard", "toDevices");
    expect(s().view).toBe("screen");
    expect(s().selection).toEqual({ kind: "node", container: "dashboard", node: "toDevices" });
    expect(s().screenPlace).toEqual({ container: "dashboard", node: "toDevices" });
  });

  it("右の列の区分: 畳む・開く。検証の行から、畳んだ区分の中の欄へ行くときは開く", () => {
    const store = createEditorStore({ project: loadExample(), view: "screen" });
    const s = () => store.getState();
    s().setSectionOpen("style", false);
    s().setSectionOpen("behavior", false);
    const closed = s().closedSections;
    expect(closed).toEqual(["style", "behavior"]);
    // もう畳んであるものを畳んでも、何も変わらない（好みの保存も走らない）
    s().setSectionOpen("style", false);
    expect(s().closedSections).toBe(closed);

    const node = { kind: "node", container: "devices", node: "edit" } as const;
    s().goTo({ view: "screen", selection: node, goal: ["props", "label"] });
    expect(s().closedSections).toBe(closed);
    s().goTo({ view: "screen", selection: node, goal: ["events", "click", 0, "to"] });
    expect(s().closedSections).toEqual(["style"]);
    // 欄の無い項目（type・style など）は、見出しの下に出るので、どの区分も開かない
    s().goTo({ view: "screen", selection: node, goal: ["style", "color"] });
    expect(s().closedSections).toEqual(["style"]);
    s().goTo({ view: "screen", selection: node, goal: ["props", "variant"] });
    expect(s().closedSections).toEqual([]);

    // ほかのビューへ行くときは、触らない（遷移の path にも events・params がある）
    s().setSectionOpen("params", false);
    s().goTo({
      view: "flow",
      selection: { kind: "transition", key: "x" },
      goal: ["params", "deviceId"],
    });
    expect(s().closedSections).toEqual(["params"]);
  });

  it("検証の行から、画面のパラメータ・state の欄へ: 前に選んでいた部品を残さず、画面の設定を開く", () => {
    const store = createEditorStore({ project: loadExample(), view: "screen" });
    const s = () => store.getState();
    s().select({ kind: "node", container: "deviceDetail", node: "status" });
    s().setView("flow");
    s().setSectionOpen("params", false);
    const container = { kind: "container", id: "deviceDetail" } as const;
    s().goTo({ view: "screen", selection: container, goal: ["params", "deviceId", "entity"] });
    expect(s()).toMatchObject({
      view: "screen",
      selection: container,
      screenPlace: { container: "deviceDetail" },
      fieldGoal: ["params", "deviceId", "entity"],
      closedSections: [],
    });
    expect(s().screenPlace!.node).toBeUndefined();
    // 行き先の欄が無ければ、今までどおり、最後に開いていた部品を選び直す
    s().select({ kind: "node", container: "deviceDetail", node: "status" });
    s().goTo({ view: "screen", selection: container });
    expect(s().selection).toEqual({ kind: "node", container: "deviceDetail", node: "status" });
  });
});

/** 区画の今のフレームの部品のイベントを起こす（PreviewPane がすることと同じ）。 */
function fire(store: EditorStore, node: string, event: string, payload?: unknown) {
  const { project, runtime, setRuntime } = store.getState();
  setRuntime(
    fireEvent(project, runtime!, { frameId: currentFrame(runtime!)!.id, node, event, payload }),
  );
}
/** データビューの編集と同じく、data を丸ごと差し替えて機器の型番を直す。 */
function setModel(store: EditorStore, id: string, model: string) {
  store.getState().edit("型番を変更", (d) => {
    const data = store.getState().project.data;
    d.data = { ...data, Device: data.Device!.map((r) => (r.id === id ? { ...r, model } : r)) };
  });
}
const models = (store: EditorStore) => store.getState().runtime!.data.Device!.map((r) => r.model);
const stale = (store: EditorStore) => {
  const s = store.getState();
  return previewStale(s.project, s.runtime!, s.previewBase);
};

describe("エディタのストア: プレビュー区画の鮮度", () => {
  it("state を足す・名前を変える・消す・初期値を変えると、動いているプレビューの state も付いていく（動かして変えた値は残す）", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    s().togglePreview(true);
    const state = () => s().runtime!.state;
    s().edit("state を追加", (d) => void addStateKey(d, { key: "keyword" }));
    s().edit("state を追加", (d) => void addStateKey(d, { key: "page", value: 1 }));
    expect(state()).toEqual({ keyword: "", page: 1 });
    // アプリの中で値が変わった
    s().setRuntime({ ...s().runtime!, state: { keyword: "コア", page: 1 } });
    s().edit("state の初期値を変更", (d) => {
      setStateValue(d, "keyword", "初期");
      setStateValue(d, "page", 2);
    });
    expect(state()).toEqual({ keyword: "コア", page: 2 });
    s().edit("state を削除", (d) => deleteStateKey(d, "page"));
    expect(state()).toEqual({ keyword: "コア" });
    s().undo();
    expect(state()).toEqual({ keyword: "コア", page: 2 });
    // データの鮮度（「サンプルデータが変わりました」）とは関わらない
    expect(stale(store)).toBe(false);
  });

  it("サンプルデータを直すと、区画のデータも変わる（閉じている間の編集も。選択と画面は残る）。元に戻す・やり直すにも付いていく", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    s().togglePreview(true);
    expect(s().previewBase).toBe(s().project.data);
    fire(store, "toDevices", "click");
    fire(store, "table", "rowSelect", { row: s().project.data.Device![2] });
    setModel(store, "dev-001", "CS-9000X");
    expect(models(store)[0]).toBe("CS-9000X");
    expect(s().runtime!.data).toBe(s().project.data);
    expect(s().runtime!.selection).toEqual({ Device: "dev-003" });
    expect(currentFrame(s().runtime!)?.container).toBe("devices");
    // 区画を閉じている間も追いかける（開き直したときに古くない）
    s().togglePreview(false);
    setModel(store, "dev-002", "CS-9000Y");
    s().togglePreview(true);
    expect(models(store).slice(0, 2)).toEqual(["CS-9000X", "CS-9000Y"]);
    s().undo();
    expect(models(store).slice(0, 2)).toEqual(["CS-9000X", "CS-9000"]);
    s().redo();
    expect(models(store).slice(0, 2)).toEqual(["CS-9000X", "CS-9000Y"]);
    expect(stale(store)).toBe(false);
  });

  it("区画がデータを変えた後は、勝手に差し替えない。「読み直す」「データをリセット」「最初から」で今のサンプルデータを取り直す", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    const changeInPane = () => {
      s().startPreviewAt("deviceEdit", { deviceId: "dev-003" });
      fire(store, "name", "change", { value: "区画で直した名前" });
      fire(store, "save", "click");
      expect(s().runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    };
    changeInPane();
    setModel(store, "dev-001", "CS-9000X");
    expect(models(store)[0]).toBe("CS-9000");
    expect(stale(store)).toBe(true);
    // 読み直す: データだけを置き換える（区画で変えたデータは無くなる。ログ・画面は変えない）
    const before = s().runtime!;
    s().reloadPreviewData();
    expect(s().runtime!.data).toBe(s().project.data);
    expect(s().runtime!.log).toBe(before.log);
    expect(stale(store)).toBe(false);
    // その後は、また自動で追いかける
    setModel(store, "dev-002", "CS-9000Y");
    expect(models(store).slice(0, 2)).toEqual(["CS-9000X", "CS-9000Y"]);

    for (const refresh of [s().resetPreviewData, s().restartPreview]) {
      changeInPane();
      setModel(store, "dev-004", `AP-${s().history.past.length}`);
      expect(stale(store)).toBe(true);
      refresh();
      expect(s().runtime!.data).toBe(s().project.data);
      expect(s().previewBase).toBe(s().project.data);
      expect(stale(store)).toBe(false);
    }
  });

  it("区画のデータをサンプルデータにした後に元に戻しても、区画の変更は消えない", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    s().togglePreview(true);
    fire(store, "toDevices", "click");
    fire(store, "table", "rowSelect", { row: s().project.data.Device![2] });
    fire(store, "edit", "click");
    fire(store, "name", "change", { value: "区画で直した名前" });
    fire(store, "save", "click");
    const mine = s().runtime!.data;
    s().edit("プレビューのデータをサンプルデータにする", (d) => void (d.data = mine));
    expect(s().project.data).toBe(mine);
    expect(stale(store)).toBe(false);
    // 昇格の後に区画で 1 回操作して（データは変えない）から、昇格を元に戻す
    fire(store, "toDashboard", "click");
    s().undo();
    expect(s().project.data.Device![2]!.name).toBe("エッジルーター 1F");
    expect(s().runtime!.data).toBe(mine);
    // サンプルデータは区画が始めたときの中身に戻っただけなので、古いとは扱わない（もう一度そのまま昇格できる）
    expect(stale(store)).toBe(false);
    // やり直すと、また区画のデータと同じ中身になる
    s().redo();
    expect(s().runtime!.data).toBe(s().project.data);
    expect(s().runtime!.data.Device![2]!.name).toBe("区画で直した名前");
  });

  it("区画のデータをサンプルデータにした後は、続くサンプルデータの変更に付いていく。昇格の前まで元に戻すと、区画の変更は残る", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    s().togglePreview(true);
    fire(store, "toDevices", "click");
    fire(store, "table", "rowSelect", { row: s().project.data.Device![2] });
    fire(store, "edit", "click");
    fire(store, "name", "change", { value: "区画で直した名前" });
    fire(store, "save", "click");
    s().edit("プレビューのデータをサンプルデータにする", (d) => void (d.data = s().runtime!.data));
    // 昇格の直後にデータビューで直す: 区画の表にすぐ出る（帯にしない）。区画で直した名前も残っている
    setModel(store, "dev-001", "CS-9000X");
    expect(s().runtime!.data).toBe(s().project.data);
    expect(models(store)[0]).toBe("CS-9000X");
    expect(s().runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    expect(s().runtime!.selection).toEqual({ Device: "dev-003" });
    expect(stale(store)).toBe(false);
    // 型番の直しを元に戻す → 区画も付いていく
    s().undo();
    expect(models(store)[0]).toBe("CS-9000");
    expect(s().runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    // 昇格も元に戻す → サンプルデータは元の中身。区画の変更は消えず、古いとも扱わない
    s().undo();
    expect(s().project.data.Device![2]!.name).toBe("エッジルーター 1F");
    expect(s().runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    expect(stale(store)).toBe(false);
    // やり直すと、また付いていく
    s().redo();
    s().redo();
    expect(s().runtime!.data).toBe(s().project.data);
    expect(models(store)[0]).toBe("CS-9000X");
    expect(s().runtime!.data.Device![2]!.name).toBe("区画で直した名前");
  });

  it("サンプルデータが変わった後に昇格し、それを元に戻しても、区画の変更は消えない（古いと知らせる）。「読み直す」の後は、元に戻すに付いていく", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    s().togglePreview(true);
    fire(store, "toDevices", "click");
    fire(store, "table", "rowSelect", { row: s().project.data.Device![2] });
    fire(store, "edit", "click");
    fire(store, "name", "change", { value: "区画で直した名前" });
    fire(store, "save", "click");
    setModel(store, "dev-002", "ZZ-1");
    expect(stale(store)).toBe(true);
    // 確かめてから昇格する（PreviewPane が確認の後にすること）
    s().edit("プレビューのデータをサンプルデータにする", (d) => void (d.data = s().runtime!.data));
    expect(stale(store)).toBe(false);
    expect(s().project.data.Device![1]!.model).toBe("CS-9000");
    // 昇格の後のデータビューの編集には付いていく
    setModel(store, "dev-001", "CS-9000X");
    expect(models(store)[0]).toBe("CS-9000X");
    s().undo();
    expect(models(store)[0]).toBe("CS-9000");
    // 昇格を元に戻す: サンプルデータは ZZ-1 の版。区画は「区画で直した名前」のまま（黙って消えない）・古いと知らせる
    s().undo();
    expect(s().project.data.Device![1]!.model).toBe("ZZ-1");
    expect(s().runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    expect(models(store)[1]).toBe("CS-9000");
    expect(stale(store)).toBe(true);
    // 「読み直す」で今のサンプルデータにした区画は、自分の変更を持たない → 続く元に戻すに付いていく
    s().reloadPreviewData();
    expect(models(store)[1]).toBe("ZZ-1");
    expect(stale(store)).toBe(false);
    s().undo();
    expect(models(store)[1]).toBe("CS-9000");
    expect(s().runtime!.data).toBe(s().project.data);
  });

  it("区画のデータをサンプルデータにした後に、区画でもう一度データを変えても、サンプルデータが変わったとは扱わない", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    const rename = (index: number, name: string) => {
      fire(store, "table", "rowSelect", { row: s().runtime!.data.Device![index] });
      fire(store, "edit", "click");
      fire(store, "name", "change", { value: name });
      fire(store, "save", "click");
    };
    s().togglePreview(true);
    fire(store, "toDevices", "click");
    rename(2, "区画で直した名前");
    s().edit("プレビューのデータをサンプルデータにする", (d) => void (d.data = s().runtime!.data));
    const promoted = s().project.data;
    rename(1, "区画でもう一度直した名前");
    expect(s().runtime!.data).not.toBe(promoted);
    // 区画の変更は、昇格したサンプルデータからのもの（帯も、次の昇格の確認も出さない）
    expect(s().previewBase).toBe(promoted);
    expect(stale(store)).toBe(false);
    // その後にサンプルデータを直すと、区画は自分の変更を持っているので差し替えない（帯で知らせる）
    setModel(store, "dev-001", "CS-9000X");
    expect(models(store)[0]).toBe("CS-9000");
    expect(stale(store)).toBe(true);
    s().undo();
    expect(stale(store)).toBe(false);
    // 昇格を元に戻すと、サンプルデータは区画が読んだものと違う → 黙って捨てずに、古いと知らせる
    s().undo();
    expect(s().runtime!.data.Device![1]!.name).toBe("区画でもう一度直した名前");
    expect(s().runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    expect(stale(store)).toBe(true);
  });

  it("昇格の後に、サンプルデータを手で昇格の前と同じ中身に戻すと、昇格を元に戻したときと同じ扱いになる（区画の変更は区画に残る）", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    /** データビューの編集と同じく、data を丸ごと差し替えて機器の名前を直す。 */
    const setName = (id: string, name: string) =>
      s().edit("名前を変更", (d) => {
        const data = s().project.data;
        d.data = { ...data, Device: data.Device!.map((r) => (r.id === id ? { ...r, name } : r)) };
      });
    s().togglePreview(true);
    fire(store, "toDevices", "click");
    fire(store, "table", "rowSelect", { row: s().project.data.Device![2] });
    fire(store, "edit", "click");
    fire(store, "name", "change", { value: "区画で直した名前" });
    fire(store, "save", "click");
    s().edit("プレビューのデータをサンプルデータにする", (d) => void (d.data = s().runtime!.data));
    // 区画が変えた名前を、別の値に直す: ふつうの編集なので、区画も付いていく
    setName("dev-003", "データビューで直した名前");
    expect(s().runtime!.data).toBe(s().project.data);
    expect(stale(store)).toBe(false);
    s().undo();
    expect(s().runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    // 元の名前に手で戻す: 中身が昇格の前と同じになる。昇格を元に戻したときと見分けが付かないので、同じ扱いにする
    // （区画の変更は区画に残り、昇格し直せる。古いとは扱わない）
    setName("dev-003", "エッジルーター 1F");
    expect(s().project.data.Device![2]!.name).toBe("エッジルーター 1F");
    expect(s().runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    expect(s().runtime!.data).not.toBe(s().project.data);
    expect(stale(store)).toBe(false);
    // 区画は自分の変更を持っているので、続くサンプルデータの変更は帯で知らせる（「読み直す」で合わせる）
    setModel(store, "dev-001", "CS-9000X");
    expect(models(store)[0]).toBe("CS-9000");
    expect(stale(store)).toBe(true);
    s().reloadPreviewData();
    expect(s().runtime!.data).toBe(s().project.data);
    expect(s().runtime!.data.Device![2]!.name).toBe("エッジルーター 1F");
    expect(stale(store)).toBe(false);
  });

  it("区画がデータを変えた後に属性の id を変えると、区画のデータは古い形のまま（昇格するとエラーが増える）。id の変更を元に戻せば昇格でき、もう一度 id を変えると区画も付いていく", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    const misfit = () => promotionErrors(s().project, s().runtime!.data);
    const rename = () =>
      s().edit("属性の id を変更", (d) => renameField(d, "Device", "model", "modelName"));
    s().togglePreview(true);
    fire(store, "toDevices", "click");
    fire(store, "table", "rowSelect", { row: s().project.data.Device![2] });
    fire(store, "edit", "click");
    fire(store, "name", "change", { value: "区画で直した名前" });
    fire(store, "save", "click");
    expect(misfit()).toEqual([]);
    rename();
    // サンプルデータは新しい属性名に移る。区画は自分の変更を持っているので差し替えない（帯で知らせる）
    expect(s().project.data.Device![0]).toMatchObject({ modelName: "CS-9000" });
    expect(s().runtime!.data.Device![0]).toMatchObject({ model: "CS-9000" });
    expect(stale(store)).toBe(true);
    expect(misfit()).toHaveLength(5);
    // id の変更を元に戻す: 区画のデータはまた合う（帯も消える）。昇格してから、もう一度 id を変える
    s().undo();
    expect(stale(store)).toBe(false);
    expect(misfit()).toEqual([]);
    s().edit("プレビューのデータをサンプルデータにする", (d) => void (d.data = s().runtime!.data));
    rename();
    expect(s().project.data.Device![2]).toMatchObject({
      name: "区画で直した名前",
      modelName: "ER-450",
    });
    expect(s().project.data.Device![2]).not.toHaveProperty("model");
    expect(s().issues.filter((i) => i.severity === "error")).toEqual([]);
    // 昇格の後なので、区画もサンプルデータに付いていく（新しい形になる）
    expect(s().runtime!.data).toBe(s().project.data);
    expect(stale(store)).toBe(false);
    // 「読み直す」でも、区画は今の形のデータになる
    fire(store, "table", "rowSelect", { row: s().runtime!.data.Device![1] });
    fire(store, "edit", "click");
    fire(store, "name", "change", { value: "区画でもう一度直した名前" });
    fire(store, "save", "click");
    s().edit("属性の id を変更", (d) => renameField(d, "Device", "firmware", "fw"));
    expect(misfit()).toHaveLength(5);
    s().reloadPreviewData();
    expect(misfit()).toEqual([]);
    expect(s().runtime!.data.Device![0]).toMatchObject({ modelName: "CS-9000", fw: "4.2.1" });
  });

  it("最初の画面が無いプロジェクトで区画を開き、あとで画面を作ると、その画面から始まる。ダイアログから始めて閉じた区画は、編集しても飛ばない", () => {
    const store = createEditorStore({ project: createEmptyProject() });
    const s = () => store.getState();
    s().togglePreview(true);
    expect(currentFrame(s().runtime!)).toBeUndefined();
    s().edit("画面を追加", (d) => void addContainer(d, "screen"));
    expect(currentFrame(s().runtime!)?.container).toBe(s().project.screens[0]!.id);
    // 画面を作る前に戻すと、また「最初の画面がありません」
    s().undo();
    expect(currentFrame(s().runtime!)).toBeUndefined();
    s().redo();
    expect(currentFrame(s().runtime!)?.container).toBe(s().project.screens[0]!.id);

    s().replaceProject(loadExample(), null);
    expect(currentFrame(s().runtime!)?.container).toBe("dashboard");
    expect(s().previewBase).toBe(s().project.data);
    s().startPreviewAt("deviceDelete", { deviceId: "dev-001" });
    fire(store, "cancel", "click");
    expect(currentFrame(s().runtime!)).toBeUndefined();
    s().edit("名前を変更", (d) => void (d.screens[1]!.name = "機器の一覧"));
    expect(currentFrame(s().runtime!)).toBeUndefined();
  });

  it("まだ何も操作していない区画で「データをリセット」を押しても、最初の画面の作成・id の変更に付いていく", () => {
    const empty = createEditorStore({ project: createEmptyProject() });
    const e = () => empty.getState();
    e().togglePreview(true);
    e().resetPreviewData();
    expect(e().previewUntouched).toBe(true);
    e().edit("画面を追加", (d) => void addContainer(d, "screen"));
    expect(currentFrame(e().runtime!)?.container).toBe(e().project.screens[0]!.id);

    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    s().togglePreview(true);
    s().resetPreviewData();
    s().edit("id を変更", (d) => renameContainerId(d, "dashboard", "home"));
    expect(currentFrame(s().runtime!)?.container).toBe("home");
    // 操作した後の区画は、「データをリセット」を押しても「操作した」のまま（勝手に始め直さない）
    fire(store, "toDevices", "click");
    s().resetPreviewData();
    expect(s().previewUntouched).toBe(false);
    s().edit("id を変更", (d) => renameContainerId(d, "devices", "deviceList"));
    expect(currentFrame(s().runtime!)?.container).toBe("devices");
  });

  it("区画を閉じたままプロジェクトを入れ替えると、実行状態は持たない（開いたときに始める）", () => {
    const store = createEditorStore({ project: loadExample() });
    const s = () => store.getState();
    s().togglePreview(true);
    s().togglePreview(false);
    s().replaceProject(createEmptyProject(), null);
    expect(s().runtime).toBeNull();
    expect(s().previewBase).toBeNull();
    s().edit("画面を追加", (d) => void addContainer(d, "screen"));
    expect(s().runtime).toBeNull();
    s().togglePreview(true);
    expect(currentFrame(s().runtime!)?.container).toBe(s().project.screens[0]!.id);
  });
});

describe("エディタのストア: プレビューの失敗の知らせ", () => {
  it("失敗したアクションの文を覚え、次にうまくいった操作か × で消す。始め直すと消える", () => {
    const store = createEditorStore({ project: restrictExample() });
    const s = () => store.getState();
    s().startPreviewAt("deviceDelete", { deviceId: "dev-002" });
    expect(s().previewFailure).toEqual([]);
    fire(store, "ok", "click");
    expect(s().previewFailure).toHaveLength(1);
    expect(s().previewFailure[0]).toContain("削除できません");
    // もう一度失敗しても、出すのは直前の操作のぶんだけ
    fire(store, "ok", "click");
    expect(s().previewFailure).toHaveLength(1);
    s().dismissPreviewFailure();
    expect(s().previewFailure).toEqual([]);
    fire(store, "ok", "click");
    expect(s().previewFailure).toHaveLength(1);
    // うまくいった操作（キャンセル）で消える
    fire(store, "cancel", "click");
    expect(s().previewFailure).toEqual([]);

    for (const refresh of [
      s().restartPreview,
      s().resetPreviewData,
      () => s().startPreviewAt("deviceDelete", { deviceId: "dev-002" }),
      () => s().replaceProject(restrictExample(), null),
    ]) {
      s().startPreviewAt("deviceDelete", { deviceId: "dev-002" });
      fire(store, "ok", "click");
      expect(s().previewFailure).toHaveLength(1);
      refresh();
      expect(s().previewFailure).toEqual([]);
    }
  });

  it("ログを閉じている間の失敗は未読の印になり、ログを開くと消える。開いている間の失敗は印にしない", () => {
    const store = createEditorStore({ project: restrictExample() });
    const s = () => store.getState();
    s().startPreviewAt("deviceDelete", { deviceId: "dev-002" });
    expect(s().previewUnread).toBe(false);
    fire(store, "ok", "click");
    expect(s().previewUnread).toBe(true);
    // 帯を消しても、失敗が消えても、ログを見るまで印は残る
    s().dismissPreviewFailure();
    fire(store, "cancel", "click");
    expect(s().previewUnread).toBe(true);
    s().openPanel("log");
    expect(s().previewUnread).toBe(false);
    s().startPreviewAt("deviceDelete", { deviceId: "dev-002" });
    fire(store, "ok", "click");
    expect(s().previewUnread).toBe(false);
    expect(s().previewFailure).toHaveLength(1);
    // 区画を閉じても、ログは下のパネルで読める
    s().togglePreview(false);
    expect(s().panelTab).toBe("log");
    s().togglePreview(true);
    // ほかのタブを開いている間の失敗も、まだ見ていない。始め直すと印は消える
    s().openPanel("issues");
    fire(store, "ok", "click");
    expect(s().previewUnread).toBe(true);
    s().restartPreview();
    expect(s().previewUnread).toBe(false);
  });
});

describe("エディタのストア: 相手のあるお知らせ（about）", () => {
  const EXPORT = { kind: "error", text: "コードを書き出せません: …", about: "project" } as const;
  const MISFIT = {
    kind: "error",
    text: "サンプルデータにできません…",
    about: "preview-data",
  } as const;
  const setup = () => {
    const store = createEditorStore({ project: loadExample() });
    return { store, s: () => store.getState() };
  };

  it("プロジェクトについてのお知らせは、プロジェクトが変わったら消える（編集・元に戻す・やり直し・入れ替え）", () => {
    const { s } = setup();
    const changes = [
      () => s().edit("名前を変更", (d) => void (d.name = "A")),
      () => s().undo(),
      () => s().redo(),
      () => s().replaceProject(loadExample(), null),
    ];
    for (const change of changes) {
      s().setNotice(EXPORT);
      expect(s().notice).toBe(EXPORT);
      change();
      expect(s().notice).toBeNull();
    }
  });

  it("プロジェクトが変わらない操作（選択・ビューの切り替え・保存の印・区画の操作）では消えない", () => {
    const { store, s } = setup();
    s().setNotice(EXPORT);
    s().select({ kind: "container", id: "devices" });
    s().setView("screen");
    s().markSaved({ name: "a.poc.json" });
    s().togglePreview(true);
    fire(store, "toDevices", "click");
    s().resetPreviewData();
    s().reloadPreviewData();
    // 何も変わらない編集・戻すものが無い「元に戻す」
    s().edit("何もしない", () => {});
    s().undo();
    expect(s().notice).toBe(EXPORT);
  });

  it("相手の無いお知らせ（保存しました・新しいプロジェクト…）は、プロジェクトが変わっても残る", () => {
    const { s } = setup();
    const saved = { kind: "info", text: "保存しました" } as const;
    s().setNotice(saved);
    s().edit("名前を変更", (d) => void (d.name = "A"));
    s().undo();
    s().replaceProject(loadExample(), null);
    expect(s().notice).toBe(saved);
  });

  it("プロジェクトの変更と一緒に出たお知らせ・その後に出たお知らせは消さない（消すのは、出た後に変わったときだけ）", () => {
    const { store, s } = setup();
    // 同じ更新でプロジェクトとお知らせが入れ替わる（今の状態についての知らせ）
    store.setState({ project: loadExample(), notice: EXPORT });
    expect(s().notice).toBe(EXPORT);
    // 入れ替えのすぐ後に出す（「新規」「開く」と同じ順）
    s().replaceProject(loadExample(), null);
    expect(s().notice).toBeNull();
    s().setNotice(EXPORT);
    expect(s().notice).toBe(EXPORT);
    // 編集が失敗したときのお知らせは、その編集のもの
    s().edit("壊す", () => {
      throw new Error("x");
    });
    expect(s().notice).toEqual({ kind: "error", text: "壊すできませんでした: x" });
  });

  it("区画のデータについてのお知らせは、区画のデータが変わっても消える（読み直す・データをリセット・最初から・区画での変更）", () => {
    const { store, s } = setup();
    const changeInPane = () => {
      s().startPreviewAt("deviceEdit", { deviceId: "dev-003" });
      fire(store, "name", "change", { value: `区画で直した名前 ${s().runtime!.log.length}` });
      fire(store, "save", "click");
    };
    for (const refresh of [
      s().reloadPreviewData,
      s().resetPreviewData,
      s().restartPreview,
      changeInPane,
    ]) {
      changeInPane();
      s().setNotice(MISFIT);
      refresh();
      expect(s().notice).toBeNull();
    }
    // プロジェクトが変わっても消える（定義の変更を元に戻した）
    s().setNotice(MISFIT);
    s().edit("名前を変更", (d) => void (d.name = "A"));
    expect(s().notice).toBeNull();
    s().setNotice(MISFIT);
    s().undo();
    expect(s().notice).toBeNull();
  });

  it("区画のデータが変わらない区画の操作（画面の移動・行の選択・入力）では、区画のデータについてのお知らせは残る", () => {
    const { store, s } = setup();
    s().togglePreview(true);
    s().setNotice(MISFIT);
    fire(store, "toDevices", "click");
    s().startPreviewAt("deviceEdit", { deviceId: "dev-003" });
    fire(store, "name", "change", { value: "打っただけ" });
    fire(store, "cancel", "click");
    s().openPanel("log");
    expect(s().notice).toBe(MISFIT);
  });

  it("プロジェクトについてのお知らせは、区画のデータが変わっても残る", () => {
    const { store, s } = setup();
    s().startPreviewAt("deviceEdit", { deviceId: "dev-003" });
    s().setNotice(EXPORT);
    fire(store, "name", "change", { value: "区画で直した名前" });
    fire(store, "save", "click");
    expect(s().runtime!.data).not.toBe(s().project.data);
    s().reloadPreviewData();
    expect(s().notice).toBe(EXPORT);
  });

  it("× で閉じられる。閉じた後の変更では何も起きない", () => {
    const { s } = setup();
    s().setNotice(EXPORT);
    s().setNotice(null);
    s().edit("名前を変更", (d) => void (d.name = "A"));
    expect(s().notice).toBeNull();
  });
});

describe("エディタのストア: プロジェクトは深く凍っている（edit を通らないと変わらない）", () => {
  /** 凍っていない場所（オブジェクト・配列）。 */
  const thawed = (value: unknown, path = "project"): string[] => {
    if (value === null || typeof value !== "object") return [];
    return [
      ...(Object.isFrozen(value) ? [] : [path]),
      ...Object.entries(value).flatMap(([k, v]) => thawed(v, `${path}.${k}`)),
    ];
  };
  const SORT = "{{ data.Device.sort((a, b) => b.id.localeCompare(a.id)) }}";
  const ORDER = ["dev-001", "dev-002", "dev-003", "dev-004", "dev-005"];
  const order = (store: EditorStore) => store.getState().project.data.Device!.map((d) => d.id);
  /** 機器一覧を開いた直後のスコープで、式を評価する（式の検査・プレビューと同じ読み方）。 */
  const evaluated = (store: EditorStore, text: string) => {
    const { project } = store.getState();
    const rt = startAt(project, "devices", {});
    return evaluate(text, scopeFor(project, rt, rt.history[0]!));
  };

  it("最初のプロジェクトも、入れ替えたプロジェクト（新規・題材・ファイルから読んだもの）も、深く凍る", () => {
    const example = loadExample();
    // 読み込んだばかりのものは、凍っていない
    expect(thawed(example)).toContain("project.data.Device");
    const store = createEditorStore({ project: example });
    // 写しは作らない（渡したものが、その場で凍る）
    expect(store.getState().project).toBe(example);
    expect(thawed(example)).toEqual([]);

    store.getState().replaceProject(createEmptyProject(), null);
    expect(thawed(store.getState().project)).toEqual([]);
    store.getState().replaceProject(loadExample(), null);
    expect(thawed(store.getState().project)).toEqual([]);
    const loaded = parseProjectFile(serializeProject(loadExample()));
    store.getState().replaceProject(loaded, { name: "a.poc.json" });
    expect(store.getState().project).toBe(loaded);
    expect(thawed(loaded)).toEqual([]);
    // 区画を開いたまま入れ替えたとき（その場で始め直す）も
    store.getState().togglePreview(true);
    store.getState().replaceProject(loadExample(), null);
    expect(thawed(store.getState().project)).toEqual([]);
    expect(store.getState().runtime?.data).toBe(store.getState().project.data);
  });

  it("編集・元に戻す・やり直すの後も、深く凍っている（凍らせても、編集はできる）", () => {
    const store = createEditorStore({ project: loadExample() });
    store.getState().edit("並べ替える", (d) => void d.data.Device!.reverse());
    expect(order(store)).toEqual([...ORDER].reverse());
    expect(thawed(store.getState().project)).toEqual([]);
    store.getState().undo();
    expect(order(store)).toEqual(ORDER);
    expect(thawed(store.getState().project)).toEqual([]);
    store.getState().redo();
    expect(order(store)).toEqual([...ORDER].reverse());
    expect(thawed(store.getState().project)).toEqual([]);
  });

  it("edit を通らない書き換えは、例外になる（黙って変わらない）", () => {
    const store = createEditorStore({ project: loadExample() });
    const { project } = store.getState();
    expect(() => project.data.Device!.reverse()).toThrow(TypeError);
    expect(() => void (project.data.Device![0]!.name = "x")).toThrow(TypeError);
    expect(() => void project.screens.pop()).toThrow(TypeError);
    expect(() => void (project.name = "x")).toThrow(TypeError);
    expect(store.getState().project).toEqual(loadExample());
    expect(store.getState().dirty).toBe(false);
  });

  it("配列をその場で並べ替える式を評価しても、サンプルデータは変わらない。評価は、最初の編集の前でも後でも同じ例外になる", () => {
    const opened = createEditorStore({ project: createEmptyProject() });
    opened.getState().replaceProject(loadExample(), null);
    for (const store of [createEditorStore({ project: loadExample() }), opened]) {
      const first = evaluated(store, SORT);
      expect(first.errors.map((e) => e.error)).toEqual([expect.stringMatching(/^TypeError: /)]);
      expect(order(store)).toEqual(ORDER);
      expect(store.getState().dirty).toBe(false);
      // 編集の後（immer が凍らせた後）・元に戻した後も、同じ
      store.getState().edit("名前を変更", (d) => void (d.name = "A"));
      expect(evaluated(store, SORT).errors).toEqual(first.errors);
      store.getState().undo();
      expect(evaluated(store, SORT).errors).toEqual(first.errors);
      expect(order(store)).toEqual(ORDER);
      // 写しを並べ替える式は、評価できる（データは変わらない）
      const copied = evaluated(
        store,
        "{{ [...data.Device].sort((a, b) => b.id.localeCompare(a.id)) }}",
      );
      expect(copied.errors).toEqual([]);
      expect((copied.value as { id: string }[]).map((d) => d.id)).toEqual([...ORDER].reverse());
      expect(order(store)).toEqual(ORDER);
    }
  });
});
