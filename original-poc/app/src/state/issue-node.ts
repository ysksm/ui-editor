import {
  eventLabel,
  formatPath,
  NODE_EVENTS,
  type BuiltinNodeType,
  type Container,
  type IssuePath,
  type Node,
  type Project,
} from "@ui-editor/poc-model";

/**
 * 検証の問題の場所（path）を、「どの画面・ダイアログの、どの部品の、どの項目か」として読む（純関数）。
 * 検証の結果の行からの移動（issue-target.ts）・場所の名前（IssuesPanel）・部品のパネルの欄の下に出すエラー
 * （views/screen/node-check.ts）の 3 つが、同じ読み方をする。
 */

type Containers = Pick<Project, "screens" | "dialogs">;

export interface IssueNode {
  container: Container;
  node: Node;
  /**
   * 項目（部品のパネルの欄と対応が付く形に丸めたもの）:
   * `id`・`type`・`visible`・`style`・`repeat`・`events.<名前>`・`props.<名前>`・
   * `props.columns[n].header`・`props.columns[n].value`・`props.options[n].value`・`props.options[n].label`。
   * 部品そのものを指す path なら ""。
   */
  field: string;
  /** 部品から先の path（丸める前。`formatPath` で項目名になる）。 */
  rest: IssuePath;
}

/** 行（表の列・選択肢）のうち、パネルの行の欄に当てるキー。行のほかのキーは、配列そのもの（`props.columns`）に丸める。 */
const ROW_KEYS: Readonly<Record<string, readonly string[]>> = {
  columns: ["header", "value"],
  options: ["value", "label"],
};

/**
 * 部品から先の path を、項目に丸める。
 * 検証は `props`・`style`・`repeat`・`visible` の中の文字列を 1 つずつたどるので、path は項目より深くなる
 * （選択肢の行の中の誤りは `props.options[0].label`、入れ子の値の中は `props.<名前>.a[1]` など）。
 */
export function fieldOf(rest: IssuePath): string {
  const [head, name, index, key] = rest;
  if (head === undefined) return "";
  if (head !== "props" && head !== "events") return String(head);
  if (name === undefined) return head;
  if (head === "events") return `events.${name}`;
  const row = ROW_KEYS[String(name)];
  if (row && typeof index === "number" && typeof key === "string" && row.includes(key))
    return `props.${name}[${index}].${key}`;
  return `props.${name}`;
}

/**
 * path が部品（`root`・`children[n]`…）をたどるなら、その画面・ダイアログと部品と項目。
 * 画面・ダイアログそのもの（id・名前・path・役割・パラメータ・開いたときのアクション）や、無い場所なら undefined。
 */
export function issueNode(project: Containers, path: IssuePath): IssueNode | undefined {
  const [head, at, root] = path;
  if ((head !== "screens" && head !== "dialogs") || typeof at !== "number" || root !== "root")
    return undefined;
  const container: Container | undefined = project[head][at];
  if (!container?.root) return undefined;
  let node: Node = container.root;
  let i = 3;
  for (;;) {
    const index = path[i + 1];
    if (path[i] !== "children" || typeof index !== "number") break;
    const child: Node | undefined = node.children?.[index];
    if (!child) return undefined;
    node = child;
    i += 2;
  }
  const rest = path.slice(i);
  return { container, node, field: fieldOf(rest), rest };
}

/** 部品のパネルの欄の見出し（種類ごとの props）。その種類のパネルに欄がある項目だけを載せる。 */
const INPUT_LABELS = { label: "ラベル", value: "値", error: "エラー" };
const PROP_LABELS: Readonly<Record<BuiltinNodeType, Readonly<Record<string, string>>>> = {
  Box: { direction: "並び", gap: "間隔" },
  Text: { text: "文言", variant: "見た目の種類" },
  Button: { label: "文言", requires: "要る選択", disabled: "無効", variant: "見た目の種類" },
  TextInput: INPUT_LABELS,
  NumberInput: INPUT_LABELS,
  Select: { ...INPUT_LABELS, options: "選択肢" },
  Checkbox: { label: "ラベル", checked: "チェック" },
  Table: { rows: "行", entity: "行の種類", selectable: "選択" },
};
/** 行の欄の見出し（「列 1 の見出し」「選択肢 1 の表示名」）。行を持つ種類だけ。 */
const ROW_LABELS: Readonly<
  Record<string, { type: BuiltinNodeType; row: string; keys: Record<string, string> }>
> = {
  columns: { type: "Table", row: "列", keys: { header: "見出し", value: "値" } },
  options: { type: "Select", row: "選択肢", keys: { value: "値", label: "表示名" } },
};

const ROW_FIELD = /^props\.(columns|options)\[(\d+)\]\.(\w+)$/;

/**
 * 項目に当たる、部品のパネルの欄の見出し（「文言」「列 1 の値」「押したときのアクション」など）。
 * その種類の部品のパネルに欄が無い項目（`type`・`style`・`repeat`、Text に紛れた `props.value` など）は undefined
 * （場所の名前には、`formatPath` の末尾をそのまま使う。パネルでは見出しのすぐ下に、その項目名で出る）。
 */
export function fieldLabel(node: Pick<Node, "type">, field: string): string | undefined {
  if (field === "id") return "部品の id";
  if (field === "visible") return "表示条件";
  const type = node.type as BuiltinNodeType;
  if (field.startsWith("events.")) {
    const event = field.slice("events.".length);
    return NODE_EVENTS[type]?.includes(event) ? `${eventLabel(event)}のアクション` : undefined;
  }
  const row = ROW_FIELD.exec(field);
  if (row) {
    const labels = ROW_LABELS[row[1]!];
    const key = labels?.keys[row[3]!];
    return labels?.type === type && key
      ? `${labels.row} ${Number(row[2]) + 1} の${key}`
      : undefined;
  }
  if (!field.startsWith("props.")) return undefined;
  const labels = PROP_LABELS[type];
  const name = field.slice("props.".length);
  return labels && Object.hasOwn(labels, name) ? labels[name] : undefined;
}

/** アクションの項目の、フォームの欄の呼び名。 */
const ACTION_FIELDS: Readonly<Record<string, string>> = {
  to: "遷移先",
  dialog: "開くダイアログ",
  params: "渡す値",
  result: "結果",
  path: "state",
  value: "値",
  entity: "エンティティ",
  id: "選ぶレコード",
  values: "入れる値",
  parent: "親",
  match: "対象",
  set: "変える項目",
  field: "項目",
  when: "条件",
};
/** 名前ごとに値を持つ項目。 */
const ACTION_MAPS: readonly unknown[] = ["params", "values", "match", "set"];

/** アクションから先の path を、フォームの欄の鍵に丸める（`to`・`params.<名前>`。アクションそのものなら ""）。 */
export function actionFieldOf(rest: IssuePath): string {
  const [head, name] = rest;
  if (head === undefined) return "";
  return ACTION_MAPS.includes(head) && name !== undefined ? `${head}.${name}` : String(head);
}

/**
 * アクションから先の path の、フォームの欄の呼び名（「遷移先」「渡す値 deviceId」
 * 「「ok」で閉じたとき 2 番目（遷移先）」）。アクションそのものなら ""。
 */
export function actionFieldName(rest: IssuePath): string {
  const [head, name] = rest;
  if (head === undefined) return "";
  if (head === "onClose" && name !== undefined)
    return `「${name}」で閉じたとき${rest.length > 2 ? ` ${actionPlace(rest.slice(2))}` : ""}`;
  const label = ACTION_FIELDS[String(head)] ?? String(head);
  return ACTION_MAPS.includes(head) && name !== undefined ? `${label} ${name}` : label;
}

/** アクションの並びから先の path の、人に見せる場所（「2 番目（渡す値 deviceId）」）。並びそのものなら ""。 */
export function actionPlace(rest: IssuePath): string {
  const [index, ...inner] = rest;
  if (typeof index !== "number") return "";
  const name = actionFieldName(inner);
  return `${index + 1} 番目${name && `（${name}）`}`;
}

/**
 * 検証の結果の行に出す場所。部品をたどる問題と、画面を開いたときのアクションの問題は名前（title に添字のパス）、
 * ほかは添字のパスのまま。アクションの問題は「押したときのアクション 2 番目（渡す値 deviceId）」まで言う。
 */
export function issuePlace(project: Containers, path: IssuePath): { text: string; title?: string } {
  const full = formatPath(path) || "(root)";
  const named = (...names: string[]) => ({ text: names.join(" › "), title: full });
  const actions = (label: string, rest: IssuePath) => `${label} ${actionPlace(rest)}`.trim();
  const at = issueNode(project, path);
  if (at) {
    const label = fieldLabel(at.node, at.field);
    const item =
      label === undefined
        ? formatPath(at.rest)
        : at.rest[0] === "events"
          ? actions(label, at.rest.slice(2))
          : label;
    return named(at.container.name, at.node.id, ...(item ? [item] : []));
  }
  const [head, index, kind, event, ...rest] = path;
  const screen =
    head === "screens" && typeof index === "number" && kind === "events" && event !== undefined
      ? project.screens[index]
      : undefined;
  if (screen) return named(screen.name, actions(`${eventLabel(String(event))}のアクション`, rest));
  return { text: full };
}
