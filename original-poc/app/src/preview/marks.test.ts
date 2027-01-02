import { describe, expect, it } from "vitest";
import {
  contentAt,
  coversView,
  innerScroller,
  MARK_LABEL_HEIGHT,
  markOf,
  moveTabOrigin,
  nodeAt,
  nodesById,
  relativeBox,
  wheelPixels,
} from "./marks";

describe("選択の枠の位置", () => {
  const frame = { x: 0, y: 0, w: 360, h: 400 };
  const body = { x: 0, y: 36.5, w: 360, h: 363.5 };

  it("画面の上の矩形を、層の原点からの位置にする（スクロールで両方が動いても同じ）", () => {
    const node = { left: 512.25, top: 230.5, width: 80, height: 29.5 };
    const origin = { left: 500, top: 100, width: 0, height: 0 };
    expect(relativeBox(node, origin)).toEqual({ x: 12.25, y: 130.5, w: 80, h: 29.5 });
    // 箱を 70px 下へ送った: 部品も層も 70px 上へ動く
    const moved = (r: typeof node) => ({ ...r, top: r.top - 70 });
    expect(relativeBox(moved(node), moved(origin))).toEqual({ x: 12.25, y: 130.5, w: 80, h: 29.5 });
  });

  it("枠は部品の矩形そのまま。ラベルは左上の外で、幅はフレームの右端まで", () => {
    const m = markOf({ x: 12, y: 120, w: 46, h: 29.5 }, frame, body);
    expect(m).toMatchObject({ x: 12, y: 120, w: 46, h: 29.5, labelAt: "above", labelMax: 348 });
  });

  it("中身の上の余白（12px）にラベルがちょうど収まる。足りなければ枠の中に置く", () => {
    const top = body.y + MARK_LABEL_HEIGHT;
    expect(markOf({ x: 12, y: top, w: 336, h: 300 }, frame, body).labelAt).toBe("above");
    expect(markOf({ x: 12, y: top - 1, w: 336, h: 300 }, frame, body).labelAt).toBe("inside");
  });

  it("フレームの右へはみ出した部品では、ラベルの幅を枠の幅までにする（送れる範囲を広げない）", () => {
    expect(markOf({ x: 340, y: 120, w: 90, h: 29.5 }, frame, body).labelMax).toBe(90);
    expect(markOf({ x: 400, y: 120, w: 50, h: 29.5 }, frame, body).labelMax).toBe(50);
  });
});

describe("選んだ部品を見える所へ送るか", () => {
  const box = { left: 0, top: 100, width: 400, height: 300 };
  const el = (top: number, height: number) => ({ left: 0, top, width: 300, height });

  it("箱より高い部品が一部でも見えていれば、送らない（送っても全部は見えない）", () => {
    expect(coversView(el(140, 500), box)).toBe(true);
    expect(coversView(el(-200, 320), box)).toBe(true);
    // 見えていない・箱に収まる大きさ: 送って見せる（見えていれば、ブラウザは動かさない）
    expect(coversView(el(400, 500), box)).toBe(false);
    expect(coversView(el(-400, 500), box)).toBe(false);
    expect(coversView(el(140, 300), box)).toBe(false);
  });
});

describe("プレビューの中の部品を探す", () => {
  function setup() {
    document.body.innerHTML = `
      <div class="box">
        <section class="pv-frame">
          <header class="pv-frame-title"><button id="x">×</button></header>
          <div class="pv-frame-body">
            <div data-node="page">
              <p data-node="title">機器一覧</p>
              <div data-node="toolbar">
                <button data-node="edit" disabled><span id="inner">編集</span></button>
              </div>
              <ul>
                <li data-node="row"><span data-node="name">A</span></li>
                <li data-node="row"><span data-node="name">B</span></li>
              </ul>
            </div>
          </div>
        </section>
        <div class="pv-marks"><div class="pv-pick"></div></div>
      </div>`;
    const q = (sel: string) => document.querySelector(sel)!;
    return { q, body: q(".pv-frame-body") };
  }

  it("その id の部品を全部返す（repeat で複数あれば全部）", () => {
    const { body } = setup();
    expect(nodesById(body, "row")).toHaveLength(2);
    expect(nodesById(body, "edit")).toHaveLength(1);
    expect(nodesById(body, "nothing")).toHaveLength(0);
  });

  it("重なっている要素のうち、中身の中でいちばん手前の要素を含む、いちばん内側の部品を返す", () => {
    const { q, body } = setup();
    // 選ぶ面 → 無効のボタンの中の文字 → ボタン → 親の箱 …（手前から）
    const stack = [q(".pv-pick"), q("#inner"), q("[data-node=edit]"), q("[data-node=toolbar]")];
    expect(nodeAt(stack, body)?.getAttribute("data-node")).toBe("edit");
    expect(
      nodeAt([q(".pv-pick"), q("[data-node=toolbar]"), body], body)?.getAttribute("data-node"),
    ).toBe("toolbar");
  });

  it("部品の無い所（中身の余白）・フレームの外（帯）では undefined", () => {
    const { q, body } = setup();
    expect(nodeAt([q(".pv-pick"), body, q(".pv-frame")], body)).toBeUndefined();
    expect(nodeAt([q("#x"), q(".pv-frame-title"), q(".pv-frame")], body)).toBeUndefined();
    expect(nodeAt([], body)).toBeUndefined();
  });

  it("中身のうちいちばん手前の要素（部品でない文字・余白も）を返す", () => {
    const { q, body } = setup();
    expect(contentAt([q(".pv-pick"), q("#inner"), q("[data-node=edit]")], body)).toBe(q("#inner"));
    expect(contentAt([q(".pv-pick"), body, q(".pv-frame")], body)).toBe(body);
    expect(contentAt([q("#x"), q(".pv-frame-title")], body)).toBeUndefined();
  });
});

describe("「部品を選ぶ」の面が覆っている間の代わり", () => {
  function setup() {
    document.body.innerHTML = `
      <button id="before">前</button>
      <div class="pv-frame-body">
        <p id="text">文字</p>
        <button id="off" disabled><span id="label">無効</span></button>
        <input id="field" />
        <div id="wrap" style="overflow-x: auto; overflow-y: hidden"><table id="table"><tbody><tr><td id="cell">A</td></tr></tbody></table></div>
        <div id="plain"><span id="in-plain">B</span></div>
      </div>`;
    const q = (sel: string) => document.querySelector<HTMLElement>(sel)!;
    return { q, body: q(".pv-frame-body") };
  }
  const size = (el: Element, v: Record<string, number>) => {
    for (const [k, n] of Object.entries(v))
      Object.defineProperty(el, k, { configurable: true, value: n });
  };

  it("押した所の要素を一瞬だけフォーカスして外す（Tab の出発点になる）。属性は残さない", () => {
    const { q, body } = setup();
    q("#before").focus();
    const seen: string[] = [];
    body.addEventListener("focusin", (e) => seen.push(`in ${(e.target as Element).id}`));
    body.addEventListener("focusout", (e) => seen.push(`out ${(e.target as Element).id}`));
    moveTabOrigin(q("#text"), body);
    expect(seen).toEqual(["in text", "out text"]);
    expect(document.activeElement).toBe(document.body);
    expect(q("#text").hasAttribute("tabindex")).toBe(false);
    // もともとフォーカスを受ける欄は、そのまま使う（属性を足さない・外さない）
    seen.length = 0;
    moveTabOrigin(q("#field"), body);
    expect(seen).toEqual(["in field", "out field"]);
    expect(q("#field").hasAttribute("tabindex")).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it("フォーカスを受けられない要素（無効のボタン）では、受けられる祖先まで上がる。中身の外へは出ない", () => {
    const { q, body } = setup();
    const seen: string[] = [];
    document.addEventListener("focusin", (e) => seen.push((e.target as Element).className));
    moveTabOrigin(q("#off"), body);
    expect(seen).toEqual(["pv-frame-body"]);
    expect(body.hasAttribute("tabindex")).toBe(false);
    expect(q("#off").hasAttribute("tabindex")).toBe(false);
    // 中身の外の要素には何もしない
    seen.length = 0;
    moveTabOrigin(q("#before"), body);
    expect(seen).toEqual([]);
  });

  it("ホイールの量を px にする（行・ページ単位、Shift での横送り）", () => {
    const e = { deltaX: 0, deltaY: 0, deltaMode: 0, shiftKey: false };
    expect(wheelPixels({ ...e, deltaX: 30, deltaY: -4 }, 500)).toEqual({ dx: 30, dy: -4 });
    expect(wheelPixels({ ...e, deltaY: 3, deltaMode: 1 }, 500)).toEqual({ dx: 0, dy: 48 });
    expect(wheelPixels({ ...e, deltaY: 1, deltaMode: 2 }, 500)).toEqual({ dx: 0, dy: 500 });
    expect(wheelPixels({ ...e, deltaY: 100, shiftKey: true }, 500)).toEqual({ dx: 100, dy: 0 });
    expect(wheelPixels({ ...e, deltaX: 100, shiftKey: true }, 500)).toEqual({ dx: 100, dy: 0 });
  });

  it("その向きへまだ送れる中の箱を返す。端まで来ている・送れない向き・箱が無いときは undefined", () => {
    const { q, body } = setup();
    const wrap = q("#wrap");
    size(wrap, { scrollWidth: 504, clientWidth: 353, scrollHeight: 200, clientHeight: 200 });
    // 横に長い表: 右へ送れる。左へは（左端なので）送れない
    expect(innerScroller(q("#cell"), body, 40, 0)).toEqual({ box: wrap, axis: "x" });
    expect(innerScroller(q("#cell"), body, -40, 0)).toBeUndefined();
    wrap.scrollLeft = 151;
    expect(innerScroller(q("#cell"), body, 40, 0)).toBeUndefined();
    expect(innerScroller(q("#cell"), body, -40, 0)).toEqual({ box: wrap, axis: "x" });
    // 縦には送れない箱なので、縦のホイールは外の箱へ任せる（斜めは量の大きい方の軸で見る）
    expect(innerScroller(q("#cell"), body, 0, 120)).toBeUndefined();
    expect(innerScroller(q("#cell"), body, -10, 120)).toBeUndefined();
    expect(innerScroller(q("#cell"), body, -120, 10)).toEqual({ box: wrap, axis: "x" });
    // 送れる箱の外・overflow が visible の箱・量が 0
    expect(innerScroller(q("#in-plain"), body, 40, 0)).toBeUndefined();
    expect(innerScroller(q("#cell"), body, 0, 0)).toBeUndefined();
    // 中身（body）そのものは見ない（外の箱の持ち分）
    body.style.overflowX = "auto";
    size(body, { scrollWidth: 900, clientWidth: 300 });
    expect(innerScroller(q("#text"), body, 40, 0)).toBeUndefined();
  });
});
