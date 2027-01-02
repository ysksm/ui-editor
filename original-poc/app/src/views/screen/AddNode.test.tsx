import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { findContainer, findNode, removeNode, type Project } from "@ui-editor/poc-model";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext } from "../../state/store";

afterEach(cleanup);

/** 画面ビューで、その画面・ダイアログを開く。`prepare` で題材を先に書き換えられる。 */
function renderAt(container: string, prepare?: (project: Project) => void) {
  const project = loadExample();
  prepare?.(project);
  const store = createEditorStore({ project, view: "screen" });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  act(() => store.getState().select({ kind: "container", id: container }));
  return store;
}
type Store = ReturnType<typeof renderAt>;

const outline = () => screen.getByRole("region", { name: "中身" });
const row = (id: string) =>
  within(outline()).getByText(id, { exact: true }).closest<HTMLElement>(".outline-row")!;
const button = () => within(outline()).getByRole("button", { name: "部品を追加" });
const popup = () => screen.queryByRole("dialog", { name: "部品を追加" });
/** 一覧を開いて、打つ欄を返す。 */
const open = () => {
  fireEvent.click(button());
  return within(popup()!).getByRole("combobox", { name: "足す部品" });
};
const options = () => within(popup()!).queryAllByRole("option");
/** 組の見出しと、その中の部品の文。 */
const groups = () =>
  within(popup()!)
    .getAllByRole("group")
    .map((g) => [
      document.getElementById(g.getAttribute("aria-labelledby")!)!.textContent,
      within(g)
        .getAllByRole("option")
        .map((o) => o.querySelector(".add-node-type")!.textContent),
    ]);
const active = () => options().findIndex((o) => o.getAttribute("aria-selected") === "true");
const childIds = (store: Store, container: string, node: string) =>
  findNode(findContainer(store.getState().project, container)!.container.root, node)!.children!.map(
    (n) => n.id,
  );
const focusedRow = () =>
  document.activeElement?.matches(".outline-row")
    ? document.activeElement.querySelector(".outline-id")!.textContent
    : null;
const past = (store: Store) => store.getState().history.past.length;
const TYPES = [
  "Box（入れ物）",
  "Text（文字）",
  "Button（ボタン）",
  "TextInput（文字の入力）",
  "NumberInput（数値の入力）",
  "Checkbox（チェック）",
  "Select（選択）",
  "Table（表）",
];

describe("「＋ 部品を追加…」: 一覧", () => {
  it("押すと、打つ欄にフォーカスがある一覧が出る。組の見出しと、ボタンの title に、入る場所を出す", () => {
    renderAt("deviceDetail");
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect(button().title).toBe("いちばん上（page）の末尾に入れる");
    const input = open();
    expect(document.activeElement).toBe(input);
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(groups()).toEqual([["いちばん上（page）の末尾に入れる", TYPES]]);
    expect(options()[2]!.textContent).toBe("Button（ボタン）押すと、移動や保存をする");

    // もう一度押すと閉じる
    fireEvent.click(button());
    expect(popup()).toBeNull();
    fireEvent.click(row("model"));
    open();
    expect(groups()).toEqual([["model の後ろに置く", TYPES]]);
  });

  it("いちばん上でない Box を選んでいるときだけ、場所は 2 つ", () => {
    renderAt("deviceDetail");
    fireEvent.click(row("page"));
    open();
    expect(groups()).toEqual([["page の中の末尾に入れる", TYPES]]);
    fireEvent.click(button());
    fireEvent.click(row("toolbar"));
    expect(button().title).toBe("toolbar の中の末尾に入れる／toolbar の後ろに置く");
    open();
    expect(groups()).toEqual([
      ["toolbar の中の末尾に入れる", TYPES],
      ["toolbar の後ろに置く", TYPES],
    ]);
  });

  it("押した行の部品を、その組の場所に足す。足した部品を選び、その行へフォーカスを移す", () => {
    const store = renderAt("devices");
    fireEvent.click(row("toolbar"));
    open();
    fireEvent.click(options()[TYPES.length + 1]!);
    expect(childIds(store, "devices", "page")).toEqual(["title", "toolbar", "text1", "table"]);
    expect(store.getState().selection).toMatchObject({ kind: "node", node: "text1" });
    expect(focusedRow()).toBe("text1");
    expect(popup()).toBeNull();
    expect(past(store)).toBe(1);

    fireEvent.click(row("toolbar"));
    open();
    fireEvent.click(options()[2]!);
    expect(childIds(store, "devices", "toolbar")).toEqual(["edit", "toDashboard", "button1"]);
    expect(focusedRow()).toBe("button1");
  });

  it("中身の無い画面では、Box（page）から作ることを言う", () => {
    const store = renderAt("deviceDetail", (p) => removeNode(p, "deviceDetail", "page"));
    open();
    expect(groups()).toEqual([["Box（page）を作って、その中に入れる", TYPES]]);
    fireEvent.click(options()[1]!);
    expect(childIds(store, "deviceDetail", "page")).toEqual(["text1"]);
    expect(focusedRow()).toBe("text1");
  });

  it("弾かれた打ちかけを持ったまま足すと、お知らせに理由が出る（黙って捨てない）", () => {
    const store = renderAt("devices");
    fireEvent.click(row("toDashboard"));
    const id = within(screen.getByRole("region", { name: "部品の編集" })).getByLabelText(
      "部品の id",
    );
    id.focus();
    fireEvent.change(id, { target: { value: "edit" } });
    fireEvent.blur(id);
    open();
    fireEvent.click(options()[1]!);
    expect(store.getState().selection).toMatchObject({ kind: "node", node: "text1" });
    expect(document.querySelector(".notice-text")?.textContent).toBe(
      '部品の id: "edit" は既にあります（変更していません）',
    );
    expect(childIds(store, "devices", "toolbar")).toEqual(["edit", "toDashboard", "text1"]);
  });
});

describe("「＋ 部品を追加…」: キーボードで使う", () => {
  it("打つと絞れて、Enter で足す。↑ ↓ は、2 つ目の場所まで続いている", () => {
    const store = renderAt("devices");
    fireEvent.click(row("toolbar"));
    const input = open();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(active()).toBe(1);
    // 打つと、先頭の候補に戻る
    fireEvent.change(input, { target: { value: "ボタン" } });
    expect(options().map((o) => o.querySelector(".add-node-type")!.textContent)).toEqual([
      "Button（ボタン）",
      "Button（ボタン）",
    ]);
    expect(active()).toBe(0);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(active()).toBe(1);
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[1]!.id);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(childIds(store, "devices", "page")).toEqual(["title", "toolbar", "button1", "table"]);
    expect(focusedRow()).toBe("button1");
  });

  it("合う部品が無ければ、そう言う。Enter を押しても、何も足さない", () => {
    const store = renderAt("devices");
    const input = open();
    fireEvent.change(input, { target: { value: "スライダー" } });
    expect(within(popup()!).getByRole("status").textContent).toBe("見つかりません");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(popup()).not.toBeNull();
    expect(past(store)).toBe(0);
  });

  it("Esc・Tab で閉じて、ボタンへ戻る。変換中の Esc では閉じない", () => {
    renderAt("devices");
    fireEvent.keyDown(open(), { key: "Escape", isComposing: true });
    expect(popup()).not.toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(button());

    fireEvent.keyDown(open(), { key: "Tab" });
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("外を押すと閉じる（ボタンを押したときは、ボタンが閉じる）", () => {
    renderAt("devices");
    open();
    fireEvent.pointerDown(options()[0]!);
    fireEvent.pointerDown(button());
    expect(popup()).not.toBeNull();
    fireEvent.pointerDown(row("title"));
    expect(popup()).toBeNull();
  });
});
