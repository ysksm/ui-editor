import {
  BaseEdge,
  EdgeLabelRenderer,
  useInternalNode,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";
import { useEditor } from "../../state/store";
import { CONTAINER_HEIGHT, CONTAINER_WIDTH, type FlowEdgeData } from "./graph";
import { edgePath, type Box } from "./route";

export type TransitionFlowEdge = Edge<FlowEdgeData, "transition">;

/** 遷移の線。ダイアログの呼び出し（openDialog）は破線、ダイアログを閉じた後の遷移は点線。 */
export function TransitionEdge(props: EdgeProps<TransitionFlowEdge>) {
  const { id, data, selected } = props;
  const select = useEditor((s) => s.select);
  const from = useNodeBox(props.source);
  const to = useNodeBox(props.target);
  if (!data || !from || !to) return null;
  const { path, label, arrow } = edgePath(from, to, data.label, data.shift);
  const t = data.transition;
  const names = (...list: (string | false | undefined)[]) => list.filter(Boolean).join(" ");
  const state = names(
    data.visited && "visited",
    data.last && "last",
    data.next && "next",
    selected && "selected",
  );
  const dialog = t.kind === "openDialog";
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className={names(
          "flow-edge",
          dialog ? "flow-edge-dialog" : "flow-edge-navigate",
          t.onClose && "flow-edge-onclose",
          state,
        )}
        interactionWidth={18}
      />
      <g transform={`translate(${arrow.x},${arrow.y}) scale(${arrow.into},1)`}>
        <path className={names("flow-arrow", dialog && "dialog", state)} d="M0,0 L-9,-5 L-9,5 Z" />
      </g>
      <EdgeLabelRenderer>
        <div
          className={names("flow-edge-label", t.placeholder && "placeholder", state)}
          style={{ transform: `translate(-50%, -50%) translate(${label.x}px, ${label.y}px)` }}
          title={
            [
              t.placeholder && "仮の部品のトリガー",
              data.next && "プレビューで今いる所から出ている遷移",
            ]
              .filter(Boolean)
              .join("・") || undefined
          }
          onClick={() => select({ kind: "transition", key: id })}
        >
          {data.label}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

/** ノードの今の枠（動かしている間も付いていく）。 */
function useNodeBox(id: string): Box | undefined {
  const node = useInternalNode(id);
  return (
    node && {
      ...node.internals.positionAbsolute,
      width: node.measured.width ?? CONTAINER_WIDTH,
      height: node.measured.height ?? CONTAINER_HEIGHT,
    }
  );
}
