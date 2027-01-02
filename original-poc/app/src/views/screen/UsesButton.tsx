import { findReferences, type Project, type ReferenceTarget } from "@ui-editor/poc-model";
import { useMemo } from "react";
import { togglePanelFrom } from "../../components/panel/panel-focus";
import { useEditor } from "../../state/store";

/** 「使われている所（n）」: 押すと、下のパネルに一覧を出す。無ければ、無いことだけを書く（消してよいかが分かる）。 */
export function UsesButton({
  project,
  target,
  name,
}: {
  project: Project;
  target: ReferenceTarget;
  /** 読み上げの名前に使う、調べるものの呼び名（「パラメータ deviceId」）。 */
  name: string;
}) {
  const show = useEditor((s) => s.showReferences);
  const key = JSON.stringify(target);
  const count = useMemo(
    () => findReferences(project, JSON.parse(key) as ReferenceTarget).length,
    [project, key],
  );
  if (count === 0) return <span className="muted small">使われていません</span>;
  return (
    <button
      className="link uses"
      aria-label={`${name} が使われている所（${count}）`}
      onClick={(e) => togglePanelFrom(e, () => show(target))}
    >
      使われている所（{count}）
    </button>
  );
}
