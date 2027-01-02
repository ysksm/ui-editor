import { currentFrame, fireEvent } from "@ui-editor/poc-runtime";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { createEditorStore, shownApp, type EditorStore } from "./store";

/** 画面ビューの中央（選ぶ｜動かす）の状態。何を描くかは canvas.test.ts、画面としては ScreenView.test.tsx。 */
const inScreenView = () => createEditorStore({ project: loadExample(), view: "screen" });
const open = (store: EditorStore, id: string, node?: string) =>
  store
    .getState()
    .select(node === undefined ? { kind: "container", id } : { kind: "node", container: id, node });
/** 中央（か区画）で、部品のイベントを起こす。 */
const fire = (store: EditorStore, node: string, event = "click", payload?: unknown) => {
  const { project, runtime, operateCanvas } = store.getState();
  const frameId = currentFrame(runtime!)!.id;
  operateCanvas(runtime!, fireEvent(project, runtime!, { frameId, node, event, payload }));
};
const at = (store: EditorStore) => {
  const app = shownApp(store.getState());
  return app ? (currentFrame(app)?.container ?? "") : null;
};

describe("画面ビューの中央: 動かす・選ぶ", () => {
  it("「動かす」で、開いている画面から、表示するデータで始める。「選ぶ」に戻しても続きのまま", () => {
    const store = inScreenView();
    open(store, "deviceDetail");
    store.getState().setSample("deviceDetail", "dev-003");
    expect(at(store)).toBeNull();
    store.getState().setRunning(true);
    expect(currentFrame(store.getState().runtime!)).toMatchObject({
      container: "deviceDetail",
      params: { deviceId: "dev-003" },
    });
    fire(store, "back");
    store.getState().setRunning(false);
    expect(at(store)).toBe("devices");
    // もう一度動かすと続きから。最初からは、開いた直後から
    store.getState().setRunning(true);
    expect(at(store)).toBe("devices");
    store.getState().restartCanvas();
    expect(at(store)).toBe("deviceDetail");
    expect(store.getState().runtime!.history).toHaveLength(1);
    // 「選ぶ」の間の「最初の状態に戻す」は、動かしたアプリを出すのをやめる
    store.getState().setRunning(false);
    store.getState().restartCanvas();
    expect(at(store)).toBeNull();
  });

  it("動かしている間は、一覧で別の画面を選んでもアプリはそのまま。「選ぶ」の間は、選んだ画面を出す", () => {
    const store = inScreenView();
    open(store, "devices");
    store.getState().setRunning(true);
    fire(store, "toDashboard");
    open(store, "deviceDetail");
    expect(at(store)).toBe("dashboard");
    store.getState().setRunning(false);
    // 通ってきた画面を選ぶと、そこまで戻した続き
    open(store, "devices");
    expect(at(store)).toBe("devices");
    expect(store.getState().runtime!.history.map((f) => f.container)).toEqual(["devices"]);
    // 持っていない画面を選ぶと、開いた直後（動かしたアプリは出さない）
    open(store, "deviceDetail");
    expect(at(store)).toBeNull();
  });

  it("「表示するデータ」を選び直すと、そのデータで開いた直後に戻る。ほかの画面の選択は残る", () => {
    const store = inScreenView();
    open(store, "deviceDetail");
    store.getState().setRunning(true);
    store.getState().setRunning(false);
    store.getState().setSample("deviceDetail", "dev-002");
    expect(at(store)).toBeNull();
    store.getState().setSample("deviceEdit", "dev-004");
    expect(store.getState().samples).toEqual({ deviceDetail: "dev-002", deviceEdit: "dev-004" });
  });

  it("まだ動かしていない画面で起きた操作は、開いた直後から始めて、その結果を入れる", () => {
    const store = inScreenView();
    open(store, "devices");
    const project = store.getState().project;
    store.getState().setRunning(true);
    const opened = store.getState().runtime!;
    store.getState().setRunning(false);
    store.getState().restartCanvas();
    const next = fireEvent(project, opened, {
      frameId: currentFrame(opened)!.id,
      node: "toDashboard",
      event: "click",
    });
    store.getState().operateCanvas(opened, next);
    expect(at(store)).toBe("dashboard");
    expect(store.getState().running).toBe(false);
  });

  it("ほかのビューの区画で動かしていたら、同じ画面を開いたときは続きを出す。何も操作していない・別の画面なら出さない", () => {
    const store = createEditorStore({ project: loadExample(), view: "flow" });
    store.getState().togglePreview(true);
    expect(at(store)).toBe("dashboard");
    store.getState().openInScreenView("dashboard");
    // 区画はまだ何も操作していない: 開いた直後と同じなので、「動かした状態」にはしない
    expect(at(store)).toBeNull();
    store.getState().setView("flow");
    const { project, runtime, setRuntime } = store.getState();
    const frameId = currentFrame(runtime!)!.id;
    setRuntime(fireEvent(project, runtime!, { frameId, node: "toDevices", event: "click" }));
    store.getState().openInScreenView("devices");
    expect(at(store)).toBe("devices");
    expect(store.getState().running).toBe(false);
    store.getState().setView("flow");
    store.getState().openInScreenView("deviceDetail");
    expect(at(store)).toBeNull();
    // 区画のアプリは、そのまま
    store.getState().setView("flow");
    expect(at(store)).toBe("devices");
  });

  it("動かしている画面が無くなったら（元に戻す・削除）、編集中の画面の表示に戻る。プロジェクトを入れ替えたら、全部はじめから", () => {
    const store = inScreenView();
    open(store, "devices");
    store.getState().setRunning(true);
    fire(store, "toDashboard");
    store.getState().edit("消す", (d) => {
      d.screens = d.screens.filter((s) => s.id !== "dashboard");
      d.entry = "devices";
    });
    expect(at(store)).toBeNull();
    expect(store.getState().running).toBe(false);
    store.getState().setRunning(true);
    store.getState().setSample("deviceDetail", "dev-002");
    store.getState().replaceProject(loadExample(), null);
    expect(store.getState()).toMatchObject({ running: false, canvasLive: false, samples: {} });
  });

  it("画面が 1 つも無ければ、「動かす」にしても何も始まらない", () => {
    const store = createEditorStore({
      project: { ...loadExample(), entry: undefined, screens: [], dialogs: [], layout: undefined },
      view: "screen",
    });
    store.getState().setRunning(true);
    expect(store.getState()).toMatchObject({ running: false, canvasLive: false, runtime: null });
  });
});
