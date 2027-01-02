import type { Scope } from "@ui-editor/poc-runtime";
import { createContext } from "react";
import type { ExprOption } from "../../expr/complete";

/** 式の欄（BindingInput）が使うもの。画面・部品・表の行ごとに、まわりが渡す。 */
export interface ExprHelp {
  /** その欄で使える式。 */
  options: readonly ExprOption[];
  /** 真偽として読む欄で、先頭に足す候補（条件の形）。 */
  conditions: readonly ExprOption[];
  /** 評価に使う値（式から見える名前）。取れない所では undefined（結果も今の値も出さない）。 */
  scope: Scope | undefined;
  /** 何の値で評価したか（「表示するデータ: コアスイッチ A」など）。 */
  where: string;
}

/** 渡されていない所（欄だけの単体テストなど）では、候補も結果も出さない。 */
export const ExprHelpContext = createContext<ExprHelp>({
  options: [],
  conditions: [],
  scope: undefined,
  where: "",
});
