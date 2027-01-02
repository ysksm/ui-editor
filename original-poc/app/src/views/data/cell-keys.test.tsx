import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext } from "../../state/store";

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

const cell = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const focused = () => document.activeElement as HTMLInputElement;
const at = () => focused().getAttribute("aria-label");
const press = (key: string, init = {}) => fireEvent.keyDown(focused(), { key, ...init });
const type = (value: string) => fireEvent.input(focused(), { target: { value } });
/** 欄の中で選ばれている文字（移っている間は、全部）。 */
const picked = () =>
  focused().value.slice(focused().selectionStart ?? 0, focused().selectionEnd ?? 0);
const device = (store: ReturnType<typeof renderData>, i: number) =>
  store.getState().project.data.Device![i]!;
/** キーでセルに入る（Tab で入ったのと同じ）。 */
const enter = (label: string) => act(() => cell(label).focus());

describe("データの表のキー操作", () => {
  it("矢印・Home・End でセルを移る（主キーは飛ばす。端では動かない）。移った欄は、中の文字が全部選ばれる", () => {
    renderData();
    enter("dev-001 の 名前");
    press("ArrowDown");
    expect([at(), picked()]).toEqual(["dev-002 の 名前", cell("dev-002 の 名前").value]);
    press("ArrowRight");
    expect(at()).toBe("dev-002 の 型番");
    press("ArrowLeft");
    press("ArrowLeft");
    expect(at()).toBe("dev-002 の 名前");
    press("ArrowUp");
    press("ArrowUp");
    expect(at()).toBe("dev-001 の 名前");
    // 行の端は、値のセル。「削除」へは、その先の → で
    press("End");
    expect(at()).toBe("dev-001 の ファームウェア");
    press("ArrowRight");
    press("ArrowRight");
    expect(at()).toBe("dev-001 を削除");
    press("ArrowDown");
    expect(at()).toBe("dev-002 を削除");
    press("Home");
    expect(at()).toBe("dev-002 の 名前");
  });

  it("移って打つと置き換わる。Enter で確定して、同じセルに残る", () => {
    const store = renderData();
    enter("dev-001 の 名前");
    type("新しい名前");
    expect(device(store, 0).name).not.toBe("新しい名前");
    press("Enter");
    expect(device(store, 0).name).toBe("新しい名前");
    expect([at(), picked()]).toEqual(["dev-001 の 名前", "新しい名前"]);
    // そのまま矢印で、次のセルへ
    press("ArrowDown");
    expect(at()).toBe("dev-002 の 名前");
  });

  it("Enter・F2 で打ち始めると、カーソルは末尾。← → は文字の中を動き、↑ ↓ は確定して移る", () => {
    const store = renderData();
    for (const key of ["Enter", "F2"]) {
      enter("dev-002 の 名前");
      press(key);
      const { value, selectionStart, selectionEnd } = focused();
      expect([at(), selectionStart, selectionEnd]).toEqual([
        "dev-002 の 名前",
        value.length,
        value.length,
      ]);
      for (const move of ["ArrowLeft", "ArrowRight", "Home", "End"]) {
        // 止めない（ブラウザがカーソルを動かす）
        expect(press(move)).toBe(true);
        expect(at()).toBe("dev-002 の 名前");
      }
      type(`${key} で直した`);
      press("ArrowUp");
      expect(device(store, 1).name).toBe(`${key} で直した`);
      expect([at(), picked()]).toEqual(["dev-001 の 名前", cell("dev-001 の 名前").value]);
    }
  });

  it("マウスで押した欄は、はじめから打つ状態。キーで文字を選んだときも", () => {
    renderData();
    const name = cell("dev-001 の 名前");
    fireEvent.pointerDown(name);
    act(() => name.focus());
    expect(press("ArrowRight")).toBe(true);
    expect(at()).toBe("dev-001 の 名前");
    enter("dev-003 の 名前");
    expect(press("ArrowLeft", { shiftKey: true })).toBe(true);
    expect(press("ArrowLeft")).toBe(true);
    expect(at()).toBe("dev-003 の 名前");
    // 空の欄には、カーソルの行き先が無いので、ほかのセルへ移る
    type("");
    press("ArrowRight");
    expect(at()).toBe("dev-003 の 型番");
  });

  it("Escape で取り消して、同じセルに残る", () => {
    const store = renderData();
    enter("dev-001 の 型番");
    const before = focused().value;
    type("打ちかけ");
    press("Escape");
    expect([at(), focused().value, picked()]).toEqual(["dev-001 の 型番", before, before]);
    expect(store.getState().history.past).toHaveLength(0);
    press("ArrowDown");
    expect(at()).toBe("dev-002 の 型番");
  });

  it("弾かれた値は、Enter なら理由を出して、そのまま直せる。↑ ↓ なら、理由を残して移る", () => {
    const store = renderData();
    enter("dev-001 の 名前");
    type("");
    press("Enter");
    expect(screen.getByText("必須の項目です")).toBeTruthy();
    expect([at(), focused().value]).toEqual(["dev-001 の 名前", ""]);
    press("ArrowDown");
    expect(at()).toBe("dev-002 の 名前");
    expect(cell("dev-001 の 名前").getAttribute("aria-invalid")).toBe("true");
    expect(device(store, 0).name).toBe("コアスイッチ A");
  });

  it("端の行で打って ↓ を押すと、確定して、そのセルに残る", () => {
    const store = renderData();
    enter("dev-005 の 名前");
    type("最後の行");
    press("ArrowDown");
    expect(device(store, 4).name).toBe("最後の行");
    expect([at(), picked()]).toEqual(["dev-005 の 名前", "最後の行"]);
  });

  it("確定した後の「元に戻す」で、戻った文字が全部選ばれる", () => {
    const store = renderData();
    enter("dev-001 の 名前");
    type("新しい名前");
    press("Enter");
    act(() => store.getState().undo());
    expect([at(), picked()]).toEqual(["dev-001 の 名前", "コアスイッチ A"]);
  });

  it("選ぶ欄は、矢印では値を変えずに移り、Enter・F2 で候補を開く", () => {
    const store = renderData();
    const showPicker = vi.fn();
    enter("dev-001 の 型番");
    press("ArrowRight");
    const status = cell("dev-001 の 状態");
    expect(focused()).toBe(status);
    Object.assign(status, { showPicker });
    press("Enter");
    press("F2");
    expect(showPicker).toHaveBeenCalledTimes(2);
    press("ArrowDown");
    expect(at()).toBe("dev-002 の 状態");
    expect(store.getState().history.past).toHaveLength(0);
  });

  it("チェックは、Enter でも切り替わる。押しっぱなしの Enter は、何も繰り返さない", () => {
    const store = renderData();
    act(() => store.getState().select({ kind: "data", entity: "Alarm" }));
    const [first] = screen.getAllByRole("checkbox");
    act(() => first!.focus());
    const checked = () => (focused() as HTMLInputElement).checked;
    const before = checked();
    press("Enter");
    expect(checked()).toBe(!before);
    press("Enter", { repeat: true });
    expect(checked()).toBe(!before);
    // 文字の欄・「削除」でも
    enter("alm-001 の 内容");
    press("Enter");
    press("Enter", { repeat: true });
    expect([at(), focused().selectionStart]).toEqual(["alm-001 の 内容", focused().value.length]);
    act(() => screen.getByRole("button", { name: "alm-001 を削除" }).focus());
    expect(press("Enter", { repeat: true })).toBe(false);
    expect(press("Enter")).toBe(true);
  });

  it("別のアプリへ切り替えて戻っても、続きを打てる（打つ状態のまま。文字を全部は選ばない）", () => {
    const store = renderData();
    enter("dev-001 の 名前");
    type("打ちか");
    // 窓がフォーカスを失う: 欄の blur は来るが、document の中では、欄がフォーカスを持ったまま（打った文字は確定する）
    fireEvent.blur(focused());
    expect(device(store, 0).name).toBe("打ちか");
    focused().setSelectionRange(3, 3);
    fireEvent.focus(focused());
    expect([at(), picked()]).toEqual(["dev-001 の 名前", ""]);
    expect(press("ArrowLeft")).toBe(true);
    expect(at()).toBe("dev-001 の 名前");
  });

  it("数の欄は、書き方だけが違う文字を確定しても、保存した値を出す", () => {
    const store = renderData();
    act(() => store.getState().select({ kind: "data", entity: "Metric" }));
    enter("met-001 の 温度（℃）");
    const before = focused().value;
    type(`${before}0`);
    press("Enter");
    expect([focused().value, picked()]).toEqual([before, before]);
    expect(store.getState().history.past).toHaveLength(0);
  });

  it("変換中のキーには触らない", () => {
    renderData();
    enter("dev-001 の 名前");
    for (const key of ["ArrowDown", "ArrowRight", "Enter", "F2", "Escape"]) {
      expect(press(key, { isComposing: true })).toBe(true);
      expect(press(key, { keyCode: 229 })).toBe(true);
      expect(at()).toBe("dev-001 の 名前");
    }
  });
});

describe("データの表の、空のセルと足した行", () => {
  it("行を足すと、その行の最初のセルへ移る。必須なのに空の欄には「必須」を出す", () => {
    renderData();
    fireEvent.click(screen.getByRole("button", { name: "＋ 機器を追加" }));
    expect([at(), focused().placeholder]).toEqual(["dev-006 の 名前", "必須"]);
    // 必須でない欄には出さない。埋めると消える
    expect(cell("dev-006 の 型番").placeholder).toBe("");
    type("足した機器");
    press("Enter");
    expect(focused().placeholder).toBe("");
  });

  it("必須で空の選ぶ欄は「（なし）」の代わりに「必須」", () => {
    const store = renderData();
    act(() => store.getState().select({ kind: "data", entity: "Alarm" }));
    fireEvent.click(screen.getByRole("button", { name: "＋ アラームを追加" }));
    const level = cell("alm-011 の レベル") as unknown as HTMLSelectElement;
    expect(document.activeElement).toBe(level);
    expect(level.selectedOptions[0]!.textContent).toBe("必須");
    fireEvent.change(level, { target: { value: "info" } });
    expect(level.options[0]!.textContent).toBe("（なし）");
  });

  it("表の使い方の案内は、レコードがあるときだけ出す（表の説明として読み上げる）", () => {
    const store = renderData();
    const hint = screen.getByText(/矢印キーで移って Enter で直す/);
    const table = screen.getByRole("table", { name: "機器 のレコード" });
    expect(table.getAttribute("aria-describedby")).toBe(hint.id);
    act(() => void store.getState().edit("機器を消す", (d) => void (d.data.Device = [])));
    expect(screen.getByText("レコードがありません")).toBeTruthy();
    expect(screen.queryByText(/矢印キーで移って Enter で直す/)).toBeNull();
  });

  it("2 ページ目に入る行を足しても、その行へ移る", () => {
    const store = renderData();
    act(() => store.getState().select({ kind: "data", entity: "Device" }));
    act(
      () =>
        void store.getState().edit("機器を増やす", (d) => {
          const [first] = d.data.Device!;
          for (let i = 6; i <= 100; i++)
            d.data.Device!.push({
              ...first,
              id: `dev-${String(i).padStart(3, "0")}`,
              settings: null,
              metrics: [],
              alarms: [],
            });
        }),
    );
    expect(screen.queryByText("1 / 2（101 件）")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "＋ 機器を追加" }));
    expect(screen.getByText("2 / 2（101 件）")).toBeTruthy();
    expect(at()).toBe("dev-101 の 名前");
    const table = screen.getByRole("table", { name: "機器 のレコード" });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
  });
});
