import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createEmptyProject, extractTransitions } from "@ui-editor/poc-model";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { loadExample } from "../example";
import { createEditorStore, EditorContext } from "../state/store";

afterEach(cleanup);

function renderFlow(project = createEmptyProject()) {
  const store = createEditorStore({ project, view: "flow" });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  return store;
}

const list = () => screen.getByRole("navigation", { name: "画面とダイアログ" });
const commit = (label: string, value: string) => {
  const input = screen.getByLabelText(label) as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};

describe("フロービュー: 画面・ダイアログの一覧", () => {
  it("画面とダイアログを作り、名前と id を変える", () => {
    const store = renderFlow();
    fireEvent.click(screen.getByRole("button", { name: "＋ 画面" }));
    commit("画面の名前", "機器一覧");
    commit("画面の id", "devices");
    fireEvent.click(screen.getByRole("button", { name: "＋ ダイアログ" }));
    commit("ダイアログの名前", "削除の確認");
    expect(store.getState().project.screens).toEqual([{ id: "devices", name: "機器一覧" }]);
    expect(store.getState().project.dialogs).toEqual([{ id: "dialog1", name: "削除の確認" }]);
    expect(
      within(list())
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["▶機器一覧devices", "削除の確認dialog1"]);
  });

  it("id の誤りはその場で示す。最初の画面を変える", () => {
    const store = renderFlow(loadExample());
    fireEvent.click(within(list()).getByRole("button", { name: /機器一覧/ }));
    commit("画面の id", "deviceEdit");
    expect(screen.getByText('"deviceEdit" は既にあります')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "最初の画面にする" }));
    expect(store.getState().project.entry).toBe("devices");
    expect(screen.getByText("▶ 最初の画面")).toBeTruthy();
  });

  it("消すときは、一緒に消える遷移の数を示して確かめる", () => {
    const store = renderFlow(loadExample());
    act(() => store.getState().select({ kind: "container", id: "deviceDetail" }));
    fireEvent.click(screen.getByRole("button", { name: "画面を削除" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("ここへの遷移 1 本も消えます");
    fireEvent.click(within(dialog).getByRole("button", { name: "削除する" }));
    const p = store.getState().project;
    expect(p.screens.map((s) => s.id)).toEqual(["dashboard", "devices"]);
    expect(p.screens[1]!.root!.children![2]!.events).toBeUndefined();
    // 詳細から開いていた削除の確認は、どこからも呼ばれなくなる（警告）
    expect(store.getState().issues.map((i) => [i.severity, i.message])).toEqual([
      ["warning", "ダイアログ「削除の確認」はどこからも呼ばれていません"],
    ]);
  });
});

describe("フロービュー: 遷移", () => {
  it("遷移を選ぶとパネルに出し、消すと仮の部品も消える", () => {
    const store = renderFlow(loadExample());
    act(() =>
      store.getState().edit("準備", (d) => void d.screens.push({ id: "home", name: "ホーム" })),
    );
    act(() => {
      store.getState().edit("遷移を追加", (d) => {
        d.screens[3]!.root = {
          id: "page",
          type: "Box",
          placeholder: true,
          children: [
            {
              id: "btn1",
              type: "Button",
              placeholder: true,
              props: { label: "機器一覧へ" },
              events: { click: [{ type: "navigate", to: "devices" }] },
            },
          ],
        };
      });
      store.getState().select({ kind: "transition", key: "home:btn1:click:0" });
    });
    const panel = screen.getByRole("complementary", { name: "遷移の編集" });
    expect(panel.textContent).toContain("ホーム → 機器一覧");
    expect(panel.textContent).toContain("仮の部品");
    fireEvent.click(within(panel).getByRole("button", { name: "遷移を削除" }));
    expect(store.getState().project.screens[3]!.root).toBeUndefined();
    expect(store.getState().selection).toBeNull();
  });
});

describe("フロービュー: 何も選んでいないとき", () => {
  it("図の数・最初の画面・直すものを出す", () => {
    const store = renderFlow(loadExample());
    const overview = () => screen.getByRole("complementary", { name: "フロー図の要約" });
    expect(overview().textContent).toContain("画面3");
    expect(overview().textContent).toContain("ダイアログ2");
    expect(overview().textContent).toContain("遷移7");
    expect(overview().textContent).toContain("最初の画面ダッシュボード");
    expect(overview().textContent).toContain("直すものありません");
    // どこからも呼ばれないダイアログ = 警告 1 件
    act(() =>
      store.getState().edit("準備", (d) => void d.dialogs.push({ id: "extra", name: "予備" })),
    );
    fireEvent.click(within(overview()).getByRole("button", { name: "エラー 0・警告 1" }));
    expect(store.getState().panelTab).toBe("issues");
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    expect(screen.queryByRole("complementary", { name: "フロー図の要約" })).toBeNull();
  });
});

describe("フロービュー: 遷移から、きっかけの部品へ", () => {
  const open = () =>
    fireEvent.click(
      within(screen.getByRole("complementary", { name: "遷移の編集" })).getByRole("button", {
        name: "画面ビューで開く",
      }),
    );

  it("「画面ビューで開く」で、その部品を選んで画面ビューへ移る", () => {
    const store = renderFlow(loadExample());
    const key = extractTransitions(store.getState().project).find(
      (t) => t.from === "devices" && t.to === "deviceDetail",
    )!.key;
    act(() => store.getState().select({ kind: "transition", key }));
    open();
    expect(store.getState()).toMatchObject({
      view: "screen",
      selection: { kind: "node", container: "devices", node: "table" },
    });
  });

  it("画面を開いたときの遷移なら、画面の設定を開く", () => {
    const store = renderFlow(loadExample());
    act(() =>
      store.getState().edit("準備", (d) => {
        d.screens[1]!.events = { mount: [{ type: "navigate", to: "dashboard" }] };
      }),
    );
    const key = extractTransitions(store.getState().project).find((t) => t.event === "mount")!.key;
    act(() => store.getState().select({ kind: "transition", key }));
    open();
    expect(store.getState()).toMatchObject({
      view: "screen",
      selection: { kind: "container", id: "devices" },
    });
  });
});
