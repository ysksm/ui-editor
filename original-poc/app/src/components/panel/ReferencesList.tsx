import { findContainer, findReferences, formatPath } from "@ui-editor/poc-model";
import type { Project, Reference, ReferenceTarget } from "@ui-editor/poc-model";
import { useMemo } from "react";
import { issueTarget } from "../../state/issue-target";
import { useEditor, type Place } from "../../state/store";

/**
 * 使われている所（下のパネル）: エンティティ・属性・画面・ダイアログ・パラメータ・state を参照している所の一覧。
 * 行を押すと、そこを開く。調べるもの（ストアの references）は、ER・フローのパネルの「使われている所」・
 * 画面の設定のパラメータと state の「使われている所（n）」・「探して開く」で決める。
 * 削除や id の変更の前に出す「影響」と同じ調べ方（model の findReferences）なので、数も同じになる。
 */
export function ReferencesList() {
  const project = useEditor((s) => s.project);
  const target = useEditor((s) => s.references);
  const goTo = useEditor((s) => s.goTo);
  const refs = useMemo(() => (target ? findReferences(project, target) : []), [project, target]);
  if (!target)
    return (
      <p className="muted">
        ER ビュー・フロービューのパネルの「使われている所」か、「探して開く」で「機器
        使われている」のように引くと、ここに出ます
      </p>
    );
  const name = targetName(project, target);
  if (name === undefined) return <p className="muted">調べていたものは、もうありません</p>;
  return (
    <section aria-label="使われている所の一覧">
      <p className="references-head">
        {name}
        {refs.length > 0 ? `を使っている所: ${refs.length} 件` : "は、どこからも使われていません"}
      </p>
      <ul className="issues-list">
        {refs.map((ref, i) => {
          const place = placeOf(project, target, ref);
          return (
            <li key={i}>
              <button
                className="issue"
                title={formatPath(ref.path)}
                onClick={() => place && goTo(place)}
              >
                <span>{ref.message}</span>
                {ref.expression && (
                  <span className="muted small" title="id を変えても、式は書き換わりません">
                    （式）
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** 調べているものの呼び名。もう無ければ undefined。 */
function targetName(project: Project, target: ReferenceTarget): string | undefined {
  if ("state" in target)
    return Object.hasOwn(project.state, target.state) ? `state「${target.state}」` : undefined;
  if ("container" in target) {
    const ref = findContainer(project, target.container);
    if (!ref) return undefined;
    const name = `${ref.kind === "screen" ? "画面" : "ダイアログ"}「${ref.container.name}」`;
    if (target.param === undefined) return name;
    return Object.hasOwn(ref.container.params ?? {}, target.param)
      ? `${name}のパラメータ「${target.param}」`
      : undefined;
  }
  const entity = project.entities.find((e) => e.id === target.entity);
  if (!entity || target.field === undefined) return entity && `エンティティ「${entity.name}」`;
  const field = entity.fields.find((f) => f.id === target.field);
  return field && `属性「${entity.name} › ${field.name ?? field.id}」`;
}

/** その参照を開く場所。データの中は、そのエンティティの表。 */
function placeOf(project: Project, target: ReferenceTarget, ref: Reference): Place | undefined {
  if (ref.path[0] === "data" && "entity" in target)
    return { view: "data", selection: { kind: "data", entity: target.entity } };
  return issueTarget(project, ref);
}
