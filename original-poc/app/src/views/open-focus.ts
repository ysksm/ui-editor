import type { ViewId } from "../state/store";
import { focusOutline } from "./screen/outline-focus";

/**
 * 開いた場所へフォーカスを移す（画面ビューは木、ほかはパネルの見出し。属性ならその行の最初の欄）。
 * 「探して開く」で開いた後と、図のノード・線を Enter で選んだ後に使う。
 */
export function focusOpened(view: ViewId): void {
  if (view === "screen") {
    focusOutline();
    return;
  }
  const at =
    document.querySelector<HTMLElement>(".field-row.selected input") ??
    document.querySelector<HTMLElement>(".main [data-place]");
  at?.focus();
}
