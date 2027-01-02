import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  deleteEntity,
  renameContainerId,
  renameEntityId,
  renameField,
  setEntry,
} from "@ui-editor/poc-model";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext, type InitialState } from "../../state/store";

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
const body = () => screen.getByRole("tabpanel", { name: "使われている所" });
const rows = () => within(body()).queryAllByRole("button");
const rowTexts = () => rows().map((r) => r.textContent);
const click = (text: string) => fireEvent.click(rows().find((r) => r.textContent!.includes(text))!);

describe("使われている所", () => {
  it("まだ調べていない間は、調べ方を言う", () => {
    renderApp({ panelTab: "references" });
    expect(body().textContent).toContain("「使われている所」");
    expect(rows()).toEqual([]);
  });

  it("エンティティのパネルから: 画面・部品・式・アクション・データを並べ、行でその場所を開く", () => {
    const store = renderApp();
    act(() => store.getState().select({ kind: "entity", id: "Device" }));
    fireEvent.click(
      within(screen.getByRole("complementary", { name: "エンティティの編集" })).getByRole(
        "button",
        { name: "使われている所" },
      ),
    );
    expect(body().textContent).toMatch(/^エンティティ「機器」を使っている所: 13 件/);
    expect(rows()).toHaveLength(13);
    // 式は、id を変えても書き換わらないので、印を付ける
    expect(rowTexts()).toContain("画面「機器一覧」の部品 table: {{ data.Device }}（式）");
    click("「機器一覧」の表 table");
    expect(store.getState()).toMatchObject({
      view: "screen",
      selection: { kind: "node", container: "devices", node: "table" },
    });
    click("「機器の編集」のパラメータ deviceId");
    expect(store.getState()).toMatchObject({
      view: "screen",
      selection: { kind: "container", id: "deviceEdit" },
    });
    click("機器のデータ 5 件");
    expect(store.getState()).toMatchObject({
      view: "data",
      selection: { kind: "data", entity: "Device" },
    });
  });

  it("画面のパネルから: 来ている遷移と、最初の画面の指定。id を変えても付いていく", () => {
    const project = loadExample();
    setEntry(project, "devices");
    const store = renderApp({ project, view: "flow" });
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    fireEvent.click(screen.getByRole("button", { name: "使われている所" }));
    expect(rowTexts()).toEqual([
      "最初の画面",
      "画面「ダッシュボード」の部品 toDevices の click（画面遷移）",
      "画面「機器詳細」の部品 back の click（画面遷移）",
      "ダイアログ「削除の確認」の部品 ok の click（画面遷移）",
    ]);
    click("機器詳細");
    expect(store.getState().selection).toMatchObject({ kind: "transition" });
    click("最初の画面");
    expect(store.getState().selection).toEqual({ kind: "container", id: "devices" });
    act(() => void store.getState().edit("id", (d) => renameContainerId(d, "devices", "list")));
    expect(store.getState().references).toEqual({ container: "list" });
    expect(rows()).toHaveLength(4);
  });

  it("使われていなければ、そう言う。調べていたものが無くなったら、そう言う", () => {
    const store = renderApp();
    act(() => store.getState().showReferences({ container: "dashboard" }));
    expect(body().textContent).toContain("画面「ダッシュボード」を使っている所: 2 件最初の画面");
    act(() => store.getState().showReferences({ entity: "Device", field: "firmware" }));
    act(() => void store.getState().edit("消す", (d) => void (d.data = {})));
    expect(body().textContent).toBe("属性「機器 › ファームウェア」は、どこからも使われていません");
    act(() => store.getState().showReferences({ entity: "Alarm" }));
    act(() => void store.getState().edit("消す", (d) => deleteEntity(d, "Alarm")));
    expect(body().textContent).toContain("もうありません");
    act(() => store.getState().undo());
    expect(body().textContent).toContain("エンティティ「アラーム」を使っている所");
  });

  it("エンティティ・属性の id を変えても（元に戻しても）、調べていたものに付いていく", () => {
    const store = renderApp();
    const target = () => store.getState().references;
    act(() => store.getState().showReferences({ entity: "Alarm" }));
    act(() => void store.getState().edit("id", (d) => renameEntityId(d, "Alarm", "Alert")));
    expect(target()).toEqual({ entity: "Alert" });
    expect(body().textContent).toContain("エンティティ「アラーム」を使っている所");
    act(() => store.getState().showReferences({ entity: "Alert", field: "level" }));
    act(() => void store.getState().edit("id", (d) => renameField(d, "Alert", "level", "rank")));
    expect(target()).toEqual({ entity: "Alert", field: "rank" });
    act(() => store.getState().undo());
    act(() => store.getState().undo());
    expect(target()).toEqual({ entity: "Alarm", field: "level" });
    // 属性を足しただけでは、変えない
    const before = target();
    act(
      () =>
        void store.getState().edit("足す", (d) => {
          d.entities.find((e) => e.id === "Alarm")!.fields.push({ id: "note", type: "string" });
        }),
    );
    expect(target()).toBe(before);
  });
});
