import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { findContainer, findNode, updateNode, type Project } from "@ui-editor/poc-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext } from "../../state/store";

afterEach(() => {
  cleanup();
  fireEvent.blur(window);
});

type Store = ReturnType<typeof createEditorStore>;

/** 画面ビューで、その画面・ダイアログを開く。`prepare` で題材を先に書き換えられる。 */
function renderAt(container: string, prepare?: (project: Project) => void): Store {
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
const outline = () => screen.getByRole("region", { name: "中身" });
const canvas = () => screen.getByRole("region", { name: "この画面のプレビュー" });
const rows = () => [...outline().querySelectorAll<HTMLElement>(".outline-row")];
const idOf = (row: Element | null) => row?.querySelector(".outline-id")?.textContent ?? null;
const shown = () => rows().map(idOf);
const row = (id: string) => rows().find((r) => idOf(r) === id)!;
const twisty = (id: string) => row(id).querySelector<HTMLElement>(".outline-twisty")!;
const key = (id: string, init: KeyboardEventInit) => fireEvent.keyDown(row(id), init);
/** その部品を選んで、行にフォーカスを置く。 */
const at = (id: string) => {
  fireEvent.click(row(id));
  row(id).focus();
};
const focused = () =>
  document.activeElement?.matches(".outline-row") ? idOf(document.activeElement) : null;
const selected = (store: Store) => {
  const s = store.getState().selection;
  return s?.kind === "node" ? s.node : s?.kind;
};
const childIds = (store: Store, container: string, node: string) =>
  findNode(findContainer(store.getState().project, container)!.container.root, node)!.children!.map(
    (n) => n.id,
  );
const past = (store: Store) => store.getState().history.past.length;
const noticeText = () => document.querySelector(".notice-text")?.textContent ?? null;
const ALL = ["page", "title", "toolbar", "edit", "toDashboard", "table"];

describe("中身の木: 読み上げと Tab", () => {
  it("行だけを tree の項目として並べ、段・兄弟の中の番号・開いているか・選んでいるかを伝える", () => {
    renderAt("devices");
    fireEvent.click(row("edit"));
    const tree = within(outline()).getByRole("tree", { name: "中身" });
    const items = within(tree).getAllByRole("treeitem");
    expect(
      items.map((i) => [
        idOf(i),
        ...["level", "posinset", "setsize", "expanded", "selected"].map((a) =>
          i.getAttribute(`aria-${a}`),
        ),
      ]),
    ).toEqual([
      ["page", "1", "1", "1", "true", "false"],
      ["title", "2", "1", "3", null, "false"],
      ["toolbar", "2", "2", "3", "true", "false"],
      ["edit", "3", "1", "2", null, "true"],
      ["toDashboard", "3", "2", "2", null, "false"],
      ["table", "2", "3", "3", null, "false"],
    ]);
  });

  it("イベントの説明は、行の説明として読まれる（木の項目にはしない）", () => {
    renderAt("devices");
    const about = row("edit").getAttribute("aria-describedby")!;
    expect(document.getElementById(about)!.textContent).toBe("押したとき → ◇ 機器の編集");
    expect(row("title").hasAttribute("aria-describedby")).toBe(false);
  });

  it("id が重複した木（検証エラーの状態）でも、Tab で止まる行は 1 つ", () => {
    renderAt("deviceDetail", (p) => {
      findNode(findContainer(p, "deviceDetail")!.container.root, "status")!.id = "model";
    });
    fireEvent.click(rows()[2]!);
    expect(rows().filter((r) => r.tabIndex === 0)).toHaveLength(1);
  });
});

describe("中身の木: Box を畳む・開く", () => {
  it("印を押すと畳む・開く。選択は変えず、履歴にも積まない。子の無い Box・ほかの部品には、印を出さない", () => {
    const store = renderAt("devices", (p) => {
      findNode(findContainer(p, "devices")!.container.root, "page")!.children!.push({
        id: "empty",
        type: "Box",
      });
    });
    fireEvent.click(row("title"));
    fireEvent.click(twisty("toolbar"));
    expect(shown()).toEqual(["page", "title", "toolbar", "table", "empty"]);
    expect(row("toolbar").getAttribute("aria-expanded")).toBe("false");
    expect(selected(store)).toBe("title");
    fireEvent.click(twisty("toolbar"));
    expect(shown()).toEqual([...ALL, "empty"]);
    expect(past(store)).toBe(0);
    for (const id of ["title", "edit", "table", "empty"]) {
      expect(twisty(id)).toBeNull();
      expect(row(id).hasAttribute("aria-expanded")).toBe(false);
    }
  });

  it("選んでいる部品が中に隠れるなら、畳む Box のほうを選ぶ", () => {
    const store = renderAt("devices");
    fireEvent.click(row("edit"));
    fireEvent.click(twisty("toolbar"));
    expect(shown()).toEqual(["page", "title", "toolbar", "table"]);
    expect(selected(store)).toBe("toolbar");
    fireEvent.click(twisty("page"));
    expect(shown()).toEqual(["page"]);
    expect(selected(store)).toBe("page");
  });

  it("畳んだ Box の中の部品を、ほかの所（中央・「探して開く」・元に戻す）で選ぶと、その Box は開く", () => {
    const store = renderAt("devices");
    fireEvent.click(twisty("toolbar"));
    fireEvent.click(twisty("page"));
    act(() => store.getState().select({ kind: "node", container: "devices", node: "edit" }));
    expect(shown()).toEqual(ALL);
    // 開いたのは、その部品が見えるように要る Box。選び直しても、開いたまま
    act(() => store.getState().select({ kind: "node", container: "devices", node: "title" }));
    expect(shown()).toEqual(ALL);
  });

  it("畳んだ Box は、ほかの画面・ビューへ行って戻っても、id を変えても、畳んだまま。別のプロジェクトを開いたら忘れる", () => {
    const store = renderAt("devices");
    fireEvent.click(twisty("toolbar"));
    act(() => store.getState().select({ kind: "container", id: "deviceDetail" }));
    // 同じ id の Box が別の画面にあっても、そちらは畳まない
    expect(shown()).toContain("delete");
    act(() => store.getState().setView("er"));
    act(() => store.getState().setView("screen"));
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    expect(shown()).toEqual(["page", "title", "toolbar", "table"]);
    fireEvent.click(row("toolbar"));
    const id = screen.getByLabelText<HTMLInputElement>("部品の id");
    fireEvent.change(id, { target: { value: "tools" } });
    fireEvent.blur(id);
    expect(shown()).toEqual(["page", "title", "tools", "table"]);
    act(() => store.getState().replaceProject(loadExample(), null));
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    expect(shown()).toEqual(ALL);
  });

  it("畳んだ Box には、中の部品の誤りの印も出す（どの部品かを title に）", () => {
    renderAt("devices", (p) => {
      updateNode(p, "devices", "edit", { props: { label: "{{ recordd.name }}" } });
    });
    const issue = (id: string) => row(id).querySelector<HTMLElement>(".outline-issue");
    expect(issue("edit")).not.toBeNull();
    expect(issue("toolbar")).toBeNull();
    fireEvent.click(twisty("toolbar"));
    expect(issue("toolbar")!.title).toMatch(/^edit: .*recordd/);
    expect(issue("page")).toBeNull();
  });
});

describe("中身の木: 矢印・Home・End", () => {
  it("→ は開く・中の先頭へ、← は畳む・外の Box へ。部品（と空の Box）の → は何もしない", () => {
    const store = renderAt("devices");
    at("toolbar");
    key("toolbar", { key: "ArrowRight" });
    expect(focused()).toBe("edit");
    expect(key("edit", { key: "ArrowRight" })).toBe(false);
    expect(focused()).toBe("edit");
    key("edit", { key: "ArrowLeft" });
    expect(focused()).toBe("toolbar");
    key("toolbar", { key: "ArrowLeft" });
    expect(shown()).toEqual(["page", "title", "toolbar", "table"]);
    expect(focused()).toBe("toolbar");
    key("toolbar", { key: "ArrowLeft" });
    expect(focused()).toBe("page");
    key("toolbar", { key: "ArrowRight" });
    expect(shown()).toEqual(ALL);
    key("page", { key: "ArrowLeft" });
    expect(shown()).toEqual(["page"]);
    // いちばん上の、畳んだ Box の ← は行き先が無い
    expect(key("page", { key: "ArrowLeft" })).toBe(false);
    expect([focused(), selected(store)]).toEqual(["page", "page"]);
  });

  it("↑ ↓・Home・End は、見えている行だけを動く", () => {
    const store = renderAt("devices");
    fireEvent.click(twisty("toolbar"));
    at("toolbar");
    key("toolbar", { key: "ArrowDown" });
    expect(focused()).toBe("table");
    key("table", { key: "ArrowUp" });
    expect(focused()).toBe("toolbar");
    key("toolbar", { key: "Home" });
    expect([focused(), selected(store)]).toEqual(["page", "page"]);
    key("page", { key: "End" });
    expect([focused(), selected(store)]).toEqual(["table", "table"]);
  });
});

describe("中身の木: 組み替えのキー", () => {
  // jsdom は Mac ではないので、⌘ の代わりに Ctrl
  const wrap = { key: "g", code: "KeyG", ctrlKey: true, altKey: true };

  it("Alt+↑ ↓ で前へ・後ろへ（押したままでも続けて動く）。フォーカスは同じ部品に残る。端では何も起きない", () => {
    const store = renderAt("devices");
    at("table");
    expect(key("table", { key: "ArrowUp", altKey: true })).toBe(false);
    key("table", { key: "ArrowUp", altKey: true, repeat: true });
    expect(childIds(store, "devices", "page")).toEqual(["table", "title", "toolbar"]);
    expect([focused(), selected(store), past(store)]).toEqual(["table", "table", 2]);
    key("table", { key: "ArrowUp", altKey: true, repeat: true });
    expect(past(store)).toBe(2);
    key("table", { key: "ArrowDown", altKey: true });
    expect(childIds(store, "devices", "page")).toEqual(["title", "table", "toolbar"]);
  });

  it("Alt+← で Box の外へ、Alt+→ で前の Box の中へ。畳んだ Box に入れたら、開いて見せる", () => {
    const store = renderAt("devices");
    at("toDashboard");
    key("toDashboard", { key: "ArrowLeft", altKey: true });
    expect(childIds(store, "devices", "page")).toEqual([
      "title",
      "toolbar",
      "toDashboard",
      "table",
    ]);
    expect(focused()).toBe("toDashboard");
    fireEvent.click(twisty("toolbar"));
    key("toDashboard", { key: "ArrowRight", altKey: true });
    expect(childIds(store, "devices", "toolbar")).toEqual(["edit", "toDashboard"]);
    expect(shown()).toEqual(ALL);
    expect([focused(), selected(store)]).toEqual(["toDashboard", "toDashboard"]);
  });

  it("Ctrl+Alt+G で Box で包み、Ctrl+D で複製する（写しの行へ移る）", () => {
    const store = renderAt("devices");
    at("title");
    key("title", wrap);
    expect(childIds(store, "devices", "box1")).toEqual(["title"]);
    expect(focused()).toBe("title");
    expect(key("title", { key: "d", ctrlKey: true })).toBe(false);
    expect(childIds(store, "devices", "box1")).toEqual(["title", "title2"]);
    expect([focused(), selected(store)]).toEqual(["title2", "title2"]);
  });

  it("できないときは、理由をお知らせに出す（何も変えない）", () => {
    const store = renderAt("devices");
    at("title");
    const cases: [KeyboardEventInit, string][] = [
      [{ key: "ArrowLeft", altKey: true }, "title: これより外はありません"],
      [{ key: "ArrowRight", altKey: true }, "title: 前が Box ではありません"],
    ];
    for (const [init, text] of cases) {
      key("title", init);
      expect(noticeText()).toBe(text);
    }
    at("page");
    for (const init of [wrap, { key: "d", ctrlKey: true }]) {
      key("page", init);
      expect(noticeText()).toBe("page: いちばん上の部品です");
    }
    expect(past(store)).toBe(0);
  });

  it("並べ替えのほかは、押したままの繰り返しでは続けない。文字の欄で押しても、部品は動かない", () => {
    const store = renderAt("devices");
    at("edit");
    for (const init of [
      { key: "ArrowLeft", altKey: true },
      { key: "d", ctrlKey: true },
      wrap,
      { key: "Delete" },
    ])
      // 既定の動き（戻る・ブックマーク）は、繰り返しでも止める
      expect(key("edit", { ...init, repeat: true })).toBe(false);
    const field = screen.getByLabelText("文言（edit）");
    fireEvent.keyDown(field, { key: "ArrowUp", altKey: true });
    fireEvent.keyDown(field, { key: "d", ctrlKey: true });
    expect(past(store)).toBe(0);
  });
});

describe("部品のメニュー（右クリック・Shift+F10）", () => {
  const menu = (id: string) => screen.queryByRole("menu", { name: `${id} の操作` });
  const item = (id: string, name: RegExp | string) =>
    within(menu(id)!).getByRole("menuitem", { name });

  it("木の行・イベントの説明を右クリックすると、その部品を選んで、メニューを出す", () => {
    const store = renderAt("devices");
    // ブラウザのメニューは出さない
    expect(fireEvent.contextMenu(row("edit"))).toBe(false);
    expect(selected(store)).toBe("edit");
    expect(within(menu("edit")!).getByText("Button edit")).toBeTruthy();
    expect(document.activeElement).toBe(item("edit", /^前へ/));
    const event = row("table").parentElement!.querySelector(".outline-event")!;
    fireEvent.contextMenu(event);
    expect(selected(store)).toBe("table");
    expect(menu("edit")).toBeNull();
    fireEvent.click(item("table", "前へ"));
    expect(childIds(store, "devices", "page")).toEqual(["title", "table", "toolbar"]);
    expect(menu("table")).toBeNull();
    expect(focused()).toBe("table");
  });

  it("行の外の右クリックでは、ブラウザのメニューのまま", () => {
    renderAt("devices");
    expect(fireEvent.contextMenu(screen.getByRole("tree"))).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("Shift+F10・メニューのキーでも開く。Esc で閉じて、行へ戻る。キーの書き方を、項目の右に出す", () => {
    const store = renderAt("devices");
    at("toolbar");
    expect(key("toolbar", { key: "F10", shiftKey: true })).toBe(false);
    const copy = item("toolbar", "複製");
    expect(copy.querySelector("kbd")!.textContent).toBe("Ctrl+D");
    expect(copy.getAttribute("aria-keyshortcuts")).toBe("Control+D");
    fireEvent.keyDown(copy, { key: "Escape" });
    expect(menu("toolbar")).toBeNull();
    expect(focused()).toBe("toolbar");
    key("toolbar", { key: "ContextMenu" });
    fireEvent.click(item("toolbar", "複製"));
    expect(childIds(store, "devices", "page")).toEqual(["title", "toolbar", "toolbar2", "table"]);
    expect(focused()).toBe("toolbar2");
  });

  it("「動かす」の間に開いたメニューの Esc は、メニューだけを閉じる（「選ぶ」には戻さない）", () => {
    const store = renderAt("devices");
    act(() => store.getState().setRunning(true));
    fireEvent.contextMenu(row("title"));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(menu("title")).toBeNull();
    expect(store.getState().running).toBe(true);
    // 開いている Box の行の Esc は、今までどおり「選ぶ」に戻す
    at("page");
    key("page", { key: "Escape" });
    expect(store.getState().running).toBe(false);
  });

  it("開いている間にその部品が無くなったら、閉じる", () => {
    const store = renderAt("devices");
    fireEvent.contextMenu(row("table"));
    act(
      () =>
        void store.getState().edit("消す", (d) => {
          findNode(findContainer(d, "devices")!.container.root, "page")!.children!.pop();
        }),
    );
    expect(menu("table")).toBeNull();
  });
});

describe("木と中央を、互いに光らせる・中央のメニュー", () => {
  /** 中央の「選ぶ」の面（jsdom はレイアウトしないので、重なっている要素は決めて答えさせる）。 */
  const surface = () => canvas().querySelector<HTMLElement>(".pv-pick")!;
  function under(stack: () => Element[], run: () => void) {
    const doc = document as { elementsFromPoint?: unknown };
    const original = doc.elementsFromPoint;
    doc.elementsFromPoint = stack;
    try {
      run();
    } finally {
      if (original) doc.elementsFromPoint = original;
      else delete doc.elementsFromPoint;
    }
  }
  const part = (id: string) => canvas().querySelector(`[data-node="${id}"]`)!;
  const marks = (kind: string) =>
    [...canvas().querySelectorAll<HTMLElement>(`.pv-mark-${kind}`)].map((m) => m.dataset.label);
  const lit = () =>
    rows()
      .filter((r) => r.matches(".lit"))
      .map(idOf);

  it("木の行にポインタを載せると、中央の部品に薄い枠が出る。離れると消える。選んでいる部品には重ねない", () => {
    renderAt("devices");
    fireEvent.click(row("table"));
    fireEvent.mouseOver(row("title"));
    expect(marks("hover")).toEqual(["Text title"]);
    fireEvent.mouseOver(row("table"));
    expect(marks("hover")).toEqual([]);
    expect(marks("selected")).toEqual(["Table table"]);
    // イベントの説明に載せても、その部品
    fireEvent.mouseOver(row("edit").parentElement!.querySelector(".outline-event")!);
    expect(marks("hover")).toEqual(["Button edit"]);
    fireEvent.mouseLeave(screen.getByRole("tree"));
    expect(marks("hover")).toEqual([]);
  });

  it("中央の部品にポインタを載せると、木の行が光る。畳んだ Box の中なら、その Box の行", () => {
    renderAt("devices");
    under(
      () => [surface(), part("edit")],
      () => fireEvent.mouseMove(surface()),
    );
    expect(lit()).toEqual(["edit"]);
    fireEvent.click(twisty("toolbar"));
    expect(lit()).toEqual(["toolbar"]);
    fireEvent.mouseLeave(surface());
    expect(lit()).toEqual([]);
  });

  it("中身を送って、ポインタの下の部品が替わったら、光る行も替わる", () => {
    renderAt("devices");
    let here = part("title");
    under(
      () => [surface(), here],
      () => {
        fireEvent.mouseMove(surface());
        expect(lit()).toEqual(["title"]);
        here = part("edit");
        fireEvent.scroll(canvas().querySelector(".preview-scroll")!);
        expect(lit()).toEqual(["edit"]);
      },
    );
  });

  it("中央の部品を右クリックすると、その部品を選んで、同じメニューを出す。閉じたら木の行へ移る", () => {
    const store = renderAt("devices");
    under(
      () => [surface(), part("edit")],
      () => expect(fireEvent.contextMenu(surface())).toBe(false),
    );
    expect(selected(store)).toBe("edit");
    const menu = screen.getByRole("menu", { name: "edit の操作" });
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(focused()).toBe("edit");
    // 部品の無い所では、ブラウザのメニューのまま
    under(
      () => [surface(), canvas().querySelector(".pv-frame-body")!],
      () => expect(fireEvent.contextMenu(surface())).toBe(true),
    );
  });

  it("「動かす」の間の右クリックは、アプリのもの（メニューを出さない）", () => {
    const store = renderAt("devices");
    act(() => store.getState().setRunning(true));
    expect(surface()).toBeNull();
    expect(fireEvent.contextMenu(part("edit"))).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("木の行を引いて動かす", () => {
  /** jsdom は場所を持たないので、行を 20px ずつ上から並べたことにする（木は 200 × 300）。 */
  beforeEach(() => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const all = rows();
      const inside = all.filter((r) => this.contains(r)).map((r) => all.indexOf(r));
      if (this.matches('[role="tree"]')) return new DOMRect(0, 0, 200, 300);
      if (!this.matches(".outline-row, [data-row]")) return new DOMRect();
      return new DOMRect(0, inside[0]! * 20, 200, inside.length * 20);
    });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await tick();
  });
  /** 放した直後の click を止める聞き手が、外れるまで待つ。 */
  const tick = () => new Promise((done) => setTimeout(done));

  const mouse = { button: 0, buttons: 1, pointerType: "mouse" };
  /** 行の上のほう（`y` px）の場所。 */
  const point = (id: string, y: number) => ({
    clientX: 60,
    clientY: rows().indexOf(row(id)) * 20 + y,
  });
  const press = (id: string, init: PointerEventInit = {}) =>
    fireEvent.pointerDown(row(id), { ...mouse, ...point(id, 10), ...init });
  const move = (id: string, y: number) =>
    fireEvent.pointerMove(window, { ...mouse, ...point(id, y) });
  /** 放す。ブラウザは、続けて click を出す。 */
  const release = (id: string) => {
    fireEvent.pointerUp(window, { button: 0 });
    fireEvent.click(row(id));
  };
  const ghost = () =>
    [...(document.querySelector(".row-ghost")?.children ?? [])].map((e) => e.textContent);
  const marked = (name: string) =>
    [...outline().querySelectorAll(`.${name}`)].map(
      (e) => e.closest<HTMLElement>("[data-row]")!.dataset.row,
    );

  it("入る Box・入る位置の線・札を出し、放すと動かす。動かした部品を選んで、行へ移る。履歴は 1 つ", async () => {
    const store = renderAt("devices");
    at("edit");
    press("table");
    move("toolbar", 10);
    expect(ghost()).toEqual(["Table table", "toolbar の中の末尾へ"]);
    expect([marked("dragged"), marked("drop-into")]).toEqual([["table"], ["toolbar"]]);
    expect([marked("drop-before"), marked("drop-after")]).toEqual([[], ["toDashboard"]]);
    move("edit", 15);
    expect(ghost()[1]).toBe("toolbar の中、edit の後ろへ");
    expect([marked("drop-before"), marked("drop-after")]).toEqual([["toDashboard"], []]);
    expect(selected(store)).toBe("edit");

    release("edit");
    expect(childIds(store, "devices", "toolbar")).toEqual(["edit", "table", "toDashboard"]);
    // 放した直後の click は、そこにある行を選ばない
    expect(selected(store)).toBe("table");
    expect(focused()).toBe("table");
    expect(ghost()).toEqual([]);
    expect(marked("drop-into")).toEqual([]);
    expect(store.getState().history.past.map((h) => h.label)).toEqual(["部品を移動"]);
    // その後のクリックは、ふつうに選ぶ
    await tick();
    fireEvent.click(row("title"));
    expect(selected(store)).toBe("title");
  });

  it("同じ Box の中では、並べ替えになる。今の場所で放しても、履歴は積まない", () => {
    const store = renderAt("devices");
    press("title");
    move("table", 5);
    release("table");
    expect(childIds(store, "devices", "page")).toEqual(["toolbar", "title", "table"]);
    expect(store.getState().history.past.map((h) => h.label)).toEqual(["部品を並べ替え"]);
    press("title");
    move("table", 5);
    expect(ghost()).toEqual(["Text title", "今の場所のまま"]);
    release("table");
    expect(past(store)).toBe(1);
  });

  it("Esc で取りやめる。引いている間は、ほかのキーが効かない。その後に放しても、選ばない・動かさない", () => {
    const store = renderAt("devices");
    at("title");
    press("table");
    move("toolbar", 10);
    fireEvent.keyDown(document.activeElement!, { key: "Delete" });
    expect(ghost()).toHaveLength(2);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(ghost()).toEqual([]);
    move("edit", 5);
    expect(ghost()).toEqual([]);
    release("edit");
    expect(selected(store)).toBe("title");
    expect(past(store)).toBe(0);
  });

  it("少し動いただけなら、ただのクリック。右ボタン・指・いちばん上の部品・開閉の印からは、引かない", () => {
    const store = renderAt("devices");
    press("edit");
    move("edit", 13);
    expect(ghost()).toEqual([]);
    release("edit");
    expect(selected(store)).toBe("edit");

    press("table", { button: 2 });
    move("title", 5);
    press("table", { pointerType: "touch" });
    move("title", 5);
    press("page");
    move("table", 5);
    fireEvent.pointerDown(twisty("toolbar"), { ...mouse, ...point("toolbar", 10) });
    move("table", 5);
    expect(ghost()).toEqual([]);
    fireEvent.pointerUp(window);
    expect(past(store)).toBe(0);
  });

  it("木の外では置けない。窓の外で放したら、取りやめる", () => {
    const store = renderAt("devices");
    press("table");
    move("title", 5);
    expect(ghost()[1]).toBe("page の中の先頭へ");
    fireEvent.pointerMove(window, { ...mouse, clientX: 400, clientY: 5 });
    expect(ghost()[1]).toBe("今の場所のまま");
    move("title", 5);
    fireEvent.pointerMove(window, { ...point("title", 5), buttons: 0 });
    expect(ghost()).toEqual([]);
    fireEvent.pointerUp(window);
    expect(past(store)).toBe(0);
  });
});
