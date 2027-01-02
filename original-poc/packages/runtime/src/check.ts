import {
  checkTemplate,
  containers,
  extractExpressions,
  type Action,
  type Issue,
  type IssuePath,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import { analyzeExpression, unknownNames } from "@ui-editor/runtime";
import { SCOPE_NAMES } from "./scope.js";

/** イベントの値（event）と、表の行（row・index）が渡るイベント（プレビューの発火のしかたと同じ）。 */
const EVENT_NAMES: Readonly<Record<string, readonly string[]>> = {
  change: ["event"],
  rowClick: ["event", "row", "index"],
  rowSelect: ["event", "row", "index"],
};

/** アクションのうち、式として評価する項目（`to`・`path` などの id は評価しない）。 */
const ACTION_VALUES = ["when", "params", "value", "id", "values", "parent", "match", "set"];

/**
 * 式そのものの誤り（構文の誤り・使えない書き方・その場所に無い名前）を、全部の画面・ダイアログから集める。
 * 結果は検証（poc-model の checkProject）と同じ形。checkProject は式の中身を調べない（model は式のパーサーに依存しない）
 * ので、合わせて使う。`{{ }}` の対応が崩れている文字列は checkProject が知らせるので、ここでは見ない。
 *
 * 評価はしない。値が取れるか（レコードがあるか・項目があるか）は、データしだいなので調べない。
 * 使える名前は、プレビューが評価するときと同じ: スコープの名前に、`repeat` の中ならその 1 件の名前と index、
 * 表の列の値なら row・index、イベントなら event（表の行のイベントなら row・index も）を足したもの。
 */
export function checkExpressions(project: Pick<Project, "screens" | "dialogs">): Issue[] {
  const out: Issue[] = [];

  /** JSON の値の中の文字列を全部たどって、式を調べる。 */
  const check = (value: unknown, path: IssuePath, names: ReadonlySet<string>): void => {
    if (typeof value === "string") {
      if (checkTemplate(value)) return;
      const found = extractExpressions(value);
      for (const expr of found) {
        const unknown = unknownNames(expr, names);
        const error =
          analyzeExpression(expr).error ??
          (unknown.length > 0 ? `${unknown.join(", ")} は定義されていません` : undefined);
        // 式が 1 つなら、どの式かは欄を見れば分かる。2 つ以上あるときだけ、式を頭に付ける
        const message = found.length > 1 ? `{{ ${expr} }}: ${error}` : error;
        if (error && message) out.push({ path, message, severity: "error" });
      }
    } else if (Array.isArray(value)) {
      value.forEach((v, i) => check(v, [...path, i], names));
    } else if (value !== null && typeof value === "object") {
      for (const [key, v] of Object.entries(value)) check(v, [...path, key], names);
    }
  };

  const checkActions = (
    actions: readonly Action[],
    path: IssuePath,
    names: ReadonlySet<string>,
  ): void =>
    actions.forEach((action, i) => {
      for (const [key, value] of Object.entries(action))
        if (ACTION_VALUES.includes(key)) check(value, [...path, i, key], names);
      // ダイアログを閉じた後のアクションは、開いた側の値で動く
      if (action.type === "openDialog")
        for (const [result, inner] of Object.entries(action.onClose ?? {}))
          checkActions(inner, [...path, i, "onClose", result], names);
    });

  const visit = (node: Node, path: IssuePath, outer: ReadonlySet<string>): void => {
    let names = outer;
    if (node.repeat) {
      check(node.repeat.each, [...path, "repeat", "each"], outer);
      names = new Set([...outer, node.repeat.as, "index"]);
      check(node.repeat.key, [...path, "repeat", "key"], names);
    }
    check(node.visible, [...path, "visible"], names);
    for (const [key, value] of Object.entries(node.props ?? {})) {
      const at = [...path, "props", key];
      if (node.type === "Table" && key === "columns" && Array.isArray(value)) {
        const inRow = new Set([...names, "row", "index"]);
        value.forEach((column, i) => {
          // 列の見出しは表の外、値は行の中の式
          if (column !== null && typeof column === "object")
            for (const [k, v] of Object.entries(column))
              check(v, [...at, i, k], k === "value" ? inRow : names);
        });
      } else {
        check(value, at, names);
      }
    }
    check(node.style, [...path, "style"], names);
    for (const [event, actions] of Object.entries(node.events ?? {}))
      checkActions(
        actions,
        [...path, "events", event],
        new Set([...names, ...(EVENT_NAMES[event] ?? [])]),
      );
    node.children?.forEach((child, i) => visit(child, [...path, "children", i], names));
  };

  const names = new Set<string>(SCOPE_NAMES);
  for (const { container, path } of containers(project)) {
    if ("events" in container)
      checkActions(container.events?.mount ?? [], [...path, "events", "mount"], names);
    if (container.root) visit(container.root, [...path, "root"], names);
  }
  return out;
}
