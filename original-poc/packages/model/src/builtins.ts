import type { ActionType, BuiltinNodeType } from "./schema.js";

/** 組み込みのノードが発火するイベント。 */
export const NODE_EVENTS: Record<BuiltinNodeType, readonly string[]> = {
  Box: ["click"],
  Text: ["click"],
  Button: ["click"],
  TextInput: ["change"],
  NumberInput: ["change"],
  Checkbox: ["change"],
  Select: ["change"],
  Table: ["rowClick", "rowSelect"],
};

/** イベントの呼び名（画面を開いたとき = `mount` も）。部品のパネル・木・検証の場所・使われている所で、同じ言い方をする。 */
const EVENT_LABELS: Readonly<Record<string, string>> = {
  click: "押したとき",
  change: "値を変えたとき",
  rowClick: "行を押したとき",
  rowSelect: "行を選んだとき",
  mount: "画面を開いたとき",
};

/** イベントの呼び名。知らないイベント（手書きのファイル）は、名前のまま。 */
export function eventLabel(event: string): string {
  return Object.hasOwn(EVENT_LABELS, event) ? EVENT_LABELS[event]! : event;
}

/** アクションの種類の呼び名（アクションのフォームと、使われている所の説明で同じ言い方をする）。 */
export const ACTION_LABELS: Readonly<Record<ActionType, string>> = {
  navigate: "画面遷移",
  openDialog: "ダイアログを開く",
  closeDialog: "ダイアログを閉じる",
  back: "戻る",
  setState: "state を変える",
  select: "レコードを選ぶ",
  createRecord: "レコードを作る",
  updateRecord: "レコードを更新する",
  deleteRecord: "レコードを削除する",
  setDraft: "下書きを変える",
  saveDraft: "下書きを保存する",
};

/** `Button.requires` の `selection.<Entity>` 形式。 */
export const SELECTION_PATH = /^selection\.([A-Z][A-Za-z0-9]*)$/;

/** `state` の予約語（ランタイムが管理する）。 */
export const RESERVED_STATE_KEYS = ["selection"] as const;

/** 画面の path の中のパラメータ（`/devices/:deviceId` の `:deviceId`。名前は 1 番目のグループ）。 */
export const PATH_PARAM = /:([A-Za-z_][A-Za-z0-9_]*)/g;
