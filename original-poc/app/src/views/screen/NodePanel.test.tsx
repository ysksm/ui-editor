import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { findNode, type Project } from "@ui-editor/poc-model";
import { StrictMode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext } from "../../state/store";

afterEach(cleanup);

function renderDetail() {
  const store = createEditorStore({ project: loadExample(), view: "screen" });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  act(() => store.getState().select({ kind: "container", id: "deviceDetail" }));
  return store;
}

const outline = () => screen.getByRole("region", { name: "中身" });
const panel = () => screen.getByRole("region", { name: "部品の編集" });
const sample = () => screen.getByRole("region", { name: "この画面のプレビュー" });
const detailRoot = (store: ReturnType<typeof renderDetail>) =>
  store.getState().project.screens.find((s) => s.id === "deviceDetail")!.root;
const commit = (label: string, value: string) => {
  const input = within(panel()).getByLabelText(label) as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};

describe("画面ビュー: 部品の編集", () => {
  it("選んだ Box にパレットから部品を足し、文言を変えるとプレビューに出る", () => {
    const store = renderDetail();
    fireEvent.click(within(outline()).getByText("toolbar"));
    fireEvent.change(within(outline()).getByLabelText("部品を追加"), {
      target: { value: "Button" },
    });
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "deviceDetail",
      node: "button1",
    });
    expect(findNode(detailRoot(store), "toolbar")!.children!.map((n) => n.id)).toEqual([
      "delete",
      "back",
      "button1",
    ]);
    commit("文言（button1）", "設定へ");
    expect(within(sample()).getByRole("button", { name: "設定へ" })).toBeTruthy();
  });

  it("文言の並べ替え・削除", () => {
    const store = renderDetail();
    fireEvent.click(within(outline()).getByText("model"));
    commit("文言（model）", "ファームウェア: {{ record?.firmware }}");
    expect(within(sample()).getByText("ファームウェア: 4.2.1")).toBeTruthy();
    fireEvent.click(within(panel()).getByRole("button", { name: "部品を上へ" }));
    expect(
      detailRoot(store)!
        .children!.map((n) => n.id)
        .slice(0, 2),
    ).toEqual(["model", "title"]);
    fireEvent.click(within(panel()).getByRole("button", { name: "部品を削除" }));
    expect(findNode(detailRoot(store), "model")).toBeUndefined();
    // 消した後は、近くの部品（次の兄弟）を選ぶ（細かい決まりは node-moves.test.tsx）
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "deviceDetail",
      node: "title",
    });
  });

  it("式の欄は、収まらない式も読めるように、保存されている全文を title に持つ", () => {
    renderDetail();
    fireEvent.click(within(outline()).getByText("model"));
    const input = () => within(panel()).getByLabelText("文言（model）") as HTMLInputElement;
    expect(input().value).not.toBe("");
    expect(input().title).toBe(input().value);
    commit("文言（model）", "ファームウェア: {{ record?.firmware }}");
    expect(input().title).toBe("ファームウェア: {{ record?.firmware }}");
    // 空の欄には空の title を付けない
    fireEvent.click(within(outline()).getByText("toolbar"));
    const when = within(panel()).getByLabelText("表示条件（toolbar）") as HTMLInputElement;
    expect(when.value).toBe("");
    expect(when.hasAttribute("title")).toBe(false);
  });

  it("式の欄: 今の値での結果・何の値か・候補が出て、選ぶと入る。表示条件には効き方も出る", () => {
    renderDetail();
    fireEvent.click(within(outline()).getByText("model"));
    const pop = () => document.querySelector(".expr-pop");
    const names = () =>
      screen
        .getAllByRole("option")
        .map((o) => o.querySelector(".expr-option-name")?.textContent)
        .filter((n) => n !== undefined);
    const input = within(panel()).getByLabelText("文言（model）") as HTMLInputElement;
    act(() => input.focus());
    expect(pop()!.textContent).toContain("表示するデータ: コアスイッチ A（dev-001）");
    fireEvent.input(input, { target: { value: "ファームウェア: {{ record?.firm" } });
    expect(names()).toEqual(["record?.firmware"]);
    expect(pop()!.textContent).toContain("ファームウェア");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("ファームウェア: {{ record?.firmware }}");
    expect(pop()!.textContent).toContain('"ファームウェア: 4.2.1"文字列');
    fireEvent.keyDown(input, { key: "Enter" });
    expect(pop()).toBeNull();
    expect(within(sample()).getByText("ファームウェア: 4.2.1")).toBeTruthy();

    // 表示するデータを替えると、そのデータで評価する
    fireEvent.change(within(sample()).getByLabelText("表示するデータ"), { target: { value: "" } });
    const when = within(panel()).getByLabelText("表示条件（model）") as HTMLInputElement;
    act(() => when.focus());
    fireEvent.input(when, { target: { value: "{{ record != null }}" } });
    expect(pop()!.textContent).toContain("false真偽表示されません");
    expect(pop()!.textContent).toContain("表示するデータ: レコードなし");
    // 真偽で決める欄には、条件の形の候補が先頭に出る
    fireEvent.keyDown(when, { key: "ArrowDown" });
    expect(names()[0]).toBe('record?.status === "online"');
  });

  it("表の列を足し、行の候補（row）を出す。イベントのアクションを足す", () => {
    const store = renderDetail();
    fireEvent.click(within(outline()).getByText("alarms"));
    fireEvent.change(within(panel()).getByLabelText("行の種類（alarms）"), {
      target: { value: "Alarm" },
    });
    fireEvent.click(within(panel()).getByRole("button", { name: "＋ 列" }));
    const value = within(panel()).getByLabelText("列 4 の値") as HTMLInputElement;
    act(() => value.focus());
    fireEvent.keyDown(value, { key: "ArrowDown" });
    expect(screen.getByRole("listbox", { name: "式の候補" }).textContent).toContain(
      "row.occurredAt",
    );
    expect(document.querySelector(".expr-pop")!.textContent).toContain("表の 1 行目の値");
    fireEvent.change(value, { target: { value: "{{ row.occurredAt }}" } });
    fireEvent.blur(value);
    const table = findNode(detailRoot(store), "alarms")!;
    expect(table.props!.columns).toHaveLength(4);
    // 足すと、押した行のレコードで埋めて、フォームが開く
    fireEvent.click(button("行を押したときのアクションを追加"));
    fireEvent.click(screen.getByRole("menuitem", { name: /^レコードを選ぶ/ }));
    expect(findNode(detailRoot(store), "alarms")!.events!.rowClick).toEqual([
      { type: "select", entity: "Alarm", id: "{{ event.row.id }}" },
    ]);
    const form = within(screen.getByRole("group", { name: "1 番目の設定" }));
    expect((form.getByLabelText("選ぶレコード") as HTMLInputElement).value).toBe(
      "{{ event.row.id }}",
    );
  });
});

describe("画面ビュー: 部品から遷移を作る・仮の部品の遷移を移す（FR-UI-03）", () => {
  it("ボタンを足して遷移を作る。仮の部品のままの遷移を本物のボタンに移す", () => {
    const store = renderDetail();
    // 詳細に仮のボタン（→ 機器一覧）を足しておく
    act(() =>
      store.getState().edit("準備", (d) => {
        const toolbar = findNode(d.screens.find((s) => s.id === "deviceDetail")!.root, "toolbar")!;
        toolbar.children!.push({
          id: "btn9",
          type: "Button",
          placeholder: true,
          props: { label: "機器一覧へ" },
          events: { click: [{ type: "navigate", to: "devices" }] },
        });
      }),
    );
    fireEvent.click(within(outline()).getByText("toolbar"));
    fireEvent.change(within(outline()).getByLabelText("部品を追加"), {
      target: { value: "Button" },
    });
    const group = () => within(panel()).getByRole("group", { name: "部品の遷移" });
    fireEvent.change(within(group()).getByLabelText("追加する遷移の遷移先"), {
      target: { value: "deviceEdit" },
    });
    fireEvent.click(within(group()).getByRole("button", { name: "遷移を追加" }));
    expect(findNode(detailRoot(store), "button1")!.events!.click).toEqual([
      { type: "openDialog", dialog: "deviceEdit", params: { deviceId: "{{ params.deviceId }}" } },
    ]);
    expect(within(group()).getByRole("list", { name: "この部品の遷移" }).textContent).toContain(
      "→ 機器の編集",
    );
    // 同じ遷移がもうあるので、続けて押しても増えない（フォーカスを持てるように、disabled にはしない）
    const more = within(group()).getByRole("button", { name: "遷移を追加" });
    expect(more.getAttribute("aria-disabled")).toBe("true");
    expect(more.title).toBe("「機器の編集」への遷移は、もうあります");
    fireEvent.click(more);
    expect(findNode(detailRoot(store), "button1")!.events!.click).toHaveLength(1);
    // 仮の部品のままの遷移をこのボタンに移すと、仮のボタンは消える
    const placeholders = within(group()).getByRole("list", { name: "仮の部品の遷移" });
    fireEvent.click(within(placeholders).getByRole("button", { name: "この部品に移す" }));
    expect(findNode(detailRoot(store), "btn9")).toBeUndefined();
    expect(findNode(detailRoot(store), "button1")!.events!.click!.map((a) => a.type)).toEqual([
      "openDialog",
      "navigate",
    ]);
  });
});

it("押せない部品（入力の欄）には、遷移の区画を出さない。値を変えたときのアクションに遷移があれば、それを出す", () => {
  const store = renderDetail();
  act(() => store.getState().select({ kind: "node", container: "deviceEdit", node: "name" }));
  expect(within(panel()).queryByRole("group", { name: "部品の遷移" })).toBeNull();
  act(
    () =>
      void store.getState().edit("準備", (d) => {
        findNode(d.dialogs[0]!.root, "name")!.events = {
          change: [{ type: "navigate", to: "devices" }],
        };
      }),
  );
  const own = within(panel()).getByRole("group", { name: "部品の遷移" });
  expect(own.textContent).toContain("→ 機器一覧値を変えたとき");
  expect(within(own).queryByRole("button", { name: "遷移を追加" })).toBeNull();
});

// ---- 値の型: 真偽・数値・配列の欄は、その型で保存する ----

type Store = ReturnType<typeof createEditorStore>;

/** 画面ビューで、その画面・ダイアログを開く。`prepare` で題材を先に書き換えられる（壊れた保存など）。 */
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
const rootOf = (project: Project, container: string) =>
  [...project.screens, ...project.dialogs].find((c) => c.id === container)!.root;
const nodeIn = (project: Project, container: string, node: string) =>
  findNode(rootOf(project, container), node)!;
const propsOf = (store: Store, container: string, node: string) =>
  nodeIn(store.getState().project, container, node).props!;
const pick = (id: string) => fireEvent.click(within(outline()).getByText(id, { exact: true }));
const field = (label: string) => within(panel()).getByLabelText(label) as HTMLInputElement;
const choose = (label: string, value: string) =>
  fireEvent.change(within(panel()).getByLabelText(label), { target: { value } });
const button = (name: string) => within(panel()).getByRole("button", { name }) as HTMLButtonElement;
const past = (store: Store) => store.getState().history.past.length;
const errorCount = (store: Store) => store.getState().issues.length;
/** パレットから部品を足して、その id を返す（足した部品が選ばれる）。 */
function addPart(store: Store, box: string, type: string): string {
  pick(box);
  fireEvent.change(within(outline()).getByLabelText("部品を追加"), { target: { value: type } });
  const selection = store.getState().selection;
  if (selection?.kind !== "node") throw new Error("部品が選ばれていません");
  return selection.node;
}

describe("部品のパネル: 選択肢（Select）", () => {
  const options = (store: Store) => propsOf(store, "deviceEdit", "status").options;
  const shown = () =>
    [...within(sample()).getByLabelText(/^状態/).querySelectorAll("option")].map(
      (o) => o.textContent,
    );
  const ORIGINAL = [
    { value: "online", label: "online" },
    { value: "offline", label: "offline" },
    { value: "warning", label: "warning" },
  ];
  const open = (prepare?: (project: Project) => void) => {
    const store = renderAt("deviceEdit", prepare);
    pick("status");
    return store;
  };
  const group = () => within(panel()).getByRole("group", { name: "選択肢" });

  it("行（値・表示名）で出る。表示名を直しても配列のまま保存され、プレビューの選択肢もそのとおり変わる", () => {
    const store = open();
    expect(group().querySelectorAll(".column-row")).toHaveLength(3);
    expect(field("選択肢 1 の値").value).toBe("online");
    expect(field("選択肢 1 の表示名").value).toBe("online");
    expect(within(panel()).queryByLabelText("選択肢（status）")).toBeNull();
    commit("選択肢 1 の表示名", "稼働中");
    expect(options(store)).toEqual([{ value: "online", label: "稼働中" }, ...ORIGINAL.slice(1)]);
    expect(shown()).toEqual(["（選んでください）", "稼働中", "offline", "warning"]);
    commit("選択肢 2 の値", "down");
    expect(options(store)).toEqual([
      { value: "online", label: "稼働中" },
      { value: "down", label: "offline" },
      ORIGINAL[2],
    ]);
  });

  it("「＋ 選択肢」で末尾に足し、× で消す。表示名を空にすると label を消す（プレビューは値を出す）", () => {
    const store = open();
    fireEvent.click(button("＋ 選択肢"));
    expect(options(store)).toEqual([...ORIGINAL, { value: "value4", label: "選択肢 4" }]);
    expect(shown()).toEqual(["（選んでください）", "online", "offline", "warning", "選択肢 4"]);
    fireEvent.click(button("選択肢 2 を削除"));
    expect(options(store)).toEqual([
      ORIGINAL[0],
      ORIGINAL[2],
      { value: "value4", label: "選択肢 4" },
    ]);
    commit("選択肢 3 の表示名", "");
    expect(options(store)).toEqual([ORIGINAL[0], ORIGINAL[2], { value: "value4" }]);
    expect(shown()).toEqual(["（選んでください）", "online", "warning", "value4"]);
    // 値は空でも残す（行を消すのは ×）
    commit("選択肢 3 の値", "");
    expect(options(store)).toEqual([ORIGINAL[0], ORIGINAL[2], { value: "" }]);
  });

  it("行の欄は確定を止めない（validate なし）。× で行を消しても、打った値・理由がほかの行に残らない", () => {
    const store = open();
    /** 行ごとの、欄の下の誤り。 */
    const errors = () =>
      [...group().querySelectorAll(".column-row")].map((row) =>
        [...row.querySelectorAll(".field-error")].map((e) => e.textContent),
      );
    // 2 行目の値を打ってから、1 行目の × を押す（押す前にフォーカスが外れて確定する）
    const second = field("選択肢 2 の値");
    second.focus();
    fireEvent.change(second, { target: { value: "{{ 閉じていない" } });
    fireEvent.blur(second);
    // 保存はされて、保存した値の検証のエラーがその欄の下に出る（欄が持つ理由ではなく、検証の結果から出す）
    expect(options(store)).toEqual([
      ORIGINAL[0],
      { value: "{{ 閉じていない", label: "offline" },
      ORIGINAL[2],
    ]);
    expect(errors()).toEqual([[], ["`{{` が閉じられていません"], []]);
    fireEvent.click(button("選択肢 1 を削除"));
    expect(options(store)).toEqual([{ value: "{{ 閉じていない", label: "offline" }, ORIGINAL[2]]);
    // 欄に出ているのは、保存されている値だけ
    const rows = [...group().querySelectorAll(".column-row")].map((row) =>
      [...row.querySelectorAll("input")].map((i) => [i.value, i.getAttribute("data-draft")]),
    );
    expect(rows).toEqual([
      [
        ["{{ 閉じていない", "clean"],
        ["offline", "clean"],
      ],
      [
        ["warning", "clean"],
        ["warning", "clean"],
      ],
    ]);
    // 誤りは、値と一緒に 1 行目へ移る（前の 2 行目の場所には残らない）
    expect(errors()).toEqual([["`{{` が閉じられていません"], []]);
    expect(
      [...group().querySelectorAll("[aria-invalid]")].map((e) => e.getAttribute("aria-label")),
    ).toEqual(["選択肢 1 の値"]);
  });

  it("「式で渡す」: 行をまとめて 1 つの式にする（プレビューも検証も変わらない）。「行に直す」で元の行に戻る", () => {
    const store = open();
    const before = { shown: shown(), issues: errorCount(store), past: past(store) };
    fireEvent.click(button("式で渡す"));
    expect(options(store)).toBe(`{{ ${JSON.stringify(ORIGINAL)} }}`);
    expect(past(store)).toBe(before.past + 1);
    expect(shown()).toEqual(before.shown);
    expect(errorCount(store)).toBe(before.issues);
    // 行の代わりに式の欄が出て、フォーカスがそこへ移る
    expect(within(panel()).queryByRole("group", { name: "選択肢" })).toBeNull();
    expect(document.activeElement).toBe(field("選択肢（status）"));
    expect(field("選択肢（status）").value).toBe(`{{ ${JSON.stringify(ORIGINAL)} }}`);
    fireEvent.click(button("行に直す"));
    expect(options(store)).toEqual(ORIGINAL);
    expect(shown()).toEqual(before.shown);
    expect(document.activeElement).toBe(field("選択肢 1 の値"));
  });

  it("行の表示名が式のときは、まとめて式にできない（「式で渡す」は押せず、理由を title に出す）", () => {
    const store = open();
    expect(button("式で渡す").disabled).toBe(false);
    expect(button("式で渡す").hasAttribute("title")).toBe(false);
    commit("選択肢 1 の表示名", "{{ record?.name }}");
    expect(options(store)).toEqual([
      { value: "online", label: "{{ record?.name }}" },
      ...ORIGINAL.slice(1),
    ]);
    expect(button("式で渡す").disabled).toBe(true);
    expect(button("式で渡す").title).toBe(
      "行の中に式（{{ }}）か }} があるので、まとめて式にはできません",
    );
  });

  it("式の欄: 式でない値は理由を出して確定しない。空で確定すると項目を消して、行の形に戻る", () => {
    const store = open((p) => {
      nodeIn(p, "deviceEdit", "status").props!.options = "{{ data.Status }}";
    });
    expect(field("選択肢（status）").value).toBe("{{ data.Status }}");
    // 中身が、オブジェクトを並べた JSON の配列でない式は、行に直せない
    expect(button("行に直す").disabled).toBe(true);
    expect(button("行に直す").title).toBe(
      '式の中身が [{ "value": "a" }] の形の JSON のときだけ、行に直せます',
    );
    commit("選択肢（status）", "online, offline");
    expect(options(store)).toBe("{{ data.Status }}");
    expect(
      within(panel()).getByText(
        "式（{{ }}）を入れてください。行で入れるときは、空にして確定します",
      ),
    ).toBeTruthy();
    expect(field("選択肢（status）").value).toBe("online, offline");
    commit("選択肢（status）", "");
    expect(propsOf(store, "deviceEdit", "status")).not.toHaveProperty("options");
    expect(group().querySelectorAll(".column-row")).toHaveLength(0);
    fireEvent.click(button("＋ 選択肢"));
    expect(options(store)).toEqual([{ value: "value1", label: "選択肢 1" }]);
  });

  it("壊れた保存（JSON の文字列）: 行にせず、注記つきの欄で出す。「直す」で配列に直る", () => {
    const text = JSON.stringify(ORIGINAL);
    const store = open((p) => {
      nodeIn(p, "deviceEdit", "status").props!.options = text;
    });
    expect(shown()).toEqual(["（選んでください）"]);
    expect(field("選択肢（status）").value).toBe(text);
    const note = panel().querySelector(".field-note")!;
    expect(note.textContent).toBe("文字列で保存されています。プレビューでは選択肢が出ません 直す");
    expect(within(panel()).queryByRole("button", { name: "行に直す" })).toBeNull();
    // 開いただけ・フォーカスを通しただけでは書き換えない
    fireEvent.focus(field("選択肢（status）"));
    fireEvent.blur(field("選択肢（status）"));
    expect(options(store)).toBe(text);
    fireEvent.click(button("選択肢を直す"));
    expect(options(store)).toEqual(ORIGINAL);
    expect(shown()).toEqual(["（選んでください）", "online", "offline", "warning"]);
    expect(panel().querySelector(".field-note")).toBeNull();
    expect(document.activeElement).toBe(field("選択肢 1 の値"));
  });

  it("壊れた保存（値と表示名の形でない配列・読めない文字列）: 注記つきの欄で出す（「直す」は出さない）。空にして確定すると行で入れ直せる", () => {
    const store = open((p) => {
      nodeIn(p, "deviceEdit", "status").props!.options = ["a", "b"];
    });
    expect(field("選択肢（status）").value).toBe('["a","b"]');
    expect(panel().querySelector(".field-note")!.textContent).toBe(
      "値と表示名の形になっていない行があります。プレビューでは正しく出ません。空にして確定すると、行で入れ直せます",
    );
    expect(within(panel()).queryByRole("button", { name: "選択肢を直す" })).toBeNull();
    expect(within(panel()).queryByRole("button", { name: "行に直す" })).toBeNull();
    expect(within(panel()).queryByRole("group", { name: "選択肢" })).toBeNull();
    commit("選択肢（status）", "");
    expect(propsOf(store, "deviceEdit", "status")).not.toHaveProperty("options");
    expect(within(panel()).getByRole("group", { name: "選択肢" })).toBeTruthy();
    cleanup();

    open((p) => {
      nodeIn(p, "deviceEdit", "status").props!.options = "online, offline";
    });
    expect(panel().querySelector(".field-note")!.textContent).toBe(
      "文字列で保存されています。プレビューでは選択肢が出ません",
    );
    expect(within(panel()).queryByRole("button", { name: "選択肢を直す" })).toBeNull();
  });
});

describe("部品のパネル: 真偽の欄（無効・チェック）", () => {
  const disabled = (store: Store) => propsOf(store, "devices", "toDashboard").disabled;
  const previewButton = () =>
    within(sample()).getByRole("button", { name: "ダッシュボードへ" }) as HTMLButtonElement;
  const open = (prepare?: (project: Project) => void) => {
    const store = renderAt("devices", prepare);
    pick("toDashboard");
    return store;
  };
  const optionTexts = (label: string) =>
    [...field(label).querySelectorAll("option")].map((o) => o.textContent);

  it("「無効」は いいえ／はい／式で決める から選ぶ。真偽値で保存され、プレビューのボタンがそのとおりになる", () => {
    const store = open();
    expect(field("無効（toDashboard）").tagName).toBe("SELECT");
    expect(optionTexts("無効（toDashboard）")).toEqual(["いいえ", "はい", "式で決める"]);
    expect(field("無効（toDashboard）").value).toBe("no");
    choose("無効（toDashboard）", "yes");
    expect(disabled(store)).toBe(true);
    expect(previewButton().disabled).toBe(true);
    choose("無効（toDashboard）", "no");
    expect(disabled(store)).toBe(false);
    expect(previewButton().disabled).toBe(false);
    expect(within(panel()).queryByLabelText("無効の式（toDashboard）")).toBeNull();
  });

  it("「式で決める」: 今の効き方の式を 1 回の編集で保存し、式の欄へフォーカスを移す", () => {
    const store = open();
    const before = past(store);
    choose("無効（toDashboard）", "expr");
    expect(disabled(store)).toBe("{{ false }}");
    expect(past(store)).toBe(before + 1);
    expect(field("無効（toDashboard）").value).toBe("expr");
    expect(document.activeElement).toBe(field("無効の式（toDashboard）"));
    expect(field("無効の式（toDashboard）").value).toBe("{{ false }}");
    expect(previewButton().disabled).toBe(false);
    // 式の欄は「無効」の行のすぐ下
    const rows = [...panel().querySelectorAll("label.row")];
    const at = rows.indexOf(field("無効（toDashboard）").closest("label")!);
    expect(rows[at + 1]).toBe(field("無効の式（toDashboard）").closest("label"));
    expect(rows[at + 1]!.querySelector("span")!.textContent).toBe("無効の式");
    cleanup();

    // 「はい」から選ぶと {{ true }}（選んだだけではプレビューを変えない）
    const yes = open((p) => {
      nodeIn(p, "devices", "toDashboard").props!.disabled = true;
    });
    choose("無効（toDashboard）", "expr");
    expect(disabled(yes)).toBe("{{ true }}");
    expect(previewButton().disabled).toBe(true);
  });

  it("式の欄: {{ }} の無い値は理由を出して確定しない。空で確定すると項目を消して「いいえ」に戻る", () => {
    const store = open();
    choose("無効（toDashboard）", "expr");
    commit("無効の式（toDashboard）", "state.selection.Device");
    expect(disabled(store)).toBe("{{ false }}");
    expect(within(panel()).getByText("式は {{ }} で囲んでください")).toBeTruthy();
    expect(field("無効の式（toDashboard）").value).toBe("state.selection.Device");
    expect(field("無効の式（toDashboard）").getAttribute("aria-invalid")).toBe("true");
    commit("無効の式（toDashboard）", "{{ state.selection.Device == null }}");
    expect(disabled(store)).toBe("{{ state.selection.Device == null }}");
    expect(within(panel()).queryByText("式は {{ }} で囲んでください")).toBeNull();
    expect(previewButton().disabled).toBe(true);
    commit("無効の式（toDashboard）", "");
    expect(propsOf(store, "devices", "toDashboard")).not.toHaveProperty("disabled");
    expect(field("無効（toDashboard）").value).toBe("no");
    expect(within(panel()).queryByLabelText("無効の式（toDashboard）")).toBeNull();
    expect(previewButton().disabled).toBe(false);
  });

  it('壊れた保存（文字列の "false"）: 今の値の選択肢と注記を出す。自動では書き換えず、「いいえ」を選ぶと false になる', () => {
    const store = open((p) => {
      nodeIn(p, "devices", "toDashboard").props!.disabled = "false";
    });
    expect(previewButton().disabled).toBe(true);
    expect(optionTexts("無効（toDashboard）")).toEqual([
      '文字列 "false"',
      "いいえ",
      "はい",
      "式で決める",
    ]);
    expect(field("無効（toDashboard）").value).toBe("broken");
    const note = panel().querySelector("p.field-note")!;
    expect(note.textContent).toBe(
      "文字列で保存されています。プレビューではいつも押せません。「いいえ」か「はい」を選び直すと直ります",
    );
    // 注記は「無効」の行のすぐ後ろ（行の中には入れない）
    expect(note.previousElementSibling).toBe(field("無効（toDashboard）").closest(".prop-row"));
    expect(disabled(store)).toBe("false");
    choose("無効（toDashboard）", "no");
    expect(disabled(store)).toBe(false);
    expect(previewButton().disabled).toBe(false);
    expect(panel().querySelector("p.field-note")).toBeNull();
    expect(optionTexts("無効（toDashboard）")).toEqual(["いいえ", "はい", "式で決める"]);
  });

  it('文字列の "false" から「式で決める」: 無効は {{ true }}（今は押せない）、チェックは {{ false }}（今は付かない）', () => {
    const store = open((p) => {
      nodeIn(p, "devices", "toDashboard").props!.disabled = "false";
      nodeIn(p, "devices", "toolbar").children!.push({
        id: "agree",
        type: "Checkbox",
        props: { label: "同意する", checked: "false" },
      });
    });
    choose("無効（toDashboard）", "expr");
    expect(disabled(store)).toBe("{{ true }}");
    expect(previewButton().disabled).toBe(true);
    pick("agree");
    expect(panel().querySelector("p.field-note")!.textContent).toBe(
      "文字列で保存されています。プレビューではチェックが付きません。「いいえ」か「はい」を選び直すと直ります",
    );
    choose("チェック（agree）", "expr");
    expect(propsOf(store, "devices", "agree").checked).toBe("{{ false }}");
    expect(document.activeElement).toBe(field("チェックの式（agree）"));
  });

  it("Checkbox の「チェック」: 「はい」で true が保存され、プレビューのチェックが付く", () => {
    const store = renderAt("devices");
    const id = addPart(store, "toolbar", "Checkbox");
    expect(field(`チェック（${id}）`).value).toBe("no");
    const box = () => within(sample()).getByLabelText("チェック") as HTMLInputElement;
    expect(box().checked).toBe(false);
    choose(`チェック（${id}）`, "yes");
    expect(propsOf(store, "devices", id).checked).toBe(true);
    expect(box().checked).toBe(true);
    choose(`チェック（${id}）`, "no");
    expect(propsOf(store, "devices", id).checked).toBe(false);
    expect(box().checked).toBe(false);
  });
});

describe("部品のパネル: 数値の欄（値・間隔）", () => {
  it("NumberInput の「値」: 数値は数値で保存する。数値でも式でもない値は、理由を出して確定しない", () => {
    const store = renderAt("devices");
    const id = addPart(store, "toolbar", "NumberInput");
    const value = () => propsOf(store, "devices", id).value;
    expect(value()).toBe(0);
    commit(`値（${id}）`, "5");
    expect(value()).toBe(5);
    commit(`値（${id}）`, "abc");
    expect(value()).toBe(5);
    expect(within(panel()).getByText("数値か、式（{{ }}）を入れてください")).toBeTruthy();
    expect(field(`値（${id}）`).value).toBe("abc");
    commit(`値（${id}）`, "{{ state.count }}");
    expect(value()).toBe("{{ state.count }}");
    expect(within(panel()).queryByText("数値か、式（{{ }}）を入れてください")).toBeNull();
    commit(`値（${id}）`, "");
    expect(propsOf(store, "devices", id)).not.toHaveProperty("value");
  });

  it("TextInput・Select の「値」は文字列のまま（数字を入れても数値にしない）", () => {
    const store = renderAt("deviceEdit");
    pick("name");
    commit("値（name）", "5");
    expect(propsOf(store, "deviceEdit", "name").value).toBe("5");
    expect(panel().querySelector(".field-note")).toBeNull();
    pick("status");
    commit("値（status）", "online");
    expect(propsOf(store, "deviceEdit", "status").value).toBe("online");
  });

  it("Box の「間隔」: 数値は数値、単位つきの長さは文字列で保存する。それ以外は理由を出して確定せず、打った値を残す", () => {
    const store = renderAt("devices");
    pick("toolbar");
    const gap = () => propsOf(store, "devices", "toolbar").gap;
    const box = () => within(sample()).getByRole("button", { name: "編集" }).parentElement!;
    commit("間隔（toolbar）", "16");
    expect(gap()).toBe(16);
    expect(box().style.gap).toBe("16px");
    commit("間隔（toolbar）", "1rem");
    expect(gap()).toBe("1rem");
    expect(box().style.gap).toBe("1rem");
    // 単位つきの値は壊れた保存ではない
    expect(panel().querySelector(".field-note")).toBeNull();
    commit("間隔（toolbar）", "広め");
    expect(gap()).toBe("1rem");
    expect(
      within(panel()).getByText("数値（px）か、単位つきの長さ（例: 1rem）を入れてください"),
    ).toBeTruthy();
    expect(field("間隔（toolbar）").value).toBe("広め");
    fireEvent.keyDown(field("間隔（toolbar）"), { key: "Escape" });
    expect(field("間隔（toolbar）").value).toBe("1rem");
    commit("間隔（toolbar）", "");
    expect(propsOf(store, "devices", "toolbar")).not.toHaveProperty("gap");
  });

  it("書き方だけが違う値（保存すると同じ値になる）を確定したら、欄を保存値の表示へ戻す（履歴は増えず、打ちかけの印を残さない）", () => {
    const store = renderAt("devices");
    pick("toolbar");
    commit("間隔（toolbar）", "2rem");
    const before = past(store);
    for (const text of ["2rem ", " 2rem"]) {
      commit("間隔（toolbar）", text);
      expect(field("間隔（toolbar）").value).toBe("2rem");
      expect(field("間隔（toolbar）").getAttribute("data-draft")).toBe("clean");
    }
    commit("間隔（toolbar）", "16");
    commit("間隔（toolbar）", "16.0");
    expect(field("間隔（toolbar）").value).toBe("16");
    expect(field("間隔（toolbar）").getAttribute("data-draft")).toBe("clean");
    expect(propsOf(store, "devices", "toolbar").gap).toBe(16);
    expect(past(store)).toBe(before + 1);
    expect(panel().querySelector(".field-error")).toBeNull();

    const id = addPart(store, "toolbar", "NumberInput");
    commit(`値（${id}）`, "16");
    commit(`値（${id}）`, " 16.0 ");
    expect(field(`値（${id}）`).value).toBe("16");
    expect(field(`値（${id}）`).getAttribute("data-draft")).toBe("clean");
    expect(propsOf(store, "devices", id).value).toBe(16);
  });

  it("文字列で保存された数値（壊れた保存）に、別の書き方で打って確定すると、数値に直る（欄の表示は同じ文字でも、打った文字を残さない）", () => {
    const store = renderAt("devices", (p) => {
      nodeIn(p, "devices", "toolbar").props!.gap = "16";
    });
    pick("toolbar");
    expect(button("間隔を直す")).toBeTruthy();
    commit("間隔（toolbar）", "16.0");
    expect(propsOf(store, "devices", "toolbar").gap).toBe(16);
    expect(field("間隔（toolbar）").value).toBe("16");
    expect(field("間隔（toolbar）").getAttribute("data-draft")).toBe("clean");
    expect(panel().querySelector(".field-note")).toBeNull();
  });

  it("Box の「間隔」: 負の数・16 進の書き方は、理由を出して確定しない（NumberInput の「値」は負の数も保存する）", () => {
    const store = renderAt("devices");
    pick("toolbar");
    commit("間隔（toolbar）", "16");
    commit("間隔（toolbar）", "-4");
    expect(propsOf(store, "devices", "toolbar").gap).toBe(16);
    expect(
      within(panel()).getByText("0 以上の数値にしてください（負の間隔は効きません）"),
    ).toBeTruthy();
    expect(field("間隔（toolbar）").value).toBe("-4");
    commit("間隔（toolbar）", "0x10");
    expect(propsOf(store, "devices", "toolbar").gap).toBe(16);
    expect(
      within(panel()).getByText("数値（px）か、単位つきの長さ（例: 1rem）を入れてください"),
    ).toBeTruthy();
    fireEvent.keyDown(field("間隔（toolbar）"), { key: "Escape" });

    const id = addPart(store, "toolbar", "NumberInput");
    commit(`値（${id}）`, "-4");
    expect(propsOf(store, "devices", id).value).toBe(-4);
  });

  it("壊れた保存（文字列の数値）: 注記と「直す」を出す。「直す」で数値になり、フォーカスはその欄に残る", () => {
    const store = renderAt("devices", (p) => {
      const toolbar = nodeIn(p, "devices", "toolbar");
      toolbar.props!.gap = "5";
      toolbar.children!.push({ id: "count", type: "NumberInput", props: { value: "5" } });
    });
    pick("toolbar");
    expect(panel().querySelector(".field-note")!.textContent).toBe(
      "文字列で保存されています。プレビューでは間隔が効きません 直す",
    );
    fireEvent.click(button("間隔を直す"));
    expect(propsOf(store, "devices", "toolbar").gap).toBe(5);
    expect(panel().querySelector(".field-note")).toBeNull();
    expect(document.activeElement).toBe(field("間隔（toolbar）"));

    pick("count");
    expect(panel().querySelector(".field-note")!.textContent).toBe(
      "文字列で保存されています。数値ではありません 直す",
    );
    fireEvent.click(button("値を直す"));
    expect(propsOf(store, "devices", "count").value).toBe(5);
    expect(panel().querySelector(".field-note")).toBeNull();
  });

  it("壊れた保存（数値として読めない文字列）: 注記だけを出す（「直す」は出さない）", () => {
    renderAt("devices", (p) => {
      nodeIn(p, "devices", "toolbar").props!.gap = "広め";
    });
    pick("toolbar");
    expect(panel().querySelector(".field-note")!.textContent).toBe(
      "文字列で保存されています。プレビューでは間隔が効きません",
    );
    expect(within(panel()).queryByRole("button", { name: "間隔を直す" })).toBeNull();
  });
});

describe("部品のパネル: 注記（表示条件・表）と、表の列", () => {
  it("「表示条件」が式でない文字列なら、いつも表示されると注記する（保存は止めない）。式にすると消える", () => {
    const store = renderAt("devices");
    pick("toolbar");
    expect(panel().querySelector(".field-note")).toBeNull();
    commit("表示条件（toolbar）", "abc");
    expect(nodeIn(store.getState().project, "devices", "toolbar").visible).toBe("abc");
    const note = within(panel()).getByText("式ではないので、いつも表示されます");
    expect(note.className).toBe("field-note");
    expect(note.parentElement).toBe(field("表示条件（toolbar）").parentElement);
    expect(field("表示条件（toolbar）").getAttribute("aria-invalid")).toBeNull();
    expect(field("表示条件（toolbar）").placeholder).toBe("常に表示");
    commit("表示条件（toolbar）", "{{ true }}");
    expect(within(panel()).queryByText("式ではないので、いつも表示されます")).toBeNull();
    // false は今までどおり真偽値で保存する（注記しない）
    commit("表示条件（toolbar）", "false");
    expect(nodeIn(store.getState().project, "devices", "toolbar").visible).toBe(false);
    expect(panel().querySelector(".field-note")).toBeNull();
  });

  it("表: 行の種類が無いまま「選択」を入れると、「選択」の行のすぐ後ろに注記する。行の種類を選ぶと消える", () => {
    renderAt("devices");
    pick("table");
    const NOTE = "行の種類を選ぶと、行を選べるようになります";
    expect(within(panel()).queryByText(NOTE)).toBeNull();
    choose("行の種類（table）", "");
    const note = within(panel()).getByText(NOTE);
    expect(note.tagName).toBe("P");
    expect(note.className).toBe("field-note");
    expect(note.previousElementSibling).toBe(field("行を選べる（table）").closest(".prop-row"));
    // 「選択」を外すと消える。入れ直すと出る
    fireEvent.click(field("行を選べる（table）"));
    expect(within(panel()).queryByText(NOTE)).toBeNull();
    fireEvent.click(field("行を選べる（table）"));
    expect(within(panel()).getByText(NOTE)).toBeTruthy();
    choose("行の種類（table）", "Device");
    expect(within(panel()).queryByText(NOTE)).toBeNull();
  });

  it("表: 列が 0 のときは、列の先頭に文を出す。行の種類を選んでいれば「属性から列を作る」で、属性ごとの列を 1 回の編集で作る", () => {
    const store = renderAt("dashboard");
    const id = addPart(store, "page", "Table");
    const columns = () => propsOf(store, "dashboard", id).columns;
    const EMPTY = "列がありません。「＋ 列」で足すと表に出ます";
    const editor = () => within(panel()).getByRole("group", { name: "列" });
    expect(editor().firstElementChild!.textContent).toBe(EMPTY);
    // 行の種類を選ぶまでは「＋ 列」だけ（今までどおり、列の入れ物の直接の子）
    expect(within(panel()).queryByRole("button", { name: "属性から列を作る" })).toBeNull();
    expect(button("＋ 列").parentElement).toBe(editor());
    commit(`行（${id}）`, "{{ data.Device }}");
    choose(`行の種類（${id}）`, "Device");
    expect(within(panel()).getByText(EMPTY)).toBeTruthy();
    expect(button("属性から列を作る").previousElementSibling).toBe(button("＋ 列"));
    const before = past(store);
    fireEvent.click(button("属性から列を作る"));
    expect(columns()).toEqual([
      { header: "id", value: "{{ row.id }}" },
      { header: "名前", value: "{{ row.name }}" },
      { header: "型番", value: "{{ row.model }}" },
      { header: "状態", value: "{{ row.status }}" },
      { header: "IP アドレス", value: "{{ row.ipAddress }}" },
      { header: "ファームウェア", value: "{{ row.firmware }}" },
    ]);
    expect(past(store)).toBe(before + 1);
    // 文とボタンは消え、フォーカスは「＋ 列」へ移る（押したボタンが消えても body に落とさない）
    expect(within(panel()).queryByText(EMPTY)).toBeNull();
    expect(within(panel()).queryByRole("button", { name: "属性から列を作る" })).toBeNull();
    expect(document.activeElement).toBe(button("＋ 列"));
    expect(button("＋ 列").parentElement).toBe(editor());
    expect(within(sample()).getByRole("columnheader", { name: "ファームウェア" })).toBeTruthy();
    // 元に戻す 1 回で、列の無い表に戻る
    act(() => store.getState().undo());
    expect(columns()).toEqual([]);
    expect(within(panel()).getByText(EMPTY)).toBeTruthy();
  });

  it("表: 「属性から列を作る」が出ているときに「＋ 列」を押しても、フォーカスは「＋ 列」に残る", () => {
    const store = renderAt("dashboard");
    const id = addPart(store, "page", "Table");
    choose(`行の種類（${id}）`, "Device");
    button("＋ 列").focus();
    fireEvent.click(button("＋ 列"));
    expect(propsOf(store, "dashboard", id).columns).toEqual([
      { header: "列", value: "{{ row.id }}" },
    ]);
    expect(document.activeElement).toBe(button("＋ 列"));
    fireEvent.click(button("＋ 列"));
    expect(propsOf(store, "dashboard", id).columns).toHaveLength(2);
    expect(document.activeElement).toBe(button("＋ 列"));
  });

  it("表: 列が既にあるときの「＋ 列」は今までどおり（フォーカスを動かさない。置き直すのは、ボタンの並びが変わるときだけ）", () => {
    const store = renderAt("devices");
    pick("table");
    field("列 1 の見出し").focus();
    fireEvent.click(button("＋ 列"));
    expect(propsOf(store, "devices", "table").columns).toHaveLength(5);
    expect(button("＋ 列").parentElement).toBe(within(panel()).getByRole("group", { name: "列" }));
    expect(document.activeElement).toBe(field("列 1 の見出し"));
  });

  it("表の列の欄は確定を止めない（validate なし）。× で列を消しても、打った値・理由がほかの列に残らない", () => {
    const store = renderAt("devices");
    pick("table");
    const editor = () => within(panel()).getByRole("group", { name: "列" });
    const header = field("列 2 の見出し");
    header.focus();
    fireEvent.change(header, { target: { value: "" } });
    fireEvent.blur(header);
    /** 行ごとの、欄の下の誤り。 */
    const errors = () =>
      [...editor().querySelectorAll(".column-row")].map((row) =>
        [...row.querySelectorAll(".field-error")].map((e) => e.textContent),
      );
    const value = field("列 3 の値");
    fireEvent.change(value, { target: { value: "{{ 閉じていない" } });
    fireEvent.blur(value);
    // 保存はされて、保存した値の検証のエラーがその欄の下に出る（欄が持つ理由ではなく、検証の結果から出す）
    expect(errors()).toEqual([[], [], ["`{{` が閉じられていません"], []]);
    fireEvent.click(button("列 1 を削除"));
    expect(propsOf(store, "devices", "table").columns).toEqual([
      { header: "", value: "{{ row.model }}" },
      { header: "状態", value: "{{ 閉じていない" },
      { header: "IP アドレス", value: "{{ row.ipAddress }}" },
    ]);
    const rows = [...editor().querySelectorAll(".column-row")].map((row) =>
      [...row.querySelectorAll("input")].map((i) => [i.value, i.getAttribute("data-draft")]),
    );
    expect(rows).toEqual([
      [
        ["", "clean"],
        ["{{ row.model }}", "clean"],
      ],
      [
        ["状態", "clean"],
        ["{{ 閉じていない", "clean"],
      ],
      [
        ["IP アドレス", "clean"],
        ["{{ row.ipAddress }}", "clean"],
      ],
    ]);
    // 誤りは、値と一緒に 2 行目へ移る（前の 3 行目の場所には残らない）
    expect(errors()).toEqual([[], ["`{{` が閉じられていません"], []]);
    // 列の行の直接の子のボタンは × だけ
    expect(editor().querySelectorAll(".column-row > button")).toHaveLength(3);
  });
});

describe("部品のパネル: 部品の id と、弾かれた下書きのお知らせ", () => {
  const noticeText = () => document.querySelector(".notice .notice-text")?.textContent ?? null;
  const reject = () => {
    const id = field("部品の id");
    id.focus();
    fireEvent.change(id, { target: { value: "edit" } });
    fireEvent.blur(id);
    expect(within(panel()).getByText('"edit" は既にあります')).toBeTruthy();
  };

  it("「部品の id」の欄は、id の全文を title に持つ", () => {
    renderAt("devices");
    pick("toDashboard");
    expect(field("部品の id").title).toBe("toDashboard");
  });

  it("弾かれた id を打ったまま別の部品を選ぶと、お知らせに理由が出る（id は変わらない）。次の編集で消える", () => {
    const store = renderAt("devices");
    pick("toDashboard");
    reject();
    expect(noticeText()).toBeNull();
    pick("title");
    expect(noticeText()).toBe('部品の id: "edit" は既にあります（変更していません）');
    expect(document.querySelector(".notice")!.className).toContain("notice-error");
    expect(nodeIn(store.getState().project, "devices", "toDashboard")).toBeTruthy();
    expect(past(store)).toBe(0);
    commit("文言（title）", "機器の一覧");
    expect(noticeText()).toBeNull();
  });

  it("弾かれた id を打ったまま、その部品を消す・プロジェクトを入れ替えるときは、弾かれた下書きのお知らせを出さない", () => {
    const store = renderAt("devices");
    pick("toDashboard");
    reject();
    // 遷移が出ている部品なので、確かめてから消える
    fireEvent.click(button("部品を削除"));
    fireEvent.click(screen.getByRole("button", { name: "削除する" }));
    expect(findNode(rootOf(store.getState().project, "devices"), "toDashboard")).toBeUndefined();
    // 出るのは、削除のお知らせ（弾かれた下書きのお知らせで上書きしない）
    expect(noticeText()).toBe("toDashboard と、遷移 1 本を削除しました（元に戻すで戻せます）");
    cleanup();

    const next = renderAt("devices");
    pick("toDashboard");
    reject();
    // 「新規」と同じ順: 入れ替えて、すぐお知らせを出す
    act(() => {
      next.getState().replaceProject(loadExample(), null);
      next.getState().setNotice({ kind: "info", text: "新しいプロジェクトを作りました" });
    });
    expect(noticeText()).toBe("新しいプロジェクトを作りました");
  });
});

// ---- 欄・行が消える操作の後のフォーカス（body に落とさない）----

describe("部品のパネル: 欄・行が消える操作の後のフォーカス", () => {
  /** 開発時と同じ二重の描画（StrictMode）で開く。ref の付け直しでフォーカスを奪わないことを見る。 */
  const openStrict = (container: string, node: string) => {
    const store = createEditorStore({ project: loadExample(), view: "screen" });
    render(
      <StrictMode>
        <EditorContext.Provider value={store}>
          <App />
        </EditorContext.Provider>
      </StrictMode>,
    );
    act(() => store.getState().select({ kind: "container", id: container }));
    pick(node);
    return store;
  };
  const open = (container: string, node: string, prepare?: (project: Project) => void) => {
    const store = renderAt(container, prepare);
    pick(node);
    return store;
  };
  /** 欄に打って Enter（確定はフォーカスが外れたとき。Enter はフォーカスを外す）。押したキーの既定の動きが止められたら false。 */
  const typeEnter = (label: string, value: string) => {
    field(label).focus();
    fireEvent.change(field(label), { target: { value } });
    return fireEvent.keyDown(field(label), { key: "Enter" });
  };
  const undo = (store: Store) => act(() => store.getState().undo());
  const active = () => document.activeElement;

  it("「無効の式」を空にして Enter: 式の欄が消え、フォーカスは「無効」の選ぶ欄へ移る。欄が残る確定では、フォーカスが外れるだけ", () => {
    const store = open("devices", "toDashboard");
    choose("無効（toDashboard）", "expr");
    typeEnter("無効の式（toDashboard）", "{{ true }}");
    expect(active()).toBe(document.body);
    expect(typeEnter("無効の式（toDashboard）", "")).toBe(false);
    expect(propsOf(store, "devices", "toDashboard")).not.toHaveProperty("disabled");
    expect(within(panel()).queryByLabelText("無効の式（toDashboard）")).toBeNull();
    expect(active()).toBe(field("無効（toDashboard）"));
  });

  it("「無効の式」を空にして、Tab・クリックで抜けて確定したとき（Enter でない）は、フォーカスを動かさない", () => {
    const store = open("devices", "toDashboard");
    choose("無効（toDashboard）", "expr");
    const expr = field("無効の式（toDashboard）");
    fireEvent.change(expr, { target: { value: "" } });
    // ブラウザがフォーカスを次の欄へ移す（その途中で、前の欄の確定が走る）
    act(() => field("文言（toDashboard）").focus());
    expect(propsOf(store, "devices", "toDashboard")).not.toHaveProperty("disabled");
    expect(within(panel()).queryByLabelText("無効の式（toDashboard）")).toBeNull();
    expect(active()).toBe(field("文言（toDashboard）"));
  });

  it("「式で決める」を元に戻す: 式の欄が消えても、フォーカスは「無効」の選ぶ欄へ移る。ほかの欄にいるときは、奪わない", () => {
    const store = open("devices", "toDashboard");
    choose("無効（toDashboard）", "expr");
    expect(active()).toBe(field("無効の式（toDashboard）"));
    undo(store);
    expect(within(panel()).queryByLabelText("無効の式（toDashboard）")).toBeNull();
    expect(active()).toBe(field("無効（toDashboard）"));
    // やり直すと式の欄が戻る（フォーカスは選ぶ欄のまま）。ほかの欄へ移ってから元に戻しても、そのまま
    act(() => store.getState().redo());
    expect(field("無効の式（toDashboard）").value).toBe("{{ false }}");
    expect(active()).toBe(field("無効（toDashboard）"));
    field("文言（toDashboard）").focus();
    undo(store);
    expect(active()).toBe(field("文言（toDashboard）"));
  });

  it("「選択肢」の式の欄を空にして Enter: 行の形に替わり、フォーカスは「＋ 選択肢」へ移る（壊れた保存の欄も同じ）", () => {
    const store = open("deviceEdit", "status");
    fireEvent.click(button("式で渡す"));
    expect(typeEnter("選択肢（status）", "")).toBe(false);
    expect(propsOf(store, "deviceEdit", "status")).not.toHaveProperty("options");
    expect(active()).toBe(button("＋ 選択肢"));
    cleanup();

    open("deviceEdit", "status", (p) => {
      nodeIn(p, "deviceEdit", "status").props!.options = { online: "オンライン" };
    });
    expect(typeEnter("選択肢（status）", "")).toBe(false);
    expect(active()).toBe(button("＋ 選択肢"));
  });

  it("「選択肢」の式の欄を空にして Tab: 行の形に替わり、フォーカスは「＋ 選択肢」へ移る（行き先の「行に直す」が欄と一緒に消えても、body に落ちない）", () => {
    const store = open("deviceEdit", "status");
    fireEvent.click(button("式で渡す"));
    const expr = field("選択肢（status）");
    // 空でなければ、Tab はブラウザに任せる（確定もしない。フォーカスが外れたときに確定する）
    fireEvent.change(expr, { target: { value: "{{ data.Status }}" } });
    expect(fireEvent.keyDown(expr, { key: "Tab" })).toBe(true);
    expect(typeof propsOf(store, "deviceEdit", "status").options).toBe("string");
    expect(active()).toBe(expr);
    // 空にして、戻る Tab（Shift+Tab）もブラウザに任せる
    fireEvent.change(expr, { target: { value: "" } });
    expect(fireEvent.keyDown(expr, { key: "Tab", shiftKey: true })).toBe(true);
    expect(active()).toBe(expr);
    // 空にして Tab: 先に確定して、替わった後の形の入り口へ
    expect(fireEvent.keyDown(expr, { key: "Tab" })).toBe(false);
    expect(propsOf(store, "deviceEdit", "status")).not.toHaveProperty("options");
    expect(active()).toBe(button("＋ 選択肢"));
  });

  it("「式で渡す」「行に直す」を元に戻す: 替わった後の形の入り口（最初の行の値・式の欄）へ移る", () => {
    const store = open("deviceEdit", "status");
    fireEvent.click(button("式で渡す"));
    expect(active()).toBe(field("選択肢（status）"));
    undo(store);
    expect(active()).toBe(field("選択肢 1 の値"));
    fireEvent.click(button("式で渡す"));
    fireEvent.click(button("行に直す"));
    expect(active()).toBe(field("選択肢 1 の値"));
    undo(store);
    expect(active()).toBe(field("選択肢（status）"));
  });

  it("選択肢の × : 最後の行を消したら、残った最後の行の × へ。行が無くなったら「＋ 選択肢」へ。途中の行は、同じ位置の × に残る", () => {
    const store = open("deviceEdit", "status");
    const press = (name: string) => {
      button(name).focus();
      fireEvent.click(button(name));
    };
    press("選択肢 1 を削除");
    expect(propsOf(store, "deviceEdit", "status").options).toHaveLength(2);
    expect(active()).toBe(button("選択肢 1 を削除"));
    press("選択肢 2 を削除");
    expect(active()).toBe(button("選択肢 1 を削除"));
    press("選択肢 1 を削除");
    expect(propsOf(store, "deviceEdit", "status").options).toEqual([]);
    expect(active()).toBe(button("＋ 選択肢"));
  });

  it("表の列の × も同じ。列が無くなって「＋ 列」が作り直されても、その「＋ 列」へ移る", () => {
    const store = open("devices", "table");
    const press = (name: string) => {
      button(name).focus();
      fireEvent.click(button(name));
    };
    press("列 4 を削除");
    expect(active()).toBe(button("列 3 を削除"));
    press("列 1 を削除");
    expect(active()).toBe(button("列 1 を削除"));
    press("列 2 を削除");
    press("列 1 を削除");
    expect(propsOf(store, "devices", "table").columns).toEqual([]);
    // 行の種類が決まっているので、「＋ 列」は「属性から列を作る」と並ぶ場所に作り直される
    expect(button("属性から列を作る").previousElementSibling).toBe(button("＋ 列"));
    expect(active()).toBe(button("＋ 列"));
  });

  it("表: 「属性から列を作る」・列が無いときの「＋ 列」を元に戻す → 作り直された「＋ 列」へ移る", () => {
    const store = renderAt("dashboard");
    const id = addPart(store, "page", "Table");
    choose(`行の種類（${id}）`, "Device");
    fireEvent.click(button("属性から列を作る"));
    expect(active()).toBe(button("＋ 列"));
    undo(store);
    expect(propsOf(store, "dashboard", id).columns).toEqual([]);
    expect(active()).toBe(button("＋ 列"));
    fireEvent.click(button("＋ 列"));
    undo(store);
    expect(active()).toBe(button("＋ 列"));
    act(() => store.getState().redo());
    expect(propsOf(store, "dashboard", id).columns).toHaveLength(1);
    expect(active()).toBe(button("＋ 列"));
  });

  it("開発時の二重の描画（StrictMode）でも、後の操作でフォーカスを奪わない（ref の付け直しを、消えたと数えない）", () => {
    const store = openStrict("deviceEdit", "status");
    fireEvent.click(button("式で渡す"));
    expect(typeEnter("選択肢（status）", "")).toBe(false);
    expect(active()).toBe(button("＋ 選択肢"));
    // 行の形の入れ物が出た後にフォーカスが中へ入っている。続けて足しても、フォーカスは押したボタンのまま
    fireEvent.click(button("＋ 選択肢"));
    expect(propsOf(store, "deviceEdit", "status").options).toHaveLength(1);
    expect(active()).toBe(button("＋ 選択肢"));
    fireEvent.click(button("式で渡す"));
    expect(active()).toBe(field("選択肢（status）"));
    undo(store);
    expect(active()).toBe(field("選択肢 1 の値"));
    // 行の欄へ移ってから直しても、そのまま
    field("選択肢 1 の表示名").focus();
    fireEvent.change(field("選択肢 1 の値"), { target: { value: "x" } });
    fireEvent.blur(field("選択肢 1 の値"));
    expect(active()).toBe(field("選択肢 1 の表示名"));
  });
});

describe("部品のパネル: 欄に打ったまま下のボタンを押す（押した場所を離れるまで、高さを変えない）", () => {
  const open = (container: string, node: string, prepare?: (project: Project) => void) => {
    const store = renderAt(container, prepare);
    pick(node);
    return store;
  };
  /** 欄に打ったまま（Enter なし）、マウスでボタンを押す: 押下 → フォーカスが欄から外れて確定が走る → 離す。 */
  const typeThenPress = (label: string, value: string, target: HTMLElement) => {
    field(label).focus();
    fireEvent.change(field(label), { target: { value } });
    fireEvent.pointerDown(target);
    fireEvent.blur(field(label));
    fireEvent.pointerUp(target);
  };
  /** ポインタが押した場所を離れる（jsdom の要素の場所は、どれも原点の大きさ 0）。 */
  const leave = () => fireEvent.pointerMove(document.body, { clientX: 50, clientY: 50 });
  const gaps = () => panel().querySelectorAll<HTMLElement>(".field-held");

  it("「表示条件」に式でない値: 注記は離れるまで見せない（保存は、押した時点で済んでいる）", () => {
    const store = open("devices", "toDashboard");
    typeThenPress("表示条件（toDashboard）", "abc", button("遷移を追加"));
    expect(nodeIn(store.getState().project, "devices", "toDashboard").visible).toBe("abc");
    const note = panel().querySelector<HTMLElement>(".field-note")!;
    expect(note.textContent).toBe("式ではないので、いつも表示されます");
    expect(note.hidden).toBe(true);
    leave();
    expect(panel().querySelector<HTMLElement>(".field-note")!.hidden).toBe(false);
  });

  it("「無効の式」を空に: 式の行が消えた場所を空けておく（読み上げ・フォーカスに出ない空き）。離れたら詰める", () => {
    const store = open("devices", "toDashboard");
    choose("無効（toDashboard）", "expr");
    expect(gaps()).toHaveLength(0);
    typeThenPress("無効の式（toDashboard）", "", button("遷移を追加"));
    expect(propsOf(store, "devices", "toDashboard")).not.toHaveProperty("disabled");
    expect(within(panel()).queryByLabelText("無効の式（toDashboard）")).toBeNull();
    expect(gaps()).toHaveLength(1);
    expect(gaps()[0]!.getAttribute("aria-hidden")).toBe("true");
    expect(gaps()[0]!.style.height).toBe("0px");
    // 「無効」の行のすぐ後ろ（式の行があった所）
    expect(field("無効（toDashboard）").closest(".prop-row")!.nextElementSibling).toBe(gaps()[0]);
    leave();
    expect(gaps()).toHaveLength(0);
  });

  it("「無効の式」に式でない値: 理由は離れるまで見せない。欄の誤りの印は、すぐ付く", () => {
    open("devices", "toDashboard");
    choose("無効（toDashboard）", "expr");
    typeThenPress("無効の式（toDashboard）", "state.x", button("遷移を追加"));
    const reason = panel().querySelector<HTMLElement>(".field-error")!;
    expect(reason.textContent).toBe("式は {{ }} で囲んでください");
    expect(reason.hidden).toBe(true);
    expect(field("無効の式（toDashboard）").getAttribute("aria-invalid")).toBe("true");
    leave();
    expect(panel().querySelector<HTMLElement>(".field-error")!.hidden).toBe(false);
  });

  it("「選択肢」の式の欄を空に: 行の形に替わるが、入れ物は手前の形（式の欄の行と「行に直す」）と同じ場所を取る。離れたら外す", () => {
    const store = open("deviceEdit", "status");
    fireEvent.click(button("式で渡す"));
    typeThenPress("選択肢（status）", "", button("値を変えたときのアクションを追加"));
    expect(propsOf(store, "deviceEdit", "status")).not.toHaveProperty("options");
    const group = () => within(panel()).getByRole("group", { name: "選択肢" });
    expect(group().style.minHeight).toBe("0px");
    expect(group().style.marginTop).toBe("0px");
    expect(group().style.marginBottom).toBe("0px");
    leave();
    expect(group().getAttribute("style") ?? "").toBe("");
  });

  it("「選択肢」の壊れた値を式に打ち変える:「行に直す」は離れるまで出さない（行が増えない）", () => {
    open("deviceEdit", "status", (p) => {
      nodeIn(p, "deviceEdit", "status").props!.options = { online: "オンライン" };
    });
    expect(panel().querySelector(".field-note")).not.toBeNull();
    typeThenPress(
      "選択肢（status）",
      '{{ [{"value":"a"}] }}',
      button("値を変えたときのアクションを追加"),
    );
    expect(within(panel()).queryByRole("button", { name: "行に直す" })).toBeNull();
    expect(panel().querySelector(".field-note")).toBeNull();
    leave();
    expect(button("行に直す").disabled).toBe(false);
  });

  it("キーボードで確定したとき（Enter）は、今までどおりすぐ変える", () => {
    open("devices", "toDashboard");
    choose("無効（toDashboard）", "expr");
    field("無効の式（toDashboard）").focus();
    fireEvent.change(field("無効の式（toDashboard）"), { target: { value: "" } });
    fireEvent.keyDown(field("無効の式（toDashboard）"), { key: "Enter" });
    expect(within(panel()).queryByLabelText("無効の式（toDashboard）")).toBeNull();
    expect(gaps()).toHaveLength(0);
    commit("表示条件（toDashboard）", "abc");
    expect(panel().querySelector<HTMLElement>(".field-note")!.hidden).toBe(false);
  });
});
