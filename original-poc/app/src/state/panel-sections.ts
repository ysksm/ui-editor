/**
 * 部品のパネルと、画面の設定のパネルの区分（見出しを押すと畳める）。純関数。
 *
 * 開閉は区分ごとに 1 つで、部品・画面をまたいで同じ（部品を選び直しても変わらない）。表示の好みなので、
 * プロジェクトのファイルには書かず、ブラウザに覚える（ui-prefs.ts）。覚えるのは、畳んでいる区分だけ。
 */
export const PANEL_SECTIONS = {
  // 部品のパネル
  content: "内容",
  style: "見た目",
  behavior: "動作",
  // 画面・ダイアログの設定
  template: "テンプレート",
  params: "受け取るパラメータ",
  mount: "画面を開いたとき",
  state: "アプリの state",
} as const;

export type PanelSection = keyof typeof PANEL_SECTIONS;
export type NodeSection = Extract<PanelSection, "content" | "style" | "behavior">;

const isSection = (v: unknown): v is PanelSection =>
  typeof v === "string" && Object.hasOwn(PANEL_SECTIONS, v);

/** 覚えていた値から、知っている区分だけを取り出す（配列でなければ undefined）。 */
export function readSections(v: unknown): PanelSection[] | undefined {
  return Array.isArray(v) ? [...new Set(v.filter(isSection))] : undefined;
}

const STYLE = new Set(["direction", "gap", "variant"]);
const BEHAVIOR = new Set(["disabled", "requires", "selectable"]);

/**
 * 部品の項目（issue-node.ts の `fieldOf` の形）を出す区分。表示条件とイベントは「動作」。
 * 区分に入らない項目（見出しにある id と、パネルに欄の無い type・style・repeat）は undefined。
 */
export function sectionOf(field: string): NodeSection | undefined {
  if (field === "visible" || field.startsWith("events")) return "behavior";
  const prop = /^props\.(\w+)/.exec(field)?.[1];
  if (prop === undefined) return undefined;
  return STYLE.has(prop) ? "style" : BEHAVIOR.has(prop) ? "behavior" : "content";
}
