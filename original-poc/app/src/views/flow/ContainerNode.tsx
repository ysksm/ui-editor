import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { FlowNodeData } from "./graph";

export type ContainerFlowNode = Node<FlowNodeData, "container">;

/** フロー図の画面・ダイアログ。 */
export function ContainerNode({ data }: NodeProps<ContainerFlowNode>) {
  return (
    <div
      className={[
        "flow-node",
        `flow-node-${data.kind}`,
        data.selected ? "selected" : "",
        data.current ? "current" : "",
        data.visited ? "visited" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-container={data.id}
    >
      <Handle type="target" position={Position.Left} />
      <div className="flow-node-head">
        {data.current && (
          <span className="current-mark" title="プレビューで今いる場所">
            ●
          </span>
        )}
        {data.entry && (
          <span className="entry-mark" title="最初の画面">
            ▶
          </span>
        )}
        <strong>{data.name}</strong>
        {data.errors > 0 ? (
          <span className="flow-node-issues" title="検証のエラー">
            ⚠ {data.errors}
          </span>
        ) : (
          data.warnings > 0 && (
            <span
              className="flow-node-issues warning"
              title="検証の警告（到達できない・仮の部品のままなど）"
            >
              ⚠ {data.warnings}
            </span>
          )
        )}
      </div>
      <div className="flow-node-meta">
        <span className={`kind-badge kind-${data.kind}`}>
          {data.kind === "screen" ? "画面" : "ダイアログ"}
        </span>
        <code title={data.id}>{data.id}</code>
        {data.placeholders > 0 && <span className="placeholder-count">仮 {data.placeholders}</span>}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        title="相手へドラッグするか、押してから相手を押すと、遷移を作れる"
      />
    </div>
  );
}
