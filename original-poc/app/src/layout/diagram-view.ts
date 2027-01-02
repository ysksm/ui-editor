/**
 * フロー図・ER 図の表示位置（React Flow の viewport）の世話。
 * - ビューの幅が変わったとき（プレビュー区画の開閉・仕切り・窓の幅）、利用者が自分でズーム・移動していなければ、全体を合わせ直す
 * - 選んだものに合わせて右のパネルの幅だけが変わったときは、すぐには動かさない（押したものが、押した所から逃げないように）。
 *   パネルの下に隠れたものがあれば、少し後で、全体を合わせ直す（自分でズーム・移動した後なら、選んだノードだけを見える所へ寄せる）。
 *   一度合わせれば、選び直しても・選ぶのをやめても、もう動かない
 * - プレビューの現在地のノード・図の外（一覧・「探して開く」・検証の行）で選んだノードが、見えている範囲の外なら、
 *   縮尺を変えずに視界へ入れる
 *
 * ここには判断と計算だけを置く（React Flow に触るのは useDiagramView.ts。こちらは単体テストする）。
 */

/** 図の表示位置。React Flow の viewport と同じ形（x・y は図の領域の左上からの px、zoom は倍率）。 */
export interface DiagramView {
  x: number;
  y: number;
  zoom: number;
}
export interface DiagramSize {
  width: number;
  height: number;
}
/** 図の座標での四角（ノード）。 */
export interface DiagramBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 全体を合わせるときの余白と倍率の上限。最初の表示・整列・全体表示ボタン・合わせ直しで同じにする。 */
export const FIT_VIEW = { padding: 0.2, maxZoom: 1 } as const;
/** 視界へ入れるときに、図の領域の端との間に空ける幅（px）。 */
export const REVEAL_MARGIN = 24;
/** これ以下の動き（空の所をクリックしたときの手ぶれ）は、利用者が図を動かしたことにしない（px）。 */
export const MOVE_SLOP = 4;

/** 端数の誤差で「はみ出している」としないための幅（px）。 */
const EPSILON = 0.5;

/** 1 つの軸で、見えている範囲（0〜extent）へ入れるための移動量。全部見えていれば 0。 */
function shiftIntoView(start: number, length: number, extent: number, margin: number): number {
  const end = start + length;
  if (start >= -EPSILON && end <= extent + EPSILON) return 0;
  // 範囲より大きいものは、先頭（左・上）を合わせる
  if (length >= extent) return -start;
  // 端との間は空ける。空けきれない狭さなら、空けられる分だけ
  const gap = Math.min(margin, (extent - length) / 2);
  return start < 0 ? gap - start : extent - gap - end;
}

/**
 * 四角（ノード）が図の領域に全部は入っていないとき、縮尺を変えずに、いちばん小さい移動で入れた表示位置を返す。
 * 全部見えていれば undefined（動かさない。端に寄っていても動かさない）。
 */
export function panIntoView(
  view: DiagramView,
  size: DiagramSize,
  box: DiagramBox,
  margin = REVEAL_MARGIN,
): DiagramView | undefined {
  const dx = shiftIntoView(box.x * view.zoom + view.x, box.width * view.zoom, size.width, margin);
  const dy = shiftIntoView(box.y * view.zoom + view.y, box.height * view.zoom, size.height, margin);
  if (dx === 0 && dy === 0) return undefined;
  return { x: view.x + dx, y: view.y + dy, zoom: view.zoom };
}

/** 図を実際に動かすもの（React Flow）。 */
export interface ViewDriver {
  /** 全体を合わせ直す（その場で。アニメーションはしない）。 */
  fit(): void;
  /**
   * そのノードが見えている範囲の外なら、縮尺を変えずに視界へ入れる。
   * - `seenIn`: 図の領域がこの幅だったときに全部見えていたノードだけを入れる（利用者が外へ出したものは、そのまま）。
   * - `soon`: 少し待ってから、滑らかに入れる（押したノード。ダブルクリックの 2 回目が、同じ所に届くように）。
   * - `all`: ほかのノードにも隠れたものがあれば、縮尺も変えて、全体を入れる。
   */
  reveal(id: string, how?: { seenIn?: number; soon?: boolean; all?: boolean }): void;
}

/** 図の今の状態（幅は 2 つとも、画面のとおりのもの。片方だけが新しいと、何の幅が変わったのかを取り違える）。 */
export interface DiagramState {
  /** 図の領域の幅（px）。まだ測れていなければ 0。 */
  width: number;
  /** 図と右のパネルを合わせた、ビューの幅（px）。 */
  frame: number;
  /** ノードの寸法が測れているか。 */
  ready: boolean;
  /** プレビューの現在地のノード。 */
  current?: string | undefined;
  /** 選んでいるノード。選び直したかどうかは、同じものか（参照）で見る。 */
  selected?: { readonly id: string } | undefined;
}

export interface ViewKeeper {
  /** 図の状態を伝える。変わっていなければ何もしないので、描画のたびに呼んでよい。 */
  sync(state: DiagramState): void;
  /** 表示位置が動き始めた（byUser: 利用者のドラッグ・ホイールなど。プログラムからなら false）。 */
  moveStart(byUser: boolean, view: DiagramView): void;
  /** 表示位置が動いた。 */
  move(byUser: boolean, view: DiagramView): void;
  /** 図の中を押して選んだ（次に伝わる選び直しでは、図を動かさない。押した所から、ものが逃げないように）。 */
  pressed(): void;
  /** 利用者がボタンで拡大・縮小した。 */
  touch(): void;
  /** 全体表示に戻した（全体表示ボタン・整列）。 */
  reset(): void;
  /** 利用者が自分でズーム・移動したか（したら、幅が変わっても合わせ直さない）。 */
  readonly touched: boolean;
}

/**
 * 「合わせ直すか」「現在地・選んだものを視界へ入れるか」を決める。
 * 幅だけを見る（高さは見ない。お知らせや下のパネルの開閉で図が動かないように）。
 */
export function createViewKeeper(driver: ViewDriver): ViewKeeper {
  let touched = false;
  /** 動き始めたときの表示位置。 */
  let from: DiagramView | undefined;
  let seen: Pick<DiagramState, "width" | "frame"> | undefined;
  let seenCurrent: string | undefined;
  let seenSelected: DiagramState["selected"];
  let pressed = false;
  /** 今選んでいるものは、図の中を押して選んだか。 */
  let inside = false;

  return {
    get touched() {
      return touched;
    },
    sync({ width, frame, ready, current, selected }) {
      // 寸法が測れるまで待つ（測れたときに、待っていた分をまとめて見る）
      if (!ready || width <= 0) return;
      const before = seen;
      seen = { width, frame };
      const resized = before !== undefined && width !== before.width;
      const panelOnly = resized && frame === before.frame;
      const moved = current !== seenCurrent;
      const chosen = selected !== seenSelected;
      seenCurrent = current;
      seenSelected = selected;
      if (chosen) {
        inside = pressed;
        pressed = false;
      }
      // 最初の 1 回は合わせない（React Flow が最初の表示で合わせている）
      if (resized && !panelOnly && !touched) driver.fit();
      // 合わせ直しても入らないことがある（倍率の下限）ので、その後で見る
      if (current !== undefined) {
        if (!before || moved) driver.reveal(current);
        else if (resized && !panelOnly)
          driver.reveal(current, touched ? { seenIn: before.width } : undefined);
      }
      if (selected && (panelOnly || (chosen && !inside)))
        driver.reveal(selected.id, { all: panelOnly && !touched, soon: panelOnly && inside });
    },
    pressed() {
      pressed = true;
    },
    moveStart(_byUser, view) {
      from = view;
    },
    move(byUser, view) {
      if (!byUser || touched) return;
      const start = from ?? view;
      touched =
        view.zoom !== start.zoom || Math.hypot(view.x - start.x, view.y - start.y) > MOVE_SLOP;
    },
    touch() {
      touched = true;
    },
    reset() {
      touched = false;
    },
  };
}
