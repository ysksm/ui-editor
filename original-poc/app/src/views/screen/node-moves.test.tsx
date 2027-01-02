import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  addContainer,
  addTransition,
  findNode,
  removeNode,
  updateNode,
  type Project,
} from "@ui-editor/poc-model";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext } from "../../state/store";
import { applyMove } from "./move-node";

afterEach(() => {
  cleanup();
  // 「Enter の繰り返しを止める」聞き手（outline-focus.ts）を、次のテストへ持ち越さない（窓を離れると外れる）
  fireEvent.blur(window);
});

type Store = ReturnType<typeof createEditorStore>;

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
const outline = () => screen.getByRole("region", { name: "中身" });
const panel = () => screen.getByRole("region", { name: "部品の編集" });
const row = (id: string) =>
  within(outline()).getByText(id, { exact: true }).closest<HTMLElement>(".outline-row")!;
const pick = (id: string) => fireEvent.click(row(id));
const button = (name: string) => within(panel()).getByRole("button", { name }) as HTMLButtonElement;
/** パネルの見出しの「操作」を開いて（開いていれば、そのまま）、項目を返す。 */
const actions = () => {
  const open = screen.queryByRole("menu", { name: "部品の操作" });
  if (!open) fireEvent.click(button("部品の操作"));
  return within(screen.getByRole("menu", { name: "部品の操作" })).getAllByRole("menuitem");
};
const choose = (label: string | RegExp) =>
  fireEvent.click(
    within(actions()[0]!.closest<HTMLElement>('[role="menu"]')!).getByRole("menuitem", {
      name: label,
    }),
  );
const adder = () => within(outline()).getByLabelText("部品を追加") as HTMLSelectElement;
const rootOf = (store: Store, container: string) =>
  [...store.getState().project.screens, ...store.getState().project.dialogs].find(
    (c) => c.id === container,
  )!.root;
const childIds = (store: Store, container: string, node: string) =>
  findNode(rootOf(store, container), node)!.children!.map((n) => n.id);
const selected = (store: Store) => {
  const s = store.getState().selection;
  return s?.kind === "node" ? s.node : s?.kind;
};
const past = (store: Store) => store.getState().history.past.length;
const notice = () => document.querySelector(".notice");
const noticeText = () => notice()?.querySelector(".notice-text")?.textContent ?? null;
const confirmText = () => screen.queryByRole("alertdialog")?.querySelector("p")?.textContent;
/** 確認のダイアログのボタン（プレビューの中のアプリにも、同じ名前のボタンがありうる）。 */
const inConfirm = (name: string) =>
  within(screen.getByRole("alertdialog")).getByRole("button", { name });
/** 木の行のうち、Tab で止まる行（tabindex="0"）の id。 */
const tabStops = () =>
  [...outline().querySelectorAll<HTMLElement>(".outline-row")]
    .filter((r) => r.tabIndex === 0)
    .map((r) => r.querySelector(".outline-id")!.textContent);
const focusedRow = () =>
  document.activeElement?.classList.contains("outline-row")
    ? document.activeElement.querySelector(".outline-id")!.textContent
    : null;

describe("部品のパネル: 「操作」のメニュー（移す・包む・複製・削除）", () => {
  /** 項目の文と、選べない理由（選べるものは undefined）。見終わったら閉じる。 */
  const shown = () => {
    const list = actions().map((item) => {
      const reason = item.querySelector(".menu-reason")?.textContent;
      expect(item.getAttribute("aria-disabled")).toBe(reason === undefined ? null : "true");
      const label = item.querySelector(".menu-label")?.textContent ?? item.textContent;
      return reason === undefined ? label : `${label}: ${reason}`;
    });
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    return list;
  };

  it("項目はいつも同じ並び。行き先の id を文に入れ、できないものには理由を出す", () => {
    renderAt("devices");
    pick("toDashboard");
    expect(shown()).toEqual([
      "前へ",
      "後ろへ: いちばん後ろです",
      "外へ出す（toolbar の後ろへ）",
      "前の Box の中へ: 前が Box ではありません",
      "次の Box の中へ: 次が Box ではありません",
      "Box で包む",
      "複製",
      "削除",
    ]);
    pick("title");
    expect(shown()).toEqual([
      "前へ: いちばん前です",
      "後ろへ",
      "外へ出す: これより外はありません",
      "前の Box の中へ: 前が Box ではありません",
      "次の Box（toolbar）の中へ",
      "Box で包む",
      "複製",
      "削除",
    ]);
    // いちばん上の部品でできるのは、削除だけ
    pick("page");
    expect(shown().map((text) => text!.split(": ")[1])).toEqual([
      ...Array<string>(7).fill("いちばん上の部品です"),
      undefined,
    ]);
  });

  it("外へ出して、前の Box の中へ戻せる。選択とフォーカスは、同じ部品・同じボタンに残る", () => {
    const store = renderAt("devices");
    pick("toDashboard");
    choose(/^外へ出す/);
    expect(childIds(store, "devices", "page")).toEqual([
      "title",
      "toolbar",
      "toDashboard",
      "table",
    ]);
    expect(childIds(store, "devices", "toolbar")).toEqual(["edit"]);
    expect(selected(store)).toBe("toDashboard");
    expect(document.activeElement).toBe(button("部品の操作"));
    // 項目は、移った先の場所のものに替わる
    choose("前の Box（toolbar）の中へ");
    expect(childIds(store, "devices", "page")).toEqual(["title", "toolbar", "table"]);
    expect(childIds(store, "devices", "toolbar")).toEqual(["edit", "toDashboard"]);
    expect(past(store)).toBe(2);
    expect(store.getState().history.past.at(-1)!.label).toBe("部品を移動");
  });

  it("次の Box の中へは先頭に入る。元に戻す 1 回で戻る", () => {
    const store = renderAt("devices");
    pick("title");
    choose(/^次の Box/);
    expect(childIds(store, "devices", "toolbar")).toEqual(["title", "edit", "toDashboard"]);
    act(() => store.getState().undo());
    expect(childIds(store, "devices", "page")).toEqual(["title", "toolbar", "table"]);
  });

  it("包む: 同じ場所に Box ができて、その中に入る（1 回の編集。元に戻す 1 回で戻る）。選んでいるのは包んだ部品のまま", () => {
    const store = renderAt("deviceDetail");
    pick("model");
    const before = childIds(store, "deviceDetail", "page");
    choose("Box で包む");
    expect(childIds(store, "deviceDetail", "page")[1]).toBe("box1");
    expect(childIds(store, "deviceDetail", "box1")).toEqual(["model"]);
    expect(selected(store)).toBe("model");
    expect(past(store)).toBe(1);
    // 包んだ部品は、外へ出せる
    expect(shown()[2]).toBe("外へ出す（box1 の後ろへ）");
    act(() => store.getState().undo());
    expect(childIds(store, "deviceDetail", "page")).toEqual(before);
  });

  it("複製: 中の部品・イベントごと、すぐ後ろに写しを作る。写しを選び、その行へ移る。元に戻す 1 回で戻る", () => {
    const store = renderAt("devices");
    pick("toolbar");
    choose("複製");
    expect(childIds(store, "devices", "page")).toEqual(["title", "toolbar", "toolbar2", "table"]);
    expect(childIds(store, "devices", "toolbar2")).toEqual(["edit2", "toDashboard2"]);
    const root = rootOf(store, "devices");
    expect(findNode(root, "edit2")!.events).toEqual(findNode(root, "edit")!.events);
    expect(selected(store)).toBe("toolbar2");
    expect(focusedRow()).toBe("toolbar2");
    expect(past(store)).toBe(1);
    expect(store.getState().history.past.at(-1)!.label).toBe("部品を複製");
    act(() => store.getState().undo());
    expect(childIds(store, "devices", "page")).toEqual(["title", "toolbar", "table"]);
  });

  it("削除: パネルの × と同じ決まり。消した後は、選び直した行へ移る", () => {
    const store = renderAt("deviceDetail");
    pick("model");
    choose("削除");
    expect(findNode(rootOf(store, "deviceDetail"), "model")).toBeUndefined();
    expect(noticeText()).toBe("model を削除しました（元に戻すで戻せます）");
    expect(focusedRow()).toBe("status");
    // 中に部品がある Box は、確かめる。「やめる」で、開いたボタンへ戻る
    pick("toolbar");
    choose("削除");
    expect(confirmText()).toContain("toolbar を削除しますか？");
    fireEvent.click(inConfirm("やめる"));
    expect(document.activeElement).toBe(button("部品の操作"));
  });
});

describe("部品のパネル: ↑ ↓ は、端といちばん上の部品では効かない", () => {
  /** 押せないと伝えているか（aria-disabled。フォーカスを持てるように、disabled にはしない）。 */
  const off = (name: string) => button(name).getAttribute("aria-disabled") === "true";

  it("先頭では ↑、末尾では ↓、いちばん上の部品ではどちらも押せない（disabled にはしない）", () => {
    renderAt("deviceDetail");
    pick("title");
    expect([off("部品を上へ"), off("部品を下へ")]).toEqual([true, false]);
    pick("model");
    expect([off("部品を上へ"), off("部品を下へ")]).toEqual([false, false]);
    // 押せるときは、属性そのものを付けない
    expect(button("部品を上へ").hasAttribute("aria-disabled")).toBe(false);
    pick("toolbar");
    expect([off("部品を上へ"), off("部品を下へ")]).toEqual([false, true]);
    pick("page");
    expect([off("部品を上へ"), off("部品を下へ")]).toEqual([true, true]);
    expect([button("部品を上へ").disabled, button("部品を下へ").disabled]).toEqual([false, false]);
  });

  it("端まで動かしても、フォーカスは押したボタンに残る。続けて押しても、何も起きない（逆向きに動かない・履歴も積まない）", () => {
    const store = renderAt("deviceDetail");
    pick("model");
    button("部品を上へ").focus();
    fireEvent.click(button("部品を上へ"));
    expect(childIds(store, "deviceDetail", "page").slice(0, 2)).toEqual(["model", "title"]);
    expect(off("部品を上へ")).toBe(true);
    expect(document.activeElement).toBe(button("部品を上へ"));
    expect(past(store)).toBe(1);
    // 「先頭まで上げる」つもりで多めに押しても、先頭のまま
    fireEvent.click(button("部品を上へ"));
    fireEvent.click(button("部品を上へ"));
    expect(childIds(store, "deviceDetail", "page").slice(0, 2)).toEqual(["model", "title"]);
    expect(document.activeElement).toBe(button("部品を上へ"));
    expect(past(store)).toBe(1);
  });

  it("いちばん上の部品では、↑ ↓ を押しても何も起きない", () => {
    const store = renderAt("deviceDetail");
    pick("page");
    fireEvent.click(button("部品を上へ"));
    fireEvent.click(button("部品を下へ"));
    expect(past(store)).toBe(0);
    expect(store.getState().notice).toBeNull();
  });
});

describe("部品を削除する（パネルの ×）", () => {
  it("遷移の無い葉は、すぐ消える。次の兄弟を選び、お知らせに戻し方を出す（元に戻すと消える）", () => {
    const store = renderAt("deviceDetail");
    pick("model");
    fireEvent.click(button("部品を削除"), { detail: 1 });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(findNode(rootOf(store, "deviceDetail"), "model")).toBeUndefined();
    expect(selected(store)).toBe("status");
    expect(noticeText()).toBe("model を削除しました（元に戻すで戻せます）");
    expect(notice()!.className).toContain("notice-info");
    act(() => store.getState().undo());
    expect(findNode(rootOf(store, "deviceDetail"), "model")).toBeTruthy();
    expect(noticeText()).toBeNull();
  });

  it("同じ位置の × を続けて押すと、続けて消せる（お知らせは最後の 1 件）", () => {
    const store = renderAt("deviceDetail");
    pick("model");
    fireEvent.click(button("部品を削除"), { detail: 1 });
    fireEvent.click(button("部品を削除"), { detail: 1 });
    fireEvent.click(button("部品を削除"), { detail: 1 });
    expect(childIds(store, "deviceDetail", "page")).toEqual([
      "title",
      "alarmsTitle",
      "alarms",
      "toolbar",
    ]);
    expect(selected(store)).toBe("alarmsTitle");
    expect(noticeText()).toBe("ipAddress を削除しました（元に戻すで戻せます）");
    expect(past(store)).toBe(3);
  });

  it("マウスで押してすぐ消えたときは、フォーカスを移さない。キーボードで押したときは、選び直した行へ移す", () => {
    renderAt("deviceDetail");
    pick("model");
    fireEvent.click(button("部品を削除"), { detail: 1 });
    expect(focusedRow()).toBeNull();
    // detail が 0 の click = Enter・Space で押した
    fireEvent.click(button("部品を削除"), { detail: 0 });
    expect(focusedRow()).toBe("ipAddress");
  });

  it("子を持つ・遷移が出ている部品は、一緒に消えるものの数を示して確かめる。「やめる」なら何も消えない", () => {
    const store = renderAt("deviceDetail");
    pick("toolbar");
    fireEvent.click(button("部品を削除"), { detail: 1 });
    expect(confirmText()).toBe(
      "toolbar を削除しますか？中の部品 2 個も消えます。ここから出ている遷移 2 本も消えます。（元に戻すで戻せます）",
    );
    expect(findNode(rootOf(store, "deviceDetail"), "toolbar")).toBeTruthy();
    fireEvent.click(inConfirm("やめる"));
    expect(findNode(rootOf(store, "deviceDetail"), "toolbar")).toBeTruthy();
    expect(past(store)).toBe(0);
    expect(noticeText()).toBeNull();
  });

  it("「削除する」で消える。前の兄弟を選び（次の兄弟が無いとき）、その行へフォーカスを移す", () => {
    const store = renderAt("deviceDetail");
    pick("toolbar");
    fireEvent.click(button("部品を削除"), { detail: 1 });
    fireEvent.click(inConfirm("削除する"), { detail: 1 });
    expect(findNode(rootOf(store, "deviceDetail"), "toolbar")).toBeUndefined();
    expect(selected(store)).toBe("alarms");
    expect(focusedRow()).toBe("alarms");
    expect(noticeText()).toBe(
      "toolbar と、中の部品 2 個・遷移 2 本を削除しました（元に戻すで戻せます）",
    );
    expect(past(store)).toBe(1);
  });

  it("いちばん上の部品は、中身が無くなることを言って確かめる。消した後は画面だけを選び、「部品を追加」へフォーカスを移す", () => {
    const store = renderAt("deviceDelete");
    pick("body");
    fireEvent.click(button("部品を削除"), { detail: 1 });
    expect(confirmText()).toBe(
      "body を削除しますか？中の部品 4 個も消えます。ここから出ている遷移 1 本も消えます。いちばん上の部品なので、このダイアログの中身が無くなります。（元に戻すで戻せます）",
    );
    fireEvent.click(inConfirm("削除する"));
    expect(rootOf(store, "deviceDelete")).toBeUndefined();
    expect(store.getState().selection).toEqual({ kind: "container", id: "deviceDelete" });
    expect(document.activeElement).toBe(adder());
    // 「削除する」を Enter で押したままにしても、繰り返しは、移った先の選ぶ欄に届かない（離すまで止める）
    expect(fireEvent.keyDown(adder(), { key: "Enter", repeat: true })).toBe(false);
    fireEvent.keyUp(adder(), { key: "Enter" });
    expect(fireEvent.keyDown(adder(), { key: "Enter", repeat: true })).toBe(true);
  });
});

describe("「＋ 部品を追加…」: 入る場所を出す", () => {
  const groups = () =>
    [...adder().querySelectorAll("optgroup")].map((g) => [
      g.label,
      [...g.querySelectorAll("option")].map((o) => o.value),
    ]);
  const TYPES = [
    "Box",
    "Text",
    "Button",
    "TextInput",
    "NumberInput",
    "Checkbox",
    "Select",
    "Table",
  ];

  it("組の見出しと title に、足した部品が入る場所を出す。選択肢は「型名（日本語）」", () => {
    renderAt("deviceDetail");
    expect(groups()).toEqual([["いちばん上（page）の末尾に入れる", TYPES]]);
    expect(adder().title).toBe("いちばん上（page）の末尾に入れる");
    expect([...adder().querySelectorAll("option")].map((o) => o.textContent)).toEqual([
      "＋ 部品を追加…",
      "Box（入れ物）",
      "Text（文字）",
      "Button（ボタン）",
      "TextInput（文字の入力）",
      "NumberInput（数値の入力）",
      "Checkbox（チェック）",
      "Select（選択）",
      "Table（表）",
    ]);
    pick("model");
    expect(groups()).toEqual([["model の後ろに置く", TYPES]]);
    pick("page");
    expect(groups()).toEqual([["page の中の末尾に入れる", TYPES]]);
    // いちばん上でない Box を選んでいるときだけ 2 組（2 組目の value だけ after: が付く）
    pick("toolbar");
    expect(groups()).toEqual([
      ["toolbar の中の末尾に入れる", TYPES],
      ["toolbar の後ろに置く", TYPES.map((t) => `after:${t}`)],
    ]);
    expect(adder().title).toBe("toolbar の中の末尾に入れる／toolbar の後ろに置く");
  });

  it("2 組目を選ぶと、選んでいる Box の後ろに入る。足した部品を選び、その行へフォーカスを移す", () => {
    const store = renderAt("devices");
    pick("toolbar");
    adder().focus();
    fireEvent.change(adder(), { target: { value: "after:Text" } });
    expect(childIds(store, "devices", "page")).toEqual(["title", "toolbar", "text1", "table"]);
    expect(selected(store)).toBe("text1");
    expect(focusedRow()).toBe("text1");
    expect(adder().value).toBe("");
    expect(past(store)).toBe(1);
    // 1 組目（型名のままの value）は、今までどおり Box の中の末尾
    pick("toolbar");
    fireEvent.change(adder(), { target: { value: "Button" } });
    expect(childIds(store, "devices", "toolbar")).toEqual(["edit", "toDashboard", "button1"]);
    expect(focusedRow()).toBe("button1");
  });

  it("中身の無い画面では、Box（page）から作ることを言う", () => {
    const store = renderAt("deviceDetail", (p) => removeNode(p, "deviceDetail", "page"));
    expect(groups()).toEqual([["Box（page）を作って、その中に入れる", TYPES]]);
    fireEvent.change(adder(), { target: { value: "Text" } });
    expect(rootOf(store, "deviceDetail")).toMatchObject({ id: "page", type: "Box" });
    expect(focusedRow()).toBe("text1");
  });

  it("弾かれた打ちかけを持ったまま足すと、お知らせに理由が出る（黙って捨てない）", () => {
    const store = renderAt("devices");
    pick("toDashboard");
    const id = within(panel()).getByLabelText("部品の id") as HTMLInputElement;
    id.focus();
    fireEvent.change(id, { target: { value: "edit" } });
    fireEvent.blur(id);
    expect(within(panel()).getByText('"edit" は既にあります')).toBeTruthy();
    fireEvent.change(adder(), { target: { value: "Text" } });
    expect(selected(store)).toBe("text1");
    expect(noticeText()).toBe('部品の id: "edit" は既にあります（変更していません）');
    expect(findNode(rootOf(store, "devices"), "toDashboard")).toBeTruthy();
  });
});

describe("中身の木: キーボードで使う", () => {
  const key = (id: string, init: KeyboardEventInit) => fireEvent.keyDown(row(id), init);

  it("Tab で止まる行は、いつも 1 つ（選んでいる部品。選んでいなければ、いちばん上の部品）", () => {
    const store = renderAt("deviceDetail");
    expect(tabStops()).toEqual(["page"]);
    pick("model");
    expect(tabStops()).toEqual(["model"]);
    // 選んでいた部品が無くなったら（元に戻すなど）、いちばん上の部品
    act(() => void store.getState().edit("消す", (d) => removeNode(d, "deviceDetail", "model")));
    expect(tabStops()).toEqual(["page"]);
    // イベントの説明の行は、Tab で止まらない（この画面には、イベントの説明の行がある）
    expect(outline().querySelectorAll(".outline-event").length).toBeGreaterThan(0);
    expect(outline().querySelectorAll(".outline-event[tabindex]")).toHaveLength(0);
  });

  it("↑ ↓ で隣の行を選んで、フォーカスも移す（入れ子の出入りもまたぐ）。端では何もしない", () => {
    const store = renderAt("devices");
    pick("title");
    row("title").focus();
    // 既定の動き（木のスクロール）は止める
    expect(key("title", { key: "ArrowDown" })).toBe(false);
    expect(selected(store)).toBe("toolbar");
    expect(focusedRow()).toBe("toolbar");
    key("toolbar", { key: "ArrowDown" });
    expect(focusedRow()).toBe("edit");
    key("edit", { key: "ArrowUp" });
    key("toolbar", { key: "ArrowUp" });
    key("title", { key: "ArrowUp" });
    expect(focusedRow()).toBe("page");
    expect(key("page", { key: "ArrowUp" })).toBe(false);
    expect(selected(store)).toBe("page");
    pick("table");
    row("table").focus();
    expect(key("table", { key: "ArrowDown" })).toBe(false);
    expect(selected(store)).toBe("table");
    expect(tabStops()).toEqual(["table"]);
  });

  it("Space で選ぶ。Enter で選んで、パネルの最初の欄へ移る（見出しの id の欄ではなく、本体の欄）", () => {
    const store = renderAt("deviceDetail");
    row("page").focus();
    expect(key("page", { key: " " })).toBe(false);
    expect(selected(store)).toBe("page");
    expect(focusedRow()).toBe("page");
    key("model", { key: "Enter" });
    expect(selected(store)).toBe("model");
    expect(document.activeElement).toBe(within(panel()).getByLabelText("文言（model）"));
    // 最初の欄が選ぶ欄の部品（Box の「並び」）
    key("toolbar", { key: "Enter" });
    expect(document.activeElement).toBe(within(panel()).getByLabelText("並び（toolbar）"));
  });

  it("Delete / Backspace で消す（パネルの × と同じ決まり）。消した後は、選び直した行へ移る", () => {
    const store = renderAt("deviceDetail");
    pick("model");
    row("model").focus();
    expect(key("model", { key: "Delete" })).toBe(false);
    expect(findNode(rootOf(store, "deviceDetail"), "model")).toBeUndefined();
    expect(focusedRow()).toBe("status");
    expect(noticeText()).toBe("model を削除しました（元に戻すで戻せます）");
    key("status", { key: "Backspace" });
    expect(focusedRow()).toBe("ipAddress");
    // 子を持つ部品は確かめる
    key("toolbar", { key: "Delete" });
    expect(confirmText()).toContain("toolbar を削除しますか？中の部品 2 個も消えます。");
    // 確認の「やめる」にフォーカスがある。やめると、元の行へ戻る
    expect(document.activeElement).toBe(inConfirm("やめる"));
    fireEvent.click(inConfirm("やめる"));
    expect(focusedRow()).toBe("ipAddress");
    key("toolbar", { key: "Delete" });
    fireEvent.click(inConfirm("削除する"));
    expect(findNode(rootOf(store, "deviceDetail"), "toolbar")).toBeUndefined();
    expect(focusedRow()).toBe("alarms");
  });

  it("押したままの繰り返し・修飾キーつき・変換中のキーでは、何もしない", () => {
    const store = renderAt("deviceDetail");
    pick("model");
    row("model").focus();
    const before = store.getState().project;
    for (const init of [
      { key: "Delete", repeat: true },
      { key: "Backspace", metaKey: true },
      { key: "Delete", ctrlKey: true },
      { key: "ArrowDown", ctrlKey: true },
      { key: "Delete", keyCode: 229 },
      { key: "Enter", isComposing: true },
    ])
      key("model", init);
    expect(store.getState().project).toBe(before);
    expect(selected(store)).toBe("model");
    expect(focusedRow()).toBe("model");
    // 修飾キーつきのキーは、既定の動き（ブラウザ・エディタのショートカット）を止めない
    expect(key("model", { key: "Backspace", metaKey: true })).toBe(true);
    // 行が扱わないキー（文字・Tab・PageDown など）も止めない
    expect(key("model", { key: "a" })).toBe(true);
    expect(key("model", { key: "PageDown" })).toBe(true);
    expect(key("model", { key: "Tab" })).toBe(true);
  });

  it("Enter を押したままにしても、移った先の欄は確定されない（欄に届く繰り返しを、離すまで止める）", () => {
    const store = renderAt("deviceDetail");
    row("model").focus();
    key("model", { key: "Enter" });
    const field = within(panel()).getByLabelText("文言（model）");
    expect(document.activeElement).toBe(field);
    // 繰り返しは移った先の欄に届くが、欄の Enter（確定してフォーカスを外す）まで届かない。既定の動きも止まる
    expect(fireEvent.keyDown(field, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(field, { key: "Enter", repeat: true })).toBe(false);
    expect(document.activeElement).toBe(field);
    // ほかのキーは止めない
    expect(fireEvent.keyDown(field, { key: "a", repeat: true })).toBe(true);
    // 離した後の Enter は、ふつうに欄を確定する（フォーカスが外れる）
    fireEvent.keyUp(field, { key: "Enter" });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(document.activeElement).toBe(document.body);
    expect(past(store)).toBe(0);
    // 最初の欄が選ぶ欄の部品でも同じ（繰り返しで一覧を開かない）
    row("toolbar").focus();
    key("toolbar", { key: "Enter" });
    const select = within(panel()).getByLabelText("並び（toolbar）");
    expect(fireEvent.keyDown(select, { key: "Enter", repeat: true })).toBe(false);
    expect(document.activeElement).toBe(select);
    // 離したのを取りこぼしても、押し直した Enter（繰り返しでない）は通す
    row("model").focus();
    key("model", { key: "Enter" });
    const again = within(panel()).getByLabelText("文言（model）");
    fireEvent.keyDown(again, { key: "Enter" });
    expect(document.activeElement).toBe(document.body);
  });

  it("Enter・Space の押したままの繰り返しでは、選ばない・パネルへ移らない（消した後に移った行へ届く繰り返し）", () => {
    const store = renderAt("deviceDetail");
    pick("model");
    row("status").focus();
    // 既定の動き（Space のスクロール）は止めるが、何もしない
    expect(key("status", { key: "Enter", repeat: true })).toBe(false);
    expect(key("status", { key: " ", repeat: true })).toBe(false);
    expect(selected(store)).toBe("model");
    expect(focusedRow()).toBe("status");
    // 繰り返しでない 1 回は効く
    key("status", { key: " " });
    expect(selected(store)).toBe("status");
  });

  it("id が重複した木（検証エラーの状態）でも、↑ ↓ は見えている順に 1 行ずつ進む", () => {
    // status の id を model にする（model が 2 つ。並びは page・title・model・model・ipAddress…）
    renderAt("deviceDetail", (p) => {
      findNode(p.screens.find((c) => c.id === "deviceDetail")!.root, "status")!.id = "model";
    });
    const rows = () => [...outline().querySelectorAll<HTMLElement>(".outline-row")];
    const at = () => rows().indexOf(document.activeElement as HTMLElement);
    fireEvent.click(rows()[2]!);
    rows()[2]!.focus();
    fireEvent.keyDown(rows()[2]!, { key: "ArrowDown" });
    expect(at()).toBe(3);
    // 2 つ目の重複から、先へ進める（id で探すと、1 つ目の次へ戻ってしまう）
    fireEvent.keyDown(rows()[3]!, { key: "ArrowDown" });
    expect(at()).toBe(4);
    fireEvent.keyDown(rows()[4]!, { key: "ArrowUp" });
    expect(at()).toBe(3);
    fireEvent.keyDown(rows()[3]!, { key: "ArrowUp" });
    expect(at()).toBe(2);
  });

  it("足した直後に元に戻すと、フォーカスは「部品を追加」へ戻る（行と一緒に消えて、body に落ちない）", () => {
    const store = renderAt("deviceDetail");
    pick("model");
    adder().focus();
    // 葉を選んでいるとき、足した部品はその後ろに入る（組は 1 つ。value は型名のまま）
    fireEvent.change(adder(), { target: { value: "Text" } });
    expect(childIds(store, "deviceDetail", "page").slice(0, 3)).toEqual([
      "title",
      "model",
      "text1",
    ]);
    expect(focusedRow()).toBe("text1");
    act(() => store.getState().undo());
    expect(findNode(rootOf(store, "deviceDetail"), "text1")).toBeUndefined();
    // 選んでいる部品が無い（画面だけ）ので、「部品を追加」へ
    expect(document.activeElement).toBe(adder());
    // やり直すと部品は戻るが、フォーカスは動かさない
    act(() => store.getState().redo());
    expect(findNode(rootOf(store, "deviceDetail"), "text1")).toBeDefined();
    expect(document.activeElement).toBe(adder());
  });

  it("行にフォーカスを置いたまま、別の Box へ移る変更（元に戻す・やり直す）があっても、フォーカスは選んでいる行に残る", () => {
    const store = renderAt("devices");
    pick("toDashboard");
    row("toDashboard").focus();
    // toolbar の中から page の下へ（行は、別の入れ物の下に作り直される）
    act(() => {
      store.getState().edit("部品を移動", (d) => applyMove(d, "devices", "toDashboard", "out"));
    });
    expect(childIds(store, "devices", "page")).toEqual([
      "title",
      "toolbar",
      "toDashboard",
      "table",
    ]);
    expect(focusedRow()).toBe("toDashboard");
    act(() => store.getState().undo());
    expect(childIds(store, "devices", "toolbar")).toEqual(["edit", "toDashboard"]);
    expect(focusedRow()).toBe("toDashboard");
    // ほかの所にあるフォーカスは奪わない
    const id = within(panel()).getByLabelText("部品の id") as HTMLInputElement;
    id.focus();
    act(() => store.getState().redo());
    expect(document.activeElement).toBe(id);
  });

  it("行の中の要素から来たキー・欄の中のキーでは、部品は消えない", () => {
    const store = renderAt("deviceDetail");
    pick("model");
    const before = store.getState().project;
    fireEvent.keyDown(row("model").querySelector(".outline-id")!, { key: "Delete" });
    const input = within(panel()).getByLabelText("文言（model）");
    fireEvent.keyDown(input, { key: "Backspace" });
    fireEvent.keyDown(input, { key: "Delete" });
    fireEvent.keyDown(adder(), { key: "Delete" });
    expect(store.getState().project).toBe(before);
  });
});

describe("テンプレートを適用: 置き換わる部品から出ている遷移の数を言う", () => {
  const applyButton = () => screen.getByRole("button", { name: "テンプレートを適用" });
  const apply = () => fireEvent.click(applyButton());

  it("遷移が出ていれば、その数を言う。出ていなければ言わない", () => {
    renderAt("devices");
    apply();
    expect(confirmText()).toContain(
      "がテンプレートで置き換わります。置き換わる部品から出ている遷移 3 本も消えます。続けますか？",
    );
    cleanup();
    renderAt("devices", (p) => {
      for (const id of ["edit", "toDashboard", "table"])
        updateNode(p, "devices", id, { events: {} });
    });
    apply();
    expect(confirmText()).toContain("がテンプレートで置き換わります。続けますか？");
  });

  it("「仮の部品（遷移）は残ります」と言うのは、残る仮の部品の遷移があるときだけ", () => {
    // 題材の機器一覧には、仮の部品が無い
    renderAt("devices");
    apply();
    expect(confirmText()).not.toContain("残ります");
    cleanup();
    // フローで遷移を 1 本引いた後（仮のボタンができる。テンプレートの操作ボタンの並びへ引き継がれる）
    renderAt("devices", (p) => void addTransition(p, "devices", "dashboard"));
    apply();
    expect(confirmText()).toContain(
      "置き換わる部品から出ている遷移 3 本も消えます。仮の部品（遷移）は残ります。続けますか？",
    );
  });

  it("本物の Box で包んだ仮の部品の遷移は引き継がれない: 数を言う（残る遷移が無ければ、「残ります」と言わない）", () => {
    // 中身の無い画面から遷移を引き（仮の page と仮のボタン btn1）、btn1 を「包む」（本物の box1 の中へ）
    const store = renderAt("devices", (p) => {
      addContainer(p, "screen", { id: "fresh", name: "新しい画面" });
      addTransition(p, "fresh", "devices");
      applyMove(p, "fresh", "btn1", "wrap");
    });
    act(() => store.getState().select({ kind: "container", id: "fresh" }));
    fireEvent.change(screen.getByLabelText("役割"), { target: { value: "detail" } });
    fireEvent.change(screen.getByLabelText("エンティティ"), { target: { value: "Device" } });
    apply();
    expect(confirmText()).toBe(
      "当てるテンプレート: 詳細（機器）\n「新しい画面」の中身（仮の部品でない部品 1 個: box1）がテンプレートで置き換わります。仮の部品の遷移 1 本も、引き継げずに消えます。続けますか？（元に戻すで戻せます）",
    );
  });

  it("「やめる」・Esc では何も変わらず、「置き換える」で置き換わる。どちらも、後は「テンプレートを適用」へ戻る", () => {
    const store = renderAt("devices");
    applyButton().focus();
    apply();
    fireEvent.click(inConfirm("やめる"));
    apply();
    // Esc は、ブラウザが dialog の cancel にして届ける
    fireEvent(screen.getByRole("alertdialog"), new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(past(store)).toBe(0);
    expect(document.activeElement).toBe(applyButton());
    apply();
    fireEvent.click(inConfirm("置き換える"));
    expect(document.activeElement).toBe(applyButton());
    expect(findNode(rootOf(store, "devices"), "toDashboard")).toBeUndefined();
    expect(notice()).toBeNull();
    expect(past(store)).toBe(1);
  });
});
