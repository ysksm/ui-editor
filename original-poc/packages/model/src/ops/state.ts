import { RESERVED_STATE_KEYS } from "../builtins.js";
import { IDENTIFIER_PATTERN, type JsonValue, type Project } from "../schema.js";
import { containers, walkNodes } from "../walk.js";
import { mapActionLists } from "./containers.js";
import { numberedId, renameKey } from "./ids.js";

/**
 * アプリの state（利用者が定義する状態）の編集操作。state はプロジェクト全体で 1 つで、値は始めたときの値（初期値）。
 * 前提を満たさない呼び出しは Error を投げる（エディタは先に `stateKeyProblem` で確かめる）。
 */

const isReserved = (key: string) => (RESERVED_STATE_KEYS as readonly string[]).includes(key);

/** state の名前（キー）として使えない理由（使えるなら undefined）。 */
export function stateKeyProblem(
  project: Pick<Project, "state">,
  key: string,
  self?: string,
): string | undefined {
  if (!IDENTIFIER_PATTERN.test(key)) return "英字・数字・_ で、数字以外で始めてください";
  if (isReserved(key)) return `"${key}" は使えません（選んでいるレコードに使う名前です）`;
  if (key !== self && Object.hasOwn(project.state, key)) return `"${key}" は既にあります`;
  return undefined;
}

/** state を 1 つ足し、名前を返す（省略すると value1・value2…。初期値は空の文字列）。 */
export function addStateKey(
  draft: Project,
  init: { key?: string | undefined; value?: JsonValue | undefined } = {},
): string {
  const key = init.key ?? numberedId("value", Object.keys(draft.state));
  const problem = stateKeyProblem(draft, key);
  if (problem) throw new Error(problem);
  draft.state[key] = init.value ?? "";
  return key;
}

function mustHave(draft: Project, key: string): void {
  if (!Object.hasOwn(draft.state, key)) throw new Error(`state に "${key}" がありません`);
}

/** 初期値を変える。 */
export function setStateValue(draft: Project, key: string, value: JsonValue): void {
  mustHave(draft, key);
  draft.state[key] = value;
}

/**
 * 名前を変え、参照（setState の path・ボタンの requires）も書き換える。並びは変えない。
 * 式の中の参照は書き換えない（findReferences で調べて、先に示す）。
 * 予約語の名前（手書きのファイル）から直すときは、参照に触らない: `selection.<エンティティ>` は、
 * この state ではなく、ランタイムの「選んでいるレコード」を指している。
 */
export function renameStateKey(draft: Project, oldKey: string, newKey: string): void {
  if (oldKey === newKey) return;
  mustHave(draft, oldKey);
  const problem = stateKeyProblem(draft, newKey, oldKey);
  if (problem) throw new Error(problem);
  draft.state = renameKey(draft.state, oldKey, newKey);
  if (isReserved(oldKey)) return;
  /** `oldKey` か、その中（`oldKey.status` など）を指すパスなら、新しい名前のパス。 */
  const moved = (path: string) =>
    path === oldKey || path.startsWith(`${oldKey}.`)
      ? newKey + path.slice(oldKey.length)
      : undefined;
  mapActionLists(draft, (list) => {
    for (const a of list) if (a.type === "setState") a.path = moved(a.path) ?? a.path;
    return list;
  });
  for (const { container } of containers(draft)) {
    if (!container.root) continue;
    walkNodes(container.root, [], (node) => {
      const requires = node.props?.requires;
      if (node.type !== "Button" || typeof requires !== "string") return;
      const next = moved(requires);
      if (next !== undefined) node.props!.requires = next;
    });
  }
}

/** state を消す。使っている所（setState・requires・式）は残るので、検証で指摘される。 */
export function deleteStateKey(draft: Project, key: string): void {
  mustHave(draft, key);
  delete draft.state[key];
}
