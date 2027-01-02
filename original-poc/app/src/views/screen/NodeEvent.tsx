import {
  eventLabel,
  updateNode,
  type Container,
  type IssuePath,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import { useContext, useMemo } from "react";
import { ActionListEditor } from "../../components/actions/ActionListEditor";
import { problemsUnder } from "../../components/actions/field-at";
import { ExprHelpContext } from "../../components/form/expr-help";
import { useEditor } from "../../state/store";
import type { CheckLine } from "./node-check";
import { eventHelp } from "./node-help";

/** 部品のイベント 1 つ（「押したとき」など）のアクション。欄の候補に、イベントが渡す値を足す。 */
export function NodeEvent({
  project,
  container,
  node,
  event,
  problems,
  goal,
}: {
  project: Project;
  container: Container;
  node: Node;
  event: string;
  /** このイベントの検証のエラー（部品から先の場所）。 */
  problems: readonly CheckLine[];
  /** 検証の行から来たときの行き先（このイベントの並びから先の場所）。 */
  goal: IssuePath | undefined;
}) {
  const edit = useEditor((s) => s.edit);
  const help = useContext(ExprHelpContext);
  const own = useMemo(
    () => eventHelp(project, container, node, event, help),
    [project, container, node, event, help],
  );
  return (
    <div className="node-event">
      <h6>
        {eventLabel(event)} <code>{event}</code>
      </h6>
      <ExprHelpContext.Provider value={own}>
        <ActionListEditor
          project={project}
          place={{ container: container.id, node: node.id, event }}
          actions={node.events?.[event] ?? []}
          label={`${eventLabel(event)}のアクション`}
          field={`events.${event}`}
          problems={problemsUnder(problems, ["events", event])}
          goal={goal}
          onChange={({ actions, label, also }) =>
            void edit(label, (d) => {
              also?.(d);
              updateNode(d, container.id, node.id, {
                events: { ...node.events, [event]: actions },
              });
            })
          }
        />
      </ExprHelpContext.Provider>
    </div>
  );
}
