import {
  BUILTIN_NODE_TYPES,
  findNode,
  parentOf,
  type BuiltinNodeType,
  type Node,
} from "@ui-editor/poc-model";

/** 「部品を追加」で足した部品が入る場所（select の中の 1 組）。 */
export interface AddPlace {
  /** どこに入るか（組の見出しと、select の title に出す）。 */
  label: string;
  /**
   * option の value の頭。1 組目は ""（value は型名のまま）。2 組目だけ "after:"。
   * 同じ value の option を 2 つ置かないため（どちらの組を選んだかが、value で決まるように）。
   */
  prefix: "" | "after:";
  /** `addNode` に渡す親（省略すると、いちばん上）。 */
  parent: string | undefined;
  /** `addNode` に渡す位置（省略すると、末尾）。 */
  index: number | undefined;
}

/** 選択肢の文（型名に、何の部品かを添える）。 */
export const NODE_TYPE_LABELS: Record<BuiltinNodeType, string> = {
  Box: "Box（入れ物）",
  Text: "Text（文字）",
  Button: "Button（ボタン）",
  TextInput: "TextInput（文字の入力）",
  NumberInput: "NumberInput（数値の入力）",
  Checkbox: "Checkbox（チェック）",
  Select: "Select（選択）",
  Table: "Table（表）",
};

/**
 * 今の選択で、足した部品が入る場所。ふつうは 1 つ。いちばん上でない Box を選んでいるときだけ 2 つ
 * （中の末尾と、その Box の後ろ）。1 つ目は、場所を出す前からの動きと同じ。
 */
export function addPlaces(root: Node | undefined, selected: string | undefined): AddPlace[] {
  const first = (label: string, parent?: string, index?: number): AddPlace => ({
    label,
    prefix: "",
    parent,
    index,
  });
  // 中身が無い・いちばん上の部品が Box でないときは、addNode が Box を作って（包んで）から足す
  if (!root) return [first("Box（page）を作って、その中に入れる")];
  if (root.type !== "Box") return [first(`${root.id} を Box で包んで、その後ろに置く`)];
  const sel = selected === undefined ? undefined : findNode(root, selected);
  if (!sel) return [first(`いちばん上（${root.id}）の末尾に入れる`)];
  const parent = parentOf(root, sel.id);
  const after = parent && parent.children!.findIndex((n) => n.id === sel.id) + 1;
  if (sel.type !== "Box") return [first(`${sel.id} の後ろに置く`, parent?.id, after)];
  const inside = first(`${sel.id} の中の末尾に入れる`, sel.id);
  if (!parent) return [inside];
  return [
    inside,
    { label: `${sel.id} の後ろに置く`, prefix: "after:", parent: parent.id, index: after },
  ];
}

/** select で選ばれた value から、足す部品の型と入る場所を決める（読めない value は undefined）。 */
export function chosenAdd(
  value: string,
  places: readonly AddPlace[],
): { type: BuiltinNodeType; place: AddPlace } | undefined {
  // 頭の長い組から当てる（"" はどの value にも当たるので最後）
  const place = [...places]
    .sort((a, b) => b.prefix.length - a.prefix.length)
    .find((p) => value.startsWith(p.prefix));
  const type = place && (value.slice(place.prefix.length) as BuiltinNodeType);
  return place && type && BUILTIN_NODE_TYPES.includes(type) ? { type, place } : undefined;
}
