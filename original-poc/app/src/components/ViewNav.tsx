import { useMemo } from "react";
import { issueTarget } from "../state/issue-target";
import { useEditor, VIEWS, type ViewId } from "../state/store";

/** ビュー切替。そのビューで直すエラーがあれば、ボタンの角に件数を出す（警告は出さない。全部の件数はステータスバー）。 */
export function ViewNav() {
  const view = useEditor((s) => s.view);
  const setView = useEditor((s) => s.setView);
  const errors = useErrorCounts();
  return (
    <nav className="view-nav" aria-label="ビュー">
      {VIEWS.map((v) => {
        const n = errors[v.id];
        return (
          <button
            key={v.id}
            aria-pressed={view === v.id}
            title={n ? `直すエラーが ${n} 件あります` : undefined}
            onClick={() => setView(v.id)}
          >
            {v.label}
            {/* 件数は名前に入れない（名前はビューの名前のまま。読み上げには title が付く） */}
            {n > 0 && (
              <span className="nav-count" aria-hidden="true">
                {n}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

/** ビューごとの、そこで直すエラーの件数（検証の結果の行を押したときに開くビューで数える）。 */
function useErrorCounts(): Record<ViewId, number> {
  const project = useEditor((s) => s.project);
  const issues = useEditor((s) => s.issues);
  return useMemo(() => {
    const counts: Record<ViewId, number> = { er: 0, data: 0, flow: 0, screen: 0 };
    for (const issue of issues) {
      const target = issue.severity === "error" ? issueTarget(project, issue) : undefined;
      if (target) counts[target.view]++;
    }
    return counts;
  }, [project, issues]);
}
