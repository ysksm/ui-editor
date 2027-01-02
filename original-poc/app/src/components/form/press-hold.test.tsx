import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommitInput } from "./CommitInput";
import { FieldMessage } from "./FieldMessage";
import { boxOf } from "./press-hold";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const NOTE = "式ではないので、いつも表示されます";
const REASON = "式は {{ }} で囲んでください";
/** 「1 番目を削除」のボタンの場所（押した場所）。 */
const BUTTON = { left: 100, right: 200, top: 300, bottom: 324 };
const INSIDE = { clientX: 150, clientY: 312 };
const OUTSIDE = { clientX: 150, clientY: 400 };

/**
 * jsdom にはレイアウトが無いので、高さを作る: 欄の入れ物は 28px ＋ 見えている文 16.5px（min-height があれば、それ以上）、
 * 欄の後ろの文（p）は 16.5px。ボタンは BUTTON の場所。
 */
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const rect = (top: number, height: number, left = 0, width = 0) =>
      ({
        x: left,
        y: top,
        top,
        left,
        right: left + width,
        bottom: top + height,
        width,
        height,
      }) as DOMRect;
    if (this.tagName === "BUTTON")
      return rect(BUTTON.top, BUTTON.bottom - BUTTON.top, BUTTON.left, BUTTON.right - BUTTON.left);
    if (this.classList.contains("commit-input")) {
      const message = this.querySelector(".field-error:not([hidden]), .field-note:not([hidden])");
      return rect(0, Math.max(28 + (message ? 16.5 : 0), parseFloat(this.style.minHeight) || 0));
    }
    if (this.tagName === "P") return rect(40, this.hidden ? 0 : 16.5);
    return rect(0, 0);
  });
});

/** 欄（表示条件）と、その後ろの文・ボタン（部品のパネルの形）。区画の外に、ヘッダーのボタン。 */
function Panel({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  const plain = value !== "" && !value.includes("{{");
  return (
    <>
      <header>
        <button>保存</button>
      </header>
      <main>
        <CommitInput
          aria-label="表示条件"
          value={value}
          validate={(v) => (v === "state.x" ? REASON : undefined)}
          note={plain ? NOTE : undefined}
          onCommit={setValue}
        />
        <FieldMessage note={value === "abc" ? "abc のときの注記" : undefined} />
        <h5>click のアクション</h5>
        <button>1 番目を削除</button>
      </main>
    </>
  );
}

const input = () => screen.getByLabelText("表示条件") as HTMLInputElement;
const wrap = () => input().parentElement!;
const target = () => screen.getByRole("button", { name: "1 番目を削除" });
const note = () => wrap().querySelector<HTMLElement>(".field-note");
const reason = () => wrap().querySelector<HTMLElement>(".field-error");
const after = () => document.querySelector<HTMLElement>("p.field-note");
const gap = () => document.querySelector<HTMLElement>(".field-held");
const type = (value: string) => {
  input().focus();
  fireEvent.change(input(), { target: { value } });
};
/** マウスで押す: 押下 → フォーカスが欄から外れる（確定が走る）。離すのは `up`。 */
const down = (el: Element, at = INSIDE) => {
  fireEvent.pointerDown(el, at);
  fireEvent.blur(input());
};
const up = (el: Element, at = INSIDE) => {
  fireEvent.pointerUp(el, at);
  fireEvent.click(el, at);
};
/** ボタンを押していないポインタの動き（buttons は 0）。 */
const move = (at: { clientX: number; clientY: number }) => fireEvent.pointerMove(document.body, at);
/** 主ボタンを押したままの動き。 */
const drag = (at: { clientX: number; clientY: number }) =>
  fireEvent.pointerMove(document.body, { ...at, buttons: 1 });
/** 押下が済んだ後（click の後）の処理を流す。 */
const settle = () => act(() => void vi.runAllTimers());

describe("press-hold: 欄に打ったまま近くのボタンを押したら、押した場所を離れるまで、欄の周りの高さを変えない", () => {
  it("確定で出る注記は、まだ見せない（hidden。高さを変えない）。押した場所を離れたら見せる", () => {
    render(<Panel />);
    type("abc");
    down(target());
    // 確定は済んでいる（保存は遅らせない）。文は DOM にあるが、見せない
    expect(input().value).toBe("abc");
    expect(input().getAttribute("data-draft")).toBe("clean");
    expect(note()?.textContent).toBe(NOTE);
    expect(note()?.hidden).toBe(true);
    expect(wrap().style.minHeight).toBe("28px");
    // 欄の後ろの文（FieldMessage）も同じ
    expect(after()?.hidden).toBe(true);
    expect(gap()).toBeNull();
    // 離しても・同じ場所で押し直しても・場所の中で動かしても、そのまま
    up(target());
    expect(note()?.hidden).toBe(true);
    fireEvent.pointerDown(target(), INSIDE);
    up(target());
    move({ clientX: 199, clientY: 301 });
    expect(note()?.hidden).toBe(true);
    // 場所を出たら見せる
    move(OUTSIDE);
    expect(note()?.hidden).toBe(false);
    expect(after()?.hidden).toBe(false);
    expect(wrap().style.minHeight).toBe("");
  });

  it("確定で消える注記の場所は、空けておく（欄の入れ物は min-height、欄の後ろの文は同じ大きさの空き）。離れたら詰める", () => {
    render(<Panel initial="abc" />);
    expect(note()?.hidden).toBe(false);
    type("{{ true }}");
    down(target());
    expect(note()).toBeNull();
    expect(wrap().style.minHeight).toBe("44.5px");
    expect(after()).toBeNull();
    expect(gap()?.style.height).toBe("16.5px");
    // 読み上げにも、フォーカスの順にも出ない
    expect(gap()?.getAttribute("aria-hidden")).toBe("true");
    expect(gap()?.textContent).toBe("");
    up(target());
    expect(wrap().style.minHeight).toBe("44.5px");
    move(OUTSIDE);
    expect(wrap().style.minHeight).toBe("");
    expect(gap()).toBeNull();
  });

  it("弾かれた理由も、まだ見せない。欄の誤りの印（aria-invalid）は、すぐ付く", () => {
    render(<Panel />);
    type("state.x");
    down(target());
    expect(reason()?.textContent).toBe(REASON);
    expect(reason()?.hidden).toBe(true);
    expect(input().getAttribute("aria-invalid")).toBe("true");
    up(target());
    move(OUTSIDE);
    expect(reason()?.hidden).toBe(false);
  });

  it("キーを押したら離れる（修飾キーだけでは離れない）。ホイール・窓を離れたときも", () => {
    const hold = () => {
      type("abc");
      down(target());
      up(target());
      expect(note()?.hidden).toBe(true);
    };
    render(<Panel />);
    hold();
    fireEvent.keyDown(target(), { key: "Shift" });
    fireEvent.keyDown(target(), { key: "Meta" });
    expect(note()?.hidden).toBe(true);
    fireEvent.keyDown(target(), { key: "Tab" });
    expect(note()?.hidden).toBe(false);
    cleanup();

    render(<Panel />);
    hold();
    fireEvent.wheel(document.body);
    expect(note()?.hidden).toBe(false);
    cleanup();

    render(<Panel />);
    hold();
    fireEvent.blur(window);
    expect(note()?.hidden).toBe(false);
  });

  it("押したまま場所を出ても、押している間は変えない。押下が済んでから見せる", () => {
    vi.useFakeTimers();
    render(<Panel />);
    type("abc");
    down(target());
    drag(OUTSIDE);
    expect(note()?.hidden).toBe(true);
    fireEvent.pointerUp(document.body, OUTSIDE);
    expect(note()?.hidden).toBe(true);
    settle();
    expect(note()?.hidden).toBe(false);
  });

  it("余白・文（押せるものではない所）を押して確定したときは、押下が済んだらすぐ見せる（動かさなくても）", () => {
    vi.useFakeTimers();
    render(<Panel />);
    type("abc");
    const blank = screen.getByText("click のアクション");
    down(blank);
    expect(note()?.hidden).toBe(true);
    up(blank);
    settle();
    expect(note()?.hidden).toBe(false);
    expect(wrap().style.minHeight).toBe("");
  });

  it("キーボードの確定・押下の済んだ後の確定・区画の外（ヘッダー）を押した確定・タッチの押下では、止めない", () => {
    render(<Panel />);
    // フォーカスが外れただけ（Tab・Enter）
    type("abc");
    fireEvent.blur(input());
    expect(note()?.hidden).toBe(false);
    expect(wrap().style.minHeight).toBe("");
    // 押して離した後で、フォーカスが外れる
    type("{{ a }}");
    fireEvent.blur(input());
    type("abc");
    fireEvent.pointerDown(target(), INSIDE);
    up(target());
    fireEvent.blur(input());
    expect(note()?.hidden).toBe(false);
    // 欄の区画（main）の外
    type("{{ a }}");
    fireEvent.blur(input());
    type("abc");
    down(screen.getByRole("button", { name: "保存" }));
    expect(note()?.hidden).toBe(false);
    fireEvent.pointerUp(document.body);
    // タッチ
    type("{{ a }}");
    fireEvent.blur(input());
    type("abc");
    fireEvent.pointerDown(target(), { ...INSIDE, pointerType: "touch" });
    fireEvent.blur(input());
    expect(note()?.hidden).toBe(false);
  });

  it("何も変わらない（打ち変えていない・同じ理由のまま）フォーカスの移動では、止めない", () => {
    render(<Panel />);
    type("state.x");
    fireEvent.blur(input());
    expect(reason()?.hidden).toBe(false);
    // 理由を出したまま、もう一度フォーカスを入れて、ボタンを押す
    input().focus();
    down(target());
    expect(reason()?.hidden).toBe(false);
    expect(wrap().style.minHeight).toBe("");
  });

  it("止めている間に出てきた欄は、そのままの形で出る（控えた形が無い）", () => {
    function Late() {
      const [value, setValue] = useState("");
      return (
        <main>
          <CommitInput aria-label="表示条件" value={value} onCommit={setValue} />
          {value && (
            <CommitInput
              aria-label="後から出る欄"
              value=""
              note="後から出る注記"
              onCommit={() => {}}
            />
          )}
          <button>1 番目を削除</button>
        </main>
      );
    }
    render(<Late />);
    type("abc");
    down(target());
    const late = screen.getByLabelText("後から出る欄").parentElement!;
    expect(late.style.minHeight).toBe("");
    expect(late.querySelector<HTMLElement>(".field-note")?.hidden).toBe(false);
  });
});

describe("press-hold: 「離した」が届かない押下（メニューが離す操作を受け取る）の後で、文を出さないままにしない", () => {
  /** 欄そのものを押す（フォーカスは欄のまま。離す操作は届かない）。 */
  const pressField = (init: object = {}) => {
    input().focus();
    fireEvent.pointerDown(input(), { ...INSIDE, ...init });
  };
  /** キーボードの確定（打って、フォーカスを外す）。 */
  const commitByKeyboard = (value = "abc") => {
    type(value);
    fireEvent.blur(input());
  };
  const shown = () => {
    expect(input().getAttribute("data-draft")).toBe("clean");
    expect(note()?.hidden).toBe(false);
    expect(wrap().style.minHeight).toBe("");
  };
  /** 右ボタンの押下。 */
  const RIGHT = { button: 2, buttons: 2 };

  it("欄そのものを右クリック・Ctrl+クリックした（メニューが出て、離す操作は届かない）後の、キーボードの確定は止めない", () => {
    render(<Panel />);
    // 貼り付けのメニュー。フォーカスは欄のまま
    pressField(RIGHT);
    fireEvent.contextMenu(input(), INSIDE);
    commitByKeyboard();
    shown();
    cleanup();

    // Ctrl+クリックは、主ボタンのままメニューが出る
    render(<Panel />);
    pressField({ button: 0, buttons: 1, ctrlKey: true });
    fireEvent.contextMenu(input(), INSIDE);
    commitByKeyboard();
    shown();
  });

  /** 止めたまま（確定は済んでいる。出るはずの注記はまだ見せず、高さは始まりのまま）。 */
  const held = () => {
    expect(input().getAttribute("data-draft")).toBe("clean");
    expect(note()?.hidden).toBe(true);
    expect(wrap().style.minHeight).toBe("28px");
  };

  it("打ったまま近くのボタンを右クリックしても、主ボタンと同じに、押した場所を離れるまで止める（メニューが出ても終えない）", () => {
    vi.useFakeTimers();
    render(<Panel />);
    type("abc");
    // 右ボタンの押下でも、フォーカスが外れて確定が走る: 主ボタンと同じに止める
    fireEvent.pointerDown(target(), { ...INSIDE, ...RIGHT });
    fireEvent.blur(input());
    held();
    // メニューの知らせの間も、済んだ後も、動かさない（離す操作は届かない。ポインタは押したボタンの上にある）
    fireEvent.contextMenu(target(), INSIDE);
    held();
    settle();
    held();
    // メニューを閉じた後、場所の中で動かしても、そのまま
    move(INSIDE);
    held();
    // 場所を出たら見せる
    move(OUTSIDE);
    shown();
  });

  it("右クリックのメニューの後、ポインタを動かさずに同じ場所を主ボタンで押し直しても、止めたまま（押したボタンに当たる）", () => {
    vi.useFakeTimers();
    render(<Panel initial="abc" />);
    // 確定で注記が消える（下の中身が上へ詰まる）ほう: 場所を空けたままにする
    type("{{ true }}");
    fireEvent.pointerDown(target(), { ...INSIDE, ...RIGHT });
    fireEvent.blur(input());
    fireEvent.contextMenu(target(), INSIDE);
    settle();
    const kept = () => {
      expect(note()).toBeNull();
      expect(wrap().style.minHeight).toBe("44.5px");
      expect(gap()?.style.height).toBe("16.5px");
    };
    kept();
    // 同じ場所の押し直し（主ボタン）: 押している間も、離した後も、そのまま
    fireEvent.pointerDown(target(), INSIDE);
    kept();
    up(target());
    settle();
    kept();
    // 場所を出たら詰める
    move(OUTSIDE);
    expect(wrap().style.minHeight).toBe("");
    expect(gap()).toBeNull();
  });

  it("右クリックで止めた後は、キー・ホイールでも終わる（主ボタンと同じきっかけ）。後のキーボードの確定は止めない", () => {
    vi.useFakeTimers();
    const rightClick = () => {
      type("abc");
      fireEvent.pointerDown(target(), { ...INSIDE, ...RIGHT });
      fireEvent.blur(input());
      fireEvent.contextMenu(target(), INSIDE);
      settle();
      held();
    };
    render(<Panel />);
    rightClick();
    // 修飾キーだけでは終わらない
    fireEvent.keyDown(target(), { key: "Control" });
    held();
    fireEvent.keyDown(target(), { key: "Escape" });
    shown();
    // 押下の記録は消えている: ポインタを動かさないままの、後のキーボードの確定は止めない
    commitByKeyboard("abcd");
    shown();
    cleanup();

    render(<Panel />);
    rightClick();
    fireEvent.wheel(document.body);
    shown();
  });

  it("Ctrl+クリック・離す操作が届いてからメニューが出る右クリックでも、押した場所を離れるまで止める", () => {
    vi.useFakeTimers();
    // Ctrl+クリックは、主ボタンのままメニューが出る
    render(<Panel />);
    type("abc");
    fireEvent.pointerDown(target(), { ...INSIDE, button: 0, buttons: 1, ctrlKey: true });
    fireEvent.blur(input());
    fireEvent.contextMenu(target(), INSIDE);
    held();
    settle();
    held();
    move(OUTSIDE);
    shown();
    cleanup();

    // 離した後でメニューが出る環境（メニューが離す操作を受け取らない）
    render(<Panel />);
    type("abc");
    fireEvent.pointerDown(target(), { ...INSIDE, ...RIGHT });
    fireEvent.blur(input());
    fireEvent.pointerUp(target(), { ...INSIDE, button: 2 });
    settle();
    held();
    fireEvent.contextMenu(target(), INSIDE);
    held();
    settle();
    held();
    move(OUTSIDE);
    shown();
  });

  it("押せない所（余白・文）を右クリックして確定したときは、メニューの知らせが済んだらすぐ見せる（動かさなくても）", () => {
    vi.useFakeTimers();
    render(<Panel />);
    type("abc");
    const blank = screen.getByText("click のアクション");
    fireEvent.pointerDown(blank, RIGHT);
    fireEvent.blur(input());
    held();
    // 知らせの間は、まだ動かさない（ブラウザは、知らせの後でポインタの下を調べ直してメニューを作る）
    fireEvent.contextMenu(blank);
    held();
    settle();
    shown();
    cleanup();

    // 離した後でメニューが出る環境でも同じ
    render(<Panel />);
    type("abc");
    const blank2 = screen.getByText("click のアクション");
    fireEvent.pointerDown(blank2, RIGHT);
    fireEvent.blur(input());
    fireEvent.pointerUp(blank2, { button: 2 });
    fireEvent.contextMenu(blank2);
    held();
    settle();
    shown();
  });

  it("押して離した後（同じ場所にいる間は続く）で、同じボタンを右クリックしても、そのまま続く", () => {
    vi.useFakeTimers();
    render(<Panel />);
    type("abc");
    down(target());
    up(target());
    settle();
    held();
    fireEvent.pointerDown(target(), { ...INSIDE, ...RIGHT });
    fireEvent.contextMenu(target(), INSIDE);
    held();
    settle();
    held();
    move(OUTSIDE);
    shown();
  });

  it("ボタンを押していないポインタが動いたら、押下の記録を消す: 後のキーボードの確定を止めない", () => {
    render(<Panel />);
    // 余白を押して、離す操作が届かない（メニューの知らせも無い）
    fireEvent.pointerDown(screen.getByText("click のアクション"), { button: 0, buttons: 1 });
    move(OUTSIDE);
    commitByKeyboard();
    shown();
  });

  it("止めている間に離す操作が届かなくても、ボタンを押していないポインタが場所を出たら見せる（場所の中なら、そのまま）", () => {
    render(<Panel />);
    type("abc");
    down(target());
    // 押している間（ボタンを押したままの動き）は、場所を出ても変えない
    drag(OUTSIDE);
    drag(INSIDE);
    expect(note()?.hidden).toBe(true);
    // 離す操作が届かないまま、ボタンを押していない動き: 場所の中なら続く（押し直せる）
    move(INSIDE);
    expect(note()?.hidden).toBe(true);
    move(OUTSIDE);
    shown();
  });

  it("キーを押したら、押下の記録を消す: ポインタを動かさないままのキーボードの確定を止めない", () => {
    render(<Panel />);
    // 余白を主ボタンで押して、離す操作が届かない。ポインタは動かさない
    fireEvent.pointerDown(screen.getByText("click のアクション"), { button: 0, buttons: 1 });
    fireEvent.keyDown(input(), { key: "a" });
    commitByKeyboard();
    shown();
  });

  it("主ボタンの押下は、今までどおり止める（Shift・Cmd を押しながらでも）", () => {
    render(<Panel />);
    type("abc");
    fireEvent.keyDown(input(), { key: "Shift" });
    fireEvent.pointerDown(target(), { ...INSIDE, button: 0, buttons: 1, shiftKey: true });
    fireEvent.blur(input());
    expect(note()?.hidden).toBe(true);
    expect(wrap().style.minHeight).toBe("28px");
    up(target());
    expect(note()?.hidden).toBe(true);
    move(OUTSIDE);
    shown();
  });
});

describe("boxOf", () => {
  it("先頭の上端から末尾の下端までの高さと、先頭の上・末尾の下の余白を返す", () => {
    render(
      <div>
        <p style={{ marginTop: -2, marginBottom: 6 }}>注記</p>
        <button style={{ marginBottom: 4 }}>行に直す</button>
      </div>,
    );
    const p = screen.getByText("注記");
    expect(boxOf(p)).toEqual({ height: 16.5, marginTop: -2, marginBottom: 6 });
    // p は 40〜56.5、ボタンは 300〜324
    expect(boxOf(p, screen.getByRole("button"))).toEqual({
      height: 284,
      marginTop: -2,
      marginBottom: 4,
    });
  });
});
