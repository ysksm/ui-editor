import { findNode, type Container } from "@ui-editor/poc-model";
import { useEffect } from "react";
import { Menu } from "../../components/Menu";
import { nodeMenuItems, useNodeActions } from "./node-actions";
import { focusSelectedRow } from "./outline-focus";

/** 部品のメニューを開く所（ポインタの位置か、行の場所）。 */
export interface NodeMenuAt {
  container: string;
  node: string;
  box: DOMRect;
}

/**
 * 部品のメニュー（木の行・中央のプレビューの部品を右クリックするか、行の上で Shift+F10 を押すと出る）。
 * 開いた部品は、先に選んである。閉じたら、その行へフォーカスを戻す（プレビューから開いたときも）。
 */
export function NodeMenu({
  container,
  at,
  onClose,
}: {
  container: Container;
  at: NodeMenuAt;
  onClose: () => void;
}) {
  const actions = useNodeActions(container.id);
  const node = at.container === container.id ? findNode(container.root, at.node) : undefined;
  const gone = node === undefined;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);
  return (
    node && (
      <Menu
        name={`${node.id} の操作`}
        items={nodeMenuItems(container.root, node, actions)}
        float={() => at.box}
        onClose={(back) => {
          onClose();
          if (back) focusSelectedRow();
        }}
      />
    )
  );
}
