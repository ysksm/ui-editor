import { createContext, useContext } from "react";
import { createStore, useStore, type StoreApi } from "zustand";

/** ポインタが載っている部品と、載っている側。 */
export interface HoveredNode {
  container: string;
  node: string;
  from: "tree" | "canvas";
}

/**
 * 木の行と中央のプレビューで、ポインタを載せた部品を互いに光らせるための置き場所（画面ビューに 1 つ）。
 * エディタのストアには入れない: ポインタを動かすたびに変わるもので、光らせる 2 か所のほかは見なくてよい。
 */
export type NodeHover = StoreApi<{ at: HoveredNode | null }>;

export const createNodeHover = (): NodeHover => createStore(() => ({ at: null }));

/** 画面ビューの外（区画のプレビュー）では、光らせる相手の木が無いので null。 */
export const NodeHoverContext = createContext<NodeHover | null>(null);

const NOWHERE = createNodeHover();

/** ポインタが載っている部品から、要る分だけを読む（それが変わったときだけ描き直す）。 */
export function useHoveredNode<T>(read: (at: HoveredNode | null) => T): T {
  return useStore(useContext(NodeHoverContext) ?? NOWHERE, (s) => read(s.at));
}
