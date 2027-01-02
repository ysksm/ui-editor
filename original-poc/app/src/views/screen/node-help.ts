import {
  bindingOptions,
  conditionOptions,
  type Container,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import { resolve, type Scope } from "@ui-editor/poc-runtime";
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

/** 画面・ダイアログそのものの欄（画面を開いたときのアクション）で使うもの。 */
export function containerHelp(project: Project, container: Container, opening: Opening): ExprHelp {
  return {
    options: bindingOptions(project, container.id),
    conditions: conditionOptions(project, container.id),
    ...opening,
  };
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

/** 表の 1 行目の値と、行の属性の候補（`row.…`）。「行の種類」が無い表では、1 行目の値が持つ項目を候補にする。 */
function firstRow(project: Project, container: Container, table: Node, help: ExprHelp) {
  const first = help.scope && rowScope(table.props?.rows, help.scope);
  const entity = project.entities.find((e) => e.id === table.props?.entity);
  const fields: readonly ExprOption[] = entity
    ? bindingOptions(project, container.id, { tableEntity: entity.id }).filter((o) =>
        o.expression.startsWith("row."),
      )
    : memberOptions("row.", () => first?.scope.row);
  return { first, fields, where: first?.empty ? "行が無いので、空の行の値" : "表の 1 行目の値" };
}

/** 表の列の値の欄で使うもの: 行の属性（`row.…`）を先頭に足し、表の 1 行目の値で評価する。 */
export function rowHelp(
  project: Project,
  container: Container,
  table: Node,
  help: ExprHelp,
): ExprHelp {
  const { first, fields, where } = firstRow(project, container, table, help);
  return {
    ...help,
    options: addOptions(
      [...fields, { expression: "index", label: "行の番号（0 から）" }],
      help.options,
    ),
    scope: first?.scope,
    where,
  };
}

/**
 * 部品のイベントのアクションの欄で使うもの: 部品の欄の候補の先頭に、イベントが渡す値を足す。
 * 値を変えたときは `event.value`（今の値で評価する）、表の行なら `event.row.…`（表の 1 行目の値で評価する）。
 */
export function eventHelp(
  project: Project,
  container: Container,
  node: Node,
  event: string,
  help: ExprHelp,
): ExprHelp {
  const { scope } = help;
  if (event === "change") {
    const now =
      scope && resolve(node.props?.[node.type === "Checkbox" ? "checked" : "value"], scope);
    return {
      ...help,
      options: addOptions([{ expression: "event.value", label: "変えた後の値" }], help.options),
      scope: scope && { ...scope, event: { value: now?.value } },
    };
  }
  if (node.type !== "Table" || !event.startsWith("row")) return help;
  const { first, fields, where } = firstRow(project, container, node, help);
  return {
    ...help,
    options: addOptions(
      fields.map((o) => ({ ...o, expression: `event.${o.expression}` })),
      help.options,
    ),
    scope: first && { ...first.scope, event: { row: first.scope.row } },
    where,
  };
}
