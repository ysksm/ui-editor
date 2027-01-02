import { PATH_PARAM } from "../builtins.js";
import {
  IDENTIFIER_PATTERN,
  type Container,
  type ParamDef,
  type Params,
  type Project,
} from "../schema.js";
import { findContainer } from "../walk.js";
import { mapActionLists } from "./containers.js";
import { numberedId, renameKey } from "./ids.js";

/**
 * 画面・ダイアログが受け取るパラメータの編集操作。
 * 前提を満たさない呼び出しは Error を投げる（エディタは先に `paramNameProblem` で確かめる）。
 */

function containerOf(draft: Project, id: string): Container {
  const c = findContainer(draft, id)?.container;
  if (!c) throw new Error(`画面・ダイアログ "${id}" がありません`);
  return c;
}

function paramOf(c: Container, name: string): ParamDef {
  const def = c.params?.[name];
  if (!def) throw new Error(`"${c.id}" にパラメータ "${name}" はありません`);
  return def;
}

/** パラメータの名前として使えない理由（使えるなら undefined）。 */
export function paramNameProblem(
  c: Pick<Container, "params">,
  name: string,
  self?: string,
): string | undefined {
  if (!IDENTIFIER_PATTERN.test(name)) return "英字・数字・_ で、数字以外で始めてください";
  if (name !== self && Object.hasOwn(c.params ?? {}, name)) return `"${name}" は既にあります`;
  return undefined;
}

/** パラメータを 1 つ足し、名前を返す（省略すると param1・param2…。型は文字列）。 */
export function addParam(
  draft: Project,
  containerId: string,
  init: { name?: string | undefined; def?: ParamDef | undefined } = {},
): string {
  const c = containerOf(draft, containerId);
  const name = init.name ?? numberedId("param", Object.keys(c.params ?? {}));
  const problem = paramNameProblem(c, name);
  if (problem) throw new Error(problem);
  c.params ??= {};
  c.params[name] = init.def ?? { type: "string" };
  return name;
}

/**
 * 型・参照先・必須を変える（undefined のキーは消す）。型を ref にしたときに参照先が無ければ、
 * その画面の扱うエンティティ（無ければ先頭のエンティティ）にする。ref でなくしたら、参照先を消す。
 */
export function updateParam(
  draft: Project,
  containerId: string,
  name: string,
  patch: Partial<ParamDef>,
): void {
  const c = containerOf(draft, containerId);
  const def = paramOf(c, name);
  if (patch.type !== undefined) def.type = patch.type;
  if ("entity" in patch) {
    if (patch.entity === undefined) delete def.entity;
    else def.entity = patch.entity;
  }
  if ("required" in patch) {
    if (patch.required) def.required = true;
    else delete def.required;
  }
  if (def.type !== "ref") delete def.entity;
  else if (def.entity === undefined) {
    const entity = c.entity ?? draft.entities[0]?.id;
    if (entity === undefined) throw new Error("参照するエンティティがありません");
    def.entity = entity;
  }
}

/** その画面・ダイアログへの遷移（onClose の中も）が渡している値を、`fn` の返したものに替える（空になったら消す）。 */
function mapArgs(draft: Project, containerId: string, fn: (given: Params) => Params): void {
  mapActionLists(draft, (list) => {
    for (const a of list) {
      const here =
        (a.type === "navigate" && a.to === containerId) ||
        (a.type === "openDialog" && a.dialog === containerId);
      if (!here || !a.params) continue;
      const next = fn(a.params);
      if (Object.keys(next).length > 0) a.params = next;
      else delete a.params;
    }
    return list;
  });
}

/** path の中の `:name` を書き換える。 */
const renameInPath = (path: string, oldName: string, newName: string) =>
  path.replace(PATH_PARAM, (all, name: string) => (name === oldName ? `:${newName}` : all));

/**
 * 名前を変え、渡している値（この画面・ダイアログへの遷移）と、画面の path の `:名前` も書き換える。並びは変えない。
 * 式の中の参照（`params.<名前>`）は書き換えない（findReferences で調べて、先に示す）。
 */
export function renameParam(
  draft: Project,
  containerId: string,
  oldName: string,
  newName: string,
): void {
  if (oldName === newName) return;
  const c = containerOf(draft, containerId);
  paramOf(c, oldName);
  const problem = paramNameProblem(c, newName, oldName);
  if (problem) throw new Error(problem);
  c.params = renameKey(c.params!, oldName, newName);
  if ("path" in c && c.path !== undefined) c.path = renameInPath(c.path, oldName, newName);
  mapArgs(draft, containerId, (given) => renameKey(given, oldName, newName));
}

/**
 * パラメータを消す。渡している値も一緒に消す（受け取る先が無くなるので）。
 * path の `:名前` と、式の中の参照は残るので、検証とプレビューで指摘される。
 */
export function deleteParam(draft: Project, containerId: string, name: string): void {
  const c = containerOf(draft, containerId);
  paramOf(c, name);
  delete c.params![name];
  if (Object.keys(c.params!).length === 0) delete c.params;
  mapArgs(draft, containerId, ({ [name]: _gone, ...rest }) => {
    void _gone;
    return rest;
  });
}
