/**
 * 画面ビューの中で、フォーカスを移す先（木のキー操作・部品を足した後・消した後）。
 * 選択を変えた描画を済ませてから呼ぶ（flushSync）。パネルは部品ごとに作り直されるので、その後でないと欄が無い。
 */

/**
 * 木で選んでいる行へ移す（選んでいる行が無ければ、「部品を追加」の select へ）。
 * 行を見える位置へ送るのは、画面ビューの 1 か所（選択が変わったときの effect）に任せるので、ここでは送らない。
 */
export function focusSelectedRow(): void {
  const outline = document.querySelector<HTMLElement>(".node-outline");
  const target =
    outline?.querySelector<HTMLElement>('.outline-row[aria-pressed="true"]') ??
    outline?.querySelector<HTMLElement>("h4 select");
  target?.focus({ preventScroll: true });
}

/**
 * 木へ移す: 選んでいる行・無ければ Tab で止まる行（いちばん上）・木が空なら「部品を追加」の select
 * （「探して開く」で画面を開いた後。部品を選ばずに開いても、続けて ↑ ↓ で選べる）。
 */
export function focusOutline(): void {
  const rows = document.querySelectorAll<HTMLElement>(".node-outline .outline-row");
  const stop = [...rows].find((row) => row.tabIndex === 0);
  if (stop) stop.focus({ preventScroll: true });
  else focusSelectedRow();
}

/** 木に見えている行（上から順）。`from` は木の中の要素（行そのものでよい）。 */
export function outlineRows(from: Element): HTMLElement[] {
  return [...(from.closest(".node-outline")?.querySelectorAll<HTMLElement>(".outline-row") ?? [])];
}

/**
 * パネルの本体の最初の欄へ移す（見出しより後ろの、使える最初の欄。畳んだ区分の中の欄は飛ばす。
 * 区分が全部畳んであれば、最初の区分の見出しへ: そのまま Enter で開ける）。
 * 見出しの「部品の id」にしないのは、続けて打った文字が id の下書きになるため。
 * 文字の欄は、Tab で入ったときと同じに中身を選ぶ（そのまま打ち直せる）。
 */
export function focusPanelField(): void {
  const panel = document.querySelector<HTMLElement>("section.node-panel");
  if (!panel) return;
  const fields = [
    ...panel.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      "input, select, textarea",
    ),
  ].filter((el) => !el.disabled && !el.closest("h4, [hidden]"));
  const target = fields[0] ?? panel.querySelector<HTMLElement>(".section-head");
  target?.focus();
  if (target instanceof HTMLInputElement && target.type === "text") {
    target.select();
    // 選ぶと欄が末尾まで送られるので、長い式も先頭から読めるように戻す
    target.scrollLeft = 0;
  }
}

/** 今付いている「Enter の繰り返しを止める」聞き手を外す関数（付いていなければ undefined）。 */
let stopSwallowing: (() => void) | undefined;

/**
 * 押したままの Enter の繰り返しを、離すまで止める（Enter で押したものからフォーカスを移した直後に呼ぶ:
 * 行の Enter でパネルの欄へ移ったとき・確認の「削除する」の後 = 行か「部品を追加」へ移る）。
 * キーの繰り返しは、フォーカスが移った先に届く。欄の Enter は確定してフォーカスを外すので、止めないと、
 * 長めに押しただけでフォーカスが body に落ちる。移った先の欄の種類は見ない（選ぶ欄・複数行の欄でも、
 * 押したままの Enter を欄の操作にしない）。
 * 止めるのは Enter の繰り返しだけ。離す・押し直す（繰り返しでない Enter。離したのを取りこぼしたとき）・
 * 窓を離れる、のどれかで終わる。押し直した Enter は、止めずに通す。
 * マウスや Space で押した後に呼ばれても害は無い（次の Enter は繰り返しでないので、通して終わる）。
 * 続けて呼ばれても、聞き手は 1 組だけにする（前の組を外してから付ける）。
 */
export function swallowEnterRepeat(): void {
  stopSwallowing?.();
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    if (!e.repeat) {
      off();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === "Enter") off();
  };
  const off = () => {
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("blur", off);
    if (stopSwallowing === off) stopSwallowing = undefined;
  };
  stopSwallowing = off;
  // 窓の capture で受ける: 欄の処理（React の onKeyDown）より先に止める
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("blur", off);
}
