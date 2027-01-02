import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadExample } from "../example";
import { createEditorStore, EditorContext, type Notice } from "../state/store";
import { NoticeBar } from "./NoticeBar";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** 3 行のお知らせ（相手 = プロジェクト。次の編集で消える）。 */
const EXPORT: Notice = {
  kind: "error",
  text: "コードを書き出せません:\nプロジェクトにエラーがあるので生成できません\nエラー …",
  about: "project",
};
/** 1 行のお知らせ（残る）。 */
const DELETED: Notice = { kind: "info", text: "機器 1 件を削除しました" };

/** jsdom にはレイアウトが無いので、帯の高さを行数から作る（1 行 32.5px・3 行 71.5px。min-height が付いていれば、それ以上）。 */
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const lines = this.querySelector(".notice-text")?.textContent?.split("\n").length ?? 0;
    const natural = lines ? 13 + 19.5 * lines : 0;
    const height = Math.max(natural, parseFloat(this.style.minHeight) || 0);
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: height, width: 0, height } as DOMRect;
  });
});

/** ヘッダー・本体・お知らせの並び（App と同じ）。 */
function setup(strict = false) {
  const store = createEditorStore({ project: loadExample() });
  const tree = (
    <EditorContext.Provider value={store}>
      <header>
        <button>元に戻す</button>
      </header>
      <div className="body">
        <button>列 1 を削除</button>
        <input aria-label="文言" />
        {/* ビューが出すモーダル（ER から画面を生成 など）は、本体の中に描かれる */}
        <div className="modal-backdrop">
          <button>生成する</button>
        </div>
      </div>
      <NoticeBar />
    </EditorContext.Provider>
  );
  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  const s = () => store.getState();
  return {
    s,
    show: (notice: Notice) => act(() => s().setNotice(notice)),
    /** プロジェクトを 1 つ編集する（相手のあるお知らせは、ここで消える）。 */
    edit: () => act(() => void s().edit("説明を変更", (d) => void (d.description += "x"))),
  };
}
const bar = () => document.querySelector<HTMLElement>(".notice");
/** 消えたお知らせの場所（文の無い空き）。 */
const held = () => document.querySelector<HTMLElement>(".notice-held");
/** 帯の置き場所。高さを決めている間（本体の高さを変えない間）は、高さが付く。 */
const slot = () => document.querySelector<HTMLElement>(".notice-slot");
const slotHeld = () => slot()?.classList.contains("notice-slot-held");
const inBody = () => screen.getByRole("button", { name: "列 1 を削除" });
const inHeader = () => screen.getByRole("button", { name: "元に戻す" });
const inModal = () => screen.getByRole("button", { name: "生成する" });

describe("NoticeBar: 本体をポインタで操作している間は、帯が取る場所の高さを変えない", () => {
  it("本体を押した操作でお知らせが消えたら、文だけを消して、同じ高さの場所を空けておく（本体が動かない）", () => {
    const { show, edit } = setup();
    show(EXPORT);
    expect(bar()?.textContent).toContain("コードを書き出せません");
    expect(held()).toBeNull();
    // 押下（この後のフォーカスの移動で、打ちかけが確定されてプロジェクトが変わる）
    fireEvent.pointerDown(inBody());
    edit();
    expect(bar()).toBeNull();
    expect(held()?.style.height).toBe("71.5px");
    // 読み上げにも、フォーカスの順にも出ない
    expect(held()?.getAttribute("aria-hidden")).toBe("true");
    expect(held()?.textContent).toBe("");
    // 同じ位置でもう一度押しても（次の編集でも）、空けたまま
    fireEvent.pointerDown(inBody());
    edit();
    expect(held()?.style.height).toBe("71.5px");
  });

  it("本体の中でポインタを動かしている間は、空けたまま。本体を出たら詰める（戻ってきても、もう空けない）", () => {
    const { show, edit } = setup();
    show(EXPORT);
    fireEvent.pointerDown(inBody());
    edit();
    fireEvent.mouseOver(screen.getByLabelText("文言"));
    expect(held()).not.toBeNull();
    fireEvent.mouseOver(inHeader());
    expect(held()).toBeNull();
    fireEvent.mouseOver(inBody());
    fireEvent.pointerDown(inBody());
    edit();
    expect(held()).toBeNull();
  });

  it("空けた場所は、キーを押したとき・ポインタが窓の外へ出たとき・空けた場所へ入ったときにも詰める", () => {
    const { show, edit } = setup();
    const hold = () => {
      show(EXPORT);
      fireEvent.pointerDown(inBody());
      edit();
      expect(held()).not.toBeNull();
    };
    hold();
    // 修飾キーだけでは詰めない（Shift や Cmd を押しながらのクリックの手前）
    fireEvent.keyDown(screen.getByLabelText("文言"), { key: "Shift" });
    fireEvent.keyDown(screen.getByLabelText("文言"), { key: "Meta" });
    expect(held()).not.toBeNull();
    fireEvent.keyDown(screen.getByLabelText("文言"), { key: "Tab" });
    expect(held()).toBeNull();
    hold();
    fireEvent.mouseLeave(document.documentElement);
    expect(held()).toBeNull();
    hold();
    fireEvent.mouseOver(held()!);
    expect(held()).toBeNull();
  });

  it("キーボードの操作で消えたときは、空けない（本体を押した後でも、最後の入力がキーなら）", () => {
    const { show, edit } = setup();
    show(EXPORT);
    fireEvent.pointerDown(screen.getByLabelText("文言"));
    fireEvent.keyDown(screen.getByLabelText("文言"), { key: "Enter" });
    edit();
    expect(bar()).toBeNull();
    expect(held()).toBeNull();
  });

  it("本体の外（ヘッダーの「元に戻す」・お知らせの ×）を押して消えたときは、空けない", () => {
    const { show, edit } = setup();
    show(EXPORT);
    fireEvent.pointerDown(inBody());
    fireEvent.mouseOver(inHeader());
    fireEvent.pointerDown(inHeader());
    edit();
    expect(held()).toBeNull();

    show(EXPORT);
    fireEvent.pointerDown(inBody());
    const close = screen.getByRole("button", { name: "閉じる" });
    fireEvent.mouseOver(close);
    fireEvent.pointerDown(close);
    fireEvent.click(close);
    expect(bar()).toBeNull();
    expect(held()).toBeNull();
  });

  it("本体を押した操作で短い文のお知らせに替わっても、帯は低くしない。本体を出たら、その文の高さに戻す", () => {
    const { s, show } = setup();
    show(EXPORT);
    fireEvent.pointerDown(inBody());
    // データの行の削除: プロジェクトが変わり（前のお知らせは消える）、続けて結果のお知らせが出る
    act(() => {
      s().edit("レコードを削除", (d) => void (d.description += "x"));
      s().setNotice(DELETED);
    });
    expect(bar()?.textContent).toContain("機器 1 件を削除しました");
    expect(bar()?.style.minHeight).toBe("71.5px");
    expect(held()).toBeNull();
    // そのお知らせが消えても（× は本体の外なので、ここでは次の編集で消える印つきに替えてから）同じ高さを空ける
    show({ ...DELETED, about: "project" });
    act(() => void s().edit("もう 1 件", (d) => void (d.description += "y")));
    expect(bar()).toBeNull();
    expect(held()?.style.height).toBe("71.5px");
    // 空けた場所に次のお知らせが出ても、低くしない
    show(DELETED);
    expect(bar()?.style.minHeight).toBe("71.5px");
    fireEvent.mouseOver(inHeader());
    expect(bar()?.style.minHeight).toBe("");
  });

  it("本体を押した操作で、何も出ていない所にお知らせが出たら、場所を取らずに重ねて出す（本体の高さは変わらない）", () => {
    const { show, edit } = setup();
    fireEvent.pointerDown(inBody());
    show(DELETED);
    expect(bar()?.textContent).toContain("機器 1 件を削除しました");
    expect(slotHeld()).toBe(true);
    expect(slot()?.style.height).toBe("0px");
    // 帯は文の高さのまま（伸ばさない）
    expect(bar()?.style.minHeight).toBe("");
    // 読み上げは、ふつうに出たときと同じ
    expect(bar()?.getAttribute("role")).toBe("status");
    expect(slot()?.hasAttribute("aria-hidden")).toBe(false);
    // 続けて別のお知らせに替わっても（同じ位置で続けて押した）、場所は取らないまま
    show(EXPORT);
    expect(slot()?.style.height).toBe("0px");
    // 消えたら、何も残らない（空けておく場所は無い）
    show({ ...DELETED, about: "project" });
    edit();
    expect(bar()).toBeNull();
    expect(held()).toBeNull();
    expect(slot()).toBeNull();
  });

  it("重ねて出した帯は、ポインタが本体を出る・帯に入る・キーを押すと、その文の高さの場所を取る（同じ帯のまま）", () => {
    const { show } = setup();
    const overlay = () => {
      fireEvent.pointerDown(inBody());
      show({ ...DELETED });
      expect(slotHeld()).toBe(true);
      return bar();
    };
    let shown = overlay();
    fireEvent.mouseOver(inHeader());
    expect(slotHeld()).toBe(false);
    expect(slot()?.style.height).toBe("");
    // 帯は作り直さない（同じお知らせを読み上げ直さない）
    expect(bar()).toBe(shown);
    shown = overlay();
    fireEvent.mouseOver(bar()!);
    expect(slotHeld()).toBe(false);
    expect(bar()).toBe(shown);
    shown = overlay();
    // 修飾キーだけでは変えない
    fireEvent.keyDown(document.body, { key: "Shift" });
    expect(slotHeld()).toBe(true);
    fireEvent.keyDown(document.body, { key: "Tab" });
    expect(slotHeld()).toBe(false);
    expect(bar()).toBe(shown);
  });

  it("本体を押した操作で長い文のお知らせに替わっても、場所は増やさない（増えたぶんを重ねる）。本体を出たら、その文の高さに戻す", () => {
    const { show } = setup();
    show(DELETED);
    expect(slotHeld()).toBe(false);
    fireEvent.pointerDown(inBody());
    show(EXPORT);
    expect(bar()?.textContent).toContain("コードを書き出せません");
    expect(slot()?.style.height).toBe("32.5px");
    expect(bar()?.style.minHeight).toBe("32.5px");
    fireEvent.mouseOver(inHeader());
    expect(slot()?.style.height).toBe("");
    expect(bar()?.style.minHeight).toBe("");
  });

  it("本体を操作していない間に出る・替わるお知らせは、その文の高さの場所を取る", () => {
    const { show } = setup();
    show(DELETED);
    expect(slotHeld()).toBe(false);
    expect(slot()?.style.height).toBe("");
    // 本体を押した後でも、ポインタが本体を出ていれば同じ
    fireEvent.pointerDown(inBody());
    fireEvent.mouseOver(inHeader());
    show(EXPORT);
    show(DELETED);
    expect(slotHeld()).toBe(false);
    expect(bar()?.style.minHeight).toBe("");
    expect(held()).toBeNull();
  });

  it("本体の中に描かれたモーダルの中を押して出た・消えたお知らせは、本体の操作に数えない（重ねない・空けない）", () => {
    const { show, edit } = setup();
    // モーダルの「生成する」を押して、お知らせが出る: 場所を取る（ビューのツールバーに重ねない）
    fireEvent.pointerDown(inModal());
    show(DELETED);
    expect(slotHeld()).toBe(false);
    expect(slot()?.style.height).toBe("");
    // 本体を操作している間にモーダルへポインタが入ったら、そこで終わり（重ねていた帯は、場所を取る）
    fireEvent.pointerDown(inBody());
    show(EXPORT);
    expect(slotHeld()).toBe(true);
    fireEvent.mouseOver(inModal());
    expect(slotHeld()).toBe(false);
    // モーダルの中を押した操作でお知らせが消えたときも、場所は空けない
    fireEvent.pointerDown(inModal());
    edit();
    expect(bar()).toBeNull();
    expect(held()).toBeNull();
  });

  it("画面に出る前に消えたお知らせ（高さがまだ無い）の場所は、空けない", () => {
    const { s } = setup();
    fireEvent.pointerDown(inBody());
    act(() => {
      s().setNotice(EXPORT);
      s().edit("説明を変更", (d) => void (d.description += "x"));
    });
    expect(bar()).toBeNull();
    expect(held()).toBeNull();
  });

  it("開発時の二重描画（StrictMode）でも同じ", () => {
    const { show, edit } = setup(true);
    show(EXPORT);
    fireEvent.pointerDown(inBody());
    edit();
    expect(held()?.style.height).toBe("71.5px");
    fireEvent.keyDown(document.body, { key: "z", metaKey: true });
    expect(held()).toBeNull();
    // 何も出ていない所に出るお知らせを、重ねて出す
    fireEvent.pointerDown(inBody());
    show(DELETED);
    expect(slot()?.style.height).toBe("0px");
    fireEvent.mouseOver(inHeader());
    expect(slotHeld()).toBe(false);
  });
});
