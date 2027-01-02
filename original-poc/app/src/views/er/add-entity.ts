import { addEntity } from "@ui-editor/poc-model";
import type { EditorStore } from "../../state/store";
import { nextEntityPosition } from "./graph";

/** エンティティを 1 つ足して、それを選ぶ（ER ビュー・「探して開く」で同じ操作）。 */
export function addEntityTo(store: EditorStore): void {
  const { project, edit, select } = store.getState();
  let id = "";
  const position = nextEntityPosition(project);
  if (edit("エンティティを追加", (d) => void (id = addEntity(d, { position }))))
    select({ kind: "entity", id });
}
