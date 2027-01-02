import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { findContainer, findNode, type Project } from "@ui-editor/poc-model";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext } from "../../state/store";

afterEach(cleanup);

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
  return {
    store,
    now: () => store.getState().project,
    params: () => findContainer(store.getState().project, container)!.container.params,
  };
}
const rootOf = (p: Project, id: string) => findContainer(p, id)!.container.root!;

const settings = () => screen.getByRole("region", { name: /の設定$/ });
const group = (name: string) =>
  [...settings().querySelectorAll<HTMLElement>(".defs")].find(
    (e) => e.getAttribute("aria-label") === name,
  )!;
const field = (label: string) => within(settings()).getByLabelText<HTMLInputElement>(label);
const button = (name: string | RegExp) => within(settings()).getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const choose = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
/** 欄に打って、フォーカスを外して確定する。 */
const type = (label: string, value: string) => {
  const input = field(label);
  act(() => input.focus());
  fireEvent.change(input, { target: { value } });
  act(() => input.blur());
};
const confirm = () => screen.queryByRole("alertdialog");
const answer = (name: string) => fireEvent.click(within(confirm()!).getByRole("button", { name }));
const labels = (store: ReturnType<typeof renderAt>["store"]) =>
  store.getState().history.past.map((e) => e.label);

describe("画面の設定: 受け取るパラメータ", () => {
  it("今あるものを、型・参照先・必須と一緒に出す。レコードを決めるものには、そう書く", () => {
    renderAt("deviceDetail");
    expect(field("パラメータ deviceId の名前").value).toBe("deviceId");
    expect(field("パラメータ deviceId の型").value).toBe("ref");
    expect(field("パラメータ deviceId の参照先").value).toBe("Device");
    expect(field("パラメータ deviceId は必須").checked).toBe(true);
    expect(group("受け取るパラメータ").textContent).toContain(
      "この画面のレコード（record）は、これで決まります。",
    );
  });

  it("足すと、名前の欄へ移って中身を選ぶ。名前・型・参照先・必須を決められる", () => {
    const { params, store } = renderAt("devices");
    expect(group("受け取るパラメータ").textContent).toContain("ありません。");
    press("＋ パラメータ");
    expect(params()).toEqual({ param1: { type: "string" } });
    const name = field("パラメータ param1 の名前");
    expect(document.activeElement).toBe(name);
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, "param1".length]);
    type("パラメータ param1 の名前", "only");
    choose("パラメータ only の型", "ref");
    // 参照先は、その画面の扱うエンティティから始まる
    expect(params()).toEqual({ only: { type: "ref", entity: "Device" } });
    choose("パラメータ only の参照先", "Metric");
    fireEvent.click(field("パラメータ only は必須"));
    expect(params()).toEqual({ only: { type: "ref", entity: "Metric", required: true } });
    choose("パラメータ only の型", "number");
    fireEvent.click(field("パラメータ only は必須"));
    expect(params()).toEqual({ only: { type: "number" } });
    expect(labels(store)).toEqual([
      "パラメータを追加",
      "パラメータの名前を変更",
      "パラメータの型を変更",
      "パラメータの参照先を変更",
      "パラメータの必須を変更",
      "パラメータの型を変更",
      "パラメータの必須を変更",
    ]);
    // 使っていないものは、確かめずに消える。最後の 1 つを消したら「＋ パラメータ」へ
    const remove = button("パラメータ only を削除");
    act(() => remove.focus());
    fireEvent.click(remove);
    expect(confirm()).toBeNull();
    expect(params()).toBeUndefined();
    expect(document.activeElement).toBe(button("＋ パラメータ"));
  });

  it("使えない名前は、理由を出して変えない", () => {
    const { params } = renderAt("deviceDetail");
    press("＋ パラメータ");
    for (const [name, reason] of [
      ["1st", "英字・数字・_ で、数字以外で始めてください"],
      ["deviceId", '"deviceId" は既にあります'],
    ] as const) {
      type("パラメータ param1 の名前", name);
      expect(group("受け取るパラメータ").querySelector(".field-error")!.textContent).toBe(reason);
    }
    expect(Object.keys(params()!)).toEqual(["deviceId", "param1"]);
  });

  it("名前を変えると、渡している値も書き換わる。中の式が使っていれば、先に示して確かめる", () => {
    const { params, now } = renderAt("deviceDetail");
    const given = () =>
      findNode(rootOf(now(), "devices"), "table")!.events!.rowClick![0] as { params: object };
    type("パラメータ deviceId の名前", "id");
    expect(confirm()!.textContent).toContain(
      "パラメータの名前を id に変えると、参照（path と、遷移が渡している値）は書き換えますが、次の式は書き換わりません",
    );
    expect(confirm()!.textContent).toContain("{{ params.deviceId }}");
    // やめると、欄は元の名前に戻る
    answer("やめる");
    expect(field("パラメータ deviceId の名前").value).toBe("deviceId");
    expect(Object.keys(given().params)).toEqual(["deviceId"]);
    type("パラメータ deviceId の名前", "id");
    answer("変える");
    expect(Object.keys(params()!)).toEqual(["id"]);
    expect(field("パラメータ id の名前").value).toBe("id");
    expect(Object.keys(given().params)).toEqual(["id"]);
    expect(findContainer(now(), "deviceDetail")!.container).toMatchObject({ path: "/devices/:id" });
  });

  it("使っている所があれば、示して確かめてから消す。残った参照は検証で分かる", () => {
    const { store, params } = renderAt("deviceDetail");
    press("＋ パラメータ");
    const remove = button("パラメータ deviceId を削除");
    act(() => remove.focus());
    fireEvent.click(remove);
    expect(confirm()!.textContent).toMatch(/^パラメータ deviceId を削除しますか？/);
    expect(confirm()!.textContent).toContain("・画面「機器詳細」の path");
    answer("やめる");
    expect(Object.keys(params()!)).toEqual(["deviceId", "param1"]);
    fireEvent.click(remove);
    answer("削除する");
    expect(Object.keys(params()!)).toEqual(["param1"]);
    expect(store.getState().issues.map((i) => i.message)).toContain(
      'path のパラメータ "deviceId" が params にありません',
    );
  });

  it("「使われている所（n）」で、下のパネルに一覧を出す。無ければ、無いと書く", () => {
    const { store } = renderAt("deviceDetail");
    press("＋ パラメータ");
    expect(group("受け取るパラメータ").textContent).toContain("使われていません");
    press(/^パラメータ deviceId が使われている所（\d+）$/);
    expect(store.getState()).toMatchObject({
      panelTab: "references",
      references: { container: "deviceDetail", param: "deviceId" },
    });
    const bottom = screen.getByRole("region", { name: "下のパネル" });
    expect(bottom.textContent).toContain("画面「機器詳細」のパラメータ「deviceId」を使っている所");
    expect(bottom.textContent).toContain("画面「機器詳細」の path");
  });

  it("参照先の無い参照は、欄と下の文で分かる。検証の行から、その欄へ移れる（畳んでいれば開く）", () => {
    const { store } = renderAt("devices", (p) => {
      findContainer(p, "deviceDetail")!.container.params = {
        deviceId: { type: "ref", entity: "Nowhere" },
      };
    });
    act(() => store.getState().setSectionOpen("params", false));
    act(() => store.getState().openPanel("issues"));
    fireEvent.click(
      within(screen.getByRole("region", { name: "下のパネル" })).getByRole("button", {
        name: /エンティティ "Nowhere" がありません/,
      }),
    );
    const entity = field("パラメータ deviceId の参照先");
    expect(document.activeElement).toBe(entity);
    expect(entity.getAttribute("aria-invalid")).toBe("true");
    expect(entity.value).toBe("Nowhere");
    expect(group("受け取るパラメータ").querySelector(".field-error")!.textContent).toBe(
      'エンティティ "Nowhere" がありません',
    );
    // 畳むと、誤りの数を見出しに出す
    press("受け取るパラメータ");
    expect(within(settings()).getByRole("img", { name: "誤り 1 件" })).toBeTruthy();
  });

  it("エンティティが 1 つも無ければ、型の「参照」は選べない", () => {
    renderAt("home", (p) => {
      p.entities = [];
      p.data = {};
      p.dialogs = [];
      p.screens = [{ id: "home", name: "ホーム", params: { a: { type: "string" } } }];
    });
    const select = field("パラメータ a の型") as unknown as HTMLSelectElement;
    expect([...select.options].filter((o) => o.disabled).map((o) => o.value)).toEqual(["ref"]);
  });
});

describe("画面の設定: アプリの state", () => {
  it("足して、名前・型・初期値を決められる。どの画面・ダイアログの設定にも、同じものが出る", () => {
    const { store, now } = renderAt("dashboard");
    press("＋ state");
    expect(now().state).toEqual({ value1: "" });
    expect(document.activeElement).toBe(field("state value1 の名前"));
    type("state value1 の名前", "keyword");
    type("state keyword の初期値", " コア ");
    expect(now().state).toEqual({ keyword: " コア " });
    press("＋ state");
    type("state value1 の名前", "page");
    choose("state page の型", "number");
    expect(now().state.page).toBe(0);
    type("state page の初期値", "十");
    expect(group("アプリの state").querySelector(".field-error")!.textContent).toBe(
      "数値を入れてください",
    );
    type("state page の初期値", "2.50");
    expect(now().state.page).toBe(2.5);
    // 欄は、保存した値の書き方にそろう
    expect(field("state page の初期値").value).toBe("2.5");
    press("＋ state");
    choose("state value1 の型", "boolean");
    choose("state value1 の初期値", "true");
    expect(now().state.value1).toBe(true);
    choose("state value1 の型", "json");
    expect(now().state.value1).toBeNull();
    type("state value1 の初期値", '{ "a": [1] }');
    expect(now().state.value1).toEqual({ a: [1] });
    act(() => store.getState().select({ kind: "container", id: "deviceEdit" }));
    expect(settings().getAttribute("aria-label")).toBe("ダイアログの設定");
    expect(field("state keyword の初期値").value).toBe(" コア ");
  });

  it("使っている所があれば、名前の変更（式）と削除の前に示す。アクションとボタンの指定は、名前と一緒に変わる", () => {
    const { now, store } = renderAt("dashboard", (p) => {
      p.state = { keyword: "" };
      const button = findNode(rootOf(p, "dashboard"), "toDevices")!;
      button.props!.requires = "keyword";
      button.events!.click!.push({
        type: "setState",
        path: "keyword",
        value: "{{ state.keyword }}",
      });
    });
    type("state keyword の名前", "q");
    expect(confirm()!.textContent).toContain(
      "state の名前を q に変えると、参照（アクションと、ボタンの「要る選択」）は書き換えますが、次の式は書き換わりません",
    );
    answer("変える");
    const node = findNode(rootOf(now(), "dashboard"), "toDevices")!;
    expect(node.props!.requires).toBe("q");
    expect(node.events!.click!.at(-1)).toMatchObject({ path: "q", value: "{{ state.keyword }}" });
    press("state q を削除");
    expect(confirm()!.textContent).toMatch(/^state q を削除しますか？/);
    expect(confirm()!.textContent).toContain(
      "・画面「ダッシュボード」のボタン toDevices の requires",
    );
    answer("削除する");
    expect(now().state).toEqual({});
    expect(document.activeElement).toBe(button("＋ state"));
    expect(store.getState().issues.some((i) => i.severity === "error")).toBe(true);
  });

  it("予約語の名前（手書きのファイル）は、誤りとして出る。検証の行から、その欄へ移れる", () => {
    const { store } = renderAt("devices", (p) => void (p.state = { selection: {} }));
    act(() => store.getState().openPanel("issues"));
    fireEvent.click(
      within(screen.getByRole("region", { name: "下のパネル" })).getByRole("button", {
        name: /は予約語です/,
      }),
    );
    // state はプロジェクト全体で 1 つ。先頭の画面の設定を開く
    expect(store.getState().selection).toEqual({ kind: "container", id: "dashboard" });
    const name = field("state selection の名前");
    expect(document.activeElement).toBe(name);
    expect(name.getAttribute("aria-invalid")).toBe("true");
    type("state selection の名前", "chosen");
    expect(store.getState().issues).toEqual([]);
  });
});

describe("画面の設定: 画面を開いたとき", () => {
  const MOUNT = "画面を開いたときのアクション";
  const mount = (p: Project, id: string) => p.screens.find((s) => s.id === id)!.events?.mount;

  it("開くたびに実行するアクションを組める。空にすると、項目ごと消える。ダイアログには無い", () => {
    const { now, store } = renderAt("dashboard");
    press(`${MOUNT}を追加`);
    fireEvent.click(screen.getByRole("menuitem", { name: /^レコードを選ぶ/ }));
    expect(mount(now(), "dashboard")).toEqual([{ type: "select", entity: "Device", id: null }]);
    const form = within(screen.getByRole("group", { name: "1 番目の設定" }));
    expect(document.activeElement).toBe(form.getByLabelText("エンティティ"));
    press("1 番目を削除");
    expect(now().screens[0]).not.toHaveProperty("events");
    expect(labels(store)).toEqual(["アクションを追加（レコードを選ぶ）", "アクションを削除"]);
    act(() => store.getState().select({ kind: "container", id: "deviceEdit" }));
    expect(within(settings()).queryByText("画面を開いたとき")).toBeNull();
  });

  it("受け取るパラメータのレコードで埋め、式の欄には、開いた直後の値での結果が出る", () => {
    const { now } = renderAt("deviceDetail");
    press(`${MOUNT}を追加`);
    fireEvent.click(screen.getByRole("menuitem", { name: /^レコードを選ぶ/ }));
    expect(mount(now(), "deviceDetail")).toEqual([
      { type: "select", entity: "Device", id: "{{ params.deviceId }}" },
    ]);
    act(() => field("選ぶレコード").focus());
    const pop = document.querySelector(".expr-pop")!.textContent;
    expect(pop).toContain('"dev-001"文字列');
    expect(pop).toContain("表示するデータ: コアスイッチ A（dev-001）");
  });

  it("検証の行から、そのアクションの欄へ移る（畳んでいれば開く）。畳んでいる間は、見出しに件数を出す", () => {
    const { store } = renderAt("deviceDetail", (p) => {
      p.screens[0]!.events = {
        mount: [{ type: "back" }, { type: "setState", path: "nope", value: 1 }],
      };
    });
    act(() => store.getState().select({ kind: "container", id: "dashboard" }));
    const head = button(/^画面を開いたとき(?!の)/);
    fireEvent.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(head.textContent).toBe("画面を開いたとき⚠ 1");
    act(() => store.getState().openPanel("issues"));
    fireEvent.click(
      within(screen.getByRole("region", { name: "下のパネル" })).getByRole("button", {
        name: /画面を開いたときのアクション 2 番目（state）/,
      }),
    );
    expect(document.activeElement).toBe(
      within(screen.getByRole("group", { name: "2 番目の設定" })).getByLabelText("state"),
    );
  });
});

describe("画面の設定: テンプレート", () => {
  it("役割・エンティティの選択は、外からの変更（元に戻す・エンティティの増減）に付いていく", () => {
    const { store } = renderAt("devices");
    choose("役割", "detail");
    press("テンプレートを適用");
    expect(confirm()!.textContent).toContain("当てるテンプレート: 詳細（機器）");
    answer("置き換える");
    expect(field("役割").value).toBe("detail");
    act(() => store.getState().undo());
    expect(field("役割").value).toBe("list");
    // 選んでいたエンティティの id が変わった
    choose("エンティティ", "Metric");
    act(
      () =>
        void store.getState().edit("id を変更", (d) => {
          d.entities.find((e) => e.id === "Metric")!.id = "Measure";
        }),
    );
    expect(field("エンティティ").value).toBe("Device");
  });
});
