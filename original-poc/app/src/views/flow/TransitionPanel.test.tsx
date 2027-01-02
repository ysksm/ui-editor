import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { addContainer, addTransition, findTransition } from "@ui-editor/poc-model";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext } from "../../state/store";

afterEach(cleanup);

/** 題材に「ホーム → 機器詳細」の仮のボタンの遷移を足して、その遷移を選んだ状態。 */
function renderWithHome() {
  const store = createEditorStore({ project: loadExample(), view: "flow" });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  let key = "";
  act(() => {
    store.getState().edit("準備", (d) => {
      addContainer(d, "screen", { id: "home", name: "ホーム" });
      key = addTransition(d, "home", "deviceDetail");
    });
    store.getState().select({ kind: "transition", key });
  });
  return { store, key };
}

const panel = () => screen.getByRole("complementary", { name: "遷移の編集" });
const transitionOf = (store: ReturnType<typeof renderWithHome>["store"]) => {
  const sel = store.getState().selection;
  if (sel?.kind !== "transition") throw new Error("遷移が選ばれていない");
  return findTransition(store.getState().project, sel.key)!;
};

describe("遷移パネル", () => {
  it("トリガーを行クリック（新しい仮の表）にすると、表に移してパラメータを埋め、選び直す", () => {
    const { store } = renderWithHome();
    fireEvent.click(within(panel()).getByLabelText("行クリック（T2）"));
    fireEvent.change(within(panel()).getByLabelText("トリガーの表"), { target: { value: "" } });
    fireEvent.change(within(panel()).getByLabelText("トリガーのエンティティ"), {
      target: { value: "Device" },
    });
    fireEvent.click(within(panel()).getByRole("button", { name: "トリガーを変更" }));
    const t = transitionOf(store);
    expect(t).toMatchObject({
      from: "home",
      node: "table",
      event: "rowClick",
      params: { deviceId: "{{ event.row.id }}" },
    });
    expect((within(panel()).getByLabelText("渡す値 deviceId") as HTMLInputElement).value).toBe(
      "{{ event.row.id }}",
    );
  });

  it("ボタンの文言・渡す値・遷移先を変える", () => {
    const { store } = renderWithHome();
    const label = within(panel()).getByLabelText("ボタンの文言");
    fireEvent.change(label, { target: { value: "詳しく" } });
    fireEvent.blur(label);
    const param = within(panel()).getByLabelText("渡す値 deviceId");
    fireEvent.change(param, { target: { value: "dev-001" } });
    fireEvent.blur(param);
    expect(transitionOf(store)).toMatchObject({ label: "詳しく", params: { deviceId: "dev-001" } });
    fireEvent.change(within(panel()).getByLabelText("遷移先"), {
      target: { value: "deviceDelete" },
    });
    expect(transitionOf(store)).toMatchObject({ kind: "openDialog", to: "deviceDelete" });
  });

  const clickOf = (store: ReturnType<typeof renderWithHome>["store"]) =>
    store.getState().project.screens[3]!.root!.children![0]!.events!.click!;

  it("付随アクションを足してフォームで直し、↑ で遷移の前に移す。「この遷移」の行は、条件と閉じた後だけを決める", () => {
    const { store } = renderWithHome();
    const group = within(panel()).getByRole("group", { name: "付随アクション" });
    fireEvent.click(within(group).getByRole("button", { name: "付随アクションを追加" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^state を変える/ }));
    // 入れる先の state が無いので、1 つ足す
    expect(store.getState().project.state).toEqual({ value1: "" });
    expect(transitionOf(store).key).toBe("home:btn1:click:0");
    const value = within(group).getByLabelText("値");
    fireEvent.change(value, { target: { value: "詳細を見た" } });
    fireEvent.blur(value);
    expect(clickOf(store)[1]).toEqual({ type: "setState", path: "value1", value: "詳細を見た" });
    // 遷移の前に移す。選んでいる遷移は同じもの（番号だけが変わる）で、開いているフォームも閉じない
    fireEvent.click(within(group).getByRole("button", { name: "2 番目を上へ" }));
    expect(transitionOf(store).key).toBe("home:btn1:click:1");
    expect(clickOf(store).map((a) => a.type)).toEqual(["setState", "navigate"]);
    expect(within(group).getByRole("group", { name: "1 番目の設定" })).toBeTruthy();
    // この遷移の行: 遷移先と渡す値は、上の欄で決める
    const own = within(group).getByRole("button", { name: /この遷移/ });
    expect(own.textContent).toContain("画面遷移 → 機器詳細");
    fireEvent.click(own);
    const form = within(within(group).getByRole("group", { name: "2 番目の設定" }));
    expect(form.queryByLabelText("遷移先")).toBeNull();
    const when = form.getByLabelText("条件");
    fireEvent.change(when, { target: { value: '{{ state.value1 !== "" }}' } });
    fireEvent.blur(when);
    expect(clickOf(store)[1]).toMatchObject({ when: '{{ state.value1 !== "" }}' });
  });

  it("この遷移を消す・コードで並びを書き直すと、残った遷移を選び直す（無くなれば選択を外す）", () => {
    const { store } = renderWithHome();
    const group = () => within(panel()).getByRole("group", { name: "付随アクション" });
    fireEvent.click(within(group()).getByRole("button", { name: "コードで見る" }));
    const code = within(group()).getByLabelText("付随アクションのコード") as HTMLTextAreaElement;
    expect(JSON.parse(code.value)).toEqual(clickOf(store));
    fireEvent.change(code, { target: { value: '[{ "type": "navigate" }]' } });
    fireEvent.blur(code);
    expect(within(group()).getByText(/^\[0\]\.to: /)).toBeTruthy();
    expect(clickOf(store)).toHaveLength(1);
    fireEvent.change(code, {
      target: { value: '[{ "type": "back" }, { "type": "navigate", "to": "deviceDetail" }]' },
    });
    fireEvent.blur(code);
    expect(transitionOf(store).key).toBe("home:btn1:click:1");
    fireEvent.click(within(group()).getByRole("button", { name: "コードで見る" }));
    fireEvent.click(within(group()).getByRole("button", { name: "2 番目を削除" }));
    expect(clickOf(store)).toEqual([{ type: "back" }]);
    expect(store.getState().selection).toBeNull();
  });

  it("この遷移の検証のエラーを、その欄の下に出す。検証の一覧の行を押すと、遷移が開いてその欄へ移る", () => {
    const { store, key } = renderWithHome();
    const param = within(panel()).getByLabelText("渡す値 deviceId") as HTMLInputElement;
    const errors = () =>
      [...panel().querySelectorAll(".field-error")].map((e) => [
        e.closest(".commit-input")?.querySelector("input")?.getAttribute("aria-label") ??
          e.previousElementSibling?.querySelector(".action-number, select")?.textContent,
        e.textContent,
      ]);
    expect(errors()).toEqual([]);
    fireEvent.change(param, { target: { value: "{{ rwo.id }}" } });
    fireEvent.blur(param);
    expect(errors()).toEqual([["渡す値 deviceId", "rwo は定義されていません"]]);
    expect(param.getAttribute("aria-invalid")).toBe("true");
    act(() => {
      store.getState().edit("壊す", (d) => {
        const click = d.screens[3]!.root!.children![0]!.events!.click!;
        click[0]!.when = "{{ ready }}";
        // 同じトリガーの、別のアクションの誤りは、付随アクションのその行に出る
        click.push({ type: "setState", path: "nope", value: 1 });
      });
      store.getState().select(null);
      store.getState().openPanel("issues");
    });
    const press = (message: RegExp) =>
      fireEvent.click(
        within(screen.getByRole("region", { name: "検証の結果" })).getByRole("button", {
          name: message,
        }),
      );
    press(/rwo は定義/);
    expect(store.getState().selection).toEqual({ kind: "transition", key });
    expect(document.activeElement).toBe(within(panel()).getByLabelText("渡す値 deviceId"));
    expect(errors()).toEqual([
      ["渡す値 deviceId", "rwo は定義されていません"],
      ["1", "条件: ready は定義されていません"],
      ["2", 'state: state に "nope" がありません'],
    ]);
    // 条件は、付随アクションのこの遷移の行のフォームを開いて、その欄へ
    press(/ready は定義/);
    expect(document.activeElement).toBe(within(panel()).getByLabelText("条件"));
    expect(errors()[1]).toEqual(["条件", "ready は定義されていません"]);
    // 遷移先が無い: 遷移先の欄
    act(() =>
      store.getState().edit("壊す", (d) => {
        const go = d.screens[3]!.root!.children![0]!.events!.click![0]!;
        if (go.type === "navigate") go.to = "nowhere";
      }),
    );
    press(/画面 "nowhere" がありません/);
    const to = within(panel()).getByLabelText("遷移先");
    expect(document.activeElement).toBe(to);
    expect(to.getAttribute("aria-invalid")).toBe("true");
    expect(errors()[0]![1]).toBe('画面 "nowhere" がありません');
  });
});

describe("画面・ダイアログのパネルの入出力", () => {
  it("ダイアログの呼び出し元と、画面の入出力を出し、選ぶと遷移を開く", () => {
    const store = createEditorStore({ project: loadExample(), view: "flow" });
    render(
      <EditorContext.Provider value={store}>
        <App />
      </EditorContext.Provider>,
    );
    act(() => store.getState().select({ kind: "container", id: "deviceDelete" }));
    const callers = screen.getByRole("list", { name: "呼び出し元" });
    expect(
      within(callers)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["機器詳細 →削除"]);
    expect(
      within(screen.getByRole("list", { name: "出ていく遷移" })).getByText("→ 機器一覧"),
    ).toBeTruthy();
    fireEvent.click(within(callers).getByRole("button"));
    expect(store.getState().selection).toEqual({
      kind: "transition",
      key: "deviceDetail:delete:click:0",
    });
  });
});
