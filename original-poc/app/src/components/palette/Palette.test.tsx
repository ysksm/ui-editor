import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext, type InitialState } from "../../state/store";

const platform = (value: string) => vi.spyOn(navigator, "platform", "get").mockReturnValue(value);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderApp(initial: Partial<InitialState> = {}) {
  const store = createEditorStore({ project: loadExample(), view: "er", ...initial });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  return store;
}
const key = (init: KeyboardEventInit, target: Element = document.activeElement ?? document.body) =>
  fireEvent.keyDown(target, init);
const palette = () => screen.queryByRole("dialog", { name: "探して開く" });
const box = () => screen.getByRole("combobox", { name: "探すもの" }) as HTMLInputElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const open = (text = "") => {
  key({ key: "k", ctrlKey: true });
  if (text) type(text);
};
// 後ろの選ぶ欄の option・group は、ブラウザでは押せない（読まれない）が、jsdom では引けてしまうので、中だけを見る
const inside = () => within(palette()!);
const texts = () =>
  inside()
    .queryAllByRole("option")
    .map((o) => o.textContent);
const chosen = () => inside().getByRole("option", { selected: true }).textContent;
const pick = (text: string) => {
  open(text);
  key({ key: "Enter" });
};

describe("探して開く", () => {
  it("Ctrl+K（Mac は ⌘K だけ）とヘッダーの「探す」で開き、もう一度押す・Esc・背景で閉じる", () => {
    renderApp();
    platform("Win32");
    expect(key({ key: "k", ctrlKey: true }, document.body)).toBe(false);
    expect(document.activeElement).toBe(box());
    key({ key: "K", ctrlKey: true });
    expect(palette()).toBeNull();
    // Mac の Ctrl+K は、文字の欄の「行末まで消す」。⌘ を見る
    platform("MacIntel");
    expect(key({ key: "k", ctrlKey: true }, document.body)).toBe(true);
    expect(palette()).toBeNull();
    key({ key: "k", metaKey: true }, document.body);
    fireEvent(palette()!, new Event("cancel", { cancelable: true }));
    expect(palette()).toBeNull();
    const button = screen.getByRole("button", { name: /^探す/ });
    button.focus();
    fireEvent.click(button);
    fireEvent.pointerDown(palette()!);
    expect(palette()).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("何も打っていない間は、画面・エンティティ・操作・今の画面の部品を組にして出す", () => {
    renderApp();
    open();
    const groups = inside().getAllByRole("group");
    const label = (g: Element) => document.getElementById(g.getAttribute("aria-labelledby")!);
    expect(groups.map((g) => label(g)?.textContent)).toEqual([
      "画面とダイアログ",
      "エンティティ",
      "操作",
      "「ダッシュボード」の部品",
    ]);
    expect(chosen()).toBe("画面ダッシュボードdashboard");
    // 属性・ほかの画面の部品・使われている所は、打つと出る
    expect(texts().some((t) => t!.startsWith("属性") || t!.startsWith("参照"))).toBe(false);
  });

  it("名前・id・部品の文言で引ける。空白で区切った語は、全部を含むものだけ。良く合うものが上", () => {
    renderApp();
    open("機器");
    expect(texts().slice(0, 4)).toEqual([
      "ER機器DeviceER 図",
      "データ機器Deviceデータ 5 件",
      "画面機器一覧devices",
      "画面機器詳細deviceDetail",
    ]);
    type("一覧へ戻る");
    expect(texts()).toEqual(["部品backButton 一覧へ戻る機器詳細"]);
    type("機器詳細 ip");
    expect(texts()).toEqual(["部品ipAddressText IP アドレス: {{ record?.ipAddress }}機器詳細"]);
    type("型番");
    expect(texts()[0]).toBe("属性型番model機器 の属性");
    type("機器 使われ");
    expect(texts()[0]).toBe("参照機器の使われている所下のパネル");
    type("無いもの");
    expect(texts()).toEqual([]);
    expect(inside().getByRole("status").textContent).toBe("見つかりません");
    // 候補が無ければ、Enter は何もしない
    key({ key: "Enter" });
    expect(palette()).not.toBeNull();
  });

  it("↑ ↓ で選び（端でつながる）、Enter で開く。打つ欄からフォーカスは動かない。変換中のキーでは動かない", () => {
    const store = renderApp();
    open("機器");
    key({ key: "ArrowUp" });
    const last = texts().at(-1);
    expect(chosen()).toBe(last);
    key({ key: "ArrowDown" });
    key({ key: "ArrowDown" });
    key({ key: "ArrowDown" });
    expect(chosen()).toBe("画面機器一覧devices");
    expect(box().getAttribute("aria-activedescendant")).toBe(
      inside().getByRole("option", { selected: true }).id,
    );
    expect(document.activeElement).toBe(box());
    key({ key: "Enter", isComposing: true });
    expect(palette()).not.toBeNull();
    key({ key: "Enter" });
    expect(palette()).toBeNull();
    expect(store.getState()).toMatchObject({
      view: "screen",
      selection: { kind: "container", id: "devices" },
    });
  });

  it("開いた場所へフォーカスが移る: 画面は木・部品はその行・エンティティとデータは見出し・属性はその欄", () => {
    renderApp();
    const at = () => document.activeElement!;
    pick("機器一覧");
    expect(at().className).toContain("outline-row");
    expect(at().textContent).toContain("page");
    pick("一覧へ戻る");
    expect(at().getAttribute("aria-selected")).toBe("true");
    expect(at().textContent).toContain("back");
    pick("アラーム ER 図");
    expect(at().tagName).toBe("H3");
    expect(at().textContent).toBe("アラーム");
    pick("アラーム データ");
    expect(at().textContent).toBe("アラームAlarm");
    pick("機器 型番");
    expect(at().getAttribute("aria-label")).toBe("属性 model の id");
  });

  it("操作も引ける。ビューの切り替え・追加・生成・元に戻す。できない操作は出さない", () => {
    const store = renderApp();
    open("元に戻す");
    expect(texts()).toEqual([]);
    key({ key: "k", ctrlKey: true });
    pick("フロー");
    expect(store.getState().view).toBe("flow");
    pick("エンティティを追加");
    expect(store.getState().view).toBe("er");
    expect(screen.getByRole("complementary", { name: "エンティティの編集" })).toBeTruthy();
    open("元に戻す");
    expect(texts()[0]).toMatch(/^操作元に戻すエンティティを追加.*Ctrl\+Z$/);
    key({ key: "Enter" });
    expect(store.getState().project.entities).toHaveLength(4);
    // 図のほかのビューから足した画面は、画面ビューで開く
    pick("画面を追加");
    expect(store.getState()).toMatchObject({ view: "screen", selection: { kind: "container" } });
    pick("ER から画面を生成");
    expect(screen.getByRole("dialog", { name: "ER から画面を生成" })).toBeTruthy();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    pick("サンプルデータを生成");
    expect(screen.getByRole("dialog", { name: "サンプルデータの生成" })).toBeTruthy();
  });

  it("選んだものは、次に開いたときの先頭に新しい順で出る（5 つまで）", () => {
    const store = renderApp();
    for (const text of ["機器一覧", "アラーム ER 図", "型番", "機器一覧"]) pick(text);
    expect(store.getState().recentItems).toEqual([
      "container:devices",
      "field:Device.model",
      "entity:Alarm",
    ]);
    open();
    const first = inside().getAllByRole("group")[0]!;
    expect(first.textContent).toMatch(/^最近使ったもの/);
    expect(within(first).getAllByRole("option")).toHaveLength(3);
    // もう無いものは出さない
    key({ key: "k", ctrlKey: true });
    act(() => store.getState().edit("消す", (d) => void (d.entities.pop(), d.entities.pop())));
    open();
    expect(within(inside().getAllByRole("group")[0]!).getAllByRole("option")).toHaveLength(2);
  });

  it("押して選べる。押しても、打つ欄からフォーカスを外さない", () => {
    const store = renderApp();
    open("削除の確認");
    const option = inside().getAllByRole("option")[0]!;
    expect(fireEvent.mouseDown(option)).toBe(false);
    fireEvent.click(option);
    expect(store.getState().selection).toEqual({ kind: "container", id: "deviceDelete" });
  });

  it("打ちかけの欄は、開く前に確定する。確定が確認を開いたら、そちらに答えてもらう", () => {
    const store = renderApp();
    const name = screen.getByLabelText("プロジェクト名");
    name.focus();
    fireEvent.change(name, { target: { value: "変えた名前" } });
    open();
    expect(store.getState().project.name).toBe("変えた名前");
    key({ key: "k", ctrlKey: true });
    act(() => store.getState().select({ kind: "entity", id: "Device" }));
    const id = screen.getByLabelText("エンティティの id");
    id.focus();
    fireEvent.change(id, { target: { value: "Machine" } });
    open();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(palette()).toBeNull();
    // 確認が出ている間は、開かない
    key({ key: "k", ctrlKey: true });
    expect(palette()).toBeNull();
  });
});

describe("ショートカットの一覧と、キーの表示", () => {
  const list = () => screen.queryByRole("dialog", { name: "ショートカットの一覧" });

  it("「?」で開く。文字を打つ欄・プレビューの中・モーダルの中では、ただの文字", () => {
    renderApp({ view: "screen" });
    key({ key: "?" }, screen.getByLabelText("プロジェクト名"));
    key({ key: "?" }, screen.getByLabelText("役割"));
    key({ key: "?" }, document.querySelector(".pv-frame button")!);
    expect(list()).toBeNull();
    key({ key: "?" }, document.body);
    expect(list()!.textContent).toContain("Ctrl+K");
    fireEvent.click(within(list()!).getByRole("button", { name: "閉じる" }));
    expect(list()).toBeNull();
    open();
    key({ key: "?" });
    expect(list()).toBeNull();
  });

  it("ボタンの説明の 2 行目にキーを出し、aria-keyshortcuts も付ける。書き方は Mac とほかで変える", () => {
    platform("MacIntel");
    renderApp();
    const button = (name: string | RegExp) => screen.getByRole("button", { name });
    expect(button("保存").title).toMatch(/\n⌘S$/);
    expect(button("保存").getAttribute("aria-keyshortcuts")).toBe("Meta+S");
    expect(button("↶ 元に戻す").title).toBe("元に戻す\n⌘Z");
    expect(button("↷ やり直す").title).toBe("やり直す\n⇧⌘Z");
    expect(button(/^探す/).textContent).toBe("探す ⌘K");
    cleanup();
    platform("Linux x86_64");
    renderApp();
    expect(button("↷ やり直す").title).toBe("やり直す\nCtrl+Y");
    expect(button(/^探す/).getAttribute("aria-keyshortcuts")).toBe("Control+K");
  });
});
