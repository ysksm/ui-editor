/** 窓の端・相手との間（px）。 */
const EDGE = 8;
const GAP = 4;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

/**
 * 窓の中に重ねる面（`position: fixed`）を、相手（`box`）のすぐ下に置く。パネルの中に入れるとスクロールで切れる面
 * （式の候補・メニュー）に使う。
 *
 * 幅は相手に合わせて、`min`〜`max` に収める。下の余りが `enough` より低く、上の方が広ければ、上に出す
 * （`enough` を省くと、面の全部が入る高さ）。入りきらない分は、面の中で送る（`max-height`）。
 */
export function placeNear(
  pop: HTMLElement,
  box: DOMRect,
  { min, max, enough }: { min: number; max: number; enough?: number },
): void {
  const width = Math.min(clamp(box.width, min, max), window.innerWidth - EDGE * 2);
  pop.style.width = `${width}px`;
  const below = window.innerHeight - box.bottom - GAP - EDGE;
  const above = box.top - GAP - EDGE;
  const up = below < (enough ?? pop.scrollHeight) && above > below;
  pop.style.maxHeight = `${Math.max(0, up ? above : below)}px`;
  pop.style.left = `${clamp(box.left, EDGE, Math.max(EDGE, window.innerWidth - width - EDGE))}px`;
  pop.style.top = `${up ? box.top - GAP - pop.offsetHeight : box.bottom + GAP}px`;
}

/** 送る・窓の大きさを変えるたびに、`place` を呼ぶ（返す関数でやめる）。 */
export function followScroll(place: () => void): () => void {
  window.addEventListener("scroll", place, { capture: true, passive: true });
  window.addEventListener("resize", place);
  return () => {
    window.removeEventListener("scroll", place, { capture: true });
    window.removeEventListener("resize", place);
  };
}
