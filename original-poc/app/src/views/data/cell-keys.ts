import {
  useLayoutEffect,
  useRef,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SyntheticEvent,
} from "react";
import { flushSync } from "react-dom";
import { isComposingKey } from "../../components/form/useCommitField";

/** セルから、キーで移る先。first・last は、行の端。 */
type Move = "up" | "down" | "left" | "right" | "first" | "last";

const MOVES: Readonly<Record<string, Move>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Home: "first",
  End: "last",
};

/** セルの中の、操作するもの（文字の欄・選ぶ欄・チェック・「削除」）。主キーと親の列には無い。 */
const controlIn = (cell: Element | undefined) =>
  cell?.querySelector<HTMLElement>("input, select, button") ?? undefined;

/** 文字を打つ欄か。 */
const isText = (el: EventTarget | null): el is HTMLInputElement =>
  el instanceof HTMLInputElement && el.type !== "checkbox";

/** セルから移った先の、操作するもの。表の端なら undefined。 */
function neighbor(from: HTMLElement, move: Move): HTMLElement | undefined {
  const cell = from.closest("td");
  const row = cell?.closest("tr");
  if (!cell || !row) return undefined;
  if (move === "up" || move === "down") {
    const next = move === "up" ? row.previousElementSibling : row.nextElementSibling;
    return controlIn((next as HTMLTableRowElement | null)?.cells[cell.cellIndex]);
  }
  const controls = [...row.cells].map(controlIn).filter((c) => c !== undefined);
  // 行の端は、値のセル（「削除」は数えない。→ で行ける）
  if (move === "first") return controls[0];
  if (move === "last") return controls.filter((c) => !(c instanceof HTMLButtonElement)).at(-1);
  return controls[controls.indexOf(from) + (move === "left" ? -1 : 1)];
}

/** 行の、最初に直せるセルへ移る（無ければ何もしない。「削除」へは移らない）。 */
export function focusFirstCell(row: HTMLTableRowElement): void {
  row.querySelector<HTMLElement>("input, select")?.focus();
}

/** 確定・取り消しの後の値を、先に欄へ出す（その後で、中の文字を全部選べるように。後から値が変わると、選んだ範囲が外れる）。 */
const settled = () => flushSync(() => {});

/**
 * 表のセルのキー操作（表計算と同じ）。返したものを、表の `<tbody>` に渡す。
 *
 * 文字の欄には、2 つの状態がある:
 * - 移っている: キーで入ったところ。中の文字が全部選ばれていて、打つと置き換わる。矢印・Home・End で、ほかのセルへ移る。
 *   Enter・F2 で、打つ状態になる（カーソルは末尾）。
 * - 打っている: 打ち始めた・Enter か F2 を押した・マウスで押した。← → Home End は、文字の中のカーソル。
 *   ↑ ↓ は、確定して上下のセルへ。Enter は、確定して同じセルに残る。Escape は、打ちかけを取り消して同じセルに残る。
 *
 * 選ぶ欄では、矢印は値を変えずに移る。Enter・F2 で候補が開く（Space は、もとから開く）。チェックは Enter でも切り替わる。
 * 変換中のキーには触らない。
 */
export function useCellKeys(body: RefObject<HTMLTableSectionElement | null>) {
  /** 打っている欄。 */
  const typing = useRef<EventTarget | null>(null);

  // 確定・元に戻すなどで値が変わると、選んでいた範囲が外れる。移っている間は、いつも全部が選ばれているようにする
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (isText(at) && at !== typing.current && body.current?.contains(at)) at.select();
  });

  return {
    onPointerDown: (e: ReactPointerEvent) => void (typing.current = e.target),
    onInput: (e: SyntheticEvent) => void (typing.current = e.target),
    // マウスで押した欄（onPointerDown が先に来ている）のほかは、中の文字を全部選ぶ
    onFocus: (e: ReactFocusEvent) => {
      if (isText(e.target) && e.target !== typing.current) e.target.select();
    },
    // 別のセルを押したときは、先に onPointerDown が来ているので、そちらを残す。
    // 別のアプリ・タブへ切り替えただけ（欄は document の中ではフォーカスを持ったまま）なら、戻って続きを打てるようにする
    onBlur: (e: ReactFocusEvent) => {
      if (typing.current === e.target && document.activeElement !== e.target) typing.current = null;
    },
    // 欄より先に見る（打ち始める Enter で、欄が確定してフォーカスを外さないように）
    onKeyDownCapture: (e: ReactKeyboardEvent) => {
      const at = e.target as HTMLElement;
      if (isComposingKey(e)) return;
      const move = MOVES[e.key];
      if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) {
        // Shift＋矢印（文字を選ぶ）・⌘＋矢印（行の端へ）などは、文字の中の操作
        if (move && isText(at)) typing.current = at;
        return;
      }
      const inText = isText(at) && typing.current === at;
      if (move) {
        // 空の欄には、カーソルの行き先が無い。打っていても、ほかのセルへ移る
        if (inText && at.value !== "" && move !== "up" && move !== "down") return;
        e.preventDefault();
        const to = neighbor(at, move);
        if (to) to.focus();
        else if (inText) {
          // 端の行で打っていたなら、確定して、そのセルに残る
          at.blur();
          settled();
          at.focus();
        }
        return;
      }
      if (e.key !== "Enter" && e.key !== "F2") return;
      if (!e.repeat) {
        if (inText) return;
        if (isText(at)) {
          typing.current = at;
          at.setSelectionRange(at.value.length, at.value.length);
        } else if (at instanceof HTMLSelectElement) at.showPicker?.();
        else if (at instanceof HTMLInputElement && e.key === "Enter") at.click();
        else return;
      }
      // 押しっぱなしの Enter は、何もしない（打つ状態と確定・「削除」を繰り返さないように）
      e.preventDefault();
      e.stopPropagation();
    },
    // 欄の後で見る（確定・取り消しの後は、同じセルに移っている状態へ戻す）
    onKeyDown: (e: ReactKeyboardEvent) => {
      const at = e.target;
      if (!isText(at) || isComposingKey(e)) return;
      if (e.key === "Enter" && document.activeElement !== at) {
        settled();
        at.focus();
      } else if (e.key === "Escape") {
        settled();
        typing.current = null;
        at.select();
      }
    },
  };
}
