import {
  bindingOptions,
  conditionOptions,
  type Container,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import type { Scope } from "@ui-editor/poc-runtime";
import type { ExprHelp } from "../../components/form/expr-help";
import { addOptions, memberOptions, type ExprOption } from "../../expr/complete";
import { nodeScope, rowScope } from "../../expr/scope";

/**
 * 部品のパネルの式の欄（BindingInput）に渡すもの: 使える候補・評価に使う値・何の値か（純関数）。
 */

/** 画面・ダイアログを開いた直後の値と、それが何の値か（画面ビューが、画面ごとに 1 回作る）。 */
export interface Opening {
  scope: Scope | undefined;
  /** 「表示するデータ: コアスイッチ A（dev-001）」など。 */
  where: string;
}

/** その部品の欄で使うもの。くり返し（`repeat`）の中の部品では、その 1 件の名前を先頭に足す。 */
export function nodeHelp(
  project: Project,
  container: Container,
  node: Node,
  opening: Opening,
): ExprHelp {
  const at = opening.scope && nodeScope(container.root, node.id, opening.scope);
  const items: ExprOption[] = (at?.names ?? [])
    .map((name) => ({ expression: name, label: "くり返しの 1 件" }))
    .reverse();
  if (items.length > 0) items.push({ expression: "index", label: "くり返しの番号（0 から）" });
  return {
    options: addOptions(items, bindingOptions(project, container.id)),
    conditions: conditionOptions(project, container.id),
    scope: at?.scope,
    where:
      items.length === 0
        ? opening.where
        : at?.empty
          ? "くり返すものが無いので、空の 1 件の値"
          : "くり返しの 1 件目の値",
  };
}

/** 表の列の値の欄で使うもの: 行の属性（`row.…`）を先頭に足し、表の 1 行目の値で評価する。 */
export function rowHelp(
  project: Project,
  container: Container,
  table: Node,
  help: ExprHelp,
): ExprHelp {
  const first = help.scope && rowScope(table.props?.rows, help.scope);
  const entity = project.entities.find((e) => e.id === table.props?.entity);
  // 「行の種類」が無い表では、1 行目の値が持つ項目を候補にする
  const fields = entity
    ? bindingOptions(project, container.id, { tableEntity: entity.id }).filter((o) =>
        o.expression.startsWith("row."),
      )
    : memberOptions("row.", () => first?.scope.row);
  return {
    ...help,
    options: addOptions(
      [...fields, { expression: "index", label: "行の番号（0 から）" }],
      help.options,
    ),
    scope: first?.scope,
    where: first?.empty ? "行が無いので、空の行の値" : "表の 1 行目の値",
  };
}
