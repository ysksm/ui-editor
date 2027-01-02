import type { Issue } from "@ui-editor/poc-model";
import { Fragment, type ReactNode } from "react";
import { togglePanelFrom } from "../components/panel/panel-focus";
import { useEditor } from "../state/store";

/** 図で何も選んでいないときの右のパネル: 図全体の数と、直すものの件数、できること。 */
export function DiagramOverview({
  title,
  counts,
  issues,
  children,
}: {
  title: string;
  /** 数（名前と、その値）。 */
  counts: readonly (readonly [name: string, value: ReactNode])[];
  /** この図にあるものの、検証の問題。 */
  issues: readonly Issue[];
  /** できること（li）。 */
  children: ReactNode;
}) {
  const openPanel = useEditor((s) => s.openPanel);
  const errors = issues.filter((i) => i.severity === "error").length;
  return (
    <aside className="inspector overview" aria-label={`${title}の要約`}>
      <h3>{title}</h3>
      <dl className="facts">
        {counts.map(([name, value]) => (
          <Fragment key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
        <dt>直すもの</dt>
        <dd>
          {issues.length === 0 ? (
            "ありません"
          ) : (
            <button
              className="link"
              title="検証の結果を、下のパネルに開く"
              onClick={(e) => togglePanelFrom(e, () => openPanel("issues"))}
            >
              エラー {errors}・警告 {issues.length - errors}
            </button>
          )}
        </dd>
      </dl>
      <h4>できること</h4>
      <ul className="overview-hints">{children}</ul>
    </aside>
  );
}
