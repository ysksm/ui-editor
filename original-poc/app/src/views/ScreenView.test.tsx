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

const settings = () => screen.getByRole("region", { name: "役割とエンティティ" });
const outline = () => screen.getByRole("region", { name: "中身" });
const panel = () => screen.getByRole("region", { name: "部品の編集" });
const sample = () => screen.getByRole("region", { name: "この画面のプレビュー" });
const sampleToggle = () => within(sample()).getByRole("button", { name: "この画面のプレビュー" });
const outlineIds = () => [...outline().querySelectorAll(".outline-id")].map((e) => e.textContent);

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

describe("画面ビュー: この画面のプレビューの開閉", () => {
  it("プレビュー区画を開いている間は畳み、見出しのボタンで開ける。切り替えたらその選択を保つ", () => {
    const store = renderScreen();
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    expect(sampleToggle().getAttribute("aria-expanded")).toBe("true");
    expect(within(sample()).getByLabelText("dev-001 を選ぶ")).toBeTruthy();

    // 区画を開くと畳む。region と見出しは残し、中身・「表示するデータ」・「最初から」は出さない
    fireEvent.click(screen.getByRole("button", { name: "▶ プレビュー" }));
    expect(sampleToggle().getAttribute("aria-expanded")).toBe("false");
    expect(within(sample()).queryByLabelText("dev-001 を選ぶ")).toBeNull();
    expect(within(sample()).queryByRole("button", { name: "最初から" })).toBeNull();
    expect(sample().textContent).toContain("開いている間は畳んでいます");

    // 手で開いたら、区画を閉じても開き直しても開いたまま
    fireEvent.click(sampleToggle());
    expect(sampleToggle().getAttribute("aria-expanded")).toBe("true");
    expect(within(sample()).getByLabelText("dev-001 を選ぶ")).toBeTruthy();
    act(() => store.getState().togglePreview(false));
    expect(sampleToggle().getAttribute("aria-expanded")).toBe("true");
    act(() => store.getState().togglePreview(true));
    expect(sampleToggle().getAttribute("aria-expanded")).toBe("true");

    // 手で畳んだら、区画を閉じても畳んだまま（自動で畳んだときの説明は出さない）。別の画面でも同じ
    fireEvent.click(sampleToggle());
    act(() => store.getState().togglePreview(false));
    expect(sampleToggle().getAttribute("aria-expanded")).toBe("false");
    expect(sample().textContent).not.toContain("畳んでいます");
    act(() => store.getState().select({ kind: "container", id: "deviceDetail" }));
    expect(sampleToggle().getAttribute("aria-expanded")).toBe("false");
  });

  it("畳んで開き直しても続きから見える。「最初から」で最初の状態に戻す", () => {
    const store = renderScreen();
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    const radio = () => within(sample()).getByLabelText("dev-002 を選ぶ") as HTMLInputElement;
    fireEvent.click(radio());
    expect(radio().checked).toBe(true);
    fireEvent.click(sampleToggle());
    expect(within(sample()).queryByLabelText("dev-002 を選ぶ")).toBeNull();
    fireEvent.click(sampleToggle());
    expect(radio().checked).toBe(true);

    const restart = within(sample()).getByRole("button", { name: "最初から" });
    expect(restart.title).toBe("このプレビューを最初の状態に戻す");
    fireEvent.click(restart);
    expect(radio().checked).toBe(false);
    // 編集の「やり直す」（ヘッダー）と紛れる名前のボタンを、ほかに置かない
    expect(screen.getAllByRole("button", { name: /やり直す/ })).toHaveLength(1);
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
    expect(event.textContent).toMatch(/^rowClick → /);
    expect(event.title).toBe(event.textContent);

    fireEvent.click(event);
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "devices",
      node: "table",
    });
    expect(row.getAttribute("aria-pressed")).toBe("true");
    expect(within(panel()).getByLabelText("部品の id")).toBeTruthy();
  });

  it("選んだ・足した・動かした部品の行を見える位置へ送る（文言の編集では送らない）", () => {
    // jsdom には scrollIntoView が無いので、呼ばれた行を記録するものを一時的に置く
    const sent: (string | null | undefined)[] = [];
    const proto = Element.prototype as { scrollIntoView?: unknown };
    proto.scrollIntoView = function (this: Element, options: unknown) {
      expect(options).toEqual({ block: "nearest" });
      sent.push(this.querySelector(".outline-id")?.textContent);
    };
    try {
      const store = renderScreen();
      act(() => store.getState().select({ kind: "container", id: "deviceDetail" }));
      expect(sent).toEqual([]);
      fireEvent.click(within(outline()).getByText("toolbar"));
      expect(sent).toEqual(["toolbar"]);
      fireEvent.change(within(outline()).getByLabelText("部品を追加"), {
        target: { value: "Button" },
      });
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
    expect(panel().textContent).toContain("中身の「＋ 部品を追加…」で足すと");
    expect(sample().textContent).toContain("画面ビューの「＋ 部品を追加…」で部品を足すか");

    // 案内のとおりに足せる
    fireEvent.change(within(outline()).getByLabelText("部品を追加"), {
      target: { value: "Button" },
    });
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
      "役割とエンティティを選んでテンプレートを適用するか、フロー図で遷移を引いてください。",
    );
    expect(outline().textContent).toContain("上の「＋ 部品を追加…」で部品を足すか");
    expect(settings().textContent).not.toContain("ER ビューでエンティティを作ると使えます");
  });
});

describe("画面ビュー: 開く場所とプレビューとの連動", () => {
  const list = () => screen.getByRole("navigation", { name: "画面とダイアログ" });
  const viewNav = () => screen.getByRole("navigation", { name: "ビュー" });
  const go = (name: string) => fireEvent.click(within(viewNav()).getByRole("button", { name }));
  const heading = () => settings().querySelector("h3")!.textContent;
  const selectedRow = () => outline().querySelector(".outline-row.selected .outline-id");
  const pane = () => screen.getByRole("complementary", { name: "プレビュー" });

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

  it("「ここからプレビュー」: 編集中のダイアログから、表示するデータで区画のプレビューを始める（閉じていれば開く）", () => {
    const store = renderScreen();
    fireEvent.click(within(list()).getByRole("button", { name: /削除の確認/ }));
    fireEvent.change(within(sample()).getByLabelText("表示するデータ"), {
      target: { value: "dev-003" },
    });
    expect(store.getState().previewOpen).toBe(false);
    const start = within(settings()).getByRole("button", { name: "ここからプレビュー" });
    // 名前に「▶ プレビュー」の並びを入れない（QA は、ヘッダーのボタンをその部分一致で引く）
    expect(start.textContent).not.toContain("▶ プレビュー");
    expect(start.title).toContain("「表示するデータ」");
    // マウスで押す（detail 1）: 区画が開いて、そのダイアログから始まる。フォーカスは動かさない
    fireEvent.click(start, { detail: 1 });
    expect(store.getState().previewOpen).toBe(true);
    const runtime = store.getState().runtime!;
    expect(runtime.history).toEqual([]);
    expect(currentFrame(runtime)).toMatchObject({
      container: "deviceDelete",
      params: { deviceId: "dev-003" },
    });
    const dialog = within(pane()).getByRole("dialog", { name: "削除の確認" });
    expect(dialog.textContent).toContain("エッジルーター 1F");
    // 下の画面が無いことを伝える
    expect(pane().querySelector(".preview-scroll")!.textContent).toContain("下の画面はありません");
    expect(document.activeElement?.id).not.toBe("preview-heading");
    // 一覧に、区画が今いる場所の印（文字ではない。ボタンの名前にも混ざらない）
    const marks = [...list().querySelectorAll(".here-mark")];
    expect(marks).toHaveLength(1);
    expect(marks[0]!.closest("button")!.textContent).toContain("削除の確認");
    expect(marks[0]!.textContent).toBe("");
    expect(marks[0]!.getAttribute("aria-hidden")).toBe("true");
    // 区画を閉じると印も消える
    act(() => store.getState().togglePreview(false));
    expect(list().querySelector(".here-mark")).toBeNull();
    // キーボードで押す（detail 0）と、開いた区画の見出しへフォーカスが移る（「▶ プレビュー」と同じ）
    fireEvent.click(within(settings()).getByRole("button", { name: "ここからプレビュー" }));
    expect(store.getState().previewOpen).toBe(true);
    expect(document.activeElement?.id).toBe("preview-heading");
  });

  it("区画の帯の「画面ビューで開く」で、区画が今いる画面を画面ビューで開く", () => {
    const store = renderScreen();
    act(() => store.getState().togglePreview(true));
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    expect(heading()).toContain("ダッシュボード");
    fireEvent.click(within(pane()).getByRole("button", { name: "画面ビューで開く" }));
    expect(heading()).toContain("機器一覧");
    expect(store.getState().selection).toEqual({ kind: "container", id: "devices" });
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

  it("木で選んだ部品に「この画面のプレビュー」で枠を出す。「部品を選ぶ」が入の間は、プレビューを押すとその部品を選ぶ", () => {
    const store = renderScreen();
    fireEvent.click(within(list()).getByRole("button", { name: /機器一覧/ }));
    const marks = () => [...sample().querySelectorAll<HTMLElement>(".pv-mark-selected")];
    expect(marks()).toHaveLength(0);
    fireEvent.click(within(outline()).getByText("toDashboard"));
    expect(marks()).toHaveLength(1);
    // ラベルは DOM の文字にしない（data-label を CSS の ::before で出す）
    expect(marks()[0]!.dataset.label).toBe("Button toDashboard");
    expect(marks()[0]!.textContent).toBe("");
    expect(marks()[0]!.closest(".pv-marks")!.getAttribute("aria-hidden")).toBe("true");
    // 選択を外すと消える
    fireEvent.click(within(list()).getByRole("button", { name: /機器一覧/ }));
    expect(marks()).toHaveLength(0);
    // 部品を選ぶ: 入の間は、押しても遷移せずに選ぶ（キーボードで押したときの click）
    const pick = within(sample()).getByRole("button", { name: "部品を選ぶ" });
    expect(pick.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(pick);
    expect(pick.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(sample()).getByRole("button", { name: "ダッシュボードへ" }));
    expect(within(sample()).getByRole("region", { name: "画面: 機器一覧" })).toBeTruthy();
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "devices",
      node: "toDashboard",
    });
    expect(selectedRow()?.textContent).toBe("toDashboard");
    expect(marks()).toHaveLength(1);
    // 切に戻すと、今までどおり動く
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(pick.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(within(sample()).getByRole("button", { name: "ダッシュボードへ" }));
    expect(within(sample()).getByRole("region", { name: "画面: ダッシュボード" })).toBeTruthy();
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
    const name = () => within(sample()).getByLabelText("名前") as HTMLInputElement;
    fireEvent.change(name(), { target: { value: "打ちかけの名前" } });
    relabel("save", "保存する");
    expect(within(sample()).getByRole("button", { name: "保存する" })).toBeTruthy();
    expect(name().value).toBe("打ちかけの名前");
  });

  it("サンプルデータが変わったら作り直す（古いデータで動かし続けない）", () => {
    const store = renderScreen();
    open(store, "devices");
    fireEvent.click(within(sample()).getByLabelText("dev-002 を選ぶ"));
    act(() => {
      store.getState().edit("型番を変更", (d) => void (d.data.Device![0]!.model = "CS-9000X"));
    });
    expect(within(sample()).getByText("CS-9000X")).toBeTruthy();
    expect((within(sample()).getByLabelText("dev-002 を選ぶ") as HTMLInputElement).checked).toBe(
      false,
    );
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
    // 「ここからプレビュー」も、欄に出ている値で始める
    fireEvent.click(within(settings()).getByRole("button", { name: "ここからプレビュー" }), {
      detail: 1,
    });
    expect(currentFrame(store.getState().runtime!)).toMatchObject({
      container: "deviceDetail",
      params: { deviceId: "dev-001" },
    });
    act(() => store.getState().togglePreview(false));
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
    fireEvent.click(within(settings()).getByRole("button", { name: "ここからプレビュー" }), {
      detail: 1,
    });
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
    // プレビューの中でレコードを削除して、一覧へ進む
    fireEvent.click(within(sample()).getByRole("button", { name: "削除" }));
    fireEvent.click(within(sample()).getByRole("button", { name: "削除する" }));
    expect(within(bands()[0]!).getByRole("status").textContent).toBe("画面「機器一覧」を表示中");
    expect(marks()).toEqual(["model"]);
    expect(messages()).toEqual([]);
    // 戻る（プレビューの中では、表示していたレコードはもう無い）
    fireEvent.click(within(sample()).getByRole("button", { name: "この画面に戻る" }));
    expect(marks()).toEqual(["model"]);
    expect(messages()).toEqual([]);
    // プロジェクト（サンプルデータ）は変えていない
    expect(store.getState().project.data.Device!.map((r) => r.id)).toContain("dev-001");
    // プレビューを畳んでも出る
    fireEvent.click(sampleToggle());
    expect(marks()).toEqual(["model"]);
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

  it("プレビューの中で別の画面・ダイアログへ進むと、帯で知らせる。「この画面に戻る」で戻れる（選択とデータは残る）", () => {
    const store = renderScreen();
    open(store, "devices");
    expect(bands()).toHaveLength(0);
    fireEvent.click(within(sample()).getByLabelText("dev-003 を選ぶ"));
    fireEvent.click(within(sample()).getByRole("button", { name: "編集" }));
    expect(shown("ダイアログ: 機器の編集")).toBeTruthy();
    expect(bands()).toHaveLength(1);
    expect(within(bands()[0]!).getByRole("status").textContent).toBe(
      "ダイアログ「機器の編集」を表示中",
    );
    // 帯は見出しと枠の間（枠・フレームの外）
    const box = bands()[0]!.parentElement!;
    expect(box.previousElementSibling?.tagName).toBe("H4");
    expect(box.nextElementSibling?.className).toBe("sample-device");
    expect(bands()[0]!.hasAttribute("tabindex")).toBe(false);
    // 保存して閉じると、元の画面に戻るので帯は消える（直した値が一覧に出る）
    fireEvent.change(within(sample()).getByLabelText("名前"), { target: { value: "直した名前" } });
    fireEvent.click(within(sample()).getByRole("button", { name: "保存" }));
    expect(bands()).toHaveLength(0);
    expect(within(shown("画面: 機器一覧")).getByText("直した名前")).toBeTruthy();

    // 別の画面へ進む → 帯 →「この画面に戻る」
    fireEvent.click(within(sample()).getByRole("button", { name: "ダッシュボードへ" }));
    expect(shown("画面: ダッシュボード")).toBeTruthy();
    expect(within(bands()[0]!).getByRole("status").textContent).toBe(
      "画面「ダッシュボード」を表示中",
    );
    fireEvent.click(within(sample()).getByRole("button", { name: "この画面に戻る" }));
    expect(bands()).toHaveLength(0);
    // プレビューで変えたデータと選択は残る
    expect(within(shown("画面: 機器一覧")).getByText("直した名前")).toBeTruthy();
    expect((within(sample()).getByLabelText("dev-003 を選ぶ") as HTMLInputElement).checked).toBe(
      true,
    );
    // ダイアログを開いたまま戻っても、キャンセルのアクションは走らせずに一覧へ戻る
    fireEvent.click(within(sample()).getByRole("button", { name: "編集" }));
    fireEvent.click(within(sample()).getByRole("button", { name: "この画面に戻る" }));
    expect(shown("画面: 機器一覧")).toBeTruthy();
    // プロジェクトは変えていない
    expect(store.getState().history.past).toEqual([]);
  });

  it("ダイアログを閉じても行き止まりにしない（「もう一度開く」。保存した値で開く）", () => {
    const store = renderScreen();
    open(store, "deviceEdit");
    fireEvent.change(within(sample()).getByLabelText("名前"), { target: { value: "直した名前" } });
    fireEvent.click(within(sample()).getByRole("button", { name: "保存" }));
    expect(sample().textContent).not.toContain("表示できません");
    expect(within(bands()[0]!).getByRole("status").textContent).toBe("ダイアログを閉じました");
    expect(sample().querySelector(".sample-device")!.textContent).toContain("もう一度開く");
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
    fireEvent.click(within(sample()).getByRole("button", { name: "削除" }));
    fireEvent.click(within(sample()).getByRole("button", { name: "削除する" }));
    // 一覧へ進んでいる間は、「表示中」の帯だけ
    expect(bands()).toHaveLength(1);
    expect(within(bands()[0]!).getByRole("status").textContent).toBe("画面「機器一覧」を表示中");
    fireEvent.click(within(sample()).getByRole("button", { name: "この画面に戻る" }));
    // データは残すので、表示していたレコードはもう無い（値が空で出る）→ 帯で理由と戻し方を出す
    expect(shown("画面: 機器詳細").textContent).toContain("型番: 状態:");
    expect(bands()).toHaveLength(1);
    expect(within(bands()[0]!).getByRole("status").textContent).toBe(
      "このプレビューで削除済みのレコードです",
    );
    // 見出しの「最初から」・ヘッダーの「元に戻す」と紛れない名前（どちらも 1 つのまま）
    expect(within(sample()).getAllByRole("button", { name: /最初から/ })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /元に戻す/ })).toHaveLength(1);
    // 畳んでいる間は出さない
    fireEvent.click(sampleToggle());
    expect(bands()).toHaveLength(0);
    fireEvent.click(sampleToggle());
    fireEvent.click(within(sample()).getByRole("button", { name: "最初の状態に戻す" }));
    expect(bands()).toHaveLength(0);
    expect(within(shown("画面: 機器詳細")).getByText("コアスイッチ A")).toBeTruthy();
    // プロジェクト（サンプルデータ）は変えていない
    expect(store.getState().history.past).toEqual([]);
    expect(store.getState().project.data.Device!.map((r) => r.id)).toContain("dev-001");
  });

  it("アクションが失敗すると、見出しの下に帯で理由を出す（× か、次にうまくいった操作で消える）。畳んでいる間は出さない", () => {
    const store = renderScreen(restrictExample());
    open(store, "deviceDelete");
    fireEvent.change(within(sample()).getByLabelText("表示するデータ"), {
      target: { value: "dev-002" },
    });
    fireEvent.click(within(sample()).getByRole("button", { name: "削除する" }));
    expect(shown("ダイアログ: 削除の確認")).toBeTruthy();
    expect(bands()).toHaveLength(1);
    expect(within(bands()[0]!).getByRole("alert").textContent).toContain("削除できません");
    // 畳むと帯も出さない。開き直すと残っている
    fireEvent.click(sampleToggle());
    expect(bands()).toHaveLength(0);
    fireEvent.click(sampleToggle());
    expect(bands()).toHaveLength(1);
    fireEvent.click(within(sample()).getByRole("button", { name: "この知らせを消す" }));
    expect(bands()).toHaveLength(0);
    // もう一度失敗させてからキャンセルすると、失敗の帯は消えて「閉じました」の帯になる
    fireEvent.click(within(sample()).getByRole("button", { name: "削除する" }));
    expect(within(sample()).getByRole("alert")).toBeTruthy();
    fireEvent.click(within(sample()).getByRole("button", { name: "キャンセル" }));
    expect(within(sample()).queryByRole("alert")).toBeNull();
    expect(within(bands()[0]!).getByRole("status").textContent).toBe("ダイアログを閉じました");
  });
});
