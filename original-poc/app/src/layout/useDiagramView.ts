import {
  getViewportForBounds,
  useNodesInitialized,
  useReactFlow,
  useStore,
  useStoreApi,
  type OnMove,
} from "@xyflow/react";
import { useLayoutEffect, useState } from "react";
import { createViewKeeper, FIT_VIEW, panIntoView } from "./diagram-view";

/**
 * フロー図・ER 図の表示位置の世話を React Flow につなぐ（判断は diagram-view.ts）。
 * `<ReactFlowProvider>` の中で使う。返したものを `<ReactFlow>`・`<Controls>`・「整列」に渡す。
 *
 * @param selected 選んでいるノード（選び直すたびに新しいものを渡す）。
 * @param current プレビューの現在地のノード（フロー図だけ）。
 */
export function useDiagramView(selected: { readonly id: string } | undefined, current?: string) {
  const flow = useReactFlow();
  const store = useStoreApi();
  // きっかけは React Flow が測った幅にする（区画の開閉そのものを見ると、まだ古い幅で合わせてしまう）
  const width = useStore((s) => s.width);
  const ready = useNodesInitialized();

  const [view] = useState(() => {
    const keeper = createViewKeeper({
      // React Flow の fitView は次のフレームまで待つので、同じ計算をその場でする
      // （合わせ直す前の位置が 1 フレーム見えたり、直後のドラッグが古い位置を掴んだりしないように）
      fit() {
        const { width, height, minZoom } = store.getState();
        const nodes = flow.getNodes().filter((n) => !n.hidden);
        if (nodes.length === 0) return;
        const bounds = flow.getNodesBounds(nodes);
        if (bounds.width <= 0 || bounds.height <= 0) return;
        void flow.setViewport(
          getViewportForBounds(bounds, width, height, minZoom, FIT_VIEW.maxZoom, FIT_VIEW.padding),
        );
      },
      reveal(id) {
        const node = flow.getInternalNode(id);
        const { width: w, height: h } = node?.measured ?? {};
        if (!node || !w || !h) return;
        const { width, height } = store.getState();
        const next = panIntoView(
          flow.getViewport(),
          { width, height },
          { ...node.internals.positionAbsolute, width: w, height: h },
        );
        if (next) void flow.setViewport(next);
      },
    });
    // 利用者の操作（ドラッグ・ホイール・ピンチ・ダブルクリック）には元のイベントが付く。プログラムからの移動には付かない
    const onMoveStart: OnMove = (event, viewport) => keeper.moveStart(Boolean(event), viewport);
    const onMove: OnMove = (event, viewport) => keeper.move(Boolean(event), viewport);
    return {
      keeper,
      /** `<ReactFlow>` に渡す。 */
      flowProps: { onMoveStart, onMove },
      /** `<Controls>` に渡す（＋／− は自分で動かした印を付け、全体表示は外す）。 */
      controlsProps: {
        fitViewOptions: FIT_VIEW,
        onFitView: () => keeper.reset(),
        onZoomIn: () => keeper.touch(),
        onZoomOut: () => keeper.touch(),
      },
      /** 全体を合わせる（「整列」の後）。ノードの位置が入るのを待つので、次のフレームで。 */
      fitAll: () => {
        keeper.reset();
        requestAnimationFrame(() => void flow.fitView({ ...FIT_VIEW, duration: 200 }));
      },
    };
  });

  // 描画の前に動かす（合わせ直す前の位置を見せない）
  useLayoutEffect(() => {
    view.keeper.sync({ width, ready, current, selected });
  }, [view, width, ready, current, selected]);

  return view;
}
