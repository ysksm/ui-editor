import { walkNodes, type Node } from "@ui-editor/poc-model";

/** 部品の中身の要約（文言・式・並び）。木の行と「探して開く」で、id の後ろに薄く出す。無ければ ""。 */
export function nodeSummary(node: Node): string {
  const p = node.props ?? {};
  const s =
    p.label ??
    p.text ??
    (node.type === "Table" ? p.rows : undefined) ??
    (node.type === "Box" ? p.direction : undefined);
  return typeof s === "string" ? s : "";
}

/**
 * 木の中での部品の場所（root からの子の添字の並び。root は ""、その 2 番目の子の先頭の子は "1/0"）。
 * 無ければ undefined。並べ替え・移動で場所が変わったことを知るのに使う（選んだ行を見える位置へ送り直す）。
 */
export function nodePlace(root: Node | undefined, id: string): string | undefined {
  let place: string | undefined;
  if (root)
    walkNodes(root, [], (node, path) => {
      if (place === undefined && node.id === id)
        place = path.filter((step) => typeof step === "number").join("/");
    });
  return place;
}

/**
 * 木の行の並び（上から。部品ごとに 1 行）で、at 番目の行の隣（step = -1: 上、1: 下）の部品の id。
 * 端の行の先・at 番目の行が無いときは undefined。木の ↑ ↓ キーで、次に選ぶ行を決める。
 * 行は id でなく並びの番号で指す: id が重複した木（検証エラーの状態）でも、見えている順に 1 行ずつ進める
 * （id で探すと、2 つ目の重複から先へ進めない）。
 */
export function rowBeside(root: Node | undefined, at: number, step: -1 | 1): string | undefined {
  if (!root) return undefined;
  const ids: string[] = [];
  walkNodes(root, [], (node) => void ids.push(node.id));
  return at >= 0 && at < ids.length ? ids[at + step] : undefined;
}

/**
 * 木の表示域の大きさが変わったとき（プレビュー区画・「この画面のプレビュー」の開閉、窓の大きさ）に、
 * 選んでいる行を見える位置へ戻すかどうかを決める。戻すのは「変わる前に（一部でも）見えていた行」が欠けたときだけ。
 * 利用者が自分で木を送って外した行は戻さない。
 * 大きさが変わっていない知らせ（見張りはじめに 1 回来るもの）では何もしない
 * （行を送り直すと、Tab の出発点がその行へ移るブラウザがある）。
 */
export function rowKeeper(io: {
  /** 選んでいる行が木の表示域に見えているか: 全部（all）・一部（part）・見えていない / 行が無い（none）。 */
  visible: () => "all" | "part" | "none";
  /** 木の表示域の大きさ（変わったかどうかだけを見る）。 */
  size: () => string;
  /** 選んでいる行を、見える位置へ送る。 */
  reveal: () => void;
}) {
  let was = io.visible() !== "none";
  let size = io.size();
  return {
    /**
     * 木がスクロールした: 今見えているかを覚え直す。
     * 大きさが変わった知らせ（resized）より先に来たスクロールでは、覚え直さない: 表示域が縮むと、
     * ブラウザが先に木を送ることがある。そこで「見えていない」と覚えると、続く resized が行を戻さない。
     */
    scrolled: () => {
      if (io.size() !== size) return;
      was = io.visible() !== "none";
    },
    /** 木の表示域の大きさが変わったかもしれない（ResizeObserver の知らせ）。 */
    resized: () => {
      const now = io.size();
      if (now === size) return;
      size = now;
      if (was && io.visible() !== "all") io.reveal();
      was = io.visible() !== "none";
    },
  };
}
