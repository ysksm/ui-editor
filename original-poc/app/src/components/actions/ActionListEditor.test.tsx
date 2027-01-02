import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { findContainer, findNode, type Action, type Project } from "@ui-editor/poc-model";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext } from "../../state/store";

afterEach(cleanup);

// 部品のパネルの中で動かす（ほかの入口は NodePanel・TransitionPanel・ContainerSettings のテストにある）

const nodeIn = (p: Project, container: string, node: string) =>
  findNode(findContainer(p, container)!.container.root, node)!;

/** その部品を選んで、そのイベントのアクションの並びを出す。 */
function open(
  container: string,
  node: string,
  label: string,
  prepare?: (project: Project) => void,
  event = "click",
) {
  const project = loadExample();
  prepare?.(project);
  const store = createEditorStore({ project, view: "screen" });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  act(() => store.getState().select({ kind: "node", container, node }));
  const group = () => screen.getByRole("group", { name: label });
  return {
    store,
    group,
    actions: () => nodeIn(store.getState().project, container, node).events?.[event] ?? [],
    labels: () => store.getState().history.past.map((e) => e.label),
    /** 「＋ アクションを追加」から選ぶ。 */
    add: (kind: string, list = label) => {
      press(`${list}を追加`);
      fireEvent.click(menuItem(kind));
    },
  };
}
const CLICK = "押したときのアクション";
const openDelete = (click?: Action[]) =>
  open("deviceDetail", "delete", CLICK, (p) => {
    if (click) nodeIn(p, "deviceDetail", "delete").events = { click };
  });

const panel = () => screen.getByRole("region", { name: "部品の編集" });
const button = (name: string | RegExp) => within(panel()).getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const menuItem = (name: string) => screen.getByRole("menuitem", { name: new RegExp(`^${name}`) });
/** その行の説明のボタン（↑ ↓ × は「1 番目を…」）。 */
const row = (n: number) => button(new RegExp(`^${n}(?! 番目)`));
const form = (n: number) => within(screen.getByRole("group", { name: `${n} 番目の設定` }));
const field = (n: number, label: string) => form(n).getByLabelText<HTMLInputElement>(label);
const choose = (n: number, label: string, value: string) =>
  fireEvent.change(field(n, label), { target: { value } });
const type = (n: number, label: string, value: string) => {
  const input = field(n, label);
  act(() => input.focus());
  fireEvent.change(input, { target: { value } });
  act(() => input.blur());
};
const optionsOf = (n: number, label: string) =>
  [...field(n, label).querySelectorAll("option")].map((o) => o.textContent);
const focused = () => document.activeElement;
const focusedName = () => focused()?.getAttribute("aria-label");

describe("アクションの並び", () => {
  it("行を押すとフォームが開き、もう一度押すと閉じる。開くのは 1 行だけ", () => {
    openDelete([{ type: "back" }, { type: "navigate", to: "devices" }]);
    expect(row(1).textContent).toBe("1戻る");
    expect(row(2).getAttribute("title")).toBe("画面遷移 → 機器一覧");
    expect(row(1).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(row(1));
    expect(row(1).getAttribute("aria-expanded")).toBe("true");
    expect(field(1, "種類").value).toBe("back");
    fireEvent.click(row(2));
    expect(row(1).getAttribute("aria-expanded")).toBe("false");
    expect(field(2, "遷移先").value).toBe("devices");
    fireEvent.click(row(2));
    expect(screen.queryByRole("group", { name: "2 番目の設定" })).toBeNull();
  });

  it("「＋ アクションを追加」: 種類を組ごとに説明付きで出す。使えないものは選べず、理由が読める", () => {
    const { actions } = openDelete([]);
    press("押したときのアクションを追加");
    expect(
      within(screen.getByRole("group", { name: "移動" })).getAllByRole("menuitem"),
    ).toHaveLength(4);
    const close = menuItem("ダイアログを閉じる");
    expect(close.getAttribute("aria-disabled")).toBe("true");
    expect(close.textContent).toContain("ダイアログの中だけで使えます");
    fireEvent.click(close);
    expect(actions()).toEqual([]);
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("足すと、手元のレコードで埋めて、フォームを開き、最初の欄へ移る", () => {
    const { actions, labels, add } = openDelete();
    add("ダイアログを開く");
    expect(actions()[1]).toEqual({
      type: "openDialog",
      dialog: "deviceEdit",
      params: { deviceId: "{{ params.deviceId }}" },
    });
    expect(focused()).toBe(field(2, "ダイアログ"));
    expect(labels()).toEqual(["アクションを追加（ダイアログを開く）"]);
    // 欄の無い種類は、行へ
    add("戻る");
    expect(focused()).toBe(row(3));
  });

  it("↑ ↓: 開いているフォームは中身に付いていき、フォーカスは押したボタンに残る。端では動かない", () => {
    const { actions, labels } = openDelete([
      { type: "back" },
      { type: "navigate", to: "devices" },
      { type: "navigate", to: "dashboard" },
    ]);
    fireEvent.click(row(2));
    const up = button("2 番目を上へ");
    up.focus();
    fireEvent.click(up);
    expect(actions().map((a) => a.type)).toEqual(["navigate", "back", "navigate"]);
    expect(field(1, "遷移先").value).toBe("devices");
    expect(focusedName()).toBe("1 番目を上へ");
    expect(focused()!.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(focused()!);
    expect(labels()).toEqual(["アクションを並べ替え"]);
    expect(button("3 番目を下へ").getAttribute("aria-disabled")).toBe("true");
  });

  it("×: 同じ位置に来た行の × へ移る。最後の行ならその前、無くなれば「＋ アクションを追加」へ", () => {
    const { actions } = openDelete([
      { type: "back" },
      { type: "navigate", to: "devices" },
      { type: "navigate", to: "dashboard" },
    ]);
    press("2 番目を削除");
    expect(focusedName()).toBe("2 番目を削除");
    press("2 番目を削除");
    expect(focusedName()).toBe("1 番目を削除");
    press("1 番目を削除");
    expect(actions()).toEqual([]);
    expect(focusedName()).toBe("押したときのアクションを追加");
  });

  it("元に戻して行が消えたら、フォーカスは「＋ アクションを追加」へ。中身だけが戻ったら、フォームは開いたまま", () => {
    const { store, add } = openDelete([{ type: "navigate", to: "devices" }]);
    fireEvent.click(row(1));
    choose(1, "遷移先", "dashboard");
    act(() => field(1, "遷移先").focus());
    act(() => store.getState().undo());
    expect(field(1, "遷移先").value).toBe("devices");
    expect(focused()).toBe(field(1, "遷移先"));
    add("state を変える");
    expect(focused()).toBe(field(2, "state"));
    act(() => store.getState().undo());
    expect(focusedName()).toBe("押したときのアクションを追加");
  });
});

describe("種類ごとのフォーム", () => {
  it("画面遷移: 遷移先を変えると、渡す値の欄が相手に合わせて替わる。空にすると渡さない。必須なら知らせる", () => {
    const { actions, add } = open(
      "devices",
      "table",
      "行を押したときのアクション",
      undefined,
      "rowClick",
    );
    add("画面遷移");
    expect(optionsOf(2, "遷移先")).toEqual(["ダッシュボード", "機器一覧", "機器詳細"]);
    expect(form(2).queryByLabelText("渡す値 deviceId")).toBeNull();
    choose(2, "遷移先", "deviceDetail");
    expect(actions()[1]).toEqual({
      type: "navigate",
      to: "deviceDetail",
      params: { deviceId: "{{ event.row.id }}" },
    });
    type(2, "渡す値 deviceId", "");
    expect(actions()[1]).toEqual({ type: "navigate", to: "deviceDetail" });
    expect(form(2).getByText("必須です（まだ渡していません）")).toBeTruthy();
    type(2, "渡す値 deviceId", "dev-002");
    expect(actions()[1]).toMatchObject({ params: { deviceId: "dev-002" } });
  });

  it("相手に無い名前の渡す値（手書き）も、欄が出て、空にすると消える", () => {
    const { actions } = openDelete([{ type: "navigate", to: "devices", params: { old: 1 } }]);
    fireEvent.click(row(1));
    expect(field(1, "渡す値 old").value).toBe("1");
    type(1, "渡す値 old", "");
    expect(actions()).toEqual([{ type: "navigate", to: "devices" }]);
    expect(form(1).queryByLabelText("渡す値 old")).toBeNull();
  });

  it("もう無い相手（手書き・消した画面）は、それと分かる形で出す", () => {
    openDelete([{ type: "navigate", to: "gone" }]);
    fireEvent.click(row(1));
    expect(optionsOf(1, "遷移先")[0]).toBe("gone（ありません）");
    expect(field(1, "遷移先").getAttribute("aria-invalid")).toBe("true");
    expect(form(1).getByText('画面 "gone" がありません')).toBeTruthy();
  });

  it("ダイアログを開く: 閉じた後の続きを、結果ごとに段を下げて組む。空にした続きは残さない", () => {
    const { actions, add, labels } = openDelete();
    fireEvent.click(row(1));
    const ok = "「ok」で閉じたときのアクション";
    add("画面遷移", ok);
    expect(actions()[0]).toMatchObject({
      type: "openDialog",
      onClose: { ok: [{ type: "navigate", to: "dashboard" }] },
    });
    const inner = () => within(screen.getByRole("group", { name: ok }));
    fireEvent.change(inner().getByLabelText("遷移先"), { target: { value: "devices" } });
    expect(button(/^1ダイアログを開く/).textContent).toContain("「ok」で閉じたら続きあり");
    expect(actions()[0]).toMatchObject({ onClose: { ok: [{ to: "devices" }] } });
    expect(screen.getByRole("group", { name: "「cancel」で閉じたときのアクション" })).toBeTruthy();
    // 「コードで見る」は、外側の並びにだけ
    expect(within(panel()).getAllByRole("button", { name: "コードで見る" })).toHaveLength(1);
    fireEvent.click(inner().getByRole("button", { name: "1 番目を削除" }));
    expect(actions()[0]).not.toHaveProperty("onClose");
    expect(labels()).toEqual([
      "アクションを追加（画面遷移）",
      "アクションを変更",
      "アクションを削除",
    ]);
  });

  it("ダイアログを閉じる: 結果を決める。その結果で続きを持つ画面を知らせる", () => {
    const { actions } = open("deviceDelete", "ok", CLICK, (p) => {
      nodeIn(p, "deviceDetail", "delete").events!.click = [
        { type: "openDialog", dialog: "deviceDelete", onClose: { done: [{ type: "back" }] } },
      ];
    });
    fireEvent.click(row(2));
    expect(form(2).getByText(/「ok」で閉じた続きは、まだありません/)).toBeTruthy();
    type(2, "結果", "だめ!");
    expect(form(2).getByText("英字・数字・_ で、数字以外で始めてください")).toBeTruthy();
    expect(actions()[1]).toEqual({ type: "closeDialog", result: "ok" });
    type(2, "結果", "done");
    expect(actions()[1]).toEqual({ type: "closeDialog", result: "done" });
    expect(form(2).getByText("「done」で閉じた続きは、「機器詳細」にあります")).toBeTruthy();
    type(2, "結果", "");
    expect(actions()[1]).toEqual({ type: "closeDialog" });
  });

  it("state を変える: 入れる先を選ぶ。値の欄は初期値の型に合わせる。新しい state も、ここで足せる", () => {
    const { store, actions, add } = openDelete([]);
    act(
      () =>
        void store.getState().edit("準備", (d) => {
          d.state = { count: 1, open: false, keyword: "", tags: ["a"] };
        }),
    );
    add("state を変える");
    expect(optionsOf(1, "state")).toEqual(["count", "open", "keyword", "tags"]);
    type(1, "値", "abc");
    expect(form(1).getByText("数値か、式（{{ }}）を入れてください")).toBeTruthy();
    type(1, "値", "{{ state.count + 1 }}");
    expect(actions()[0]).toEqual({
      type: "setState",
      path: "count",
      value: "{{ state.count + 1 }}",
    });
    // 式は、どの型にも入れられるので残す
    choose(1, "state", "open");
    expect(actions()[0]).toMatchObject({ path: "open", value: "{{ state.count + 1 }}" });
    expect(field(1, "値の式").value).toBe("{{ state.count + 1 }}");
    choose(1, "値", "v1");
    expect(actions()[0]).toMatchObject({ value: true });
    // 型の合わない値は、その state の初期値に
    choose(1, "state", "tags");
    expect(actions()[0]).toEqual({ type: "setState", path: "tags", value: ["a"] });
    type(1, "値", '["b", 1]');
    expect(actions()[0]).toMatchObject({ value: ["b", 1] });
    fireEvent.click(form(1).getByRole("button", { name: "＋ 新しい state" }));
    expect(store.getState().project.state).toHaveProperty("value1", "");
    expect(actions()[0]).toEqual({ type: "setState", path: "value1", value: "" });
    // 名前と初期値は、画面の設定で
    fireEvent.click(form(1).getByRole("button", { name: "名前と初期値…" }));
    expect(store.getState().selection).toEqual({ kind: "container", id: "deviceDetail" });
    expect(focusedName()).toBe("state value1 の名前");
  });

  it("レコードを選ぶ: 空にすると、選択を外す", () => {
    const { actions, add } = openDelete([]);
    add("レコードを選ぶ");
    expect(actions()[0]).toEqual({
      type: "select",
      entity: "Device",
      id: "{{ params.deviceId }}",
    });
    type(1, "選ぶレコード", "");
    expect(actions()[0]).toMatchObject({ id: null });
    expect(form(1).getByText("空なので、選択を外します")).toBeTruthy();
  });

  it("レコードを更新する: 項目を足して、型に合う欄で値を入れる。× で外す", () => {
    const { actions, add } = openDelete([]);
    add("レコードを更新する");
    expect(actions()[0]).toMatchObject({ match: { id: "{{ params.deviceId }}" }, set: {} });
    const addField = (name: string) => {
      press("変える項目に項目を追加");
      fireEvent.click(menuItem(name));
    };
    addField("状態");
    expect(focused()).toBe(field(1, "変える項目 状態"));
    expect(optionsOf(1, "変える項目 状態")).toEqual(["online", "offline", "warning", "式で決める"]);
    choose(1, "変える項目 状態", "v1");
    addField("名前");
    type(1, "変える項目 名前", "予備");
    expect(actions()[0]).toMatchObject({ set: { status: "offline", name: "予備" } });
    // もう入っている項目と、主キー・入れ子の一覧は出さない
    press("変える項目に項目を追加");
    expect(screen.getAllByRole("menuitem").map((e) => e.textContent)).toEqual([
      "型番（model）",
      "IP アドレス（ipAddress）",
      "ファームウェア（firmware）",
    ]);
    fireEvent.keyDown(focused()!, { key: "Escape" });
    press("状態を外す");
    expect(actions()[0]).toMatchObject({ set: { name: "予備" } });
    expect(focusedName()).toBe("名前を外す");
    press("名前を外す");
    expect(actions()[0]).toMatchObject({ set: {} });
    expect(focusedName()).toBe("変える項目に項目を追加");
  });

  it("レコードを更新する: 列挙の値を式で決める。式を消すと、先頭の値に戻る", () => {
    const { actions } = openDelete([
      { type: "updateRecord", entity: "Device", match: { id: "a" }, set: { status: "warning" } },
    ]);
    fireEvent.click(row(1));
    choose(1, "変える項目 状態", "expr");
    expect(actions()[0]).toMatchObject({ set: { status: '{{ "warning" }}' } });
    expect(focused()).toBe(field(1, "変える項目 状態の式"));
    type(1, "変える項目 状態の式", "");
    expect(actions()[0]).toMatchObject({ set: { status: "online" } });
  });

  it("レコードを作る: 必須の項目を示す。エンティティを変えると、入れ子なら親の欄が出る", () => {
    const { actions, add } = openDelete([]);
    add("レコードを作る");
    expect(form(1).getByText("必須の項目です")).toBeTruthy();
    type(1, "入れる値 名前", "新しい機器");
    expect(form(1).queryByText("必須の項目です")).toBeNull();
    press("名前を外す");
    expect(form(1).getByText("必須の項目がまだありません: 名前")).toBeTruthy();
    choose(1, "エンティティ", "Alarm");
    expect(actions()[0]).toEqual({
      type: "createRecord",
      entity: "Alarm",
      values: { level: "info", message: "" },
      parent: "{{ params.deviceId }}",
    });
    expect(field(1, "親のレコード").value).toBe("{{ params.deviceId }}");
  });

  it("レコードを削除する: 対象が空なら知らせる。手書きの、主キーでない条件も直せる", () => {
    const { actions } = open("dashboard", "toDevices", CLICK, (p) => {
      nodeIn(p, "dashboard", "toDevices").events = {
        click: [{ type: "deleteRecord", entity: "Alarm", match: { id: "", level: "info" } }],
      };
    });
    fireEvent.click(row(1));
    expect(form(1).getByText("どのレコードか、まだ決まっていません")).toBeTruthy();
    type(1, "対象", "a-1");
    choose(1, "対象のレベル", "none");
    expect(actions()[0]).toEqual({ type: "deleteRecord", entity: "Alarm", match: { id: "a-1" } });
  });

  it("フォームの中では、下書きを変える・保存するが使える", () => {
    const { actions, add } = open("deviceEdit", "cancel", CLICK);
    add("下書きを変える");
    expect(actions().at(-1)).toEqual({ type: "setDraft", field: "name", value: "" });
    const n = actions().length;
    choose(n, "項目", "status");
    expect(actions().at(-1)).toEqual({ type: "setDraft", field: "status", value: "online" });
    expect(row(n).textContent).toContain("下書きを変える: 状態 = online");
    add("下書きを保存する");
    expect(actions().at(-1)).toEqual({ type: "saveDraft" });
  });

  it("条件: 式だけを受け付ける。消すと、いつも実行する", () => {
    const { actions } = openDelete([{ type: "back" }]);
    fireEvent.click(row(1));
    type(1, "条件", "state.ok");
    expect(form(1).getByText(/条件は、式（\{\{ \}\}）で書いてください/)).toBeTruthy();
    expect(actions()).toEqual([{ type: "back" }]);
    type(1, "条件", "{{ data.Device.length > 0 }}");
    expect(actions()).toEqual([{ type: "back", when: "{{ data.Device.length > 0 }}" }]);
    type(1, "条件", "");
    expect(actions()).toEqual([{ type: "back" }]);
  });

  it("種類を変えると、同じ項目と条件は引き継ぐ。元の種類に戻すと、中身も戻る", () => {
    const click: Action[] = [
      {
        type: "openDialog",
        dialog: "deviceDelete",
        params: { deviceId: "dev-003" },
        onClose: { ok: [{ type: "back" }] },
        when: "{{ true }}",
      },
    ];
    const { actions } = openDelete(click);
    fireEvent.click(row(1));
    choose(1, "種類", "navigate");
    expect(actions()).toEqual([{ type: "navigate", to: "dashboard", when: "{{ true }}" }]);
    type(1, "条件", "{{ false }}");
    choose(1, "種類", "openDialog");
    expect(actions()).toEqual([{ ...click[0], when: "{{ false }}" }]);
    // 使えない種類は、選べない
    const disabled = [...field(1, "種類").querySelectorAll("option")].filter((o) => o.disabled);
    expect(disabled.map((o) => o.value)).toEqual(["closeDialog", "setDraft", "saveDraft"]);
  });
});

describe("コードで見る", () => {
  const code = () => within(panel()).getByLabelText<HTMLTextAreaElement>(`${CLICK}のコード`);
  const write = (text: string) => {
    act(() => code().focus());
    fireEvent.change(code(), { target: { value: text } });
  };

  it("並びの全体を、保存する形のまま見て直せる。もう一度押すと、フォームに戻る", () => {
    const { actions, labels } = openDelete();
    press("コードで見る");
    expect(button("コードで見る").getAttribute("aria-pressed")).toBe("true");
    expect(JSON.parse(code().value)).toEqual(actions());
    expect(within(panel()).queryByRole("button", { name: "1 番目を削除" })).toBeNull();
    write('[{"type":"back"}]');
    act(() => code().blur());
    expect(actions()).toEqual([{ type: "back" }]);
    expect(labels()).toEqual(["アクションを変更（コード）"]);
    // 書き方だけを直した形で出す
    const neat = '[\n  {\n    "type": "back"\n  }\n]';
    expect(code().value).toBe(neat);
    // 空白だけを変えて確定しても、履歴は増えず、表示は整った形に戻る
    write('[ {"type":"back"} ]');
    act(() => code().blur());
    expect(labels()).toHaveLength(1);
    expect(code().value).toBe(neat);
    write("");
    act(() => code().blur());
    expect(actions()).toEqual([]);
    press("コードで見る");
    expect(button("押したときのアクションを追加")).toBeTruthy();
  });

  it("読めない・スキーマに合わない中身は、理由を出して確定しない。Enter は改行、⌘Enter で確定、Esc で戻す", () => {
    const { actions } = openDelete([{ type: "back" }]);
    press("コードで見る");
    write('[{ "type": "setState", "path": "1bad", "value": 1 }]');
    fireEvent.keyDown(code(), { key: "Enter" });
    expect(within(panel()).queryByText(/path:/)).toBeNull();
    fireEvent.keyDown(code(), { key: "Enter", metaKey: true });
    expect(within(panel()).getByText(/^\[0\]\.path: /)).toBeTruthy();
    expect(actions()).toEqual([{ type: "back" }]);
    fireEvent.keyDown(code(), { key: "Escape" });
    expect(JSON.parse(code().value)).toEqual([{ type: "back" }]);
    write("[{]");
    act(() => code().blur());
    expect(within(panel()).getByText(/^JSON として読めません/)).toBeTruthy();
    write('[{ "type": "back", "when": "{{ true }}" }]');
    fireEvent.keyDown(code(), { key: "Enter", ctrlKey: true });
    expect(actions()).toEqual([{ type: "back", when: "{{ true }}" }]);
  });
});
