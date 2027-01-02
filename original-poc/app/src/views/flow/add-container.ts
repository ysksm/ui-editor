import { addContainer } from "@ui-editor/poc-model";
import { useEditorStore } from "../../state/store";
import { nextContainerPosition } from "./graph";

/** 画面・ダイアログを 1 つ足して、それを選ぶ（フロービューと画面ビューで同じ操作）。 */
export function useAddContainer(): (kind: "screen" | "dialog") => void {
  const store = useEditorStore();
  return (kind) => {
    const { project, edit, select } = store.getState();
    let id = "";
    const position = nextContainerPosition(project);
    if (
      edit(
        kind === "screen" ? "画面を追加" : "ダイアログを追加",
        (d) => void (id = addContainer(d, kind, { position })),
      )
    )
      select({ kind: "container", id });
  };
}
