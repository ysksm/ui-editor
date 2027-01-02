import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { listRecords } from "@ui-editor/poc-datastore";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { loadExample } from "../example";
import { createEditorStore, EditorContext } from "../state/store";

afterEach(cleanup);

function renderData() {
  const store = createEditorStore({ project: loadExample(), view: "data" });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  return store;
}

const tree = () => screen.getByRole("navigation", { name: "エンティティ" });

describe("データビュー", () => {
  it("エンティティの木（入れ子は字下げ・件数）と表を出す", () => {
    renderData();
    expect(
      within(tree())
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["機器5", "└ 機器設定5", "└ メトリクス15", "└ アラーム10"]);
    const table = screen.getByRole("table", { name: "機器 のレコード" });
    expect(within(table).getAllByRole("row")).toHaveLength(6);
  });

  it("セルを直すと変える項目だけ検証して書き込む。誤りはその場で示す", () => {
    const store = renderData();
    fireEvent.change(screen.getByLabelText("dev-001 の 状態"), { target: { value: "offline" } });
    expect(store.getState().project.data.Device![0]!.status).toBe("offline");
    const name = screen.getByLabelText("dev-001 の 名前");
    fireEvent.change(name, { target: { value: "" } });
    fireEvent.blur(name);
    expect(screen.getByText("必須の項目です")).toBeTruthy();
    expect(store.getState().project.data.Device![0]!.name).toBe("コアスイッチ A");
    // 元に戻すで戻る
    fireEvent.click(screen.getByRole("button", { name: "↶ 元に戻す" }));
    expect(store.getState().project.data.Device![0]!.status).toBe("online");
  });

  it("入れ子のエンティティは親を選んで行を足す（必須は空のまま）", () => {
    const store = renderData();
    fireEvent.click(within(tree()).getByRole("button", { name: /アラーム/ }));
    fireEvent.change(screen.getByLabelText("追加先の機器"), { target: { value: "dev-002" } });
    fireEvent.click(screen.getByRole("button", { name: "＋ アラームを追加" }));
    const alarms = store.getState().project.data.Device![1]!.alarms as Record<string, unknown>[];
    expect(alarms.at(-1)).toEqual({
      id: "alm-011",
      level: null,
      message: "",
      occurredAt: "",
      acknowledged: false,
    });
    expect(store.getState().selection).toEqual({ kind: "data", entity: "Alarm", id: "alm-011" });
    // 必須の空欄は検証の問題になる
    expect(
      store
        .getState()
        .issues.some(
          (i) => i.path.join(".") === `data.Device.1.alarms.${alarms.length - 1}.message`,
        ),
    ).toBe(true);
  });

  it("弾かれて欄に残った値と理由は、上の行を消してもそのレコードの欄に残る（別のレコードへ移らない）", () => {
    const store = renderData();
    fireEvent.click(within(tree()).getByRole("button", { name: /メトリクス/ }));
    fireEvent.change(screen.getByLabelText("追加先の機器"), { target: { value: "dev-005" } });
    const add = screen.getByRole("button", { name: "＋ メトリクスを追加" });
    fireEvent.click(add);
    fireEvent.click(add);
    const cell = (id: string) => screen.getByLabelText(`${id} の 温度（℃）`) as HTMLInputElement;
    const saved = () =>
      (store.getState().project.data.Device![4]!.metrics as Record<string, unknown>[]).map((m) => [
        m.id,
        m.temperature ?? null,
      ]);
    // どちらも温度は空（保存されている値が同じ 2 つのレコード）
    expect(saved().slice(-2)).toEqual([
      ["met-016", null],
      ["met-017", null],
    ]);
    fireEvent.change(cell("met-016"), { target: { value: "abc" } });
    fireEvent.blur(cell("met-016"));
    expect(screen.getByText("数値を入れてください")).toBeTruthy();

    const expectDraftStays = () => {
      expect(cell("met-016").value).toBe("abc");
      expect(cell("met-016").getAttribute("aria-invalid")).toBe("true");
      expect(cell("met-017").value).toBe("");
      expect(cell("met-017").getAttribute("data-draft")).toBe("clean");
      expect(cell("met-017").getAttribute("aria-invalid")).toBeNull();
      expect(screen.getAllByText("数値を入れてください")).toHaveLength(1);
    };
    // 上の行を消す（下の行が 1 つずつ上にずれる）
    fireEvent.click(screen.getByRole("button", { name: "met-015 を削除" }));
    expect(screen.queryByLabelText("met-015 の 温度（℃）")).toBeNull();
    expectDraftStays();
    // 消したのを元に戻す（下へずれる）・やり直す（また上へずれる）
    fireEvent.click(screen.getByRole("button", { name: "↶ 元に戻す" }));
    expect(screen.getByLabelText("met-015 の 温度（℃）")).toBeTruthy();
    expectDraftStays();
    fireEvent.click(screen.getByRole("button", { name: "↷ やり直す" }));
    expectDraftStays();
    // 手前の機器に行が増えても同じ
    fireEvent.change(screen.getByLabelText("追加先の機器"), { target: { value: "dev-001" } });
    fireEvent.click(add);
    expectDraftStays();

    // 直して確定すると、打っていたレコードに入る
    fireEvent.change(cell("met-016"), { target: { value: "25" } });
    fireEvent.blur(cell("met-016"));
    expect(saved().slice(-2)).toEqual([
      ["met-016", 25],
      ["met-017", null],
    ]);
    expect(screen.queryByText("数値を入れてください")).toBeNull();
  });

  it("行を消すと入れ子の子も消え、何が消えたかを示す", () => {
    const store = renderData();
    fireEvent.click(screen.getByRole("button", { name: "dev-003 を削除" }));
    const project = store.getState().project;
    expect(project.data.Device!.map((d) => d.id)).not.toContain("dev-003");
    expect(listRecords(project, project.data, "Alarm")).toHaveLength(8);
    expect(screen.getByRole("status").textContent).toContain(
      "機器「エッジルーター 1F」（機器設定 1 件、メトリクス 3 件、アラーム 2 件も）を削除しました",
    );
  });

  it("行を消したあと、フォーカスは同じ位置に来た行の「削除」へ移る（最後の行を消したときは移さない）", () => {
    renderData();
    const remove = (id: string) => screen.getByRole("button", { name: `${id} を削除` });
    // キーボードで押す（ボタンにフォーカスがある）
    remove("dev-002").focus();
    fireEvent.click(remove("dev-002"));
    expect(document.activeElement).toBe(remove("dev-003"));
    // 続けて押せる
    fireEvent.click(document.activeElement!);
    expect(screen.queryByRole("button", { name: "dev-003 を削除" })).toBeNull();
    expect(document.activeElement).toBe(remove("dev-004"));
    // 最後の行: 次の行が無いので、どこへも移さない（続けて押しても、ほかの行は消えない）
    remove("dev-005").focus();
    fireEvent.click(remove("dev-005"));
    expect(document.activeElement).toBe(document.body);
    // ボタンにフォーカスが無いとき（押してもフォーカスが移らないブラウザのマウス操作）は、何もしない
    fireEvent.click(remove("dev-001"));
    expect(document.activeElement).toBe(document.body);
    expect(screen.getByRole("button", { name: "dev-004 を削除" })).toBeTruthy();
  });

  it("ページをまたぐ削除: 次のページから繰り上がった行へ移り、ページが前へ戻るときは移さない", () => {
    renderData();
    fireEvent.click(screen.getByRole("button", { name: "サンプルデータを生成…" }));
    const dialog = screen.getByRole("dialog", { name: "サンプルデータの生成" });
    fireEvent.change(within(dialog).getByLabelText("アラームの件数"), { target: { value: "102" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "生成して置き換える" }));
    fireEvent.click(within(tree()).getByRole("button", { name: /アラーム/ }));
    const removes = () =>
      within(screen.getByRole("table", { name: "アラーム のレコード" })).getAllByRole("button", {
        name: /を削除$/,
      });
    // 1 ページ目（100 行）の最後の行: 2 ページ目の先頭が同じ位置に繰り上がる
    expect(removes()).toHaveLength(100);
    fireEvent.click(screen.getByRole("button", { name: "次 →" }));
    const [first] = removes().map((b) => b.getAttribute("aria-label"));
    fireEvent.click(screen.getByRole("button", { name: "← 前" }));
    removes()[99]!.focus();
    fireEvent.click(removes()[99]!);
    expect(removes()).toHaveLength(100);
    expect(document.activeElement).toBe(removes()[99]);
    expect(removes()[99]!.getAttribute("aria-label")).toBe(first);
    // 2 ページ目に残った 1 行: 消すと 1 ページ目へ戻る。その先頭の行へは移さない
    fireEvent.click(screen.getByRole("button", { name: "次 →" }));
    expect(removes()).toHaveLength(1);
    removes()[0]!.focus();
    fireEvent.click(removes()[0]!);
    expect(removes()).toHaveLength(100);
    expect(document.activeElement).toBe(document.body);
  });

  it("件数とシードを指定してサンプルデータを作る", () => {
    const store = renderData();
    fireEvent.click(screen.getByRole("button", { name: "サンプルデータを生成…" }));
    const dialog = screen.getByRole("dialog", { name: "サンプルデータの生成" });
    fireEvent.change(within(dialog).getByLabelText("機器の件数"), { target: { value: "5" } });
    fireEvent.change(within(dialog).getByLabelText("アラームの件数"), { target: { value: "20" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "生成して置き換える" }));
    const project = store.getState().project;
    expect(listRecords(project, project.data, "Device")).toHaveLength(5);
    expect(listRecords(project, project.data, "Alarm")).toHaveLength(20);
    expect(store.getState().issues).toEqual([]);
    expect(screen.getByRole("status").textContent).toContain(
      "機器 5 件、機器設定 5 件、メトリクス 15 件、アラーム 20 件",
    );
  });

  it("入れ子の木と JSON（平らな形は $parent 付き）", () => {
    const store = renderData();
    fireEvent.click(screen.getByRole("button", { name: "入れ子の木" }));
    const nested = screen.getByLabelText("入れ子の木");
    expect(within(nested).getByText("コアスイッチ A")).toBeTruthy();
    fireEvent.click(within(nested).getByText("設定が保存されました"));
    expect(store.getState().selection).toMatchObject({ kind: "data", entity: "Alarm" });
    fireEvent.click(screen.getByRole("button", { name: "JSON" }));
    fireEvent.click(screen.getByRole("button", { name: /平ら/ }));
    expect(screen.getByLabelText("データの JSON").textContent).toContain('"$parent": "dev-001"');
    // ほかの場所（検証の一覧・「探して開く」・使われている所）からデータを開くと、表に戻る（選んだものが見えるように）
    act(() =>
      store.getState().goTo({ view: "data", selection: { kind: "data", entity: "Metric" } }),
    );
    expect(screen.getByRole("table", { name: "メトリクス のレコード" })).toBeTruthy();
    act(() => store.getState().setView("er"));
  });
});
