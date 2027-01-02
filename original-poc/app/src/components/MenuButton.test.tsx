import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MenuButton } from "./MenuButton";

afterEach(cleanup);

function setup() {
  const picked = vi.fn();
  render(
    <>
      <MenuButton
        label="ファイル"
        items={["新規", "開く", "保存"].map((label) => ({
          label,
          onSelect: () => picked(label, document.activeElement?.textContent),
        }))}
      />
      <button>外</button>
    </>,
  );
  return picked;
}
const button = () => screen.getByRole("button", { name: /^ファイル/ });
const menu = () => screen.queryByRole("menu", { name: "ファイル" });
const focused = () => document.activeElement?.textContent;
const key = (name: string) => fireEvent.keyDown(document.activeElement!, { key: name });

describe("MenuButton", () => {
  it("押すと開いて最初の項目へ移り、もう一度押すと閉じる", () => {
    setup();
    expect(menu()).toBeNull();
    expect(button().getAttribute("aria-haspopup")).toBe("menu");
    expect(button().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button());
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(menu()!.id).toBe(button().getAttribute("aria-controls"));
    expect(screen.getAllByRole("menuitem").map((e) => e.textContent)).toEqual([
      "新規",
      "開く",
      "保存",
    ]);
    expect(focused()).toBe("新規");
    fireEvent.click(button());
    expect(menu()).toBeNull();
  });

  it("↑ ↓ は端で反対の端へ回り、Home・End で端へ移る", () => {
    setup();
    fireEvent.click(button());
    for (const [name, at] of [
      ["ArrowDown", "開く"],
      ["ArrowUp", "新規"],
      ["ArrowUp", "保存"],
      ["ArrowDown", "新規"],
      ["End", "保存"],
      ["Home", "新規"],
    ] as const) {
      key(name);
      expect(focused()).toBe(at);
    }
    // ほかのキーの動きは止めない
    expect(key("a")).toBe(true);
  });

  it("ボタンの上の ↓ で最初、↑ で最後の項目から開く。Esc で閉じて、ボタンへ戻る", () => {
    setup();
    button().focus();
    key("ArrowDown");
    expect(focused()).toBe("新規");
    key("Escape");
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button());
    key("ArrowUp");
    expect(focused()).toBe("保存");
  });

  it("選ぶと、閉じてボタンへ戻ってから動かす（モーダルを開く操作でも、閉じた後の戻り先がある）", () => {
    const picked = setup();
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("menuitem", { name: "開く" }));
    expect(menu()).toBeNull();
    expect(picked.mock.calls).toEqual([["開く", button().textContent]]);
  });

  it("外を押す・外へフォーカスが移ると閉じる。中を押しても、窓を離れても閉じない", () => {
    setup();
    fireEvent.click(button());
    fireEvent.pointerDown(screen.getByRole("menuitem", { name: "開く" }));
    fireEvent.blur(document.activeElement!, { relatedTarget: null });
    expect(menu()).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole("button", { name: "外" }));
    expect(menu()).toBeNull();
    fireEvent.click(button());
    fireEvent.blur(document.activeElement!, {
      relatedTarget: screen.getByRole("button", { name: "外" }),
    });
    expect(menu()).toBeNull();
  });
});

describe("MenuButton: 組・説明・選べない項目・浮かせた一覧", () => {
  function setup() {
    const picked = vi.fn();
    const item = (label: string, group?: string) => ({
      label,
      ...(group && { group }),
      onSelect: () => picked(label),
    });
    render(
      <div data-testid="scroller">
        <MenuButton
          float
          label="＋ 追加"
          name="アクションを追加"
          items={[
            { ...item("戻る", "移動"), note: "1 つ前の画面へ" },
            { ...item("閉じる", "移動"), note: "ダイアログの中だけで使えます", disabled: true },
            item("消す", "データ"),
          ]}
        />
        <button>次</button>
      </div>,
    );
    return picked;
  }
  const button = () => screen.getByRole("button", { name: "アクションを追加" });
  const menu = () => screen.queryByRole("menu", { name: "アクションを追加" });

  it("続けて並ぶ同じ組の項目を、見出しの付いた組にする。説明は項目の中に出す", () => {
    setup();
    fireEvent.click(button());
    const groups = screen
      .getAllByRole("group")
      .map((g) => [
        document.getElementById(g.getAttribute("aria-labelledby")!)!.textContent,
        [...g.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent),
      ]);
    expect(groups).toEqual([
      ["移動", ["戻る1 つ前の画面へ", "閉じるダイアログの中だけで使えます"]],
      ["データ", ["消す"]],
    ]);
  });

  it("選べない項目: 矢印キーでは止まる（理由を読める）が、押しても何も起きず、閉じない", () => {
    const picked = setup();
    fireEvent.click(button());
    key("ArrowDown");
    expect(focused()).toContain("閉じる");
    expect(document.activeElement!.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(document.activeElement!);
    expect(picked).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
    key("ArrowDown");
    fireEvent.click(document.activeElement!);
    expect(picked.mock.calls).toEqual([["消す"]]);
    expect(menu()).toBeNull();
  });

  it("浮かせた一覧は body の直下に出す。中を押しても閉じず、外を押すと閉じる。Tab はボタンから進める", () => {
    setup();
    fireEvent.click(button());
    expect(menu()!.parentElement).toBe(document.body);
    expect(screen.getByTestId("scroller").contains(menu())).toBe(false);
    expect(button().getAttribute("aria-controls")).toBe(menu()!.id);
    fireEvent.pointerDown(screen.getByText("移動"));
    expect(menu()).not.toBeNull();
    fireEvent.pointerDown(document.body);
    expect(menu()).toBeNull();
    fireEvent.click(button());
    // 既定の動き（次の要素へ）は止めない
    expect(key("Tab")).toBe(true);
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button());
  });
});
