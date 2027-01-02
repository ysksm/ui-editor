import type { BuiltinNodeType, JsonValue, Node } from "@ui-editor/poc-model";

/**
 * 項目の既定（純関数）: 保存されていない（消した）ときに、プレビューと書き出したコードが使う値と、その呼び名。
 * 部品のパネルは、既定と違う項目の見出しに印を付けて、「既定に戻す」を出す。
 *
 * 載せるのは、見た目と動作の項目だけ。文言・値・行・列などの中身には、戻す先の「既定」が無い。
 */
export interface PropDefault {
  value: JsonValue;
  /** 「既定（縦）に戻す」のように、利用者に見せる呼び名。 */
  text: string;
}

const VISIBLE: PropDefault = { value: true, text: "常に表示" };

const DEFAULTS: Partial<Record<BuiltinNodeType, Readonly<Record<string, PropDefault>>>> = {
  Box: { direction: { value: "column", text: "縦" }, gap: { value: 8, text: "8" } },
  Text: { variant: { value: "body", text: "本文" } },
  Button: {
    variant: { value: "secondary", text: "控えめ" },
    requires: { value: "", text: "なし" },
    disabled: { value: false, text: "いいえ" },
  },
  Table: { selectable: { value: false, text: "選べない" } },
};

/** その項目（props の名前か "visible"）の既定。既定の無い項目は undefined。 */
export function defaultOf(node: Pick<Node, "type">, key: string): PropDefault | undefined {
  if (key === "visible") return VISIBLE;
  const props = DEFAULTS[node.type as BuiltinNodeType];
  return props && Object.hasOwn(props, key) ? props[key] : undefined;
}

/** 既定と違う値が保存されている項目なら、その既定（戻す先）。既定と同じ・保存されていない・既定の無い項目は undefined。 */
export function changedFrom(node: Node, key: string): PropDefault | undefined {
  const now = key === "visible" ? node.visible : node.props?.[key];
  const initial = defaultOf(node, key);
  return initial && now !== undefined && now !== initial.value ? initial : undefined;
}
