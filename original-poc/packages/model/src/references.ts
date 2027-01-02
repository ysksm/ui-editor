import { extractExpressions } from "./binding.js";
import { ACTION_LABELS, eventLabel, PATH_PARAM, RESERVED_STATE_KEYS } from "./builtins.js";
import { walkData } from "./data.js";
import { extractTransitions } from "./flow.js";
import type { IssuePath } from "./issues.js";
import type { Action, Project } from "./schema.js";
import { containers, walkActions, walkNodes, type ActionVisit } from "./walk.js";

/**
 * エンティティ・属性・画面・ダイアログ・パラメータ・state を参照している場所（使われている所）。
 * 変更の影響（FR-ER-08）として削除や id の変更の前に示すのと、使われている所の一覧に使う。
 * 式の中の参照は書き換えられないので、`expression: true` を付ける。
 */
export interface Reference {
  path: IssuePath;
  /** 人に見せる説明（例: 画面「機器一覧」の部品 table の rows: {{ data.Device }}）。 */
  message: string;
  /** 式の中の参照（id を変えても書き換わらない）。 */
  expression?: boolean;
}

export type ReferenceTarget =
  | {
      entity: string;
      /** 属性まで指すとき。 */
      field?: string | undefined;
    }
  | {
      /** 画面かダイアログの id。 */
      container: string;
      /** その画面・ダイアログが受け取るパラメータまで指すとき。 */
      param?: string | undefined;
    }
  | {
      /** state の名前（いちばん上のキー）。 */
      state: string;
    };

export function findReferences(project: Project, target: ReferenceTarget): Reference[] {
  if ("state" in target) return stateReferences(project, target.state);
  if (!("container" in target)) return entityReferences(project, target);
  return target.param === undefined
    ? containerReferences(project, target.container)
    : paramReferences(project, target.container, target.param);
}

const containerName = (kind: string, name: string) =>
  `${kind === "screen" ? "画面" : "ダイアログ"}「${name}」`;

/** 画面・ダイアログを指している所: 最初の画面の指定と、来ている遷移（ダイアログを閉じた後の続きの中も）。 */
function containerReferences(project: Project, id: string): Reference[] {
  const out: Reference[] = [];
  if (project.entry === id) out.push({ path: ["entry"], message: "最初の画面" });
  const all = containers(project);
  const name = (x: string) => {
    const ref = all.find((r) => r.container.id === x);
    return ref ? containerName(ref.kind, ref.container.name) : x;
  };
  for (const t of extractTransitions(project)) {
    if (t.to !== id) continue;
    const trigger = eventPhrase(t.node, t.event);
    const after = t.onClose ? `${name(t.onClose.dialog)}を閉じた後の` : "";
    out.push({
      path: t.path,
      message: `${name(t.from)}${trigger}（${after}${ACTION_LABELS[t.kind]}）`,
    });
  }
  return out;
}

/** 画面・ダイアログの名前に続ける、イベントの言い方（「の部品 table の行を押したとき」「を開いたとき」）。 */
const eventPhrase = (node: string | undefined, event: string) =>
  node === undefined
    ? "を開いたとき"
    : `の部品 ${node} ${event === "click" ? "を" : "の"}${eventLabel(event)}`;

/** アクションがどこで動くか（「画面「機器一覧」の部品 table の行を押したとき」）。 */
const triggerPlace = (v: Pick<ActionVisit, "container" | "node" | "event">) => {
  const { kind, container } = v.container;
  return `${containerName(kind, container.name)}${eventPhrase(v.node?.id, v.event)}`;
};

/**
 * 画面・ダイアログのパラメータを使っている所: 渡している遷移・画面の path・その画面の中の式（`params.<名前>`）。
 */
function paramReferences(project: Project, id: string, name: string): Reference[] {
  const out: Reference[] = [];
  const ref = containers(project).find((r) => r.container.id === id);
  if (!ref) return out;
  const path = "path" in ref.container ? ref.container.path : undefined;
  if ([...(path ?? "").matchAll(PATH_PARAM)].some((m) => m[1] === name))
    out.push({
      path: [...ref.path, "path"],
      message: `${containerName(ref.kind, ref.container.name)}の path`,
    });
  walkActions(project, (v) => {
    const a = v.action;
    const here =
      (a.type === "navigate" && a.to === id) || (a.type === "openDialog" && a.dialog === id);
    if (here && a.params && Object.hasOwn(a.params, name))
      out.push({
        path: [...v.path, "params", name],
        message: `${triggerPlace(v)}（渡している値）`,
      });
  });
  out.push(...expressionsWith(project, rootName("params", name), id));
  return out;
}

/**
 * state を使っている所: 変えるアクション・ボタンの requires・式（`state.<名前>`）。
 * 予約語（`selection`）は、利用者の state ではなく、ランタイムの「選んでいるレコード」を指すので、数えない。
 */
function stateReferences(project: Project, key: string): Reference[] {
  const out: Reference[] = [];
  if ((RESERVED_STATE_KEYS as readonly string[]).includes(key)) return out;
  const isKey = (path: string) => path.split(".")[0] === key;
  for (const ref of containers(project)) {
    if (!ref.container.root) continue;
    walkNodes(ref.container.root, [...ref.path, "root"], (node, path) => {
      const requires = node.props?.requires;
      if (node.type === "Button" && typeof requires === "string" && isKey(requires))
        out.push({
          path: [...path, "props", "requires"],
          message: `${containerName(ref.kind, ref.container.name)}のボタン ${node.id} の requires`,
        });
    });
  }
  walkActions(project, (v) => {
    if (v.action.type === "setState" && isKey(v.action.path))
      out.push({
        path: [...v.path, "path"],
        message: `${triggerPlace(v)}（${ACTION_LABELS.setState}）`,
      });
  });
  out.push(...expressionsWith(project, rootName("state", key)));
  return out;
}

/** 式の中の `<root>.<name>`（`?.`・`["name"]` も。ほかの値の同じ名前の項目 = `row.params.x` は数えない）。 */
const rootName = (root: string, name: string) =>
  new RegExp(
    `(?<![.\\w$])${root}(?:\\??\\.${name}(?![\\w$])|(?:\\?\\.)?\\[\\s*(["'\`])${name}\\1\\s*\\])`,
  );

/** 値の中の、その形を含む式を `out` に足す関数（`where` は、値のある場所の説明）。 */
const expressionScanner = (pattern: RegExp, out: Reference[]) => {
  const scan = (value: unknown, path: IssuePath, where: string): void => {
    if (typeof value === "string") {
      for (const expr of extractExpressions(value))
        if (pattern.test(expr))
          out.push({ path, message: `${where}: {{ ${expr} }}`, expression: true });
    } else if (Array.isArray(value)) value.forEach((v, i) => scan(v, [...path, i], where));
    else if (value !== null && typeof value === "object")
      for (const [k, v] of Object.entries(value)) scan(v, [...path, k], where);
  };
  return scan;
};

/** アクションが自分で持つ値（閉じた後のアクション = onClose の中は、walkActions が 1 つずつ渡すので除く）。 */
const ownValues = (action: Action): Record<string, unknown> =>
  Object.fromEntries(Object.entries(action).filter(([k]) => k !== "type" && k !== "onClose"));

/** その形を含む式（部品の props・style・表示条件・くり返しと、アクションの値）。`container` を渡すと、その中だけ。 */
function expressionsWith(project: Project, pattern: RegExp, container?: string): Reference[] {
  const out: Reference[] = [];
  const scan = expressionScanner(pattern, out);
  for (const { kind, container: c, path: at } of containers(project)) {
    if (!c.root || (container !== undefined && c.id !== container)) continue;
    walkNodes(c.root, [...at, "root"], (node, path) => {
      const where = `${containerName(kind, c.name)}の部品 ${node.id}`;
      for (const key of ["props", "style", "visible", "repeat"] as const)
        scan(node[key], [...path, key], where);
    });
  }
  walkActions(project, (v) => {
    if (container !== undefined && v.container.container.id !== container) return;
    scan(ownValues(v.action), v.path, `${triggerPlace(v)}（${ACTION_LABELS[v.action.type]}）`);
  });
  return out;
}

function entityReferences(
  project: Project,
  { entity: E, field: F }: { entity: string; field?: string | undefined },
): Reference[] {
  const out: Reference[] = [];
  const entity = project.entities.find((e) => e.id === E);
  if (!entity) return out;
  const exprRe = F
    ? new RegExp(`(?:\\b(?:record|row|draft|errors)\\??\\.${F}\\b|selection\\.${E}\\??\\.${F}\\b)`)
    : new RegExp(`\\b(?:data|selection)\\.${E}\\b`);

  const scan = expressionScanner(exprRe, out);

  // ER
  project.entities.forEach((e, i) => {
    e.fields.forEach((f, j) => {
      if (!F && e.id !== E && f.entity === E)
        out.push({
          path: ["entities", i, "fields", j],
          message: `${e.name}.${f.id}（${f.type === "children" ? "入れ子" : "参照"}）`,
        });
    });
    if (F && e.id === E) {
      if (e.primaryKey === F)
        out.push({ path: ["entities", i, "primaryKey"], message: `${e.name}の主キー` });
      if (e.displayField === F)
        out.push({
          path: ["entities", i, "displayField"],
          message: `${e.name}の表示用フィールド`,
        });
    }
  });

  // 画面・ダイアログ・部品
  for (const ref of containers(project)) {
    const c = ref.container;
    const where = containerName(ref.kind, c.name);
    if (!F && c.entity === E)
      out.push({ path: [...ref.path, "entity"], message: `${where}の扱うエンティティ` });
    for (const [name, def] of Object.entries(c.params ?? {})) {
      if (!F && def.entity === E)
        out.push({ path: [...ref.path, "params", name], message: `${where}のパラメータ ${name}` });
    }
    if (!c.root) continue;
    walkNodes(c.root, [...ref.path, "root"], (node, path) => {
      const p = node.props ?? {};
      if (!F && node.type === "Table" && p.entity === E)
        out.push({ path: [...path, "props", "entity"], message: `${where}の表 ${node.id}` });
      if (
        typeof p.requires === "string" &&
        (F ? p.requires === `selection.${E}.${F}` : p.requires === `selection.${E}`)
      )
        out.push({
          path: [...path, "props", "requires"],
          message: `${where}のボタン ${node.id} の requires`,
        });
      scan(node.props, [...path, "props"], `${where}の部品 ${node.id}`);
      if (typeof node.visible === "string")
        scan(node.visible, [...path, "visible"], `${where}の部品 ${node.id}`);
      if (node.repeat) scan(node.repeat, [...path, "repeat"], `${where}の部品 ${node.id}`);
    });
  }

  // アクション
  walkActions(project, ({ action, path, container }) => {
    const where = `${containerName(container.kind, container.container.name)}のアクション「${ACTION_LABELS[action.type]}」`;
    if ("entity" in action && action.entity === E) {
      if (!F) out.push({ path: [...path, "entity"], message: where });
      else {
        const keys = [
          ...Object.keys(("values" in action && action.values) || {}),
          ...Object.keys(("match" in action && action.match) || {}),
          ...Object.keys(("set" in action && action.set) || {}),
        ];
        if (keys.includes(F)) out.push({ path, message: `${where}の ${F}` });
      }
    }
    if (F && action.type === "setDraft" && action.field === F && container.container.entity === E)
      out.push({ path: [...path, "field"], message: `${where}の ${F}` });
    scan(ownValues(action), path, where);
  });

  // データ
  let records = 0;
  walkData(project, ({ entity: e, record }) => {
    if (e.id === E && (!F || record[F] !== undefined)) records++;
  });
  if (records > 0)
    out.push({
      path: ["data"],
      message: F ? `データ ${records} 件の ${F} の値` : `${entity.name}のデータ ${records} 件`,
    });
  return out;
}

/** 影響を確認の文にまとめる（多ければ先頭だけ）。 */
export function describeReferences(refs: readonly Reference[], limit = 8): string {
  if (refs.length === 0) return "";
  const lines = refs
    .slice(0, limit)
    .map((r) => `・${r.message}${r.expression ? "（式。書き換わりません）" : ""}`);
  if (refs.length > limit) lines.push(`ほか ${refs.length - limit} 件`);
  return lines.join("\n");
}
