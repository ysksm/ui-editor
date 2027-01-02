import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { updateNode } from "@ui-editor/poc-model";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { restrictExample } from "../../preview/restrict-example.test-util";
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
const panel = () => screen.queryByRole("region", { name: "下のパネル" });
const tab = (name: string) =>
  screen.getByRole("tab", { name: (n) => n.replace(/ \d+$/, "") === name });
const opened = () => screen.getByRole("tab", { selected: true }).textContent!.trim();
const counter = () => screen.getByRole("button", { name: /^検証:/ });
/** キーボードで押した click は、detail が 0。マウスは 1。 */
const mouse = (e: Element) => fireEvent.click(e, { detail: 1 });
const keyboard = (e: HTMLElement) => {
  e.focus();
  fireEvent.click(e, { detail: 0 });
};
const setText = (store: ReturnType<typeof renderApp>, text: string) =>
  act(
    () =>
      void store
        .getState()
        .edit("文言を変更", (d) => updateNode(d, "deviceDetail", "model", { props: { text } })),
  );
const textOf = (store: ReturnType<typeof renderApp>) =>
  store.getState().project.screens[2]!.root!.children![1]!.props!.text;

describe("下のパネル", () => {
  it("検証の件数・「履歴」・プレビューの「ログ」で、そのタブを開く・閉じる", () => {
    renderApp();
    expect(panel()).toBeNull();
    mouse(counter());
    expect(opened()).toBe("問題");
    expect(screen.getByRole("region", { name: "検証の結果" }).textContent).toBe("問題はありません");
    // ほかのタブの入り口を押すと、そのタブに替わる（閉じない）
    const history = screen.getByRole("button", { name: "履歴" });
    mouse(history);
    expect(opened()).toBe("履歴");
    expect(history.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "▶ プレビュー" }));
    const log = screen.getByRole("button", { name: /^ログ（/ });
    mouse(log);
    expect(opened()).toBe("ログ 1");
    expect(screen.getByRole("list", { name: "ログ" }).textContent).toContain(
      "ダッシュボードを開いた",
    );
    // 区画を閉じても、ログは残る
    fireEvent.click(screen.getByRole("button", { name: "プレビューを閉じる" }));
    expect(opened()).toBe("ログ 1");
    mouse(history);
    mouse(history);
    expect(panel()).toBeNull();
  });

  it("タブは ← → ・Home・End で動き、× で閉じる", () => {
    renderApp({ panelTab: "issues" });
    tab("問題").focus();
    for (const [key, name] of [
      ["ArrowRight", "ログ"],
      ["ArrowRight", "履歴"],
      ["ArrowRight", "使われている所"],
      ["ArrowRight", "問題"],
      ["ArrowLeft", "使われている所"],
      ["Home", "問題"],
      ["End", "使われている所"],
    ] as const) {
      fireEvent.keyDown(document.activeElement!, { key });
      expect(opened()).toBe(name);
      expect(document.activeElement).toBe(tab(name));
    }
    // Tab で届くのは、開いているタブだけ
    expect(screen.getAllByRole("tab").map((t) => t.tabIndex)).toEqual([-1, -1, -1, 0]);
    expect(screen.getByRole("tabpanel", { name: "使われている所" })).toBeTruthy();
    mouse(screen.getByRole("button", { name: "下のパネルを閉じる" }));
    expect(panel()).toBeNull();
  });

  it("キーボードで開くとタブへフォーカスが移り、キーボードで閉じると開いたボタンへ戻る。マウスでは動かさない", () => {
    renderApp();
    const history = screen.getByRole("button", { name: "履歴" });
    for (const from of [counter(), history]) {
      keyboard(from);
      expect(document.activeElement).toBe(screen.getByRole("tab", { selected: true }));
      keyboard(screen.getByRole("button", { name: "下のパネルを閉じる" }));
      expect(document.activeElement).toBe(from);
      // 同じボタンで閉じたときは、そのボタンに残る
      keyboard(from);
      keyboard(from);
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(from);
    }
    history.focus();
    mouse(counter());
    expect(document.activeElement).toBe(history);
  });

  it("「問題」の絞り込み。絞り込んだ結果が無ければ、ほかに残っている件数を言う", () => {
    const store = renderApp({ panelTab: "issues" });
    setText(store, "{{ recrd }}");
    const issues = () => screen.getByRole("region", { name: "検証の結果" });
    const filter = (name: string) =>
      fireEvent.click(
        within(screen.getByRole("group", { name: "問題の絞り込み" })).getByRole("button", { name }),
      );
    expect(opened()).toBe("問題 1");
    expect(within(issues()).getAllByRole("listitem")).toHaveLength(1);
    filter("警告");
    expect(issues().textContent).toBe("警告はありません（エラーが 1 件あります）");
    filter("エラー");
    expect(within(issues()).getAllByRole("listitem")).toHaveLength(1);
    setText(store, "直した");
    expect(issues().textContent).toBe("問題はありません");
  });

  it("高さの仕切り: ↑ ↓ で 16px ずつ変え、決めた高さを覚える。ダブルクリックで既定の高さへ", () => {
    const store = renderApp({ panelTab: "issues" });
    const sep = screen.getByRole("separator", { name: "下のパネルの高さ" });
    expect(sep.getAttribute("aria-orientation")).toBe("horizontal");
    expect(sep.getAttribute("aria-controls")).toBe(panel()!.id);
    expect(panel()!.style.height).toBe("200px");
    fireEvent.keyDown(sep, { key: "ArrowUp" });
    expect(store.getState().panelHeight).toBe(216);
    expect(panel()!.style.height).toBe("216px");
    fireEvent.keyDown(sep, { key: "ArrowDown" });
    fireEvent.keyDown(sep, { key: "ArrowDown" });
    expect(panel()!.style.height).toBe("184px");
    // 左右のキーでは動かない
    expect(fireEvent.keyDown(sep, { key: "ArrowLeft" })).toBe(true);
    fireEvent.keyDown(sep, { key: "Home" });
    expect(panel()!.style.height).toBe("96px");
    fireEvent.doubleClick(sep);
    expect(store.getState().panelHeight).toBeNull();
    expect(panel()!.style.height).toBe("200px");
  });

  it("ログ: 動かしていない間は案内を出す。見ていない間の失敗は、タブにも印を付ける", () => {
    const store = renderApp({ panelTab: "log", project: restrictExample() });
    expect(screen.getByRole("tabpanel").textContent).toContain("プレビューはまだ動いていません");
    act(() => {
      store.getState().openPanel("issues");
      store.getState().startPreviewAt("deviceDelete", { deviceId: "dev-002" });
    });
    const mark = () => tab("ログ").querySelector(".tab-count")!.className;
    expect(mark()).not.toContain("unread");
    fireEvent.click(screen.getByRole("button", { name: "削除する" }));
    expect(mark()).toContain("unread");
    mouse(tab("ログ"));
    expect(mark()).not.toContain("unread");
    expect(screen.getByRole("list", { name: "ログ" }).textContent).toContain("削除できません");
  });
});

describe("編集の履歴", () => {
  const rows = () =>
    within(screen.getByRole("list", { name: "履歴" }))
      .getAllByRole("button")
      .map((b) => [
        b.querySelector(".history-label")!.textContent,
        b.querySelector(".history-place")?.textContent,
        b.className.includes("undone") ? "後" : b.getAttribute("aria-current") ? "今" : "前",
      ]);
  const row = (name: RegExp) =>
    within(screen.getByRole("list", { name: "履歴" })).getByRole("button", { name });

  it("新しいものから並び、行を押すとその時点へ移る。今より後は薄く残り、次に編集すると消える", () => {
    const store = renderApp({ panelTab: "history" });
    expect(screen.getByRole("tabpanel").textContent).toContain("まだ編集していません");
    const original = textOf(store);
    setText(store, "1 回目");
    setText(store, "2 回目");
    act(() => void store.getState().edit("プロジェクト名を変更", (d) => void (d.name = "x")));
    const at = "機器詳細 › model";
    // 同じ説明が並んでも、変えた後の値で見分けられる
    expect(row(/→ 1 回目/).textContent).toContain("文言を変更");
    expect(rows()).toEqual([
      ["プロジェクト名を変更", undefined, "今"],
      ["文言を変更", at, "前"],
      ["文言を変更", at, "前"],
      ["開いたとき", undefined, "前"],
    ]);
    fireEvent.click(row(/開いたとき/));
    expect(textOf(store)).toBe(original);
    expect(store.getState().project.name).toBe("機器の設定＆モニタリング");
    expect(rows().map((r) => r[2])).toEqual(["後", "後", "後", "今"]);
    // 今より後の行を押すと、そこまでやり直す
    fireEvent.click(row(/プロジェクト名/));
    expect(textOf(store)).toBe("2 回目");
    fireEvent.click(screen.getByRole("button", { name: "↶ 元に戻す" }));
    fireEvent.click(screen.getByRole("button", { name: "↶ 元に戻す" }));
    expect(textOf(store)).toBe("1 回目");
    expect(rows().map((r) => r[2])).toEqual(["後", "後", "今", "前"]);
    setText(store, "別の道");
    expect(rows().map((r) => r[2])).toEqual(["今", "前", "前"]);
  });

  it("古い編集を捨てた後は、いちばん古い行を「開いたとき」と言わない", () => {
    const store = renderApp({ panelTab: "history" });
    setText(store, "x");
    act(() => store.setState((s) => ({ history: { ...s.history, trimmed: true } })));
    expect(rows().at(-1)![0]).toBe("いちばん古い時点（これより前の編集は残していません）");
  });

  it("まとめて戻しても、検証・プレビュー・選んでいる部品は、1 手ずつ戻したのと同じになる", () => {
    const steps = (store: ReturnType<typeof renderApp>) => {
      act(() => store.getState().togglePreview(true));
      setText(store, "{{ recrd }}");
      act(
        () =>
          void store
            .getState()
            .edit("名前を変更", (d) => void (d.data.Device![0]!.name = "新しい")),
      );
      setText(store, "{{ record?.model }}");
    };
    const one = renderApp({ panelTab: "history" });
    steps(one);
    act(() => {
      one.getState().undo();
      one.getState().undo();
    });
    const expected = one.getState();
    expect(expected.issues).toHaveLength(1);
    cleanup();
    const many = renderApp({ panelTab: "history" });
    steps(many);
    act(() => many.getState().stepHistory(-2));
    const s = many.getState();
    expect(s.project).toEqual(expected.project);
    expect(s.issues).toEqual(expected.issues);
    expect(s.runtime!.data).toEqual(expected.runtime!.data);
    expect(s.lastStep).toMatchObject({ dir: "undo", count: 2 });
    // 行き過ぎる数を渡しても、端で止まる
    act(() => many.getState().stepHistory(-99));
    expect(many.getState().history.past).toHaveLength(0);
    expect(many.getState().lastStep).toMatchObject({ count: 1 });
    act(() => many.getState().stepHistory(-1));
    expect(many.getState().lastStep).toMatchObject({ count: 1 });
  });
});
