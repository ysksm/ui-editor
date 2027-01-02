import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext } from "../../state/store";

afterEach(cleanup);

function renderAt(container: string, node?: string) {
  const store = createEditorStore({ project: loadExample(), view: "screen" });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  act(() => store.getState().openInScreenView(container, node));
  return store;
}
const crumbs = () => screen.queryByRole("navigation", { name: "選んでいる部品の場所" });
const heading = () =>
  within(screen.getByRole("region", { name: "この画面のプレビュー" })).getByRole("heading", {
    level: 3,
  });

describe("画面ビューのパンくず", () => {
  it("選んでいる部品までの道のりを出し、途中を押すとその親を、名前を押すと画面だけを選ぶ", () => {
    const store = renderAt("deviceDetail", "back");
    const items = () =>
      within(crumbs()!)
        .getAllByRole("listitem")
        .map((li) => li.textContent);
    expect(items()).toEqual(["page", "toolbar", "back"]);
    expect(within(crumbs()!).getByText("back").getAttribute("aria-current")).toBe("true");
    fireEvent.click(within(crumbs()!).getByRole("button", { name: "toolbar" }));
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "deviceDetail",
      node: "toolbar",
    });
    expect(items()).toEqual(["page", "toolbar"]);
    fireEvent.click(within(heading()).getByRole("button", { name: "機器詳細" }));
    expect(store.getState().selection).toEqual({ kind: "container", id: "deviceDetail" });
    // 部品を選んでいない間は出さない。見出しの文は変わらない
    expect(crumbs()).toBeNull();
    expect(within(heading()).queryByRole("button")).toBeNull();
    expect(heading().textContent).toBe("画面 機器詳細 deviceDetail");
  });
});
