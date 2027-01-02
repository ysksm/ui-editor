import { nestParents } from "../er.js";
import {
  ID_PATTERN,
  type BuiltinNodeType,
  type Container,
  type Field,
  type JsonValue,
  type Node,
  type Project,
} from "../schema.js";
import { containers, findNode, walkNodes } from "../walk.js";
import { lowerFirst, numberedId } from "./ids.js";

/**
 * ノード（画面の中身の部品）の編集操作（ステップ 6・FR-UI-01）。
 * 子を持てるのは Box だけ。ノード id は画面・ダイアログの中で一意。
 */

function containerOf(draft: Project, id: string): Container {
  const c = containers(draft).find((r) => r.container.id === id)?.container;
  if (!c) throw new Error(`画面・ダイアログ "${id}" がありません`);
  return c;
}

function nodeOf(c: Container, id: string): Node {
  const n = findNode(c.root, id);
  if (!n) throw new Error(`部品 "${id}" がありません`);
  return n;
}

/** 親のノード（root なら undefined）。 */
export function parentOf(root: Node | undefined, id: string): Node | undefined {
  let found: Node | undefined;
  if (root)
    walkNodes(root, [], (n) => (found ??= n.children?.some((c) => c.id === id) ? n : undefined));
  return found;
}

function ids(c: Container): string[] {
  const out: string[] = [];
  if (c.root) walkNodes(c.root, [], (n) => out.push(n.id));
  return out;
}

/** 部品のパレットの初期値（文言は日本語、式は空の配列など）。 */
export const NODE_DEFAULTS: Record<BuiltinNodeType, Omit<Node, "id" | "type">> = {
  Box: { props: { direction: "column", gap: 8 }, children: [] },
  Text: { props: { text: "テキスト" } },
  Button: { props: { label: "ボタン" } },
  TextInput: { props: { label: "入力", value: "" } },
  NumberInput: { props: { label: "数値", value: 0 } },
  Checkbox: { props: { label: "チェック", checked: false } },
  Select: { props: { label: "選択", value: "", options: [] } },
  Table: { props: { rows: "{{ [] }}", columns: [] } },
};

/** ノード id として使えない理由（使えるなら undefined）。 */
export function nodeIdProblem(c: Container, id: string, self?: string): string | undefined {
  if (!ID_PATTERN.test(id)) return "英字で始まる英数字（_ と - も可）にしてください";
  if (id !== self && ids(c).includes(id)) return `"${id}" は既にあります`;
  return undefined;
}

/**
 * 部品を足し、id を返す。`parent` は Box の id（省略すると root。root が無ければ縦並びの Box を作る）。
 * root が Box でなければ Box で包んでから足す。
 */
export function addNode(
  draft: Project,
  containerId: string,
  type: BuiltinNodeType,
  options: { parent?: string | undefined; index?: number | undefined; id?: string } = {},
): string {
  const c = containerOf(draft, containerId);
  if (!c.root)
    c.root = { id: "page", type: "Box", props: { direction: "column", gap: 12 }, children: [] };
  if (!options.parent && c.root.type !== "Box") {
    const taken = ids(c);
    c.root = {
      id: numberedId("box", taken),
      type: "Box",
      props: { direction: "column", gap: 12 },
      children: [c.root],
    };
  }
  const parent = options.parent ? nodeOf(c, options.parent) : c.root;
  if (parent.type !== "Box") throw new Error("子を持てるのは Box だけです");
  const id = options.id ?? numberedId(lowerFirst(type), ids(c));
  const problem = nodeIdProblem(c, id);
  if (problem) throw new Error(problem);
  parent.children ??= [];
  const node: Node = { id, type, ...structuredClone(NODE_DEFAULTS[type]) };
  const at = options.index ?? parent.children.length;
  parent.children.splice(Math.max(0, Math.min(at, parent.children.length)), 0, node);
  return id;
}

/** 部品を消す（子ごと）。root を消すと中身が無くなる。 */
export function removeNode(draft: Project, containerId: string, nodeId: string): void {
  const c = containerOf(draft, containerId);
  if (c.root?.id === nodeId) {
    delete c.root;
    return;
  }
  const parent = parentOf(c.root, nodeId);
  if (!parent) throw new Error(`部品 "${nodeId}" がありません`);
  parent.children = parent.children!.filter((n) => n.id !== nodeId);
}

/** 兄弟の中で前（-1）・後ろ（+1）へ動かす。 */
export function moveNode(draft: Project, containerId: string, nodeId: string, step: -1 | 1): void {
  const c = containerOf(draft, containerId);
  const parent = parentOf(c.root, nodeId);
  if (!parent?.children) return;
  const i = parent.children.findIndex((n) => n.id === nodeId);
  const j = i + step;
  if (j < 0 || j >= parent.children.length) return;
  const [n] = parent.children.splice(i, 1);
  parent.children.splice(j, 0, n!);
}

/** 別の Box の中（末尾、または index の位置）へ移す。自分の子孫には移せない。 */
export function moveNodeInto(
  draft: Project,
  containerId: string,
  nodeId: string,
  parentId: string,
  index?: number,
): void {
  const c = containerOf(draft, containerId);
  nodeOf(c, nodeId);
  const target = nodeOf(c, parentId);
  if (target.type !== "Box") throw new Error("子を持てるのは Box だけです");
  const siblings = parentOf(c.root, nodeId)?.children;
  if (!siblings) throw new Error("root は移せません");
  // 抜くのは 1 つだけ（id が重複した、直す前の木でも、ほかの部品を消さない）
  const at = siblings.findIndex((n) => n.id === nodeId);
  const node = siblings[at]!;
  if (findNode(node, parentId)) throw new Error("自分の中には移せません");
  siblings.splice(at, 1);
  target.children ??= [];
  target.children.splice(index ?? target.children.length, 0, node);
}

/** 写しに付ける id: 元の id の番号を、空いているものに替える（`button1` → `button2`、`title` → `title2`）。 */
function copyId(id: string, taken: ReadonlySet<string>): string {
  const base = id.replace(/\d+$/, "");
  for (let n = 2; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`;
}

/**
 * 部品を複製し、写しの id を返す。中の部品とイベントのアクションごと写して、すぐ後ろに置く
 * （仮の部品の写しは、仮の部品のまま）。いちばん上の部品は、並べる所が無いので複製できない。
 */
export function duplicateNode(draft: Project, containerId: string, nodeId: string): string {
  const c = containerOf(draft, containerId);
  const siblings = parentOf(c.root, nodeId)?.children;
  if (!siblings) throw new Error("いちばん上の部品は複製できません");
  const at = siblings.findIndex((n) => n.id === nodeId);
  // immer の draft は structuredClone できないので、JSON で写す
  const copy = JSON.parse(JSON.stringify(siblings[at])) as Node;
  const taken = new Set(ids(c));
  walkNodes(copy, [], (n) => {
    n.id = copyId(n.id, taken);
    taken.add(n.id);
  });
  siblings.splice(at + 1, 0, copy);
  return copy.id;
}

/** 部品の id を変える（遷移の key は id から導くので、ほかに書き換えるところは無い）。 */
export function renameNodeId(
  draft: Project,
  containerId: string,
  oldId: string,
  newId: string,
): void {
  if (oldId === newId) return;
  const c = containerOf(draft, containerId);
  const problem = nodeIdProblem(c, newId, oldId);
  if (problem) throw new Error(problem);
  nodeOf(c, oldId).id = newId;
}

/**
 * 部品を変える。props は一部だけ書き換える（undefined のキーは消す）。
 * visible / events は置き換える（undefined なら消す）。placeholder: false で本物の部品にする。
 */
export function updateNode(
  draft: Project,
  containerId: string,
  nodeId: string,
  patch: {
    props?: Record<string, JsonValue | undefined>;
    visible?: boolean | string | undefined;
    events?: Node["events"];
    placeholder?: boolean;
  },
): void {
  const node = nodeOf(containerOf(draft, containerId), nodeId);
  if (patch.props) {
    node.props ??= {};
    for (const [k, v] of Object.entries(patch.props)) {
      if (v === undefined) delete node.props[k];
      else node.props[k] = v;
    }
    if (Object.keys(node.props).length === 0) delete node.props;
  }
  if ("visible" in patch) {
    if (patch.visible === undefined || patch.visible === "") delete node.visible;
    else node.visible = patch.visible;
  }
  if ("events" in patch) {
    const events = Object.fromEntries(
      Object.entries(patch.events ?? {}).filter(([, a]) => a.length > 0),
    );
    if (Object.keys(events).length) node.events = events;
    else delete node.events;
  }
  if (patch.placeholder === false) delete node.placeholder;
}

/** ノードの props を一部書き換える（undefined のキーは消す）。 */
export function updateNodeProps(
  draft: Project,
  containerId: string,
  nodeId: string,
  patch: Record<string, JsonValue | undefined>,
): void {
  updateNode(draft, containerId, nodeId, { props: patch });
}

// ---- バインディングの候補（FR-UI-02） ----

/** 式の候補の 1 つ。 */
export interface BindingOption {
  /** 式（`{{ }}` の中身）。 */
  expression: string;
  /** 何の値か（「名前」「機器の一覧」「選んでいる機器の名前」など）。 */
  label: string;
}

const fieldLabel = (f: Field) => f.name ?? f.id;

/**
 * その画面・ダイアログで使える式の候補と、その説明。
 * 表の中なら row、その画面のレコード（record）、フォームの draft / errors、params、data、state、
 * 選択中のレコード（state.selection）の順。
 */
export function bindingOptions(
  project: Project,
  containerId: string,
  options: { tableEntity?: string | undefined } = {},
): BindingOption[] {
  const c = containers(project).find((r) => r.container.id === containerId)?.container;
  const out = new Map<string, BindingOption>();
  const add = (expression: string, label: string) => {
    if (!out.has(expression)) out.set(expression, { expression, label });
  };
  const entities = new Map(project.entities.map((e) => [e.id, e]));
  const fieldsOf = (id: string | undefined) => (id ? entities.get(id)?.fields : undefined) ?? [];
  const valueFields = (id: string | undefined) => fieldsOf(id).filter((f) => f.type !== "children");
  const childFields = (id: string | undefined) => fieldsOf(id).filter((f) => f.type === "children");
  for (const f of valueFields(options.tableEntity)) add(`row.${f.id}`, fieldLabel(f));
  if (c?.entity && c.kind !== "list") {
    for (const f of valueFields(c.entity)) add(`record?.${f.id}`, fieldLabel(f));
    for (const f of childFields(c.entity)) {
      const child = f.name ?? (f.entity && entities.get(f.entity)?.name) ?? f.id;
      add(`record?.${f.id} ?? []`, `${child}の一覧`);
    }
  }
  if (c?.kind === "form" && c.entity) {
    for (const f of valueFields(c.entity)) {
      add(`draft.${f.id}`, `入力中の${fieldLabel(f)}`);
      add(`errors.${f.id}`, `${fieldLabel(f)}の入力エラー`);
    }
  }
  for (const name of Object.keys(c?.params ?? {})) add(`params.${name}`, "受け取ったパラメータ");
  const nest = nestParents(project.entities);
  for (const e of project.entities) {
    add(`data.${e.id}`, `${e.name}の一覧`);
    if (!nest.has(e.id)) add(`data.${e.id}.length`, `${e.name}の件数`);
  }
  for (const k of Object.keys(project.state)) add(`state.${k}`, "アプリの状態");
  for (const e of project.entities) {
    for (const f of valueFields(e.id))
      add(`state.selection.${e.id}?.${f.id}`, `選んでいる${e.name}の${fieldLabel(f)}`);
  }
  return [...out.values()];
}

/**
 * 真偽で決める欄（表示条件・無効・チェック）の候補に足す、条件の形:
 * その画面のレコードの列挙の属性がどの値か・一覧で行を選んでいるか（親を持たないエンティティ）の順。
 */
export function conditionOptions(project: Project, containerId: string): BindingOption[] {
  const c = containers(project).find((r) => r.container.id === containerId)?.container;
  const out: BindingOption[] = [];
  // 一覧の画面に record は無い（bindingOptions と同じ）
  const entity = c?.kind === "list" ? undefined : c?.entity;
  for (const f of project.entities.find((e) => e.id === entity)?.fields ?? []) {
    if (f.type !== "enum") continue;
    for (const v of f.values ?? []) {
      const expression = `record?.${f.id} === ${JSON.stringify(v)}`;
      out.push({ expression, label: `${fieldLabel(f)}が ${v}` });
    }
  }
  const nest = nestParents(project.entities);
  for (const e of project.entities) {
    if (nest.has(e.id)) continue;
    const selected = `state.selection.${e.id}`;
    out.push({ expression: `${selected} != null`, label: `${e.name}を選んでいる` });
    out.push({ expression: `${selected} == null`, label: `${e.name}を選んでいない` });
  }
  return out;
}
