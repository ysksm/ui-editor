import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * 押した場所を動かさない間（ホールド）。
 *
 * 欄に打ったまま（Enter なし）近くのボタンを押すと、押下でフォーカスが外れて確定が走る（useCommitField）。
 * そこで欄の下の文や行が出入りして中身が動くと、押して離すまでの間に相手が入れ替わって押した操作が効かず、
 * 同じ位置でもう一度押すと、動いてきた隣のボタンに当たる。
 * だから、マウスの押下で確定が走ったら、ポインタが押した場所を離れるまで、欄の周りの高さを変えない（useHeld）:
 * 新しく出る文はまだ見せず、消えた文・行の場所は空けておく（CommitInput・FieldMessage と、行が消える欄）。
 * 確定そのもの（保存・履歴）は遅らせない。見せ方だけを待たせる。
 *
 * 離れたと見るのは: ポインタが、押したものの（押した時点の）場所を出た・キーを押した・ホイールを回した・窓を離れた。
 * 同じ場所で押し直している間は続く（別のものを押したのなら、その場所を離れるまで）。
 * 押している最中には終わらせない（場所を出たのなら、その押下が済んでから）。
 *
 * 「離した」が届かない押下がある（メニューが、離す操作を受け取る）。押下の記録を残すと、マウスを使っていない後の確定
 * （キーボードで打って Enter）まで止めて、文が出ないままになる。だから、メニューが出た・ボタンを押していないポインタが
 * 動いた・キーを押した、で押下の記録を消す。
 * 右ボタンの押下・Ctrl+クリックも、主ボタンと同じに止める（控えない、にはしない）: 押下で確定が走るのは同じで、止めないと
 * 中身が動いて、メニューが、押したものではなく動いてきた隣のものに出る。
 * メニューが出ても、離れたことにはしない（onMenu）: ポインタは押したものの上にある。そこで終えると、動かしていないのに
 * 中身が動いて、メニューを閉じた後の同じ位置の押し直しが、隣のボタンに当たる。終えるのは、主ボタンと同じきっかけ。
 */

/** 押せるもの（押し直す相手になる）。 */
const PRESSABLE =
  'button, a[href], input, select, textarea, label, summary, [role="button"], [tabindex]:not([tabindex="-1"])';
/** 欄のある区画。押したものがこの外（本体の欄から見たヘッダー・プレビュー区画など）なら、欄の下が動いても動かない。 */
const REGION = 'main, header, [role="dialog"]';
/** 修飾キー。これだけの押下では離れたことにしない（Shift や Cmd を押しながらのクリックの手前）。 */
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta"]);

type Hold = { begin: () => void; end: () => void };
/** 欄の周りの高さを止める部品（useHeld）。 */
const holds = new Set<Hold>();
/** マウスで押している最中のもの（押していなければ null。どのボタンでも）。 */
let down: Element | null = null;
/** ポインタを押している最中か（マウスに限らない）。 */
let pressing = false;
/** 最後にマウスで押したものの、その時点の場所（押せるものではない所 = 余白・文を押したのなら null）。 */
let place: DOMRect | null = null;
/** 欄の周りの高さを止めているか。 */
let holding = false;
/** 押下が済んだら、ホールドを終える。 */
let leaving = false;

function release() {
  leaving = false;
  if (!holding) return;
  holding = false;
  for (const hold of [...holds]) hold.end();
}

/** 押下が済んだ後（click が届いた後・メニューが作られた後）で終える。 */
function releaseAfterPress() {
  setTimeout(() => {
    if (leaving && !pressing) release();
  }, 0);
}

/** タッチ・ペンではないか。指を離した後でフォーカスが移る（押している最中の確定にならない）ので、止めるのはマウスだけ。 */
function byMouse(e: Event): boolean {
  const type = (e as PointerEvent).pointerType;
  return type !== "touch" && type !== "pen";
}

/** ポインタが、押した場所の中にあるか。 */
function inPlace(e: Event): boolean {
  if (!place || !(e instanceof MouseEvent)) return false;
  return (
    e.clientX >= place.left - 0.5 &&
    e.clientX <= place.right + 0.5 &&
    e.clientY >= place.top - 0.5 &&
    e.clientY <= place.bottom + 0.5
  );
}

const onDown = (e: Event) => {
  pressing = true;
  if (!byMouse(e) || !(e.target instanceof Element)) {
    // タッチ・ペン: 止めているものは、この押下が済んだら（click が届いたら）終える
    down = null;
    leaving = true;
    return;
  }
  down = e.target;
  place = down.closest(PRESSABLE)?.getBoundingClientRect() ?? null;
  // 押せるものでなければ、押し直して当たるものは無い。この押下が済んだら終える（文を待たせない）
  leaving = place === null;
};
const onUp = (e: Event) => {
  pressing = false;
  down = null;
  // タッチ・ペンの click は指を離した後に届くので、そちらを待つ（onClick）
  if (holding && leaving && (byMouse(e) || e.type === "pointercancel")) releaseAfterPress();
};
const onClick = () => {
  if (holding && leaving) releaseAfterPress();
};
/**
 * メニューが出る（右クリック・Ctrl+クリック。Ctrl+クリックは主ボタンのまま）。メニューが離す操作を受け取ると、pointerup は届かない。
 * 押下は済んだものとして、押下の記録を消す（後のキーボードの確定を止めない）。
 * 止めているものは、押せるものを押したのなら、そのまま続ける: ポインタはその上にあるので、主ボタンで押したときと同じに、
 * 場所を出る・キー・ホイールで終える。メニューが出ただけで終えると、ポインタを動かしていないのに中身が動く。
 * 押せない所（余白・文）を押したのなら、押下が済んだら終える決まりのとおりに終える。ただし、この知らせが済んだ後で:
 * メニューは、知らせが済んでから、その時にポインタの下にあるもので作られる（Chrome）。知らせの間に終えると、中身が動いて、
 * メニューの相手がずれる。
 */
const onMenu = () => {
  pressing = false;
  down = null;
  if (holding && leaving) releaseAfterPress();
};
const onMove = (e: Event) => {
  // ボタンを押していない動き = 押下は済んでいる（「離した」を受け取れなかった: メニューが出た・窓の外で離した）
  if ((e as PointerEvent).buttons === 0) {
    pressing = false;
    down = null;
  }
  if (!holding || inPlace(e)) return;
  if (pressing) leaving = true;
  else release();
};
const onKey = (e: Event) => {
  // キーの後の確定（Enter・Tab）は、マウスの押下で起きたものではない（押下の確定は、押下と同時に走る）。
  // 「離した」を受け取れなかった押下の記録が残っていても、止めない
  down = null;
  if (!MODIFIERS.has((e as KeyboardEvent).key)) release();
};
const onWindowBlur = (e: Event) => {
  // 窓そのものの blur だけ（capture なので、中の要素の blur も通る）
  if (e.target instanceof Node) return;
  pressing = false;
  down = null;
  release();
};

/** capture で受ける: 押下に続くフォーカスの移動（打ちかけの確定）より先に、何を押したかを知るため。 */
const EVENTS: readonly (readonly [string, (e: Event) => void])[] = [
  ["pointerdown", onDown],
  ["pointerup", onUp],
  ["pointercancel", onUp],
  ["click", onClick],
  ["contextmenu", onMenu],
  ["pointermove", onMove],
  ["keydown", onKey],
  ["wheel", release],
  ["blur", onWindowBlur],
];

/** 止める部品がある間だけ、窓のイベントを受ける。 */
function listen(hold: Hold): () => void {
  if (holds.size === 0)
    for (const [type, on] of EVENTS)
      window.addEventListener(type, on, { capture: true, passive: true });
  holds.add(hold);
  return () => {
    holds.delete(hold);
    if (holds.size > 0) return;
    for (const [type, on] of EVENTS) window.removeEventListener(type, on, { capture: true });
    down = null;
    pressing = false;
    release();
  };
}

/**
 * 欄の確定（フォーカスが外れた）の手前で呼ぶ。マウスの押下でフォーカスが外れたのなら、ホールドを始める。
 * 始めるのは、欄と同じ区画の中を押したときだけ。
 */
export function holdWhilePressed(field: Element): void {
  if (!down?.isConnected) return;
  if (!(field.closest(REGION) ?? document.body).contains(down)) return;
  // 既にホールド中（離れる前の、続けての確定）なら、控えてある形は始まりのまま（useHeld）
  for (const hold of [...holds]) hold.begin();
  holding = true;
}

/**
 * ホールドの間、その始まりに `take()` で控えた形（まだ変わる前の高さ・出ている文）を返す。
 * ホールドしていない間・控えるものが無かったとき（`take()` が null）・ホールドの途中で出てきた部品では null。
 */
export function useHeld<T>(take: () => T | null): T | null {
  const [held, setHeld] = useState<T | null>(null);
  // 始まりに読むのは、最後に画面へ出た形
  const latest = useRef(take);
  useLayoutEffect(() => {
    latest.current = take;
  });
  useEffect(
    () =>
      listen({
        begin: () => {
          // ここで測る（確定の描画より前。state の更新関数の中だと、いつ呼ばれるかが React 任せになる）
          const taken = latest.current();
          setHeld((prev) => prev ?? taken);
        },
        end: () => setHeld(null),
      }),
    [],
  );
  return held;
}

/** 空けておく場所の大きさ（高さと、上下の外の余白。px）。そのまま空きの要素の style に渡せる。 */
export type HeldBox = { height: number; marginTop: number; marginBottom: number };

/** `first` の上端から `last` の下端まで（1 つなら、その要素）の大きさ。同じ大きさの空きに置き換えると、周りは動かない。 */
export function boxOf(first: Element, last: Element = first): HeldBox {
  const px = (value: string) => Number.parseFloat(value) || 0;
  return {
    height: last.getBoundingClientRect().bottom - first.getBoundingClientRect().top,
    marginTop: px(getComputedStyle(first).marginTop),
    marginBottom: px(getComputedStyle(last).marginBottom),
  };
}
