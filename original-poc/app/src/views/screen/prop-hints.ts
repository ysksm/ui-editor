import type { BuiltinNodeType } from "@ui-editor/poc-model";

/** 部品のパネルの見出しに向けると出る、短い説明（項目 = props の名前か "visible"）。 */
const INPUT = {
  label: "欄の見出し。{{ }} で式も書けます",
  value: "欄に出す値。フォームでは {{ draft.項目 }} で、編集中の値とつなぎます",
  error: "欄の下に出すエラーの文。空の間は出ません。フォームでは {{ errors.項目 }}",
};

const HINTS: Readonly<Record<BuiltinNodeType, Readonly<Record<string, string>>>> = {
  Box: { direction: "中の部品を並べる向き", gap: "中の部品どうしの間隔（px）" },
  Text: {
    text: "出す文字。{{ }} で式も書けます",
    variant: "文字の大きさと濃さ",
  },
  Button: {
    label: "ボタンに出す文字。{{ }} で式も書けます",
    variant: "ボタンの目立たせ方",
    requires: "この選択か state に値が入るまで、ボタンを押せなくします",
    disabled: "「はい」か、式が真の間は、ボタンを押せません",
  },
  TextInput: INPUT,
  NumberInput: INPUT,
  Select: { ...INPUT, options: "選べるもの（保存する値と、画面に出す表示名）" },
  Checkbox: {
    label: "チェックの隣に出す文字。{{ }} で式も書けます",
    checked: "チェックが入っているか。フォームでは {{ draft.項目 }}",
  },
  Table: {
    rows: "表に出すレコードの一覧（式）",
    entity: "行が、どのエンティティのレコードか",
    selectable: "行の頭に、1 件を選ぶ印を出します",
  },
};

export function propHint(type: string, key: string): string | undefined {
  if (key === "visible") return "式が真のときだけ出します。空なら、いつも出します";
  const hints = HINTS[type as BuiltinNodeType];
  return hints && Object.hasOwn(hints, key) ? hints[key] : undefined;
}
