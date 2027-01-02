import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { findNode, renameNodeId, type Project } from "@ui-editor/poc-model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadExample } from "../example";
import { createEditorStore, EditorContext } from "../state/store";
import { IssuesPanel } from "./IssuesPanel";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** 機器詳細の部品の文言を、閉じていない式にする（検証のエラーが 1 つ出る）・直す。 */
const breakText = (d: Project, node: string) =>
  void (findNode(d.screens[2]!.root, node)!.props!.text = "{{ record.x");
const fixText = (d: Project, node: string) =>
  void (findNode(d.screens[2]!.root, node)!.props!.text = "直した");

/** 検証パネルを開いて描く。`broken` の部品（機器詳細）に、検証のエラーを 1 つずつ入れておく。 */
function renderPanel(...broken: string[]) {
  const store = createEditorStore({ project: loadExample(), view: "er" });
  store.getState().edit("壊す", (d) => broken.forEach((node) => breakText(d, node)));
  store.getState().toggleIssues(true);
  render(
    <EditorContext.Provider value={store}>
      <IssuesPanel />
    </EditorContext.Provider>,
  );
  return store;
}

const panel = () => screen.getByRole("region", { name: "検証の結果" });
const rows = () => [...panel().querySelectorAll<HTMLElement>("button.issue")];
const places = () => rows().map((row) => row.querySelector(".issue-path")!.textContent);
/** 欄に打ったまま行を押した、の代わり: 押下 → その押下で確定が走って、検証の結果が変わる。 */
const pressThenCommit = (row: Element, commit: () => void, init: PointerEventInit = {}) => {
  fireEvent.pointerDown(row, init);
  act(commit);
};
const release = (row: Element) => {
  fireEvent.pointerUp(row);
  fireEvent.click(row);
};
/** 押下が済んだ後（click の後）の処理を流す。 */
const settle = () => act(() => void vi.runAllTimers());

describe("IssuesPanel: マウスで押している間は、一覧を押した時点のまま出す（押した行の問題へ移る）", () => {
  it("押下で行が増えても、押した行は同じ問題のまま。離すと、その部品が開く。押下が済んだら今の一覧に戻る", () => {
    vi.useFakeTimers();
    const store = renderPanel("status");
    expect(places()).toEqual(["機器詳細 › status › 文言"]);
    const row = rows()[0]!;
    // model は status より前にあるので、今の一覧では先頭に 1 行増える（添字で使い回すと、押した行が model の行になる）
    pressThenCommit(row, () => store.getState().edit("確定", (d) => breakText(d, "model")));
    expect(store.getState().issues).toHaveLength(2);
    expect(places()).toEqual(["機器詳細 › status › 文言"]);
    expect(rows()[0]).toBe(row);
    release(row);
    expect(store.getState().view).toBe("screen");
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "deviceDetail",
      node: "status",
    });
    settle();
    expect(places()).toEqual(["機器詳細 › model › 文言", "機器詳細 › status › 文言"]);
  });

  it("押下で行が減っても、押した行は残る（離すまで）。離すと、その部品が開く", () => {
    vi.useFakeTimers();
    const store = renderPanel("model", "status");
    expect(places()).toEqual(["機器詳細 › model › 文言", "機器詳細 › status › 文言"]);
    const row = rows()[1]!;
    pressThenCommit(row, () => store.getState().edit("確定", (d) => fixText(d, "model")));
    expect(store.getState().issues).toHaveLength(1);
    expect(places()).toEqual(["機器詳細 › model › 文言", "機器詳細 › status › 文言"]);
    expect(rows()[1]).toBe(row);
    release(row);
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "deviceDetail",
      node: "status",
    });
    settle();
    expect(places()).toEqual(["機器詳細 › status › 文言"]);
  });

  it("行き先は、今のプロジェクトで引く（押下の確定で部品の id が変わっていれば、新しい id で開く）", () => {
    vi.useFakeTimers();
    const store = renderPanel("status");
    const row = rows()[0]!;
    pressThenCommit(row, () =>
      store.getState().edit("確定", (d) => renameNodeId(d, "deviceDetail", "status", "state")),
    );
    // 押している間の場所の名前は、押した時点のまま
    expect(places()).toEqual(["機器詳細 › status › 文言"]);
    release(row);
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "deviceDetail",
      node: "state",
    });
    settle();
    expect(places()).toEqual(["機器詳細 › state › 文言"]);
  });

  it("行の外で離したら（click なし）、どこへも移らずに、今の一覧に戻る", () => {
    vi.useFakeTimers();
    const store = renderPanel("status");
    pressThenCommit(rows()[0]!, () => store.getState().edit("確定", (d) => breakText(d, "model")));
    fireEvent.pointerUp(document.body);
    expect(places()).toEqual(["機器詳細 › status › 文言"]);
    settle();
    expect(places()).toEqual(["機器詳細 › model › 文言", "機器詳細 › status › 文言"]);
    expect(store.getState().view).toBe("er");
    expect(store.getState().selection).toBeNull();
  });

  it("離したことを受け取れなくても、古い一覧を残さない（ボタンを押していないポインタの動き・キー・窓を離れた）", () => {
    const store = renderPanel("status");
    const commit = (node: string) => () => store.getState().edit("確定", (d) => breakText(d, node));
    pressThenCommit(rows()[0]!, commit("model"));
    expect(places()).toHaveLength(1);
    // 押したままの動き（buttons が 1）では戻さない
    fireEvent.pointerMove(document.body, { buttons: 1 });
    expect(places()).toHaveLength(1);
    fireEvent.pointerMove(document.body, { buttons: 0 });
    expect(places()).toHaveLength(2);

    pressThenCommit(rows()[0]!, commit("title"));
    expect(places()).toHaveLength(2);
    // 修飾キーだけでは戻さない（Shift を押しながらのクリックの手前）
    fireEvent.keyDown(document.body, { key: "Shift" });
    expect(places()).toHaveLength(2);
    fireEvent.keyDown(document.body, { key: "Tab" });
    expect(places()).toHaveLength(3);

    pressThenCommit(rows()[0]!, commit("ipAddress"));
    expect(places()).toHaveLength(3);
    // 中の要素の blur では戻さない。窓そのものの blur で戻す
    fireEvent.blur(rows()[0]!);
    expect(places()).toHaveLength(3);
    fireEvent.blur(window);
    expect(places()).toHaveLength(4);
  });

  it("離してすぐ（後始末の前に）押し直しても、その押下が済むまで、出ている一覧のまま", () => {
    vi.useFakeTimers();
    const store = renderPanel("status");
    const row = rows()[0]!;
    pressThenCommit(row, () => store.getState().edit("確定", (d) => breakText(d, "model")));
    release(row);
    // 後始末（タイマー）が流れる前に、同じ行を押し直す
    fireEvent.pointerDown(row);
    settle();
    expect(places()).toEqual(["機器詳細 › status › 文言"]);
    expect(rows()[0]).toBe(row);
    release(row);
    settle();
    expect(places()).toEqual(["機器詳細 › model › 文言", "機器詳細 › status › 文言"]);
  });

  it("タッチ・ペンの押下と、主ボタン以外の押下では、止めない（一覧はすぐ変わる）", () => {
    const store = renderPanel("status");
    const commit = (node: string) => () => store.getState().edit("確定", (d) => breakText(d, node));
    pressThenCommit(rows()[0]!, commit("model"), { pointerType: "touch" });
    expect(places()).toHaveLength(2);
    pressThenCommit(rows()[0]!, commit("title"), { pointerType: "pen" });
    expect(places()).toHaveLength(3);
    pressThenCommit(rows()[0]!, commit("ipAddress"), { button: 2 });
    expect(places()).toHaveLength(4);
  });

  it("押していない間・キーボードで選ぶときは、今までどおり（一覧はすぐ変わる。Enter・click でその問題へ移る）", () => {
    const store = renderPanel("status");
    act(() => void store.getState().edit("確定", (d) => breakText(d, "model")));
    expect(places()).toEqual(["機器詳細 › model › 文言", "機器詳細 › status › 文言"]);
    fireEvent.click(rows()[1]!);
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "deviceDetail",
      node: "status",
    });
  });

  it("絞り込みのボタンと × を押しても、押下が済めば今の一覧に戻る（閉じた後に開き直しても、古い一覧を出さない）", () => {
    vi.useFakeTimers();
    const store = renderPanel("status");
    const close = screen.getByRole("button", { name: "閉じる" });
    pressThenCommit(close, () => store.getState().edit("確定", (d) => breakText(d, "model")));
    release(close);
    expect(screen.queryByRole("region", { name: "検証の結果" })).toBeNull();
    settle();
    act(() => store.getState().toggleIssues(true));
    expect(places()).toEqual(["機器詳細 › model › 文言", "機器詳細 › status › 文言"]);
  });
});
