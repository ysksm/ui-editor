import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createEmptyProject, updateNode } from "@ui-editor/poc-model";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { loadExample } from "../example";
import { createEditorStore, EditorContext, type InitialState } from "../state/store";

afterEach(cleanup);

function renderApp(initial: Partial<InitialState> = {}) {
  const store = createEditorStore({ project: loadExample(), view: "er", ...initial });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  return store;
}
const bar = () => screen.getByRole("contentinfo", { name: "ステータスバー" });
const text = (cls: string) => bar().querySelector(`.${cls}`)?.textContent ?? "";
const editText = (store: ReturnType<typeof renderApp>, value: string) =>
  act(
    () =>
      void store
        .getState()
        .edit("文言を変更", (d) =>
          updateNode(d, "deviceDetail", "model", { props: { text: value } }),
        ),
  );

describe("ステータスバー", () => {
  it("ファイル名と、保存していない変更があるか（自動保存の時刻も）", () => {
    const store = renderApp({ file: { name: "a.poc.json" } });
    expect(text("file-name")).toBe("a.poc.json");
    expect(text("save-state")).toBe("変更なし");
    editText(store, "x");
    expect(text("save-state")).toBe("● 未保存の変更あり");
    act(() =>
      store.getState().setAutosave({ ok: true, at: new Date(2026, 9, 23, 9, 5).getTime() }),
    );
    expect(text("save-state")).toBe("● 未保存の変更あり自動保存 09:05");
    expect(bar().querySelector<HTMLElement>(".save-state")!.title).toContain("続きから");
    act(() => store.getState().setAutosave({ ok: false, at: 0 }));
    expect(text("save-state")).toContain("自動保存できません");
    expect(bar().querySelector<HTMLElement>(".save-state")!.title).toContain("閉じると消えます");
    act(() => store.getState().markSaved({ name: "b.poc.json" }));
    expect(text("file-name")).toBe("b.poc.json");
    expect(text("save-state")).toBe("変更なし");
  });

  it("まだファイルに保存していないプロジェクト", () => {
    renderApp({ project: createEmptyProject() });
    expect(text("file-name")).toBe("（ファイルなし）");
  });

  it("直前に元に戻した・やり直したものを、次に編集するまで出す", () => {
    const store = renderApp();
    expect(text("last-step")).toBe("");
    editText(store, "x");
    editText(store, "y");
    fireEvent.click(screen.getByRole("button", { name: "↶ 元に戻す" }));
    expect(text("last-step")).toBe("元に戻しました: 文言を変更（機器詳細 › model）");
    fireEvent.click(screen.getByRole("button", { name: "↷ やり直す" }));
    expect(text("last-step")).toBe("やり直しました: 文言を変更（機器詳細 › model）");
    act(() => store.getState().stepHistory(-2));
    expect(text("last-step")).toBe("2 手前の時点に戻しました");
    act(() => store.getState().stepHistory(2));
    expect(text("last-step")).toBe("2 手先までやり直しました");
    editText(store, "z");
    expect(text("last-step")).toBe("");
  });

  it("選んでいるもの: ビューごとに名前で出す", () => {
    const store = renderApp();
    const select = (...args: Parameters<ReturnType<typeof store.getState>["select"]>) =>
      act(() => store.getState().select(...args));
    const go = (name: string) =>
      fireEvent.click(
        within(screen.getByRole("navigation", { name: "ビュー" })).getByRole("button", { name }),
      );
    expect(text("status-selection")).toBe("");
    select({ kind: "entity", id: "Device" });
    expect(text("status-selection")).toBe("選択 機器");
    select({ kind: "entity", id: "Device", field: "model" });
    expect(text("status-selection")).toBe("選択 機器 › 型番");
    go("データ");
    select({ kind: "data", entity: "Device", id: "dev-001" });
    expect(text("status-selection")).toBe("選択 機器 › dev-001");
    go("フロー");
    select({ kind: "container", id: "deviceEdit" });
    expect(text("status-selection")).toBe("選択 機器の編集");
    select({ kind: "transition", key: "deviceDetail:back:click:0" });
    expect(text("status-selection")).toBe("選択 機器詳細 → 機器一覧");
    select({ kind: "node", container: "deviceDetail", node: "model" });
    go("画面");
    expect(text("status-selection")).toBe("選択 機器詳細 › model");
  });

  it("プレビューで動いている画面・ダイアログと、プレビューのモードの知らせ（区画の「部品を選ぶ」・画面ビューの「動かす」）", () => {
    const store = renderApp();
    expect(bar().querySelector(".status-preview")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "▶ プレビュー" }));
    expect(text("status-preview")).toBe("▶ ダッシュボード");
    act(() => store.getState().startPreviewAt("deviceEdit", { deviceId: "dev-001" }));
    expect(text("status-preview")).toBe("▶ 機器の編集");
    expect(bar().className).toBe("status-bar");
    fireEvent.click(screen.getByRole("button", { name: "部品を選ぶ" }));
    expect(bar().className).toBe("status-bar picking");
    expect(text("status-mode")).toContain("部品を選ぶ: 入");
    // 区画が見えていない間は、知らせない（画面ビューでは区画を出さない。「選ぶ」がふだんの状態）
    act(() => store.getState().setView("screen"));
    expect(bar().className).toBe("status-bar");
    act(() => store.getState().setView("flow"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(bar().className).toBe("status-bar");
    fireEvent.click(screen.getByRole("button", { name: "プレビューを閉じる" }));
    expect(bar().querySelector(".status-preview")).toBeNull();
    // 画面ビュー: 「動かす」の間だけ知らせる
    act(() => {
      store.getState().setView("screen");
      store.getState().select({ kind: "container", id: "devices" });
    });
    expect(bar().querySelector(".status-preview")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "動かす" }));
    expect(bar().className).toBe("status-bar running");
    expect(text("status-mode")).toBe("動かしています（Esc で「選ぶ」に戻る）");
    expect(text("status-preview")).toBe("▶ 機器一覧");
    act(() => store.getState().setView("flow"));
    expect(bar().className).toBe("status-bar");
    act(() => store.getState().setView("screen"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(bar().className).toBe("status-bar");
  });
});

describe("ビュー切替の件数", () => {
  it("そのビューで直すエラーの件数を出す（ボタンの名前は変えない。警告は数えない）", () => {
    const store = renderApp();
    const nav = screen.getByRole("navigation", { name: "ビュー" });
    const counts = () =>
      ["ER", "データ", "フロー", "画面"].map(
        (name) =>
          within(nav).getByRole("button", { name }).querySelector(".nav-count")?.textContent ?? "",
      );
    expect(counts()).toEqual(["", "", "", ""]);
    act(
      () =>
        void store.getState().edit("壊す", (d) => {
          d.entities[0]!.displayField = "nope";
          d.screens[2]!.root!.children![1]!.props!.text = "{{ recrd }}";
          d.screens[2]!.root!.children![2]!.props!.text = "{{ recrd }}";
          d.dialogs[0]!.entity = "Gadget";
        }),
    );
    expect(counts()).toEqual(["1", "", "1", "2"]);
    expect(within(nav).getByRole("button", { name: "画面" }).title).toBe(
      "直すエラーが 2 件あります",
    );
  });
});
