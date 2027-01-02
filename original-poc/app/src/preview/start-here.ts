import type { MouseEvent } from "react";
import { flushSync } from "react-dom";
import { useEditorStore } from "../state/store";
import { focusPreviewPane } from "./pane-focus";

/**
 * 「ここからプレビュー」の動き: その画面・ダイアログからプレビューを始める（区画が閉じていれば開く）。
 * キーボードで押して区画が開いたときは、ヘッダーの「▶ プレビュー」と同じく、区画の見出しへフォーカスを移す。
 */
export function useStartPreviewAt(): (
  e: MouseEvent,
  container: string,
  params: Readonly<Record<string, unknown>>,
) => void {
  const store = useEditorStore();
  return (e, container, params) => {
    const { previewOpen, startPreviewAt } = store.getState();
    if (!previewOpen && e.detail === 0) {
      flushSync(() => startPreviewAt(container, params));
      focusPreviewPane();
    } else startPreviewAt(container, params);
  };
}
