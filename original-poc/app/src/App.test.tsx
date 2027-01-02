import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { findContainer, findNode } from "@ui-editor/poc-model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { EXAMPLE_FILE_NAME, loadExample } from "./example";
import { readAutosave } from "./state/autosave";
import { parseProjectFile, saveProjectFile } from "./state/files";
import { createEditorStore, EditorContext, type ViewId } from "./state/store";

// 保存はファイルに書かず、渡されたプロジェクトを記録する（ダウンロードしたことにする）
vi.mock("./state/files", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./state/files")>()),
  saveProjectFile: vi.fn(async (_project: unknown, file: { name: string } | null) => ({
    name: file?.name ?? "project.poc.json",
    downloaded: true,
  })),
}));
// データビューは、プロジェクト名が「壊れる」の間だけ描画で例外を投げる（エラー境界の確かめ用）
vi.mock("./views/DataView", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./views/DataView")>();
  const { createElement } = await import("react");
  const { useEditor } = await import("./state/store");
  return {
    DataView: () => {
      const name = useEditor((s) => s.project.name);
      if (name === "壊れる") throw new Error("テスト用の例外");
      return createElement(actual.DataView);
    },
  };
});

afterEach(() => {
  cleanup();
  vi.mocked(saveProjectFile).mockClear();
  vi.restoreAllMocks();
  // エラーの案内は、出た時点の内容を自動保存へ書く
  localStorage.clear();
});

function renderApp(view: ViewId = "er") {
  const store = createEditorStore({
    project: loadExample(),
    file: { name: EXAMPLE_FILE_NAME },
    view,
  });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  return store;
}

const nameInput = () => screen.getByLabelText("プロジェクト名") as HTMLInputElement;
/** キーを押す。エディタが止めた（preventDefault した）なら true。 */
const pressed = (target: Element | Window, init: KeyboardEventInit) =>
  !fireEvent.keyDown(target, init);
/** ブラウザの取り消し・やり直しが欄に届く。エディタが止めたなら true。 */
const nativeHistory = (target: Element, inputType: "historyUndo" | "historyRedo") =>
  !fireEvent(target, new InputEvent("beforeinput", { inputType, bubbles: true, cancelable: true }));

describe("App", () => {
  it("題材を開いた状態で、ヘッダー・ビュー切替・検証の件数を出す", () => {
    renderApp();
    expect((screen.getByLabelText("プロジェクト名") as HTMLInputElement).value).toBe(
      "機器の設定＆モニタリング",
    );
    expect(screen.getByText(EXAMPLE_FILE_NAME)).toBeTruthy();
    expect(screen.getByRole("button", { name: "検証: エラー 0 件・警告 0 件" })).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "ビュー" });
    expect(within(nav).getByRole("button", { name: "ER" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(within(nav).getByRole("button", { name: "データ" }));
    expect(screen.getByRole("table", { name: "機器 のレコード" })).toBeTruthy();
  });

  it("押したままの Enter では、ボタンを 1 回だけ押す（行の「削除」で、次の行まで続けて消えない）", () => {
    renderApp("data");
    const remove = () => screen.getByRole("button", { name: "dev-001 を削除" });
    expect(pressed(remove(), { key: "Enter" })).toBe(false);
    expect(pressed(remove(), { key: "Enter", repeat: true })).toBe(true);
    // ほかのキーと、ボタンでないもの（欄）には手を出さない
    expect(pressed(remove(), { key: "Tab", repeat: true })).toBe(false);
    expect(pressed(nameInput(), { key: "Enter", repeat: true })).toBe(false);
  });

  it("部品の ↑ ↓ は、Enter を押している間、続けて動かせる", () => {
    const store = renderApp("screen");
    act(() => store.getState().select({ kind: "node", container: "deviceDetail", node: "status" }));
    for (const name of ["部品を上へ", "部品を下へ"])
      expect(pressed(screen.getByRole("button", { name }), { key: "Enter", repeat: true })).toBe(
        false,
      );
  });

  it("プレビューの中のアプリのボタンは、ブラウザの動きのまま", () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "▶ プレビュー" }));
    const inApp = within(screen.getByRole("complementary", { name: "プレビュー" }))
      .getAllByRole("button")
      .find((b) => b.closest(".pv-frame"))!;
    expect(pressed(inApp, { key: "Enter", repeat: true })).toBe(false);
  });

  it("プロジェクト名を変えると Undo / Redo できる（ショートカットも）", () => {
    const store = renderApp();
    const input = screen.getByLabelText("プロジェクト名") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "新しい名前" } });
    fireEvent.blur(input);
    expect(store.getState().project.name).toBe("新しい名前");
    expect(screen.getByText("●")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "↶ 元に戻す" }));
    expect(input.value).toBe("機器の設定＆モニタリング");
    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    expect(input.value).toBe("新しい名前");
    fireEvent.keyDown(window, { key: "z", metaKey: true });
    expect(input.value).toBe("機器の設定＆モニタリング");
  });

  it("未保存の変更があると、新規作成の前に確かめる", () => {
    const store = renderApp();
    act(() => store.getState().edit("x", (d) => void (d.name = "変更")));
    fireEvent.click(screen.getByRole("button", { name: /^ファイル/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "新規" }));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "破棄して新規作成" }));
    expect(store.getState().project.entities).toEqual([]);
    expect(screen.getByText("新しいプロジェクトを作りました")).toBeTruthy();
  });

  it("検証の問題を選ぶと該当のビューを開く", () => {
    const store = renderApp();
    act(() => store.getState().edit("壊す", (d) => void (d.dialogs[0]!.entity = "Gadget")));
    fireEvent.click(screen.getByRole("button", { name: "検証: エラー 1 件・警告 0 件" }));
    const panel = screen.getByRole("region", { name: "検証の結果" });
    fireEvent.click(within(panel).getByText('エンティティ "Gadget" がありません'));
    expect(store.getState().view).toBe("flow");
    expect(store.getState().selection).toEqual({ kind: "container", id: "deviceEdit" });
  });

  it("部品の問題の行: 場所を名前で出し（添字のパスは title）、どのビューから押しても画面ビューでその部品を開く", () => {
    const go = (name: string) =>
      fireEvent.click(
        within(screen.getByRole("navigation", { name: "ビュー" })).getByRole("button", { name }),
      );
    for (const view of ["er", "data", "flow"] as const) {
      const store = renderApp(view);
      act(() =>
        store.getState().edit("壊す", (d) => {
          findNode(d.screens[2]!.root, "status")!.props!.text = "{{ record.status";
        }),
      );
      fireEvent.click(screen.getByRole("button", { name: "検証: エラー 1 件・警告 0 件" }));
      const issues = screen.getByRole("region", { name: "検証の結果" });
      const place = issues.querySelector(".issue-path")!;
      expect(place.textContent).toBe("機器詳細 › status › 文言");
      expect(place.getAttribute("title")).toBe("screens[2].root.children[2].props.text");
      // 行はボタンのまま（文は、場所と理由）
      fireEvent.click(within(issues).getByRole("button", { name: /`\{\{` が閉じられていません/ }));
      const node = { kind: "node", container: "deviceDetail", node: "status" };
      expect(store.getState().view).toBe("screen");
      expect(store.getState().selection).toEqual(node);
      // 画面ビューが覚える場所も、その部品（選択だけを替えると、次に画面ビューへ戻ったときに外れる）
      expect(store.getState().screenPlace).toEqual({ container: "deviceDetail", node: "status" });
      // 木で選ばれて、パネルのその欄の下に同じ問題が出る
      const outline = screen.getByRole("region", { name: "中身" });
      expect(outline.querySelector(".outline-row.selected .outline-id")!.textContent).toBe(
        "status",
      );
      const text = within(screen.getByRole("region", { name: "部品の編集" })).getByLabelText(
        "文言（status）",
      );
      expect(text.getAttribute("aria-invalid")).toBe("true");
      expect(text.parentElement!.querySelector(".field-error")!.textContent).toBe(
        "`{{` が閉じられていません",
      );
      // ほかのビューで別のものを選んで戻っても、その部品を開く
      const selected = () =>
        screen.getByRole("region", { name: "中身" }).querySelector(".outline-row.selected")
          ?.textContent;
      go("ER");
      act(() => store.getState().select({ kind: "entity", id: "Alarm" }));
      go("画面");
      expect(selected()).toContain("status");
      // フローで同じ画面を選んで戻っても、その部品が残る
      go("フロー");
      act(() => store.getState().select({ kind: "container", id: "deviceDetail" }));
      go("画面");
      expect(selected()).toContain("status");
      expect(store.getState().screenPlace).toEqual({ container: "deviceDetail", node: "status" });
      cleanup();
    }
  });

  it("遷移の問題（仮の部品のままの遷移・遷移先が無い）の行はフローでその遷移を、アクションの問題の行は画面ビューでその部品を開く", () => {
    const store = renderApp("screen");
    act(() =>
      store.getState().edit("壊す", (d) => {
        const toolbar = findNode(d.screens[1]!.root, "toolbar")!;
        toolbar.children!.push({
          id: "later",
          type: "Button",
          placeholder: true,
          props: { label: "あとで" },
          events: { click: [{ type: "navigate", to: "dashboard" }] },
        });
        findNode(d.screens[2]!.root, "back")!.events!.click = [
          { type: "setState", path: "nope", value: 1 },
          { type: "navigate", to: "nope" },
        ];
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "検証: エラー 2 件・警告 1 件" }));
    const issues = screen.getByRole("region", { name: "検証の結果" });
    const rows = () =>
      [...issues.querySelectorAll(".issue")].map((e) => [
        e.querySelector(".issue-path")!.textContent,
        e.querySelector(".issue-path")!.getAttribute("title"),
        e.lastElementChild!.textContent,
      ]);
    expect(rows()).toEqual([
      [
        "機器詳細 › back › click のアクション",
        "screens[2].root.children[6].children[1].events.click[0].path",
        'state に "nope" がありません',
      ],
      [
        "機器詳細 › back › click のアクション",
        "screens[2].root.children[6].children[1].events.click[1].to",
        '画面 "nope" がありません',
      ],
      [
        "機器一覧 › later › click のアクション",
        "screens[1].root.children[1].children[2].events.click[0]",
        "仮の部品「あとで」のままの遷移です（画面の中身を作るときに部品を決めてください）",
      ],
    ]);
    const press = (message: RegExp) =>
      fireEvent.click(within(issues).getByRole("button", { name: message }));
    // 遷移先が無い: その遷移（フロー）
    press(/画面 "nope" がありません/);
    expect(store.getState().view).toBe("flow");
    expect(store.getState().selection).toEqual({
      kind: "transition",
      key: "deviceDetail:back:click:1",
    });
    // 遷移でないアクション: その部品（画面ビュー）。パネルのイベントの見出しの下に、同じ問題が出る
    press(/state に "nope" がありません/);
    expect(store.getState().view).toBe("screen");
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "deviceDetail",
      node: "back",
    });
    const messages = screen
      .getByRole("region", { name: "部品の編集" })
      .querySelector("p.event-issues")!;
    expect(messages.previousElementSibling!.textContent).toBe("click のアクション");
    expect(messages.textContent).toContain('1 番目（path）: state に "nope" がありません');
    // 仮の部品のままの遷移（警告）: その遷移（フロー）
    press(/仮の部品「あとで」のままの遷移です/);
    expect(store.getState().view).toBe("flow");
    expect(store.getState().selection).toEqual({
      kind: "transition",
      key: "devices:later:click:0",
    });
  });

  it("変換中の Enter では、プロジェクト名を確定しない（フォーカスも外さない）", () => {
    const store = renderApp();
    const input = nameInput();
    input.focus();
    fireEvent.change(input, { target: { value: "機器のかいはつ" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(input, { key: "Escape", keyCode: 229 });
    expect(store.getState().project.name).toBe("機器の設定＆モニタリング");
    expect(store.getState().history.past).toEqual([]);
    expect(input.value).toBe("機器のかいはつ");
    expect(document.activeElement).toBe(input);
    // 変換が終わった後の Enter で確定する
    fireEvent.keyDown(input, { key: "Enter", keyCode: 13 });
    expect(store.getState().project.name).toBe("機器のかいはつ");
    expect(document.activeElement).not.toBe(input);
    // 空にしたら黙って元の名前に戻す
    fireEvent.change(input, { target: { value: "  " } });
    fireEvent.blur(input);
    expect(input.value).toBe("機器のかいはつ");
    expect(store.getState().history.past).toHaveLength(1);
  });

  it("確定済みの欄での Cmd/Ctrl+Z はエディタの元に戻すになる。打ちかけの欄ではブラウザに任せる", () => {
    const store = renderApp();
    const input = nameInput();
    input.focus();
    fireEvent.change(input, { target: { value: "新しい名前" } });
    // 打ちかけ: エディタは何もしない（ブラウザの文字の取り消しに任せる）
    expect(pressed(input, { key: "z", metaKey: true })).toBe(false);
    expect(pressed(input, { key: "z", metaKey: true, shiftKey: true })).toBe(false);
    expect(input.value).toBe("新しい名前");
    fireEvent.blur(input);
    expect(store.getState().project.name).toBe("新しい名前");
    // 確定済み: プロジェクトが戻り、欄の表示も合う
    expect(pressed(input, { key: "z", metaKey: true })).toBe(true);
    expect(store.getState().project.name).toBe("機器の設定＆モニタリング");
    expect(input.value).toBe("機器の設定＆モニタリング");
    expect(pressed(input, { key: "z", metaKey: true, shiftKey: true })).toBe(true);
    expect(input.value).toBe("新しい名前");
    expect(pressed(input, { key: "z", ctrlKey: true })).toBe(true);
    expect(pressed(input, { key: "y", ctrlKey: true })).toBe(true);
    expect(store.getState().project.name).toBe("新しい名前");
    // やり直すものが無いときのやり直しは、ブラウザに任せる（その欄で取り消した打ちかけを戻せるように）
    expect(store.getState().history.future).toEqual([]);
    expect(pressed(input, { key: "z", metaKey: true, shiftKey: true })).toBe(false);
    // 複数行の欄は今までどおりブラウザに任せる
    const textarea = document.body.appendChild(document.createElement("textarea"));
    expect(pressed(textarea, { key: "z", metaKey: true })).toBe(false);
    expect(store.getState().project.name).toBe("新しい名前");
    textarea.remove();
  });

  it("チェックボックスでの Cmd/Ctrl+Z はエディタの元に戻すになる。プレビューの中の欄は対象にしない", () => {
    const store = renderApp("screen");
    act(() => store.getState().select({ kind: "node", container: "devices", node: "table" }));
    const selectable = () =>
      findNode(findContainer(store.getState().project, "devices")!.container.root, "table")!.props!
        .selectable;
    const check = screen.getByLabelText("行を選べる（table）") as HTMLInputElement;
    fireEvent.click(check);
    expect(selectable()).toBeUndefined();
    expect(pressed(check, { key: "z", ctrlKey: true })).toBe(true);
    expect(selectable()).toBe(true);
    expect(check.checked).toBe(true);
    expect(pressed(check, { key: "z", ctrlKey: true, shiftKey: true })).toBe(true);
    expect(selectable()).toBeUndefined();
    expect(pressed(check, { key: "z", ctrlKey: true })).toBe(true);

    // 「この画面のプレビュー」と区画の中のアプリの欄では、エディタの元に戻す・やり直すを走らせない
    fireEvent.click(screen.getByRole("button", { name: "▶ プレビュー" }));
    const pane = screen.getByRole("complementary", { name: "プレビュー" });
    fireEvent.click(within(pane).getByRole("button", { name: "機器一覧へ" }));
    const sample = screen.getByRole("region", { name: "この画面のプレビュー" });
    // 区画を開いている間は畳まれているので、見出しのボタンで開く
    fireEvent.click(within(sample).getByRole("button", { name: "この画面のプレビュー" }));
    const history = store.getState().history;
    expect(history.future).toHaveLength(1);
    for (const area of [sample, pane]) {
      const radio = within(area).getByLabelText("dev-001 を選ぶ");
      expect(pressed(radio, { key: "z", metaKey: true })).toBe(false);
      expect(pressed(radio, { key: "z", metaKey: true, shiftKey: true })).toBe(false);
      expect(pressed(radio, { key: "y", ctrlKey: true })).toBe(false);
    }
    expect(store.getState().history).toBe(history);

    // そこからブラウザの取り消しが確定済みの欄に届いても、欄の表示だけが巻き戻らないように止める
    const header = screen.getByLabelText("列 1 の見出し");
    within(sample).getByLabelText("dev-001 を選ぶ").focus();
    expect(nativeHistory(header, "historyUndo")).toBe(true);
    expect(nativeHistory(header, "historyRedo")).toBe(true);
    // 打ちかけの欄の中の取り消しは止めない
    header.focus();
    fireEvent.change(header, { target: { value: "名前（打ちかけ）" } });
    expect(nativeHistory(header, "historyUndo")).toBe(false);
  });

  it("エディタのモーダルが開いている間は、元に戻す・やり直すのショートカットで履歴を動かさない", () => {
    const store = renderApp("flow");
    const rename = (value: string) => {
      fireEvent.change(nameInput(), { target: { value } });
      fireEvent.blur(nameInput());
    };
    rename("機器監視 2");
    rename("機器監視 3");
    fireEvent.click(screen.getByRole("button", { name: "↶ 元に戻す" }));
    // 元に戻せるもの・やり直せるものが 1 つずつある状態で、モーダルを開く
    const history = store.getState().history;
    expect([history.past.length, history.future.length]).toEqual([1, 1]);
    const untouched = () => {
      expect(store.getState().history).toBe(history);
      expect(store.getState().project.name).toBe("機器監視 2");
    };
    /** どのキーも止める（ブラウザの取り消しにも渡さない）。履歴もプロジェクトも変わらない */
    const blocked = (target: Element | Window) => {
      expect(pressed(target, { key: "z", metaKey: true })).toBe(true);
      expect(pressed(target, { key: "z", metaKey: true, shiftKey: true })).toBe(true);
      expect(pressed(target, { key: "y", ctrlKey: true })).toBe(true);
      expect(pressed(target, { key: "z", ctrlKey: true })).toBe(true);
      untouched();
    };

    // 「ER から画面を生成…」: チェックボックス・選択・ボタン・欄の外
    fireEvent.click(screen.getByRole("button", { name: "ER から画面を生成…" }));
    const generate = screen.getByRole("dialog", { name: "ER から画面を生成" });
    blocked(within(generate).getByLabelText("一覧（画面）"));
    blocked(within(generate).getByLabelText("生成するエンティティ"));
    blocked(within(generate).getByRole("button", { name: "生成する" }));
    blocked(window);
    // モーダルの後ろの確定済みの欄にフォーカスが残っていても同じ
    blocked(nameInput());
    // 保存のショートカットは今までどおり
    expect(pressed(window, { key: "s", metaKey: true })).toBe(true);
    expect(vi.mocked(saveProjectFile)).toHaveBeenCalledTimes(1);
    fireEvent.click(within(generate).getByRole("button", { name: "やめる" }));

    // 確認ダイアログ
    act(() => store.getState().requestConfirm("確かめる", "消す", () => {}));
    const confirm = screen.getByRole("alertdialog");
    blocked(within(confirm).getByRole("button", { name: "消す" }));
    blocked(window);
    fireEvent.click(within(confirm).getByRole("button", { name: "やめる" }));

    // 閉じれば今までどおり効く
    expect(pressed(window, { key: "z", metaKey: true })).toBe(true);
    expect(store.getState().project.name).toBe("機器の設定＆モニタリング");
    expect(pressed(window, { key: "z", metaKey: true, shiftKey: true })).toBe(true);
    expect(store.getState().project.name).toBe("機器監視 2");
    expect(pressed(window, { key: "y", ctrlKey: true })).toBe(true);
    expect(store.getState().project.name).toBe("機器監視 3");
  });

  it("エディタのモーダルが開いている間は、ヘッダーの「↶ 元に戻す」「↷ やり直す」を押しても履歴を動かさない", () => {
    // モーダルはフォーカスを閉じ込めていないので、Tab で後ろのボタンまで来て Enter で押せる（マウスは暗幕が受ける）
    const store = renderApp("flow");
    const rename = (value: string) => {
      fireEvent.change(nameInput(), { target: { value } });
      fireEvent.blur(nameInput());
    };
    rename("機器監視 2");
    rename("機器監視 3");
    const undo = () => screen.getByRole("button", { name: "↶ 元に戻す" }) as HTMLButtonElement;
    const redo = () => screen.getByRole("button", { name: "↷ やり直す" }) as HTMLButtonElement;
    fireEvent.click(undo());
    const history = store.getState().history;
    expect([history.past.length, history.future.length]).toEqual([1, 1]);
    const blocked = () => {
      expect([undo().disabled, redo().disabled]).toEqual([false, false]);
      fireEvent.click(undo());
      fireEvent.click(redo());
      expect(store.getState().history).toBe(history);
      expect(store.getState().project.name).toBe("機器監視 2");
    };

    fireEvent.click(screen.getByRole("button", { name: "ER から画面を生成…" }));
    const generate = screen.getByRole("dialog", { name: "ER から画面を生成" });
    blocked();
    expect(screen.getByRole("dialog", { name: "ER から画面を生成" })).toBe(generate);
    fireEvent.click(within(generate).getByRole("button", { name: "やめる" }));

    act(() => store.getState().requestConfirm("確かめる", "消す", () => {}));
    blocked();
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "やめる" }),
    );

    // 閉じれば今までどおり効く
    fireEvent.click(undo());
    expect(store.getState().project.name).toBe("機器の設定＆モニタリング");
    fireEvent.click(redo());
    fireEvent.click(redo());
    expect(store.getState().project.name).toBe("機器監視 3");
  });

  it("モーダルの中の文字の欄での取り消しは、ブラウザに任せる", () => {
    const store = renderApp("data");
    act(() => store.getState().edit("プロジェクト名を変更", (d) => void (d.name = "機器監視 2")));
    const history = store.getState().history;
    fireEvent.click(screen.getByRole("button", { name: "サンプルデータを生成…" }));
    const dialog = screen.getByRole("dialog");
    const count = within(dialog).getAllByRole("spinbutton")[0]!;
    expect(pressed(count, { key: "z", metaKey: true })).toBe(false);
    expect(pressed(count, { key: "z", metaKey: true, shiftKey: true })).toBe(false);
    expect(pressed(count, { key: "y", ctrlKey: true })).toBe(false);
    expect(store.getState().history).toBe(history);
  });

  it("プレビュー区画の中のアプリのダイアログは、エディタのモーダルとして扱わない", () => {
    const store = renderApp("screen");
    act(() => store.getState().edit("プロジェクト名を変更", (d) => void (d.name = "機器監視 2")));
    fireEvent.click(screen.getByRole("button", { name: "▶ プレビュー" }));
    const pane = screen.getByRole("complementary", { name: "プレビュー" });
    fireEvent.click(within(pane).getByRole("button", { name: "機器一覧へ" }));
    fireEvent.click(within(pane).getByLabelText("dev-003 を選ぶ"));
    fireEvent.click(within(pane).getByRole("button", { name: "編集" }));
    const dialog = within(pane).getByRole("dialog", { name: "機器の編集" });
    // 欄でないところ（ダイアログのボタン・欄の外）からのショートカットは、今までどおりエディタの元に戻すになる
    expect(
      pressed(within(dialog).getByRole("button", { name: "保存" }), { key: "z", metaKey: true }),
    ).toBe(true);
    expect(store.getState().project.name).toBe("機器の設定＆モニタリング");
    expect(pressed(window, { key: "z", metaKey: true, shiftKey: true })).toBe(true);
    expect(store.getState().project.name).toBe("機器監視 2");
  });

  it("Cmd/Ctrl+S は、打ちかけの欄を確定してから保存する", async () => {
    const store = renderApp();
    const input = nameInput();
    input.focus();
    fireEvent.change(input, { target: { value: "打ちかけの名前" } });
    expect(store.getState().project.name).toBe("機器の設定＆モニタリング");
    expect(pressed(input, { key: "s", metaKey: true })).toBe(true);
    // 保存されたプロジェクトに打った文字が入っている。フォーカスは欄に戻る
    expect(vi.mocked(saveProjectFile)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(saveProjectFile).mock.calls[0]![0].name).toBe("打ちかけの名前");
    expect(store.getState().project.name).toBe("打ちかけの名前");
    expect(document.activeElement).toBe(input);
    expect(await screen.findByText(`${EXAMPLE_FILE_NAME} をダウンロードしました`)).toBeTruthy();
    expect(store.getState().dirty).toBe(false);
  });

  it("Cmd/Ctrl+S で弾かれた値は保存しない（欄に打った値と理由が残る）", async () => {
    const store = renderApp("screen");
    act(() => store.getState().select({ kind: "node", container: "devices", node: "toDashboard" }));
    const id = screen.getByLabelText("部品の id") as HTMLInputElement;
    id.focus();
    fireEvent.change(id, { target: { value: "edit" } });
    expect(pressed(id, { key: "s", ctrlKey: true })).toBe(true);
    const saved = vi.mocked(saveProjectFile).mock.calls[0]![0];
    expect(findNode(findContainer(saved, "devices")!.container.root, "toDashboard")).toBeTruthy();
    expect(id.value).toBe("edit");
    expect(await screen.findByText('"edit" は既にあります')).toBeTruthy();
    expect(document.activeElement).toBe(id);
  });

  it("Cmd/Ctrl+S の確定が確認を開いたら、答えるまで保存しない", () => {
    const store = renderApp();
    act(() => store.getState().select({ kind: "entity", id: "Device" }));
    const id = screen.getByLabelText("エンティティの id") as HTMLInputElement;
    id.focus();
    fireEvent.change(id, { target: { value: "Machine" } });
    expect(pressed(id, { key: "s", metaKey: true })).toBe(true);
    // 式の中は書き換わらないことを確かめるダイアログが出る。まだ変わっていないので保存しない
    expect(screen.getByRole("alertdialog").textContent).toContain("id を Machine に変える");
    expect(vi.mocked(saveProjectFile)).not.toHaveBeenCalled();
    expect(
      screen.getByText("保存していません。確認に答えてから、もう一度保存してください"),
    ).toBeTruthy();
    expect(store.getState().project.entities[0]!.id).toBe("Device");
  });

  it("ビューが例外を投げても、ヘッダーとビュー切替は残る。元に戻すかビューの切替で復帰する", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = renderApp("data");
    const nav = screen.getByRole("navigation", { name: "ビュー" });
    const table = () => screen.queryByRole("table", { name: "機器 のレコード" });
    const alert = () => screen.queryByRole("alert", { name: "ビューを表示できませんでした" });
    expect(table()).toBeTruthy();

    // 編集でビューが落ちる: メインに理由と案内が出て、ヘッダーとビュー切替は残る
    act(() => store.getState().edit("プロジェクト名を変更", (d) => void (d.name = "壊れる")));
    expect(table()).toBeNull();
    expect(within(alert()!).getByText("テスト用の例外")).toBeTruthy();
    expect(within(alert()!).getByRole("button", { name: "再読み込み" })).toBeTruthy();
    expect(nameInput().value).toBe("壊れる");
    // 再読み込みの案内は、今の内容を自動保存へ書いてから「復元されます」と言う（自動保存の待ちを待たない）
    expect(alert()!.textContent).toContain("自動保存から復元されます");
    expect(parseProjectFile(readAutosave(localStorage)!.text).name).toBe("壊れる");
    expect(within(nav).getAllByRole("button")).toHaveLength(4);

    // 案内の「元に戻す」で復帰する
    fireEvent.click(within(alert()!).getByRole("button", { name: "元に戻す" }));
    expect(alert()).toBeNull();
    expect(table()).toBeTruthy();

    // もう一度落として、ビューを切り替えると復帰する。戻ればまた案内が出る
    fireEvent.click(screen.getByRole("button", { name: "↷ やり直す" }));
    expect(alert()).toBeTruthy();
    fireEvent.click(within(nav).getByRole("button", { name: "ER" }));
    expect(alert()).toBeNull();
    expect(screen.getByLabelText("ER 図")).toBeTruthy();
    fireEvent.click(within(nav).getByRole("button", { name: "データ" }));
    expect(alert()).toBeTruthy();

    // ヘッダーの「元に戻す」（ショートカットも同じ）でも復帰する
    expect(pressed(window, { key: "z", metaKey: true })).toBe(true);
    expect(alert()).toBeNull();
    expect(table()).toBeTruthy();
  });

  it("自動保存に書けない環境のエラーの案内は、復元されると言わず、「再読み込み」は確かめるまで読み直さない", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // 容量超過（localStorage そのものが使えない環境も、同じ扱いになる）
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("exceeded the quota", "QuotaExceededError");
    });
    const store = renderApp("data");
    act(() => store.getState().edit("プロジェクト名を変更", (d) => void (d.name = "壊れる")));
    const alert = screen.getByRole("alert", { name: "ビューを表示できませんでした" });
    expect(alert.textContent).toContain("自動保存に書けない");
    expect(alert.textContent).toContain("先に「保存」でファイルに保存してから");
    expect(alert.textContent).not.toContain("復元されます");

    // 保存していない変更があるので、確かめる。やめれば何も変わらない
    fireEvent.click(within(alert).getByRole("button", { name: "再読み込み" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("保存していない変更があります");
    expect(within(dialog).getByRole("button", { name: "破棄して再読み込み" })).toBeTruthy();
    // 確かめている間は、後ろの案内の「元に戻す」を押しても履歴を動かさない（確認の下でビューが入れ替わらない）
    fireEvent.click(within(alert).getByRole("button", { name: "元に戻す" }));
    expect(store.getState().project.name).toBe("壊れる");
    expect(screen.getByRole("alertdialog")).toBe(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "やめる" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(store.getState().project.name).toBe("壊れる");
    expect(screen.getByRole("alert", { name: "ビューを表示できませんでした" })).toBeTruthy();
    // 閉じれば効く
    fireEvent.click(within(alert).getByRole("button", { name: "元に戻す" }));
    expect(store.getState().project.name).toBe("機器の設定＆モニタリング");
    expect(screen.queryByRole("alert", { name: "ビューを表示できませんでした" })).toBeNull();
  });

  it("今の内容を自動保存の形にできないときも、エラーの案内は出る（案内の中の書き込みが投げない）", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = renderApp("data");
    // JSON にできない値（BigInt）がデータに入った状態で、ビューが例外を投げる
    act(() =>
      store.getState().edit("壊す", (d) => {
        d.name = "壊れる";
        d.data.Broken = [{ n: 1n as never }];
      }),
    );
    const alert = screen.getByRole("alert", { name: "ビューを表示できませんでした" });
    expect(alert.textContent).toContain("自動保存に書けない");
    expect(nameInput().value).toBe("壊れる");
    // 「再読み込み」も投げずに確かめる。「元に戻す」で復帰できる
    fireEvent.click(within(alert).getByRole("button", { name: "再読み込み" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "やめる" }),
    );
    fireEvent.click(within(alert).getByRole("button", { name: "元に戻す" }));
    expect(screen.queryByRole("alert", { name: "ビューを表示できませんでした" })).toBeNull();
    expect(readAutosave(localStorage)).toBeNull();
  });

  it("履歴が無いときのエラーの案内では、「元に戻す」は押せない", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const project = loadExample();
    project.name = "壊れる";
    const store = createEditorStore({ project, view: "data" });
    render(
      <EditorContext.Provider value={store}>
        <App />
      </EditorContext.Provider>,
    );
    const alert = screen.getByRole("alert", { name: "ビューを表示できませんでした" });
    expect(
      (within(alert).getByRole("button", { name: "元に戻す" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    // ほかのビューは開ける
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "ビュー" })).getByRole("button", {
        name: "ER",
      }),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
