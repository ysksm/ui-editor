import type { Node } from "@ui-editor/poc-model";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { editorModalOpen } from "../../components/form/draft";
import { dropLabel, dropPlace, type DropPlace } from "./drop-place";
import { outlineRows } from "./outline-focus";

/** 動かし始める距離（px）。これより短ければ、ただのクリック。 */
const START = 5;
/** 木の上下の端の、この幅の中にいる間は、木を送る（px）。外へ出ても、この幅までは木の中にいることにする。 */
const EDGE = 24;
/** 札の、ポインタからの離れ（px）。 */
const GHOST = 14;

/** 動かしている部品と、今の所で放したときに入る場所。 */
export interface RowDrag {
  node: Node;
  place: DropPlace | undefined;
}

/**
 * 木の行をつかんで動かす（マウス・ペン。指では、木を送る動きのまま）。入る場所は drop-place.ts が決める。
 * 5px 動かすと始まり、放すと `onDrop`、Esc で取りやめる。ポインタに付いて動く札に、入る場所を文で出す。
 * キーボードでは、行の上のキーとメニューで、同じことができる。
 */
export function useRowDrag({
  root,
  closed,
  list,
  onDrop,
}: {
  root: Node | undefined;
  closed: ReadonlySet<string>;
  /** 木（スクロールする一覧）。 */
  list: RefObject<HTMLElement | null>;
  onDrop: (node: string, place: DropPlace) => void;
}): {
  drag: RowDrag | null;
  /** 行を押した（動かすかどうかは、まだ分からない）。 */
  grab: (e: ReactPointerEvent, node: Node) => void;
  /** ポインタに付いて動く札。 */
  ghost: ReactNode;
} {
  const [drag, setDrag] = useState<RowDrag | null>(null);
  const label = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const stop = useRef<(() => void) | undefined>(undefined);
  // 押した直後に、打ちかけの欄が確定して木が変わることがあるので、いつも今の木を見る
  const now = { root, closed, onDrop };
  const latest = useRef(now);
  latest.current = now;

  /** 札をポインタのそばに置く（窓からはみ出さない所に）。 */
  const placeGhost = () => {
    const el = label.current;
    if (!el) return;
    const { x, y } = pointer.current;
    el.style.left = `${Math.min(x + GHOST, window.innerWidth - el.offsetWidth - 4)}px`;
    el.style.top = `${Math.min(y + GHOST, window.innerHeight - el.offsetHeight - 4)}px`;
  };
  useLayoutEffect(placeGhost);

  const dragging = drag !== null;
  useEffect(() => {
    document.body.classList.toggle("dragging-row", dragging);
    return () => document.body.classList.remove("dragging-row");
  }, [dragging]);
  // 木が消えたら（画面・ビューを替えた）、取りやめる
  useEffect(() => () => stop.current?.(), []);

  /** 今のポインタの所で放したときに入る場所。 */
  const placeNow = (id: string): DropPlace | undefined => {
    const view = list.current?.getBoundingClientRect();
    const { root, closed } = latest.current;
    const { x, y } = pointer.current;
    if (!list.current || !view || !root || x < view.left || x >= view.right) return undefined;
    if (y < view.top - EDGE || y >= view.bottom + EDGE) return undefined;
    const rows = outlineRows(list.current);
    const boxes = rows.map((row) => row.getBoundingClientRect());
    return dropPlace(
      root,
      closed,
      id,
      boxes.map(({ top, height }, i) => ({
        top,
        height,
        bottom: boxes[i + 1]?.top ?? rows[i]!.parentElement!.getBoundingClientRect().bottom,
      })),
      Math.max(view.top, Math.min(y, view.bottom - 1)),
    );
  };

  const grab = (e: ReactPointerEvent, node: Node) => {
    // 左ボタンだけ（macOS の ctrl ＋ クリックは、メニュー）
    if (e.button !== 0 || e.ctrlKey || e.pointerType === "touch") return;
    stop.current?.();
    const from = { x: e.clientX, y: e.clientY };
    let moving: RowDrag | null = null;
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    const update = () => {
      const place = placeNow(node.id);
      if (moving?.place?.parent !== place?.parent || moving?.place?.index !== place?.index)
        setDrag((moving = { node, place }));
      placeGhost();
    };
    /** 端にいる間、木を送る（端に近いほど速い）。 */
    const scroll = () => {
      const el = list.current;
      if (!el) return;
      const view = el.getBoundingClientRect();
      const { x, y } = pointer.current;
      if (x < view.left || x >= view.right) return;
      const speed = (gap: number) => (gap < -EDGE ? 0 : Math.max(0, Math.ceil((EDGE - gap) / 4)));
      const by = speed(view.bottom - y) - speed(y - view.top);
      if (by === 0) return;
      el.scrollTop += by;
      update();
    };
    const end = () => {
      clearInterval(timer);
      moving = null;
      setDrag(null);
    };
    const finish = () => {
      for (const [type, listener] of listeners) window.removeEventListener(type, listener, true);
      stop.current = undefined;
      end();
    };
    const onMove = (e: PointerEvent) => {
      // 窓の外で放したのを、取りこぼした
      if (e.buttons === 0) return finish();
      pointer.current = { x: e.clientX, y: e.clientY };
      if (cancelled) return;
      if (!moving) {
        if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < START) return;
        // 押したときに確定した欄が、確認を開いている
        if (editorModalOpen()) return finish();
        setDrag((moving = { node, place: undefined }));
        timer = setInterval(scroll, 16);
      }
      update();
    };
    const onUp = () => {
      const dropped = moving?.place;
      const swallow = moving !== null || cancelled;
      finish();
      // 放した直後の click は、その行を選ぶのに使わない
      if (swallow) {
        const stopClick = (e: Event) => {
          e.preventDefault();
          e.stopPropagation();
        };
        window.addEventListener("click", stopClick, true);
        setTimeout(() => window.removeEventListener("click", stopClick, true));
      }
      if (dropped) latest.current.onDrop(node.id, dropped);
    };
    /** 動かしている間のキーは、Esc（取りやめ）だけ。ほかのキーで、木を変えさせない。 */
    const onKey = (e: KeyboardEvent) => {
      if (!moving) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key !== "Escape") return;
      cancelled = true;
      end();
    };
    const onMenu = (e: Event) => {
      if (!moving) return;
      e.preventDefault();
      e.stopPropagation();
    };
    // 窓を離れた（行の間でフォーカスが移ったのも、ここに届く）
    const onBlur = (e: Event) => {
      if (e.target === window) finish();
    };
    const listeners = [
      ["pointermove", onMove],
      ["pointerup", onUp],
      ["pointercancel", finish],
      ["blur", onBlur],
      ["keydown", onKey],
      ["contextmenu", onMenu],
    ] as [string, EventListener][];
    for (const [type, listener] of listeners) window.addEventListener(type, listener, true);
    stop.current = finish;
  };

  const ghost =
    drag &&
    createPortal(
      <div className="row-ghost" ref={label} aria-hidden="true">
        <span>
          <code className="outline-type">{drag.node.type}</code> <code>{drag.node.id}</code>
        </span>
        <span className="muted">{drag.place ? dropLabel(root, drag.place) : "今の場所のまま"}</span>
      </div>,
      document.body,
    );
  return { drag, grab, ghost };
}
