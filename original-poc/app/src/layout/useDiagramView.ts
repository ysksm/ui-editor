import {
  getViewportForBounds,
  useNodesInitialized,
  useReactFlow,
  useStore,
  useStoreApi,
  type ControlProps,
  type OnMove,
} from "@xyflow/react";
import { useEffect, useLayoutEffect, useState } from "react";
import { createViewKeeper, FIT_VIEW, panIntoView, type ViewKeeper } from "./diagram-view";

/** 図に渡すもの（Diagram.tsx・「整列」が使う）。 */
export interface DiagramViewProps {
  keeper: ViewKeeper;
  /** `<ReactFlow>` に渡す。 */
  flowProps: { onMoveStart: OnMove; onMove: OnMove };
  /** `<Controls>` に渡す（＋／− は自分で動かした印を付け、全体表示は外す）。 */
  controlsProps: Pick<ControlProps, "fitViewOptions" | "onFitView" | "onZoomIn" | "onZoomOut">;
  /** 全体を合わせる（「整列」の後）。ノードの位置が入るのを待つので、次のフレームで。 */
  fitAll: () => void;
  /** 図の中を押した（押している間は、図を動かさない。押したものが、動いて逃げないように）。 */
  hold: () => void;
}

/** 押して選んだ後、図を動かすまでの待ち時間（ms。ダブルクリックの間隔より長く）と、動きの長さ（ms）。 */
const SOON = { wait: 500, duration: 200 };

/**
 * フロー図・ER 図の表示位置の世話を React Flow につなぐ（判断は diagram-view.ts）。
 * `<ReactFlowProvider>` の中で使う。返したものを、図（Diagram.tsx）と「整列」に渡す。
 *
 * @param selected 選んでいるノード（選び直すたびに新しいものを渡す）。
 * @param current プレビューの現在地のノード（フロー図だけ）。
 */
export function useDiagramView(
  selected: { readonly id: string } | undefined,
  current?: string,
): DiagramViewProps {
  const flow = useReactFlow();
  const store = useStoreApi();
  // きっかけは React Flow が測った幅にする（区画の開閉そのものを見ると、まだ古い幅で合わせてしまう）
  const width = useStore((s) => s.width);
  const canvas = useStore((s) => s.domNode);
  const ready = useNodesInitialized();

  const [view] = useState(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** 少し後で図を動かすこと。それまでに、利用者が自分で図を動かしたら、やめる。 */
    let waiting: (() => void) | undefined;
    const cancel = () => {
      clearTimeout(timer);
      waiting = undefined;
    };
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        waiting?.();
        waiting = undefined;
      }, SOON.wait);
    };
    // 押している間は数えず、放してから、また待つ
    const hold = () => {
      if (!waiting) return;
      clearTimeout(timer);
      window.addEventListener("pointerup", wait, { capture: true, once: true });
    };
    /**
     * 全体が入る表示位置。React Flow の fitView は次のフレームまで待つので、同じ計算をその場でする
     * （合わせ直す前の位置が 1 フレーム見えたり、直後のドラッグが古い位置を掴んだりしないように）。
     */
    const whole = () => {
      const { width, height, minZoom } = store.getState();
      const bounds = flow.getNodesBounds(flow.getNodes());
      if (bounds.width <= 0 || bounds.height <= 0) return undefined;
      const { maxZoom, padding } = FIT_VIEW;
      return getViewportForBounds(bounds, width, height, minZoom, maxZoom, padding);
    };
    /** 図の領域がその幅のときに、ノードを入れる表示位置（全部見えていれば undefined）。 */
    const shifted = (id: string, width = store.getState().width, from = flow.getViewport()) => {
      const node = flow.getInternalNode(id);
      const { width: w, height: h } = node?.measured ?? {};
      if (!node || !w || !h) return undefined;
      const box = { ...node.internals.positionAbsolute, width: w, height: h };
      return panIntoView(from, { width, height: store.getState().height }, box);
    };
    const keeper = createViewKeeper({
      fit() {
        const next = whole();
        if (next) void flow.setViewport(next);
      },
      reveal(id, { seenIn, soon, all } = {}) {
        const show = (options?: { duration: number }) => {
          const hidden = all && flow.getNodes().some((n) => shifted(n.id));
          const base = hidden ? whole() : undefined;
          const next = shifted(id, undefined, base) ?? base;
          if (next) void flow.setViewport(next, options);
        };
        cancel();
        if (soon) {
          waiting = () => show({ duration: SOON.duration });
          wait();
        } else if (seenIn === undefined || !shifted(id, seenIn)) show();
      },
    });
    // 利用者の操作（ドラッグ・ホイール・ピンチ・ダブルクリック）には元のイベントが付く。プログラムからの移動には付かない
    const onMoveStart: OnMove = (event, viewport) => {
      if (event) cancel();
      keeper.moveStart(Boolean(event), viewport);
    };
    const onMove: OnMove = (event, viewport) => keeper.move(Boolean(event), viewport);
    return {
      keeper,
      flowProps: { onMoveStart, onMove },
      controlsProps: {
        fitViewOptions: FIT_VIEW,
        onFitView: () => (cancel(), keeper.reset()),
        onZoomIn: () => (cancel(), keeper.touch()),
        onZoomOut: () => (cancel(), keeper.touch()),
      },
      fitAll: () => {
        cancel();
        keeper.reset();
        requestAnimationFrame(() => void flow.fitView({ ...FIT_VIEW, duration: 200 }));
      },
      hold,
      cancel,
    };
  });
  useEffect(() => view.cancel, [view]);

  // 描画の前に動かす（合わせ直す前の位置を見せない）
  useLayoutEffect(() => {
    // 図と右のパネルの並び（styles.css の .er-body・.flow-body）
    const body = canvas?.parentElement?.parentElement;
    if (!body) return;
    const sync = () => {
      // React Flow がまだ測り直していないなら、測り直したとき（width が変わる）に見る
      if (canvas.offsetWidth !== width) return;
      view.keeper.sync({ width, frame: body.clientWidth, ready, current, selected });
    };
    sync();
    // 図の幅は同じままで、ビューの幅だけが変わることもある（左の一覧が隠れて、右のパネルが狭まった、など）
    const observer = new ResizeObserver(sync);
    observer.observe(body);
    return () => observer.disconnect();
  }, [view, canvas, width, ready, current, selected]);

  return view;
}
