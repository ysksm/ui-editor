import { useEffect, useLayoutEffect, useRef, type FocusEvent, type RefObject } from "react";
import { followScroll, placeNear } from "./float";

/**
 * 押して開く面（メニュー・部品の一覧）に共通の動き。返すものを、面の要素に付ける。
 * - `box`（相手の場所）を渡すと、そのすぐ下に浮かせる（中身・スクロール・窓の大きさが変わるたびに、置き直す）。
 *   渡さなければ、場所は CSS が決める。
 * - 面の外を押すか、フォーカスが外へ出たら閉じる。開いたボタン（`owner`）は、自分で閉じるので、外に数えない。
 */
export function usePopup(
  panel: RefObject<HTMLElement | null>,
  {
    box,
    size,
    owner,
    onClose,
  }: {
    box: (() => DOMRect | undefined) | undefined;
    size: Parameters<typeof placeNear>[2];
    owner?: RefObject<HTMLElement | null> | undefined;
    /** 閉じる。`back` は、フォーカスを、開いた所へ戻すか。 */
    onClose: (back: boolean) => void;
  },
) {
  // 付けた聞き手から、いつも今の props を見る（開いている間に描き直されても、付け直さない）
  const now = {
    place: () => {
      const at = box?.();
      if (panel.current && at) placeNear(panel.current, at, size);
    },
    inside: (at: EventTarget | null) =>
      at instanceof Node &&
      (panel.current?.contains(at) === true || owner?.current?.contains(at) === true),
    onClose,
  };
  const latest = useRef(now);
  latest.current = now;

  // 置き場所は、フォーカスを移す前に決める（先に移すと、ブラウザが画面の外の項目を見せようとして送る）
  useLayoutEffect(() => latest.current.place());
  useEffect(() => followScroll(() => latest.current.place()), []);
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!latest.current.inside(e.target)) latest.current.onClose(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, []);

  return {
    // 窓を離れただけのときは relatedTarget が無い。閉じない
    onBlur: (e: FocusEvent) => {
      if (e.relatedTarget && !now.inside(e.relatedTarget)) onClose(false);
    },
  };
}
