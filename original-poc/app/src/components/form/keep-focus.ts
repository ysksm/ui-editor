import { useCallback, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { isComposingKey } from "./useCommitField";

/**
 * 押したボタンが消える・欄が入れ替わる操作で、フォーカスを body に落とさないための道具（落とすと、キーが効かなくなる）。
 */

/** フォーカスを移す先を返す関数（描画の後で呼ぶ）。 */
export type StandIn = () => HTMLElement | null | undefined;

/** 保存して、その描画を済ませてから、フォーカスを移す。 */
export function thenFocus(change: () => void, target: StandIn) {
  flushSync(change);
  const el = target();
  el?.focus();
  // 入れ替わった式の欄は、そのまま打ち直せるように中身を選ぶ（Tab で入ったときと同じ）。
  // 選ぶと欄が末尾まで送られるので、長い式も先頭から読めるように戻す
  if (el instanceof HTMLInputElement) {
    el.select();
    el.scrollLeft = 0;
  }
}

/**
 * 式の欄の onKeyDown: Enter の確定で欄そのものが消えたら（空にして項目を消した）、代わりの要素へフォーカスを移す。
 * Tab・クリックで抜けて確定したときは、何もしない（ブラウザが移した先に任せる。フォーカスが外れる途中では動かさない）。
 */
export const enterThenFocus = (standIn: StandIn) => (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key !== "Enter") return;
  const input = e.currentTarget;
  // 確定（フォーカスが外れて保存される）の描画を済ませてから、欄が残っているかを見る
  flushSync(() => {});
  if (!input.isConnected) standIn()?.focus();
};

/**
 * 選択肢の式の欄の onKeyDown: enterThenFocus に加えて、空にした欄を Tab で抜けるときも、欄が消えたら代わりの要素へ移す。
 * Tab の行き先（すぐ後ろの「行に直す」）は欄と一緒に消えるので、ブラウザに任せると、フォーカスが body に落ちる。
 */
export const emptiedThenFocus = (standIn: StandIn) => (e: KeyboardEvent<HTMLInputElement>) => {
  const forward = e.key === "Tab" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey;
  if (!forward || isComposingKey(e) || e.currentTarget.value !== "")
    return enterThenFocus(standIn)(e);
  const input = e.currentTarget;
  // ブラウザがフォーカスを移す前に確定して（フォーカスを外す）、欄が残るかを見る
  flushSync(() => input.blur());
  if (input.isConnected) {
    // 欄が残った（確定しても形が替わらなかった）: 欄に戻して、Tab をそのまま進ませる
    input.focus();
    return;
  }
  e.preventDefault();
  standIn()?.focus();
};

/**
 * 行（列・選択肢・パラメータ・state）を × で消す。押した × も一緒に消えたら（最後の行を消した）、残った最後の行の ×、
 * 行が無くなったら `add`（「＋」のボタン）へフォーカスを移す。途中の行の × は、同じ位置の × に残る。
 * `rows` は、同じ一覧（`role="group"`）の中の × を引くセレクター。
 */
export function removeRowThenFocus(
  pressed: HTMLElement,
  change: () => void,
  add: StandIn,
  rows = ".column-row > button",
) {
  const group = pressed.closest('[role="group"]');
  flushSync(change);
  if (pressed.isConnected) return;
  const rest = group?.querySelectorAll<HTMLElement>(rows);
  (rest?.[rest.length - 1] ?? add())?.focus();
}

/**
 * 欄の形が外から替わったとき（元に戻す・やり直すのショートカットなど）に、フォーカスを body に落とさない。
 * 返す ref を、形が替わると消える要素に付ける。フォーカスを中に持ったまま消えたら、その描画の後に `standIn` へ移す。
 */
export function useFocusHandoff(standIn: StandIn) {
  /** フォーカスを中に持ったまま外された要素。 */
  const lost = useRef<HTMLElement | null>(null);
  // 付け外しのたびに呼ばれるので、いつも同じ関数にする（描画のたびに変わると、そのたびに外したことになる）
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    // 開発時（StrictMode）は、出ている要素の ref を外して付け直す。付け直されたら、消えていない
    if (lost.current === el) lost.current = null;
    // 後始末は、要素を DOM から外す前に呼ばれる（フォーカスがまだ中にある）
    return () => {
      if (el.contains(document.activeElement)) lost.current = el;
    };
  }, []);
  useLayoutEffect(() => {
    const el = lost.current;
    lost.current = null;
    // 本当に消えて、フォーカスが行き場を失ったときだけ（ほかの欄にいるフォーカスは奪わない）
    if (el && !el.isConnected && document.activeElement === document.body) standIn()?.focus();
  });
  return ref;
}
