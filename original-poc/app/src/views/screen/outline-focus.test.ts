import { fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { focusTemplateApply, swallowEnterRepeat } from "./outline-focus";

afterEach(() => {
  // 付いたままの聞き手を外す（窓を離れると外れる）
  fireEvent.blur(window);
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("押したままの Enter の繰り返しを、離すまで止める", () => {
  /** 窓に今付いている聞き手の数（付けた数 − 外した数）。 */
  function listeners() {
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const count = (spy: typeof added | typeof removed, type: string) =>
      spy.mock.calls.filter(([t]) => t === type).length;
    return (type: string) => count(added, type) - count(removed, type);
  }
  const enter = (repeat: boolean) => fireEvent.keyDown(document.body, { key: "Enter", repeat });

  it("繰り返しの Enter だけを止める。離すと終わる", () => {
    const live = listeners();
    swallowEnterRepeat();
    expect(enter(true)).toBe(false);
    expect(enter(true)).toBe(false);
    // ほかのキーは、繰り返しでも止めない
    expect(fireEvent.keyDown(document.body, { key: " ", repeat: true })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "a", repeat: true })).toBe(true);
    // ほかのキーを離しても終わらない
    fireEvent.keyUp(document.body, { key: "a" });
    expect(enter(true)).toBe(false);
    fireEvent.keyUp(document.body, { key: "Enter" });
    expect(enter(true)).toBe(true);
    expect([live("keydown"), live("keyup"), live("blur")]).toEqual([0, 0, 0]);
  });

  it("押し直した Enter（繰り返しでない）は通して、そこで終わる。窓を離れても終わる", () => {
    const live = listeners();
    swallowEnterRepeat();
    expect(enter(false)).toBe(true);
    expect(enter(true)).toBe(true);
    expect(live("keydown")).toBe(0);
    swallowEnterRepeat();
    fireEvent.blur(window);
    expect(enter(true)).toBe(true);
    expect([live("keydown"), live("keyup"), live("blur")]).toEqual([0, 0, 0]);
  });

  it("続けて呼んでも、聞き手は 1 組だけ（マウスで押した後は、次の Enter まで付いたままになる）", () => {
    const live = listeners();
    swallowEnterRepeat();
    swallowEnterRepeat();
    swallowEnterRepeat();
    expect([live("keydown"), live("keyup"), live("blur")]).toEqual([1, 1, 1]);
    expect(enter(true)).toBe(false);
    fireEvent.keyUp(document.body, { key: "Enter" });
    expect([live("keydown"), live("keyup"), live("blur")]).toEqual([0, 0, 0]);
    expect(enter(true)).toBe(true);
  });
});

describe("「テンプレートを適用」へフォーカスを移す", () => {
  function settings(disabled: boolean) {
    document.body.innerHTML = `
      <div class="settings-row">
        <label><select aria-label="役割"><option></option></select></label>
        <label><select aria-label="エンティティ"><option></option></select></label>
        <button class="primary template-apply"${disabled ? " disabled" : ""}>テンプレートを適用</button>
      </div>`;
    return {
      kind: document.querySelector<HTMLElement>('[aria-label="役割"]'),
      apply: document.querySelector<HTMLElement>("button.template-apply"),
    };
  }

  it("押せるときは、ボタンへ", () => {
    const { apply } = settings(false);
    focusTemplateApply();
    expect(document.activeElement).toBe(apply);
  });

  it("押せないとき（役割・エンティティを選んでいない）は、先に選ぶ欄（役割）へ", () => {
    const { kind } = settings(true);
    focusTemplateApply();
    expect(document.activeElement).toBe(kind);
  });

  it("画面の設定が描かれていなければ、何もしない", () => {
    focusTemplateApply();
    expect(document.activeElement).toBe(document.body);
  });
});
