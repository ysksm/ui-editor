/**
 * プレビューの上に重ねる「選択の枠」と「部品を選ぶ」のための計算（NodeMarks.tsx が使う）。
 * 部品の DOM（NodeView が出す `data-node`）は変えずに、外から読む。
 */

/** 部品の id を持つ属性（NodeView が全部の部品に出す）。 */
export const NODE_ATTR = "data-node";

/** ラベルの高さ（px）。styles.css の `.pv-mark::before` と同じ値にする。 */
export const MARK_LABEL_HEIGHT = 12;

/** 層の原点（送る箱の中身の左上）からの位置と大きさ（px）。 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Mark extends Box {
  /** ラベルの置き場所。枠の左上の外（above）。上に場所が無ければ枠の中の左上（inside）。 */
  labelAt: "above" | "inside";
  /** ラベルの幅の上限（px）。 */
  labelMax: number;
}

interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

const round = (v: number) => Math.round(v * 100) / 100;

/** 画面の上の矩形を、層の原点からの位置にする（層は中身と一緒に動くので、スクロールの位置に依らない）。 */
export function relativeBox(rect: RectLike, origin: RectLike): Box {
  return {
    x: round(rect.left - origin.left),
    y: round(rect.top - origin.top),
    w: round(rect.width),
    h: round(rect.height),
  };
}

/**
 * 部品の矩形から、枠とラベルの置き方を決める。
 * 枠は部品の矩形そのまま。ラベルは枠の左上の外に置き、幅は「枠の幅」と「フレームの右端まで」の大きい方まで。
 * どちらも部品の矩形かフレームの箱の中に収まるので、送る箱のスクロールできる範囲を広げない。
 * 上がフレームの中身の上端より外に出るとき（帯の下に入る）は、枠の中に置く。
 */
export function markOf(node: Box, frame: Box, body: Box): Mark {
  return {
    ...node,
    labelAt: node.y - MARK_LABEL_HEIGHT >= body.y ? "above" : "inside",
    labelMax: Math.max(0, Math.floor(Math.max(node.w, frame.x + frame.w - node.x))),
  };
}

/** その部品が箱より高くて、一部でも見えているか（それ以上送っても、全部は見えない）。 */
export function coversView(el: RectLike, box: RectLike): boolean {
  return el.height > box.height && el.top < box.top + box.height && el.top + el.height > box.top;
}

/** フレームの中身（.pv-frame-body）の中で、その id の部品の要素を全部返す（repeat で複数あれば全部）。 */
export function nodesById(body: Element, id: string): Element[] {
  return [...body.querySelectorAll(`[${NODE_ATTR}]`)].filter(
    (el) => el.getAttribute(NODE_ATTR) === id,
  );
}

/**
 * その位置に重なっている要素（手前から。`document.elementsFromPoint` の結果）のうち、
 * フレームの中身（.pv-frame-body かその中）でいちばん手前のもの。中身の外なら undefined。
 */
export function contentAt(stack: Iterable<Element>, body: Element): Element | undefined {
  for (const el of stack) if (body.contains(el)) return el;
  return undefined;
}

/**
 * その位置の部品（いちばん手前の中身を含む、いちばん内側の `data-node` の要素）。
 * 部品の無い所（中身の余白）なら undefined。
 */
export function nodeAt(stack: Iterable<Element>, body: Element): Element | undefined {
  const node = contentAt(stack, body)?.closest(`[${NODE_ATTR}]`);
  return node && body.contains(node) && node !== body ? node : undefined;
}

/**
 * 面の、部品の無い所を押した後の Tab・Shift+Tab が、面が無いときと同じく「押した所の次・前の欄」へ進むようにする。
 *
 * ブラウザは、押した要素を Tab の出発点にする。面は中身の後ろに置いてあるので、そのままだと出発点が
 * フレームの終わりになる。出発点を直接決める方法は無いので、押した所の中身を一瞬だけフォーカスして外す
 * （フォーカスを外した後も、出発点はその要素に残る。フォーカスは今までどおりどこにも無い）。
 * フォーカスを受けられない要素（無効のボタンなど）なら、受けられる祖先まで上がる（body の外へは出ない）。
 */
export function moveTabOrigin(el: Element, body: Element): void {
  for (let a: Element | null = el; a && body.contains(a); a = a.parentElement) {
    if (!(a instanceof HTMLElement)) continue;
    // フォーカスを受けない要素（文字・箱）は、その間だけ受けられるようにする
    const temporary = !a.hasAttribute("tabindex") && a.tabIndex < 0;
    if (temporary) a.setAttribute("tabindex", "-1");
    a.focus({ preventScroll: true });
    const moved = a.ownerDocument.activeElement === a;
    if (moved) a.blur();
    if (temporary) a.removeAttribute("tabindex");
    if (moved) return;
  }
}

/** ホイールの量（px）。行・ページ単位で来るブラウザの分を直し、Shift を押した縦のホイールは横にする。 */
export function wheelPixels(
  e: Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode" | "shiftKey">,
  page: number,
): { dx: number; dy: number } {
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? page : 1;
  const dx = e.deltaX * unit;
  const dy = e.deltaY * unit;
  return e.shiftKey && dx === 0 ? { dx: dy, dy: 0 } : { dx, dy };
}

/**
 * el から body までの間にある、その向きへまだ送れる箱（いちばん内側。横に長い表の `.pv-table-wrap` など）。
 * 向きは、量の大きい方の軸で見る。無ければ undefined（外の箱 = 画面・ダイアログが送られる）。
 */
export function innerScroller(
  el: Element,
  body: Element,
  dx: number,
  dy: number,
): { box: Element; axis: "x" | "y" } | undefined {
  if (dx === 0 && dy === 0) return undefined;
  const axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
  const delta = axis === "x" ? dx : dy;
  for (let a: Element | null = el; a && a !== body && body.contains(a); a = a.parentElement) {
    const style = getComputedStyle(a);
    const overflow = axis === "x" ? style.overflowX : style.overflowY;
    if (overflow !== "auto" && overflow !== "scroll") continue;
    const at = axis === "x" ? a.scrollLeft : a.scrollTop;
    const max = axis === "x" ? a.scrollWidth - a.clientWidth : a.scrollHeight - a.clientHeight;
    if (delta > 0 ? at < max - 0.5 : at > 0.5) return { box: a, axis };
  }
  return undefined;
}
