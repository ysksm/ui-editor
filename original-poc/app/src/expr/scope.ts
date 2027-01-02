import type { Container, JsonValue, Node, Project } from "@ui-editor/poc-model";
import { evaluate, resolve, scopeFor, startAt, type Scope } from "@ui-editor/poc-runtime";

/**
 * 編集中に式を評価するときのスコープ（式から見える値）。純関数。
 *
 * 画面ごとに「今のプロジェクト（サンプルデータ）と表示するデータで、その画面・ダイアログを開いた直後」の値を使う
 * （「この画面のプレビュー」が始めるときと同じ作り方）。プレビューの今の実行状態（進んだ先・入力中の値）は使わない:
 * プレビューを操作するたびに欄の結果や誤りが変わらないように、プレビューを畳んでいても出せるように。
 */

/**
 * その画面・ダイアログを開いた直後のスコープ。開いた直後のフレームが取れない（開いたときのアクションで戻る画面など）・
 * 開く途中で投げたら undefined。
 *
 * 渡すデータは、プロジェクトのサンプルデータそのもの（写しではない。プレビューと同じ）。配列をその場で書き換える式
 * （`data.Device.sort(…)` など）でプロジェクトが変わらないのは、ストアがプロジェクトを凍らせているから（store.ts の frozen）:
 * 書き換えは TypeError になって、「評価できません」と出る（プレビューでは ⚠）。
 */
export function openingScope(
  project: Project,
  container: Container,
  params: Readonly<Record<string, unknown>>,
): Scope | undefined {
  try {
    const rt = startAt(project, container.id, params);
    const frame = [...rt.history, ...rt.dialogs].find((f) => f.container === container.id);
    return frame && scopeFor(project, rt, frame);
  } catch {
    return undefined;
  }
}

/** 並べて描くもの（表の行・くり返し）の中のスコープ。先頭の 1 件の値を使う。 */
export interface ItemScope {
  scope: Scope;
  /** 1 件も無いので、空の 1 件（`{}`）にしてある。 */
  empty: boolean;
}

function firstItem(list: unknown, name: string, scope: Scope): ItemScope {
  const has = Array.isArray(list) && list.length > 0;
  return { scope: { ...scope, [name]: has ? (list[0] as unknown) : {}, index: 0 }, empty: !has };
}

/** 表の列の値のスコープ（`row` と `index` を足す）。`rows` は、表の「行」に入っている値（式なら評価する）。 */
export function rowScope(rows: JsonValue | undefined, scope: Scope): ItemScope {
  return firstItem(resolve(rows, scope).value, "row", scope);
}

/** 部品のスコープ。くり返し（`repeat`）の中なら、その 1 件の名前（`as`。外側から順に）と `index` を足してある。 */
export interface NodeScope extends ItemScope {
  names: readonly string[];
}

/** 部品（`id`）のスコープ。自分と親の `repeat` を、外側から順に、先頭の 1 件でたどる。 */
export function nodeScope(root: Node | undefined, id: string, scope: Scope): NodeScope {
  const outside: NodeScope = { scope, empty: false, names: [] };
  const walk = (node: Node, at: NodeScope): NodeScope | undefined => {
    let here = at;
    if (node.repeat) {
      const { each, as } = node.repeat;
      const item = firstItem(evaluate(each, at.scope).value, as, at.scope);
      here = { scope: item.scope, empty: at.empty || item.empty, names: [...at.names, as] };
    }
    if (node.id === id) return here;
    for (const child of node.children ?? []) {
      const found = walk(child, here);
      if (found) return found;
    }
    return undefined;
  };
  return (root && walk(root, outside)) ?? outside;
}
