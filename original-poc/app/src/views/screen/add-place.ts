import {
  BUILTIN_NODE_TYPES,
  findNode,
  parentOf,
  type BuiltinNodeType,
  type Node,
} from "@ui-editor/poc-model";
import { searchScore, searchTerms } from "../../commands/search";

/** 「＋ 部品を追加…」で足した部品が入る場所。 */
export interface AddPlace {
  /** どこに入るか（一覧の組の見出しと、ボタンの title に出す）。 */
  label: string;
  /** `addNode` に渡す親（省略すると、いちばん上）。 */
  parent?: string;
  /** `addNode` に渡す位置（省略すると、末尾）。 */
  index?: number;
}

/**
 * 今の選択で、足した部品が入る場所。ふつうは 1 つ。いちばん上でない Box を選んでいるときだけ 2 つ
 * （中の末尾と、その Box の後ろ）。
 */
export function addPlaces(root: Node | undefined, selected: string | undefined): AddPlace[] {
  // 中身が無い・いちばん上の部品が Box でないときは、addNode が Box を作って（包んで）から足す
  if (!root) return [{ label: "Box（page）を作って、その中に入れる" }];
  if (root.type !== "Box") return [{ label: `${root.id} を Box で包んで、その後ろに置く` }];
  const sel = selected === undefined ? undefined : findNode(root, selected);
  if (!sel) return [{ label: `いちばん上（${root.id}）の末尾に入れる` }];
  const inside = { label: `${sel.id} の中の末尾に入れる`, parent: sel.id };
  const parent = parentOf(root, sel.id);
  if (!parent) return [inside];
  const after = {
    label: `${sel.id} の後ろに置く`,
    parent: parent.id,
    index: parent.children!.indexOf(sel) + 1,
  };
  return sel.type === "Box" ? [inside, after] : [after];
}

/** 足せる部品の、呼び名・何に使うか（1 行）・ほかの呼び方（探すときに使う）。 */
const TYPES: Record<BuiltinNodeType, { name: string; about: string; also: readonly string[] }> = {
  Box: {
    name: "入れ物",
    about: "中の部品を、縦か横に並べる",
    also: ["レイアウト", "コンテナ", "グループ", "枠"],
  },
  Text: {
    name: "文字",
    about: "見出しや本文。値も出せる",
    also: ["ラベル", "テキスト", "文章"],
  },
  Button: { name: "ボタン", about: "押すと、移動や保存をする", also: ["リンク"] },
  TextInput: {
    name: "文字の入力",
    about: "文字を打つ欄",
    also: ["テキスト", "フォーム", "入力欄"],
  },
  NumberInput: {
    name: "数値の入力",
    about: "数値を打つ欄",
    also: ["数字", "フォーム", "入力欄"],
  },
  Checkbox: {
    name: "チェック",
    about: "はい・いいえを入れる欄",
    also: ["チェックボックス", "真偽", "オン", "オフ", "フォーム", "入力欄"],
  },
  Select: {
    name: "選択",
    about: "決まった中から選ぶ欄",
    also: ["ドロップダウン", "プルダウン", "リスト", "フォーム", "入力欄"],
  },
  Table: {
    name: "表",
    about: "レコードを、行に並べる",
    also: ["一覧", "テーブル", "グリッド", "リスト"],
  },
};

/** 一覧の 1 行: 部品の種類と、入る場所。 */
export interface AddItem {
  type: BuiltinNodeType;
  /** 型名に、何の部品かを添えた文（`Button（ボタン）`）。 */
  label: string;
  about: string;
  place: AddPlace;
}

/** 打った語に合う部品の種類（合い方の良い順。打っていなければ、決まった並びで全部）。 */
function matchTypes(query: string): BuiltinNodeType[] {
  const terms = searchTerms(query);
  const score = (type: BuiltinNodeType) => {
    const { name, about, also } = TYPES[type];
    return searchScore(terms, [
      { text: type, weight: 2 },
      { text: name, weight: 2 },
      ...[about, ...also].map((text) => ({ text, weight: 1 })),
    ]);
  };
  return BUILTIN_NODE_TYPES.map((type) => ({ type, score: score(type) ?? -1 }))
    .filter((found) => found.score >= 0)
    .sort((a, b) => b.score - a.score)
    .map((found) => found.type);
}

/** 一覧に出す組（場所ごとに、足せる部品を並べる）。合う部品が無ければ空。 */
export function addSections(
  places: readonly AddPlace[],
  query: string,
): { label: string; items: AddItem[] }[] {
  const types = matchTypes(query);
  if (types.length === 0) return [];
  return places.map((place) => ({
    label: place.label,
    items: types.map((type) => ({
      type,
      label: `${type}（${TYPES[type].name}）`,
      about: TYPES[type].about,
      place,
    })),
  }));
}
