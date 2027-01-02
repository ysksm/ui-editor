import type { IssuePath } from "@ui-editor/poc-model";
import { useEffect, useRef } from "react";
import { useEditor } from "../../state/store";

/**
 * 検証の行から開いたとき（ストアの `fieldGoal`）、その問題の欄へフォーカスを移す。
 * 行き先はパネルが決める（`find`。欄が無ければ undefined = 動かさない）。受け取ったら、ストアの行き先は消す。
 */
export function useFieldGoal(find: (goal: IssuePath) => HTMLElement | null | undefined): void {
  const goal = useEditor((s) => s.fieldGoal);
  const clear = useEditor((s) => s.setFieldGoal);
  const latest = useRef(find);
  useEffect(() => {
    latest.current = find;
  });
  useEffect(() => {
    if (!goal) return;
    clear(null);
    latest.current(goal)?.focus();
  }, [goal, clear]);
}

/** パネルの中の、行き先の印（`data-field`）がその名前の欄（無ければ undefined）。 */
export function fieldControl(
  panel: HTMLElement | null,
  field: string | undefined,
): HTMLElement | undefined {
  const all = panel?.querySelectorAll<HTMLElement>("[data-field]") ?? [];
  return [...all].find((e) => e.dataset.field === field);
}
