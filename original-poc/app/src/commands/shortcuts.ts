/**
 * エディタのどこでも効くキー操作（動かすのは App.tsx の useShortcuts）。
 * ボタンの説明・「探して開く」の行・ショートカットの一覧に、同じ書き方で出すために、キーの書き方をここに集める。
 */
export type ShortcutId = "palette" | "save" | "saveAs" | "undo" | "redo" | "shortcuts";

interface Keys {
  /** 画面に出す書き方。 */
  text: string;
  /** `aria-keyshortcuts` の値。 */
  aria: string;
}

const MAC: Record<ShortcutId, Keys> = {
  palette: { text: "⌘K", aria: "Meta+K" },
  save: { text: "⌘S", aria: "Meta+S" },
  saveAs: { text: "⇧⌘S", aria: "Meta+Shift+S" },
  undo: { text: "⌘Z", aria: "Meta+Z" },
  redo: { text: "⇧⌘Z", aria: "Meta+Shift+Z" },
  shortcuts: { text: "?", aria: "?" },
};
const OTHER: Record<ShortcutId, Keys> = {
  palette: { text: "Ctrl+K", aria: "Control+K" },
  save: { text: "Ctrl+S", aria: "Control+S" },
  saveAs: { text: "Ctrl+Shift+S", aria: "Control+Shift+S" },
  undo: { text: "Ctrl+Z", aria: "Control+Z" },
  redo: { text: "Ctrl+Y", aria: "Control+Y" },
  shortcuts: { text: "?", aria: "?" },
};

/** Mac（iPad・iPhone の外付けキーボードも）か。⌘ と Ctrl のどちらで書くかを決める。 */
export function isMac(): boolean {
  return /^(Mac|iP)/.test(navigator.platform);
}

const keys = (id: ShortcutId) => (isMac() ? MAC : OTHER)[id];

/** キーの書き方（「⌘K」「Ctrl+K」）。 */
export const shortcutText = (id: ShortcutId): string => keys(id).text;

/** ボタンに付ける、説明（キーは 2 行目）と `aria-keyshortcuts`。 */
export function withShortcut(id: ShortcutId, title: string) {
  const { text, aria } = keys(id);
  return { title: `${title}\n${text}`, "aria-keyshortcuts": aria };
}

/** 「探して開く」のキーか。Mac の Ctrl+K は、文字の欄の「行末まで消す」なので取らない。 */
export function isPaletteKey(
  e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">,
): boolean {
  if (e.key.toLowerCase() !== "k" || e.shiftKey || e.altKey) return false;
  return isMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}
