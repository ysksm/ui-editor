import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  addContainer,
  createEmptyProject,
  extractTransitions,
  findNode,
  type Project,
} from "@ui-editor/poc-model";
import { currentFrame } from "@ui-editor/poc-runtime";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { loadExample } from "../example";
import { restrictExample } from "../preview/restrict-example.test-util";
import { createEditorStore, EditorContext } from "../state/store";

afterEach(cleanup);

function renderScreen(project: Project = loadExample()) {
  const store = createEditorStore({ project, view: "screen" });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  return store;
}

/** 右の列: 部品を選んでいない間は、画面（ダイアログ）そのものの設定。 */
const settings = () => screen.getByRole("region", { name: /^(画面|ダイアログ)の設定$/ });
const outline = () => screen.getByRole("region", { name: "中身" });
const panel = () => screen.getByRole("region", { name: "部品の編集" });
const sample = () => screen.getByRole("region", { name: "この画面のプレビュー" });
const tool = (name: string) => within(sample()).getByRole("button", { name });
/** 中央を「動かす」・「選ぶ」にする。 */
const run = () => fireEvent.click(tool("動かす"));
const choose = () => fireEvent.click(tool("選ぶ"));
const heading = () => sample().querySelector("h3")!.textContent;
const list = () => screen.getByRole("navigation", { name: "画面とダイアログ" });
const outlineIds = () => [...outline().querySelectorAll(".outline-id")].map((e) => e.textContent);
/** 「＋ 部品を追加…」の一覧から、ボタンを足す（場所が 2 つあれば、先に出るほう）。 */
const addButton = () => {
  fireEvent.click(within(outline()).getByRole("button", { name: "部品を追加" }));
  fireEvent.click(screen.getAllByRole("option", { name: /^Button（/ })[0]!);
};

describe("画面ビュー", () => {
  it("中身の木と、表示するデータでその画面だけのプレビューを出す", () => {
    const store = renderScreen();
    act(() => store.getState().select({ kind: "container", id: "deviceEdit" }));
    expect((within(settings()).getByLabelText("役割") as HTMLSelectElement).value).toBe("form");
    const outline = screen.getByRole("region", { name: "中身" });
    expect(within(outline).getByText("save")).toBeTruthy();
    expect((within(sample()).getByLabelText("名前") as HTMLInputElement).value).toBe(
      "コアスイッチ A",
    );
    fireEvent.change(within(sample()).getByLabelText("表示するデータ"), {
      target: { value: "dev-004" },
    });
    expect((within(sample()).getByLabelText("名前") as HTMLInputElement).value).toBe("無線 AP 2F");
  });

  it("中身の無い画面に役割とエンティティを選んでテンプレートを当てる", () => {
    const store = renderScreen();
    act(() => {
      store
        .getState()
        .edit(
          "準備",
          (d) => void addContainer(d, "screen", { id: "alarms", name: "アラーム一覧" }),
        );
      store.getState().select({ kind: "container", id: "alarms" });
    });
    fireEvent.change(within(settings()).getByLabelText("役割"), { target: { value: "list" } });
    fireEvent.change(within(settings()).getByLabelText("エンティティ"), {
      target: { value: "Alarm" },
    });
    fireEvent.click(within(settings()).getByRole("button", { name: "テンプレートを適用" }));
    const s = store.getState().project.screens.at(-1)!;
    expect(s).toMatchObject({ kind: "list", entity: "Alarm" });
    // 入れ子のエンティティの一覧は、全機器のアラームを並べる
    expect(within(sample()).getAllByRole("row")).toHaveLength(11);
  });

  it("仮の部品でない中身があれば、置き換える前に確かめる", () => {
    const store = renderScreen();
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    fireEvent.change(within(settings()).getByLabelText("役割"), { target: { value: "detail" } });
    fireEvent.click(within(settings()).getByRole("button", { name: "テンプレートを適用" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toMatch(/仮の部品でない部品 \d+ 個/);
    fireEvent.click(within(dialog).getByRole("button", { name: "やめる" }));
    expect(store.getState().project.screens[1]!.kind).toBe("list");
  });
});

describe("画面ビュー: 三分割", () => {
  it("左に一覧と中身、中央にプレビュー、右に選んだものの設定を、この順（プレビューは最後）に置く", () => {
    const store = renderScreen();
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    const before = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const order = [list(), outline(), settings(), sample()];
    for (const [i, el] of order.slice(1).entries()) expect(before(order[i]!, el)).toBe(true);
    expect(settings().getAttribute("aria-label")).toBe("画面の設定");
    // 部品を選ぶと、右が部品の編集に替わる。画面の名前を押すと、画面の設定に戻る
    fireEvent.click(within(outline()).getByText("table"));
    expect(screen.queryByRole("region", { name: "画面の設定" })).toBeNull();
    expect(before(outline(), panel()) && before(panel(), sample())).toBe(true);
    fireEvent.click(within(sample()).getByRole("button", { name: "機器一覧" }));
    expect(store.getState().selection).toEqual({ kind: "container", id: "devices" });
    expect(screen.queryByRole("region", { name: "部品の編集" })).toBeNull();
    act(() => store.getState().select({ kind: "container", id: "deviceEdit" }));
    expect(settings().getAttribute("aria-label")).toBe("ダイアログの設定");
    expect(within(settings()).getByLabelText("パラメータ deviceId の参照先")).toBeTruthy();
  });

  it("左右の列の幅は仕切りで変える（キーでも）。片方を変えても、もう片方はそのまま", () => {
    const store = renderScreen();
    const left = screen.getByRole("separator", { name: "左の列の幅" });
    const right = screen.getByRole("separator", { name: "右の列の幅" });
    const view = document.querySelector<HTMLElement>(".screen-view")!;
    const widths = () =>
      ["--outline-width", "--inspector-width"].map((k) => view.style.getPropertyValue(k));
    expect(widths()).toEqual(["240px", "340px"]);
    for (const sep of [left, right])
      for (const id of sep.getAttribute("aria-controls")!.split(" "))
        expect(document.getElementById(id)).toBeTruthy();
    fireEvent.keyDown(left, { key: "ArrowRight" });
    expect(widths()).toEqual(["256px", "340px"]);
    fireEvent.keyDown(right, { key: "ArrowLeft" });
    expect(widths()).toEqual(["256px", "356px"]);
    expect(store.getState()).toMatchObject({ outlineWidth: 256, inspectorWidth: 356 });
    fireEvent.doubleClick(left);
    fireEvent.doubleClick(right);
    expect(widths()).toEqual(["240px", "340px"]);
    // いちばん狭い幅より狭くはしない
    fireEvent.keyDown(left, { key: "Home" });
    fireEvent.keyDown(left, { key: "ArrowLeft" });
    expect(widths()).toEqual(["200px", "340px"]);
  });

  it("部品を選び直しても、画面を替えても、中央は作り直さない（同じ画面のスクロールが残る）", () => {
    const store = renderScreen();
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    const scroll = () => sample().querySelector(".preview-scroll");
    const first = [sample(), scroll()];
    fireEvent.click(within(outline()).getByText("table"));
    fireEvent.click(within(outline()).getByText("edit"));
    expect([sample(), scroll()]).toEqual(first);
    act(() => store.getState().select({ kind: "container", id: "deviceDetail" }));
    expect(sample()).toBe(first[0]);
    // 別の画面は、先頭から見せる
    expect(scroll()).not.toBe(first[1]);
  });
});

describe("画面ビュー: 選ぶ｜動かす", () => {
  const pressed = () =>
    ["選ぶ", "動かす"].filter((name) => tool(name).getAttribute("aria-pressed") === "true");
  const shown = () => sample().querySelector(".pv-frame-name")!.textContent;

  it("「選ぶ」の間は、中を押すとその部品を選ぶ。「動かす」にすると、押すとアプリが動く", () => {
    const store = renderScreen();
    fireEvent.click(within(list()).getByRole("button", { name: /機器一覧/ }));
    expect(pressed()).toEqual(["選ぶ"]);
    fireEvent.click(tool("ダッシュボードへ"));
    expect(shown()).toBe("機器一覧");
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "devices",
      node: "toDashboard",
    });
    expect(panel().textContent).toContain("文言");

    run();
    expect(pressed()).toEqual(["動かす"]);
    fireEvent.click(tool("ダッシュボードへ"));
    expect(shown()).toBe("ダッシュボード");
    // 動かしても、編集しているもの（選択・右の設定）は変わらない
    expect(store.getState().selection).toMatchObject({ node: "toDashboard" });
    expect(heading()).toContain("機器一覧");
  });

  it("「選ぶ」に戻しても、動かした状態のまま残る。「最初の状態に戻す」で、開いた直後に戻る", () => {
    const store = renderScreen();
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    const radio = () => within(sample()).getByLabelText("dev-002 を選ぶ") as HTMLInputElement;
    expect(within(sample()).queryByText("動かした状態のまま")).toBeNull();
    run();
    fireEvent.click(radio());
    choose();
    expect(radio().checked).toBe(true);
    expect(within(sample()).getByText("動かした状態のまま")).toBeTruthy();
    // もう一度動かすと、続きから
    run();
    expect(radio().checked).toBe(true);
    choose();
    fireEvent.click(tool("最初の状態に戻す"));
    expect(radio().checked).toBe(false);
    expect(within(sample()).queryByText("動かした状態のまま")).toBeNull();
    // 編集の「やり直す」（ヘッダー）と紛れる名前のボタンを、ほかに置かない
    expect(screen.getAllByRole("button", { name: /やり直す/ })).toHaveLength(1);
  });

  it("「動かす」の道具: 戻る・最初から・データ・ログ。「表示するデータ」は「選ぶ」の間だけ", () => {
    const store = renderScreen();
    act(() => store.getState().select({ kind: "container", id: "deviceDetail" }));
    const names = () =>
      [...sample().querySelectorAll(".canvas-tools button")].map((b) => b.textContent);
    expect(names()).toEqual(["選ぶ", "動かす"]);
    expect(within(sample()).getByLabelText("表示するデータ")).toBeTruthy();
    run();
    expect(names()).toEqual([
      "選ぶ",
      "動かす",
      "← 戻る",
      "最初から",
      "データをリセット",
      "サンプルデータにする",
      "ログ（0）",
    ]);
    expect(within(sample()).queryByLabelText("表示するデータ")).toBeNull();
    for (const b of sample().querySelectorAll<HTMLButtonElement>(".canvas-tools button"))
      expect(b.title).not.toBe("");
    // 戻る: 進んでいない間は押せない
    const goBack = () => tool("戻る") as HTMLButtonElement;
    expect(goBack().disabled).toBe(true);
    fireEvent.click(tool("一覧へ戻る"));
    expect(shown()).toBe("機器一覧");
    expect(goBack().disabled).toBe(false);
    fireEvent.click(goBack());
    expect(shown()).toBe("機器詳細");
    fireEvent.click(tool("一覧へ戻る"));
    fireEvent.click(tool("最初から"));
    expect(shown()).toBe("機器詳細");
    expect(goBack().disabled).toBe(true);
  });

  it("Esc で「選ぶ」に戻す。打ちかけの欄にいる間とモーダルが開いている間は戻さない", () => {
    const store = renderScreen();
    fireEvent.click(within(outline()).getByText("title"));
    run();
    const label = within(panel()).getByLabelText("文言（title）");
    label.focus();
    fireEvent.change(label, { target: { value: "打ちかけ" } });
    fireEvent.keyDown(label, { key: "Escape" });
    expect(store.getState().running).toBe(true);
    act(() => store.getState().requestConfirm("確かめる", "はい", () => {}));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(store.getState().running).toBe(true);
    act(() => store.getState().closeConfirm());
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(pressed()).toEqual(["選ぶ"]);
  });

  it("ヘッダーの「▶ プレビュー」は、中央を「動かす」にする（右の区画は出さない）。キーボードならフォーカスも移す", () => {
    const store = renderScreen();
    const toggle = screen.getByRole("button", { name: "▶ プレビュー" }) as HTMLButtonElement;
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle, { detail: 1 });
    expect(pressed()).toEqual(["動かす"]);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(document.body);
    expect(screen.queryByRole("complementary", { name: "プレビュー" })).toBeNull();
    fireEvent.click(toggle, { detail: 1 });
    expect(pressed()).toEqual(["選ぶ"]);
    fireEvent.click(toggle, { detail: 0 });
    expect(document.activeElement).toBe(tool("動かす"));
    // 画面が 1 つも無ければ、動かすものが無い
    act(() => store.getState().replaceProject(createEmptyProject(), null));
    expect(toggle.disabled).toBe(true);
    act(() => store.getState().setView("er"));
    expect(toggle.disabled).toBe(false);
  });

  it("動かしたアプリは、ほかのビューの区画と同じもの（行き来しても続きから）", () => {
    const store = renderScreen();
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    run();
    fireEvent.click(within(sample()).getByLabelText("dev-003 を選ぶ"));
    act(() => store.getState().setView("flow"));
    fireEvent.click(screen.getByRole("button", { name: "▶ プレビュー" }));
    const pane = screen.getByRole("complementary", { name: "プレビュー" });
    const inPane = within(pane).getByLabelText("dev-003 を選ぶ") as HTMLInputElement;
    expect(inPane.checked).toBe(true);
    fireEvent.click(within(pane).getByLabelText("dev-004 を選ぶ"));
    act(() => store.getState().setView("screen"));
    expect(screen.queryByRole("complementary", { name: "プレビュー" })).toBeNull();
    const radio = within(sample()).getByLabelText("dev-004 を選ぶ") as HTMLInputElement;
    expect(radio.checked).toBe(true);
  });

  it("ボタンが自分の操作で消えたら、フォーカスを「選ぶ｜動かす」の今のほうへ移す", () => {
    const store = renderScreen();
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    run();
    fireEvent.click(tool("ダッシュボードへ"));
    choose();
    const back = tool("編集中の画面に戻る");
    back.focus();
    fireEvent.click(back);
    expect(back.isConnected).toBe(false);
    expect(document.activeElement).toBe(tool("選ぶ"));
    // 「動かす」の道具にフォーカスがあるときの Esc も同じ
    run();
    tool("最初から").focus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(document.activeElement).toBe(tool("選ぶ"));
  });
});

describe("画面ビュー: 中身の木", () => {
  it("行は id と要約の全文を title に持ち、イベントの説明を押すとその部品を選ぶ", () => {
    const store = renderScreen();
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    const id = within(outline()).getByText("table");
    expect(id.title).toBe("table");
    const row = id.closest(".outline-row") as HTMLElement;
    const summary = row.querySelector(".outline-summary") as HTMLElement;
    expect(summary.textContent).not.toBe("");
    expect(summary.title).toBe(summary.textContent);
    const event = row.parentElement!.querySelector(":scope > .outline-event") as HTMLElement;
    expect(event.textContent).toBe("行を押したとき → 機器詳細");
    expect(event.title).toMatch(/^行を押したとき\n1\. 画面遷移 → 機器詳細（deviceId = /);

    fireEvent.click(event);
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "devices",
      node: "table",
    });
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(within(panel()).getByLabelText("部品の id")).toBeTruthy();
  });

  it("選んだ・足した・動かした部品の行を見える位置へ送る（文言の編集では送らない）。一覧と中央も、選んだものを見せる", () => {
    // jsdom には scrollIntoView が無いので、呼ばれたものを記録するものを一時的に置く
    const sent: (string | null | undefined)[] = [];
    const listed: (string | null | undefined)[] = [];
    const shown: (string | null)[] = [];
    const proto = Element.prototype as { scrollIntoView?: unknown };
    proto.scrollIntoView = function (this: Element, options: unknown) {
      expect(options).toMatchObject({ block: "nearest" });
      if (this.matches(".container-item")) listed.push(this.querySelector("code")?.textContent);
      else if (sample().contains(this)) shown.push(this.getAttribute("data-node"));
      else if (outline().contains(this)) sent.push(this.querySelector(".outline-id")?.textContent);
    };
    try {
      const store = renderScreen();
      act(() => store.getState().select({ kind: "container", id: "deviceDetail" }));
      expect(sent).toEqual([]);
      fireEvent.click(within(outline()).getByText("toolbar"));
      expect(sent).toEqual(["toolbar"]);
      addButton();
      expect(sent).toEqual(["toolbar", "button1"]);

      const label = within(panel()).getByLabelText("文言（button1）");
      fireEvent.change(label, { target: { value: "設定へ" } });
      fireEvent.blur(label);
      expect(sent).toEqual(["toolbar", "button1"]);

      fireEvent.click(within(panel()).getByRole("button", { name: "部品を上へ" }));
      expect(sent).toEqual(["toolbar", "button1", "button1"]);

      // 別の画面の部品を選んでも、開いた画面でその行へ送る
      act(() => store.getState().select({ kind: "node", container: "devices", node: "table" }));
      expect(sent).toEqual(["toolbar", "button1", "button1", "table"]);
      expect(listed).toEqual(["dashboard", "deviceDetail", "devices"]);
      expect(shown).toEqual(["toolbar", "button1", "table"]);
      // 中央を押して選んだときは、中央は動かさない（木の行は見せる）
      fireEvent.click(tool("ダッシュボードへ"));
      expect(sent.at(-1)).toBe("toDashboard");
      expect(shown).toEqual(["toolbar", "button1", "table"]);
    } finally {
      delete proto.scrollIntoView;
    }
  });

  it("中身の無い画面では、「＋ 部品を追加…」で手で組む入口を案内する", () => {
    const empty = createEmptyProject();
    addContainer(empty, "screen", { id: "home", name: "ホーム" });
    const store = renderScreen(empty);
    expect(outline().textContent).toContain("上の「＋ 部品を追加…」で部品を足すか");
    // エンティティが無い間は、テンプレートを使う条件を先に書く
    expect(outline().textContent).toContain(
      "テンプレートは、ER ビューでエンティティを作ると使えます",
    );
    expect(settings().textContent).toContain(
      "テンプレートは、ER ビューでエンティティを作ると使えます",
    );
    expect(settings().textContent).toContain("「中身」の「＋ 部品を追加…」で足すと");
    expect(sample().textContent).toContain("画面ビューの「＋ 部品を追加…」で部品を足すか");

    // 案内のとおりに足せる
    addButton();
    expect(outlineIds()).toEqual(["page", "button1"]);
    expect(store.getState().selection).toMatchObject({ kind: "node", node: "button1" });
  });

  it("エンティティがあれば、中身の無い画面でテンプレートも案内する", () => {
    const store = renderScreen();
    act(() => {
      store
        .getState()
        .edit(
          "準備",
          (d) => void addContainer(d, "screen", { id: "alarms", name: "アラーム一覧" }),
        );
      store.getState().select({ kind: "container", id: "alarms" });
    });
    expect(outline().textContent).toContain(
      "右の設定で役割とエンティティを選んでテンプレートを適用するか、フロー図で遷移を引いてください。",
    );
    expect(outline().textContent).toContain("上の「＋ 部品を追加…」で部品を足すか");
    expect(settings().textContent).not.toContain("ER ビューでエンティティを作ると使えます");
  });
});

describe("画面ビュー: 開く場所とプレビューとの連動", () => {
  const viewNav = () => screen.getByRole("navigation", { name: "ビュー" });
  const go = (name: string) => fireEvent.click(within(viewNav()).getByRole("button", { name }));
  const selectedRow = () => outline().querySelector(".outline-row.selected .outline-id");

  it("ほかのビューで別のものを選んで戻っても、編集していた画面と部品を開く", () => {
    const store = renderScreen();
    fireEvent.click(within(list()).getByRole("button", { name: /機器詳細/ }));
    fireEvent.click(within(outline()).getByText("status"));
    expect(panel().textContent).toContain("文言");
    // データで別のものを選ぶ → 戻る
    go("データ");
    act(() => store.getState().select({ kind: "data", entity: "Alarm" }));
    go("画面");
    expect(heading()).toContain("機器詳細");
    expect(selectedRow()?.textContent).toBe("status");
    expect(panel().textContent).toContain("文言");
    // ER で別のものを選ぶ → 戻る
    go("ER");
    act(() => store.getState().select({ kind: "entity", id: "Alarm" }));
    go("画面");
    expect(heading()).toContain("機器詳細");
    expect(selectedRow()?.textContent).toBe("status");
    // フローで何も選んでいない → 戻る
    go("フロー");
    act(() => store.getState().select(null));
    go("画面");
    expect(heading()).toContain("機器詳細");
    expect(selectedRow()?.textContent).toBe("status");
  });

  it("フローで遷移を選んで戻ると、遷移元の画面とトリガーの部品を開く。画面を選んで戻ると、その画面", () => {
    const store = renderScreen();
    fireEvent.click(within(list()).getByRole("button", { name: /機器詳細/ }));
    const t = extractTransitions(store.getState().project).find(
      (x) => x.from === "devices" && x.node === "edit",
    )!;
    go("フロー");
    act(() => store.getState().select({ kind: "transition", key: t.key }));
    go("画面");
    expect(heading()).toContain("機器一覧");
    expect(selectedRow()?.textContent).toBe("edit");
    go("フロー");
    act(() => store.getState().select({ kind: "container", id: "deviceDelete" }));
    go("画面");
    expect(heading()).toContain("削除の確認");
    expect(selectedRow()).toBeNull();
  });

  it("フローで、開いていた画面そのものを選んで戻っても、選んでいた部品が残る。画面ビューの一覧で同じ画面を選び直すと外れる", () => {
    const store = renderScreen();
    fireEvent.click(within(list()).getByRole("button", { name: /機器詳細/ }));
    fireEvent.click(within(outline()).getByText("status"));
    // フローで同じ画面（図のノード）を選ぶ → 戻る: 部品は残る
    go("フロー");
    act(() => store.getState().select({ kind: "container", id: "deviceDetail" }));
    go("画面");
    expect(heading()).toContain("機器詳細");
    expect(selectedRow()?.textContent).toBe("status");
    expect(panel().textContent).toContain("文言");
    // 選択そのもの（フローで選んだ画面）は書き換えない。画面ビューが覚えている場所が、部品を持ったまま
    expect(store.getState().selection).toEqual({ kind: "container", id: "deviceDetail" });
    expect(store.getState().screenPlace).toEqual({ container: "deviceDetail", node: "status" });
    // 区画の「画面ビューで開く」・フローの「画面ビューで開く」（openInScreenView に部品なし）も同じ。こちらは選択も部品にする
    go("フロー");
    act(() => store.getState().openInScreenView("deviceDetail"));
    expect(store.getState().view).toBe("screen");
    expect(selectedRow()?.textContent).toBe("status");
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "deviceDetail",
      node: "status",
    });
    // 画面ビューの一覧で、開いている画面をもう一度選ぶと、部品の選択が外れる（今までどおり）
    fireEvent.click(within(list()).getByRole("button", { name: /機器詳細/ }));
    expect(heading()).toContain("機器詳細");
    expect(selectedRow()).toBeNull();
    // 外した後でフローの同じ画面を選んで戻っても、外れたまま
    go("フロー");
    act(() => store.getState().select({ kind: "container", id: "deviceDetail" }));
    go("画面");
    expect(selectedRow()).toBeNull();
    // 別の画面を選んで戻ると、その画面（部品なし）
    fireEvent.click(within(outline()).getByText("status"));
    go("フロー");
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    go("画面");
    expect(heading()).toContain("機器一覧");
    expect(selectedRow()).toBeNull();
  });

  it("覚えた部品・画面が無くなっていたら、画面だけ・先頭の画面を開く", () => {
    const store = renderScreen();
    fireEvent.click(within(list()).getByRole("button", { name: /機器詳細/ }));
    fireEvent.click(within(outline()).getByText("status"));
    go("データ");
    act(() => {
      store.getState().select({ kind: "data", entity: "Alarm" });
      store.getState().edit("部品を消す", (d) => {
        const root = d.screens.find((x) => x.id === "deviceDetail")!.root!;
        root.children = root.children!.filter((n) => n.id !== "status");
      });
    });
    go("画面");
    expect(heading()).toContain("機器詳細");
    expect(selectedRow()).toBeNull();
    go("データ");
    act(() =>
      store.getState().edit("画面を消す", (d) => {
        d.screens = d.screens.filter((x) => x.id !== "deviceDetail");
      }),
    );
    go("画面");
    expect(heading()).toContain("ダッシュボード");
  });

  it("「動かす」は、編集中のダイアログを、表示するデータで開いた所から始める。一覧に、今いる場所の印を出す", () => {
    const store = renderScreen();
    fireEvent.click(within(list()).getByRole("button", { name: /削除の確認/ }));
    fireEvent.change(within(sample()).getByLabelText("表示するデータ"), {
      target: { value: "dev-003" },
    });
    expect(list().querySelector(".here-mark")).toBeNull();
    run();
    const runtime = store.getState().runtime!;
    expect(runtime.history).toEqual([]);
    expect(currentFrame(runtime)).toMatchObject({
      container: "deviceDelete",
      params: { deviceId: "dev-003" },
    });
    expect(within(sample()).getByRole("dialog", { name: "削除の確認" }).textContent).toContain(
      "エッジルーター 1F",
    );
    // 一覧の印は文字ではない（ボタンの名前にも混ざらない）
    const marks = [...list().querySelectorAll(".here-mark")];
    expect(marks).toHaveLength(1);
    expect(marks[0]!.closest("button")!.textContent).toContain("削除の確認");
    expect(marks[0]!.textContent).toBe("");
    expect(marks[0]!.getAttribute("aria-hidden")).toBe("true");
    // 開いた直後の状態に戻すと、印も消える
    choose();
    fireEvent.click(tool("最初の状態に戻す"));
    expect(list().querySelector(".here-mark")).toBeNull();
  });

  it("中央の帯の「この画面を編集」で、動かして進んだ先の画面・ダイアログを編集する（表示はそのまま、「選ぶ」に戻る）", () => {
    const store = renderScreen();
    fireEvent.click(within(list()).getByRole("button", { name: /機器詳細/ }));
    expect(within(sample()).queryByRole("button", { name: /を編集$/ })).toBeNull();
    run();
    fireEvent.click(tool("削除"));
    fireEvent.click(tool("このダイアログを編集"));
    expect(heading()).toContain("削除の確認");
    expect(store.getState()).toMatchObject({
      running: false,
      selection: { kind: "container", id: "deviceDelete" },
    });
    // 下の画面も、開いたまま見えている
    expect(within(sample()).getByRole("region", { name: "画面: 機器詳細" })).toBeTruthy();
    expect(within(sample()).getByRole("dialog", { name: "削除の確認" })).toBeTruthy();
    // フォーカスは、開いたダイアログの木へ移る
    expect(document.activeElement).toBe(outline().querySelector(".outline-row"));
    // ダイアログの中を押すと、その部品を選ぶ（木の行へフォーカスも移る）。枠は、ダイアログの中だけ
    fireEvent.click(tool("削除する"));
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "deviceDelete",
      node: "ok",
    });
    expect(selectedRow()?.textContent).toBe("ok");
    expect(document.activeElement).toBe(outline().querySelector(".outline-row.selected"));
    const mark = [...sample().querySelectorAll<HTMLElement>(".pv-mark-selected")];
    expect(mark.map((m) => m.dataset.label)).toEqual(["Button ok"]);
    expect(mark[0]!.closest(".preview-dialog")).toBeTruthy();
  });

  it("「＋ 画面」「＋ ダイアログ」は一覧（nav）の外にあり、足した画面・ダイアログをそのまま開く", () => {
    const store = renderScreen(createEmptyProject());
    // 空のプロジェクト: 案内と、作るためのボタン
    expect(screen.getByText(/左の「＋ 画面」「＋\s*ダイアログ」で作ると/)).toBeTruthy();
    expect(within(list()).queryAllByRole("button")).toHaveLength(0);
    const addArea = list().parentElement!.querySelector<HTMLElement>(".container-add")!;
    expect(list().contains(addArea)).toBe(false);
    fireEvent.click(within(addArea).getByRole("button", { name: "＋ 画面" }));
    expect(store.getState().project.screens).toHaveLength(1);
    expect(heading()).toContain(store.getState().project.screens[0]!.name);
    fireEvent.click(within(addArea).getByRole("button", { name: "＋ ダイアログ" }));
    expect(store.getState().project.dialogs).toHaveLength(1);
    expect(heading()).toContain(store.getState().project.dialogs[0]!.name);
    expect(store.getState().selection).toEqual({
      kind: "container",
      id: store.getState().project.dialogs[0]!.id,
    });
    // 一覧の中のボタンは、画面・ダイアログの項目だけ
    expect(within(list()).getAllByRole("button")).toHaveLength(2);
    // 元に戻せる（プロジェクトの編集として積まれる）
    expect(store.getState().history.past).toHaveLength(2);
  });

  it("木で選んだ部品に、中央で枠を出す（「動かす」の間も）。別の画面を表示している間は出さない", () => {
    renderScreen();
    fireEvent.click(within(list()).getByRole("button", { name: /機器一覧/ }));
    const marks = () => [...sample().querySelectorAll<HTMLElement>(".pv-mark-selected")];
    expect(marks()).toHaveLength(0);
    fireEvent.click(within(outline()).getByText("toDashboard"));
    expect(marks()).toHaveLength(1);
    // ラベルは DOM の文字にしない（data-label を CSS の ::before で出す）
    expect(marks()[0]!.dataset.label).toBe("Button toDashboard");
    expect(marks()[0]!.textContent).toBe("");
    expect(marks()[0]!.closest(".pv-marks")!.getAttribute("aria-hidden")).toBe("true");
    run();
    expect(marks()).toHaveLength(1);
    fireEvent.click(tool("ダッシュボードへ"));
    expect(marks()).toHaveLength(0);
    choose();
    fireEvent.click(tool("編集中の画面に戻る"));
    expect(marks()).toHaveLength(1);
    // 選択を外すと消える
    fireEvent.click(within(list()).getByRole("button", { name: /機器一覧/ }));
    expect(marks()).toHaveLength(0);
  });
});

describe("画面ビュー: この画面のプレビューの鮮度と手応え", () => {
  const bands = () => [...sample().querySelectorAll<HTMLElement>(".preview-band")];
  const shown = (name: string) => within(sample()).getByRole("region", { name });
  const open = (store: ReturnType<typeof renderScreen>, id: string) =>
    act(() => store.getState().select({ kind: "container", id }));
  /** 木で部品を選び、パネルで文言を直して確定する。 */
  const relabel = (node: string, value: string) => {
    fireEvent.click(within(outline()).getByText(node));
    const label = within(panel()).getByLabelText(`文言（${node}）`);
    fireEvent.change(label, { target: { value } });
    fireEvent.blur(label);
  };

  it("行を選んでから木の部品の文言を変えても、プレビューの選択が残る（実行状態を作り直さない）", () => {
    const store = renderScreen();
    open(store, "devices");
    run();
    const radio = () => within(sample()).getByLabelText("dev-002 を選ぶ") as HTMLInputElement;
    const edit = () => within(sample()).getByRole("button", { name: "編集" }) as HTMLButtonElement;
    fireEvent.click(radio());
    expect(edit().disabled).toBe(false);
    relabel("toDashboard", "ダッシュボードへ戻る");
    // 直した文言はプレビューに出て、選択と「編集」の押せる状態は残る
    expect(within(sample()).getByRole("button", { name: "ダッシュボードへ戻る" })).toBeTruthy();
    expect(radio().checked).toBe(true);
    expect(edit().disabled).toBe(false);
    // 元に戻す・やり直す（文言だけ）でも残る
    fireEvent.click(screen.getByRole("button", { name: "↶ 元に戻す" }));
    expect(within(sample()).getByRole("button", { name: "ダッシュボードへ" })).toBeTruthy();
    expect(radio().checked).toBe(true);
    // 選択の枠は、作り直さなくても選んだ部品に付いている
    expect(sample().querySelectorAll(".pv-mark-selected")).toHaveLength(1);
  });

  it("入力中の値・開いたダイアログも、部品の編集では消えない", () => {
    const store = renderScreen();
    open(store, "deviceEdit");
    run();
    const name = () => within(sample()).getByLabelText("名前") as HTMLInputElement;
    fireEvent.change(name(), { target: { value: "打ちかけの名前" } });
    relabel("save", "保存する");
    expect(within(sample()).getByRole("button", { name: "保存する" })).toBeTruthy();
    expect(name().value).toBe("打ちかけの名前");
  });

  it("サンプルデータを変えると、すぐ出る。動かして変えたデータがあれば、差し替えずに帯で知らせる（「読み直す」で取り込む）", () => {
    const store = renderScreen();
    open(store, "devices");
    const model = (value: string) =>
      act(() => {
        store.getState().edit("型番を変更", (d) => void (d.data.Device![0]!.model = value));
      });
    model("CS-9000X");
    expect(within(sample()).getByText("CS-9000X")).toBeTruthy();
    // 動かしても、データを変えていなければ、選択を残したまま差し替わる
    run();
    fireEvent.click(within(sample()).getByLabelText("dev-002 を選ぶ"));
    model("CS-9000Y");
    expect(within(sample()).getByText("CS-9000Y")).toBeTruthy();
    expect((within(sample()).getByLabelText("dev-002 を選ぶ") as HTMLInputElement).checked).toBe(
      true,
    );
    expect(bands()).toHaveLength(0);
    // 動かして変えたデータがあるとき
    fireEvent.click(tool("編集"));
    fireEvent.change(within(sample()).getByLabelText("名前"), { target: { value: "直した名前" } });
    fireEvent.click(tool("保存"));
    model("CS-9000Z");
    expect(within(sample()).queryByText("CS-9000Z")).toBeNull();
    expect(within(sample()).getByText("直した名前")).toBeTruthy();
    expect(bands()).toHaveLength(1);
    choose();
    expect(bands()).toHaveLength(1);
    fireEvent.click(tool("読み直す"));
    expect(within(sample()).getByText("CS-9000Z")).toBeTruthy();
    expect(within(sample()).queryByText("直した名前")).toBeNull();
    expect(bands()).toHaveLength(0);
  });

  it("選んでいたレコードがサンプルデータから消えたら、選び直す（先頭。1 件も無ければ「レコードなし」）。欄の表示と、プレビューに渡す値がずれない", () => {
    const store = renderScreen();
    open(store, "deviceDetail");
    const record = () => within(sample()).getByLabelText("表示するデータ") as HTMLSelectElement;
    const options = () => [...record().options].map((o) => o.value);
    const drop = (keep: (id: string) => boolean) =>
      act(() =>
        store.getState().edit("レコードを消す", (d) => {
          d.data.Device = d.data.Device!.filter((r) => keep(String(r.id)));
          d.data.Alarm = [];
        }),
      );
    fireEvent.change(record(), { target: { value: "dev-002" } });
    expect(shown("画面: 機器詳細").textContent).toContain("コアスイッチ B");
    // 選んでいたレコードが消えた: 先頭のレコードを選び直す（欄も、プレビューに渡すパラメータも）
    drop((id) => id !== "dev-002");
    expect(options()).toEqual(["", "dev-001", "dev-003", "dev-004", "dev-005"]);
    expect(record().value).toBe("dev-001");
    expect(shown("画面: 機器詳細").textContent).toContain("deviceId: dev-001");
    expect(shown("画面: 機器詳細").textContent).toContain("コアスイッチ A");
    // 「動かす」も、欄に出ている値で始める
    run();
    expect(currentFrame(store.getState().runtime!)).toMatchObject({
      container: "deviceDetail",
      params: { deviceId: "dev-001" },
    });
    choose();
    fireEvent.click(tool("最初の状態に戻す"));
    // 選んでいないレコードが消えても、選んだものは変えない
    fireEvent.change(record(), { target: { value: "dev-004" } });
    drop((id) => id !== "dev-001");
    expect(record().value).toBe("dev-004");
    expect(shown("画面: 機器詳細").textContent).toContain("deviceId: dev-004");
    // 1 件も無くなったら「レコードなし」
    drop(() => false);
    expect(options()).toEqual([""]);
    expect(record().value).toBe("");
    expect(shown("画面: 機器詳細").textContent).not.toContain("deviceId:");
    run();
    expect(currentFrame(store.getState().runtime!)?.params).toEqual({});
  });

  it("欄の下の誤り・注記と木の印は、画面を開いた直後の状態で決める（プレビューの中で進んでも・レコードを消しても変わらない）", () => {
    const store = renderScreen();
    open(store, "deviceDetail");
    relabel("status", "{{ record.name }}");
    relabel("model", "{{ recrd.model }}");
    const marks = () =>
      [...outline().querySelectorAll(".outline-row")]
        .filter((r) => r.querySelector(".outline-issue"))
        .map((r) => r.querySelector(".outline-id")!.textContent);
    const messages = () =>
      [...panel().querySelectorAll(".field-error, .field-note")].map((e) => e.textContent);
    fireEvent.click(within(outline()).getByText("status"));
    expect(marks()).toEqual(["model"]);
    expect(messages()).toEqual([]);
    // 動かして、レコードを削除して、一覧へ進む
    run();
    fireEvent.click(tool("削除"));
    fireEvent.click(tool("削除する"));
    expect(shown("画面: 機器一覧")).toBeTruthy();
    expect(marks()).toEqual(["model"]);
    expect(messages()).toEqual([]);
    // 戻る（動かした中では、表示していたレコードはもう無い）
    choose();
    fireEvent.click(tool("編集中の画面に戻る"));
    expect(marks()).toEqual(["model"]);
    expect(messages()).toEqual([]);
    // プロジェクト（サンプルデータ）は変えていない
    expect(store.getState().project.data.Device!.map((r) => r.id)).toContain("dev-001");
    fireEvent.click(within(outline()).getByText("model"));
    expect(messages()).toEqual(["recrd は定義されていません"]);
  });

  it("配列をその場で並べ替える式のある画面を開いても、サンプルデータは変わらない（履歴・未保存の印も付かない）。パネルの注記とプレビューの ⚠ は、編集の前でも後でも同じ", () => {
    const ORDER = ["dev-001", "dev-002", "dev-003", "dev-004", "dev-005"];
    const project = loadExample();
    const devices = project.screens.find((s) => s.id === "devices")!;
    findNode(devices.root, "table")!.props!.rows =
      "{{ data.Device.sort((a, b) => b.id.localeCompare(a.id)) }}";
    const store = renderScreen(project);
    open(store, "devices");
    const ids = () => store.getState().project.data.Device!.map((r) => r.id);
    /** 表のパネルに出ている文と、「この画面のプレビュー」の式の誤りの印。 */
    const said = () => {
      act(() => store.getState().select({ kind: "node", container: "devices", node: "table" }));
      return {
        panel: [...panel().querySelectorAll<HTMLElement>(".field-error, .field-note")]
          .filter((e) => !e.hidden)
          .map((e) => e.textContent),
        preview: [...sample().querySelectorAll(".pv-binding-error")].map((e) =>
          e.getAttribute("title"),
        ),
      };
    };
    const first = said();
    expect(first.panel).toEqual([
      expect.stringMatching(/^開いた直後は評価できません（TypeError: .+）$/),
    ]);
    expect(first.preview).toEqual([expect.stringMatching(/TypeError: /)]);
    expect(within(sample()).getByText("データがありません")).toBeTruthy();
    expect(ids()).toEqual(ORDER);
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().history.past).toEqual([]);
    // 編集の後（プロジェクトが作り直された後）も、同じ出方
    relabel("title", "機器の一覧");
    expect(said()).toEqual(first);
    expect(ids()).toEqual(ORDER);
    expect(store.getState().history.past.map((e) => e.label)).toHaveLength(1);
  });

  it("テンプレートを当ててレコードを受け取るようになったら、先頭のレコードを選ぶ。選べる間は、選んだものを変えない", () => {
    const store = renderScreen();
    act(() => {
      store
        .getState()
        .edit("準備", (d) => void addContainer(d, "screen", { id: "info", name: "機器の情報" }));
      store.getState().select({ kind: "container", id: "info" });
    });
    expect(within(sample()).queryByLabelText("表示するデータ")).toBeNull();
    fireEvent.change(within(settings()).getByLabelText("役割"), { target: { value: "detail" } });
    fireEvent.change(within(settings()).getByLabelText("エンティティ"), {
      target: { value: "Device" },
    });
    fireEvent.click(within(settings()).getByRole("button", { name: "テンプレートを適用" }));
    const record = () => within(sample()).getByLabelText("表示するデータ") as HTMLSelectElement;
    expect(record().value).toBe("dev-001");
    expect(sample().textContent).toContain("コアスイッチ A");
    // 「レコードなし」を選んだ後に部品を編集しても、先頭へ戻さない
    fireEvent.change(record(), { target: { value: "" } });
    fireEvent.click(within(outline()).getByText("title"));
    const text = within(panel()).getByLabelText("文言（title）");
    fireEvent.change(text, { target: { value: "機器" } });
    fireEvent.blur(text);
    expect(record().value).toBe("");
  });

  it("動かして別の画面・ダイアログへ進んだまま「選ぶ」に戻すと、帯で知らせる。「編集中の画面に戻る」で戻れる（選択とデータは残る）", () => {
    const store = renderScreen();
    open(store, "devices");
    expect(bands()).toHaveLength(0);
    run();
    fireEvent.click(within(sample()).getByLabelText("dev-003 を選ぶ"));
    fireEvent.click(tool("編集"));
    expect(shown("ダイアログ: 機器の編集")).toBeTruthy();
    // 動かしている間は出さない（画面を移るたびに、枠が上下に動くので）
    expect(bands()).toHaveLength(0);
    choose();
    expect(bands()).toHaveLength(1);
    expect(within(bands()[0]!).getByRole("status").textContent).toBe(
      "ダイアログ「機器の編集」を表示中",
    );
    // 帯は道具と枠の間（枠・フレームの外）
    const box = bands()[0]!.parentElement!;
    expect(box.previousElementSibling?.className).toBe("canvas-tools");
    expect(box.nextElementSibling?.className).toBe("preview-device");
    expect(bands()[0]!.hasAttribute("tabindex")).toBe(false);
    // 保存して閉じると、元の画面に戻る（直した値が一覧に出る）
    run();
    fireEvent.change(within(sample()).getByLabelText("名前"), { target: { value: "直した名前" } });
    fireEvent.click(tool("保存"));
    choose();
    expect(bands()).toHaveLength(0);
    expect(within(shown("画面: 機器一覧")).getByText("直した名前")).toBeTruthy();

    // 別の画面へ進む → 帯 →「編集中の画面に戻る」
    run();
    fireEvent.click(tool("ダッシュボードへ"));
    choose();
    expect(within(bands()[0]!).getByRole("status").textContent).toBe(
      "画面「ダッシュボード」を表示中",
    );
    fireEvent.click(tool("編集中の画面に戻る"));
    expect(bands()).toHaveLength(0);
    // 動かして変えたデータと選択は残る
    expect(within(shown("画面: 機器一覧")).getByText("直した名前")).toBeTruthy();
    expect((within(sample()).getByLabelText("dev-003 を選ぶ") as HTMLInputElement).checked).toBe(
      true,
    );
    // ダイアログを開いたまま戻っても、キャンセルのアクションは走らせずに一覧へ戻る
    run();
    fireEvent.click(tool("編集"));
    choose();
    fireEvent.click(tool("編集中の画面に戻る"));
    expect(shown("画面: 機器一覧")).toBeTruthy();
    // 一覧で別の画面を選ぶと、その画面を開いた直後の状態を出す（動かした状態は、そこまで）
    open(store, "deviceDetail");
    expect(shown("画面: 機器詳細").textContent).toContain("deviceId: dev-001");
    expect(within(sample()).queryByText("動かした状態のまま")).toBeNull();
    // プロジェクトは変えていない
    expect(store.getState().history.past).toEqual([]);
  });

  it("ダイアログを閉じても行き止まりにしない（「もう一度開く」。保存した値で開く）", () => {
    const store = renderScreen();
    open(store, "deviceEdit");
    run();
    fireEvent.change(within(sample()).getByLabelText("名前"), { target: { value: "直した名前" } });
    fireEvent.click(within(sample()).getByRole("button", { name: "保存" }));
    expect(sample().textContent).not.toContain("表示できません");
    expect(within(bands()[0]!).getByRole("status").textContent).toBe("ダイアログを閉じました");
    expect(sample().querySelector(".preview-device")!.textContent).toContain("もう一度開く");
    fireEvent.click(within(sample()).getByRole("button", { name: "もう一度開く" }));
    expect(bands()).toHaveLength(0);
    expect(shown("ダイアログ: 機器の編集")).toBeTruthy();
    expect((within(sample()).getByLabelText("名前") as HTMLInputElement).value).toBe("直した名前");
    // 「最初から」は、データも元に戻す
    fireEvent.click(within(sample()).getByRole("button", { name: "キャンセル" }));
    fireEvent.click(within(sample()).getByRole("button", { name: "最初から" }));
    expect((within(sample()).getByLabelText("名前") as HTMLInputElement).value).toBe(
      "コアスイッチ A",
    );
  });

  it("表示しているレコードをプレビューの中で削除してから戻ると、値が空の理由を帯で知らせる（「最初の状態に戻す」でデータごと戻る）", () => {
    const store = renderScreen();
    open(store, "deviceDetail");
    expect(within(shown("画面: 機器詳細")).getByText("コアスイッチ A")).toBeTruthy();
    run();
    fireEvent.click(tool("削除"));
    fireEvent.click(tool("削除する"));
    choose();
    // 一覧へ進んでいる間は、「表示中」の帯だけ
    expect(bands()).toHaveLength(1);
    expect(within(bands()[0]!).getByRole("status").textContent).toBe("画面「機器一覧」を表示中");
    fireEvent.click(tool("編集中の画面に戻る"));
    // データは残すので、表示していたレコードはもう無い（値が空で出る）→ 帯で理由と戻し方を出す
    expect(shown("画面: 機器詳細").textContent).toContain("型番: 状態:");
    expect(bands()).toHaveLength(1);
    expect(within(bands()[0]!).getByRole("status").textContent).toBe(
      "このプレビューで削除済みのレコードです",
    );
    // ヘッダーの「元に戻す」と紛れない名前
    expect(screen.getAllByRole("button", { name: /元に戻す/ })).toHaveLength(1);
    fireEvent.click(within(bands()[0]!).getByRole("button", { name: "最初の状態に戻す" }));
    expect(bands()).toHaveLength(0);
    expect(within(shown("画面: 機器詳細")).getByText("コアスイッチ A")).toBeTruthy();
    // プロジェクト（サンプルデータ）は変えていない
    expect(store.getState().history.past).toEqual([]);
    expect(store.getState().project.data.Device!.map((r) => r.id)).toContain("dev-001");
  });

  it("アクションが失敗すると、道具の下に帯で理由を出す（× か、次にうまくいった操作で消える）", () => {
    const store = renderScreen(restrictExample());
    open(store, "deviceDelete");
    fireEvent.change(within(sample()).getByLabelText("表示するデータ"), {
      target: { value: "dev-002" },
    });
    run();
    fireEvent.click(tool("削除する"));
    expect(shown("ダイアログ: 削除の確認")).toBeTruthy();
    expect(bands()).toHaveLength(1);
    expect(within(bands()[0]!).getByRole("alert").textContent).toContain("削除できません");
    // 「選ぶ」に戻しても残る
    choose();
    expect(bands()).toHaveLength(1);
    fireEvent.click(tool("この知らせを消す"));
    expect(bands()).toHaveLength(0);
    // もう一度失敗させてからキャンセルすると、失敗の帯は消えて「閉じました」の帯になる
    run();
    fireEvent.click(tool("削除する"));
    expect(within(sample()).getByRole("alert")).toBeTruthy();
    fireEvent.click(tool("キャンセル"));
    expect(within(sample()).queryByRole("alert")).toBeNull();
    expect(within(bands()[0]!).getByRole("status").textContent).toBe("ダイアログを閉じました");
  });
});
