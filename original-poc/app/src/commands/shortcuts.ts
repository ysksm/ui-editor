/**
 * キー操作。ボタンの説明・メニュー・「探して開く」の行・ショートカットの一覧に、同じ書き方で出すために、
 * キーの書き方をここに集める。
 *
 * エディタのどこでも効くもの（動かすのは App.tsx の useShortcuts）と、画面ビューの木の行の上で効くもの
 * （NodeShortcut。動かすのは OutlinePane.tsx）がある。
 */
export type ShortcutId =
  "palette" | "save" | "saveAs" | "undo" | "redo" | "shortcuts" | NodeShortcut;

/** 木の行の上で効くキー操作（部品の並べ替え・移動・複製・削除・メニュー）。 */
export type NodeShortcut =
  | "nodeUp"
  | "nodeDown"
  | "nodeOut"
  | "nodeInto"
  | "nodeWrap"
  | "nodeDuplicate"
  | "nodeRemove"
  | "nodeMenu";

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
  nodeUp: { text: "⌥↑", aria: "Alt+ArrowUp" },
  nodeDown: { text: "⌥↓", aria: "Alt+ArrowDown" },
  nodeOut: { text: "⌥←", aria: "Alt+ArrowLeft" },
  nodeInto: { text: "⌥→", aria: "Alt+ArrowRight" },
  nodeWrap: { text: "⌥⌘G", aria: "Meta+Alt+G" },
  nodeDuplicate: { text: "⌘D", aria: "Meta+D" },
  nodeRemove: { text: "⌫", aria: "Backspace" },
  nodeMenu: { text: "⇧F10", aria: "Shift+F10" },
};
const OTHER: Record<ShortcutId, Keys> = {
  palette: { text: "Ctrl+K", aria: "Control+K" },
  save: { text: "Ctrl+S", aria: "Control+S" },
  saveAs: { text: "Ctrl+Shift+S", aria: "Control+Shift+S" },
  undo: { text: "Ctrl+Z", aria: "Control+Z" },
  redo: { text: "Ctrl+Y", aria: "Control+Y" },
  shortcuts: { text: "?", aria: "?" },
  nodeUp: { text: "Alt+↑", aria: "Alt+ArrowUp" },
  nodeDown: { text: "Alt+↓", aria: "Alt+ArrowDown" },
  nodeOut: { text: "Alt+←", aria: "Alt+ArrowLeft" },
  nodeInto: { text: "Alt+→", aria: "Alt+ArrowRight" },
  nodeWrap: { text: "Ctrl+Alt+G", aria: "Control+Alt+G" },
  nodeDuplicate: { text: "Ctrl+D", aria: "Control+D" },
  nodeRemove: { text: "Delete", aria: "Delete" },
  nodeMenu: { text: "Shift+F10", aria: "Shift+F10" },
};

/** Mac（iPad・iPhone の外付けキーボードも）か。⌘ と Ctrl のどちらで書くかを決める。 */
export function isMac(): boolean {
  return /^(Mac|iP)/.test(navigator.platform);
}

const keys = (id: ShortcutId) => (isMac() ? MAC : OTHER)[id];

/** キーの書き方（「⌘K」「Ctrl+K」）。 */
export const shortcutText = (id: ShortcutId): string => keys(id).text;

/** `aria-keyshortcuts` の値。 */
export const shortcutAria = (id: ShortcutId): string => keys(id).aria;

/** ボタンに付ける、説明（キーは 2 行目）と `aria-keyshortcuts`。 */
export function withShortcut(id: ShortcutId, title: string) {
  const { text, aria } = keys(id);
  return { title: `${title}\n${text}`, "aria-keyshortcuts": aria };
}

/** 「探して開く」のキーか。Mac の Ctrl+K は、文字の欄の「行末まで消す」なので取らない。 */
export function isPaletteKey(e: Omit<Pressed, "code">): boolean {
  return e.key.toLowerCase() === "k" && !e.shiftKey && !e.altKey && withCommand(e);
}

type Pressed = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

/** ⌘（Mac 以外は Ctrl）を押しているか。もう片方も押していたら、別の操作なので数えない。 */
const withCommand = (e: Pick<Pressed, "metaKey" | "ctrlKey">) =>
  isMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;

const MOVE_KEYS: Readonly<Record<string, NodeShortcut>> = {
  ArrowUp: "nodeUp",
  ArrowDown: "nodeDown",
  ArrowLeft: "nodeOut",
  ArrowRight: "nodeInto",
};

/** 木の行の上で押したキーが、部品のどの操作か（修飾キーが違えば undefined）。 */
export function nodeShortcut(e: Pressed): NodeShortcut | undefined {
  if (withCommand(e) && !e.shiftKey) {
    // Mac の ⌥G は別の文字になるので、キーの場所で見る
    if (e.altKey) return e.code === "KeyG" ? "nodeWrap" : undefined;
    return e.key.toLowerCase() === "d" ? "nodeDuplicate" : undefined;
  }
  if (e.metaKey || e.ctrlKey) return undefined;
  if (e.altKey) return e.shiftKey ? undefined : MOVE_KEYS[e.key];
  if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) return "nodeMenu";
  return e.key === "Delete" || e.key === "Backspace" ? "nodeRemove" : undefined;
}
