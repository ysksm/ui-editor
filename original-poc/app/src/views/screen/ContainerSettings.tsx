import {
  applyTemplate,
  eventLabel,
  KIND_LABELS,
  KINDS,
  setMountActions,
  type ContainerRef,
  type Issue,
  type IssuePath,
  type Kind,
  type Project,
} from "@ui-editor/poc-model";
import { useMemo, useRef, useState } from "react";
import { ActionListEditor } from "../../components/actions/ActionListEditor";
import { problemsUnder } from "../../components/actions/field-at";
import { closestField, useFieldGoal } from "../../components/form/field-goal";
import { useEditor } from "../../state/store";
import { ParamsEditor } from "./ParamsEditor";
import { Section } from "./Section";
import { StateEditor } from "./StateEditor";
import { templateConfirmText, templateLoss, templateNeedsConfirm } from "./template-loss";

/** `at` のすぐ下の名前（パラメータ・state）ごとに、検証のエラーをまとめる。 */
function errorsUnder(issues: readonly Issue[], at: IssuePath): ReadonlyMap<string, Issue[]> {
  const out = new Map<string, Issue[]>();
  for (const issue of issues) {
    const name = issue.path[at.length];
    if (issue.severity !== "error" || typeof name !== "string") continue;
    if (!at.every((key, i) => issue.path[i] === key)) continue;
    out.set(name, [...(out.get(name) ?? []), issue]);
  }
  return out;
}

const count = (errors: ReadonlyMap<string, readonly Issue[]>) =>
  [...errors.values()].reduce((n, list) => n + list.length, 0);

/**
 * 画面・ダイアログそのものを選んでいるときの、画面ビューの右の列（D3・FR-GEN-04）:
 * 役割とエンティティを選んでテンプレートを当てる・受け取るパラメータ（ParamsEditor）・画面を開いたときのアクション
 * （画面だけ）・アプリの state（StateEditor）。
 * 検証の一覧の行（パラメータ・アクション・state の誤り）を押して開いたときは、その欄へフォーカスを移す。
 */
export function ContainerSettings({
  project,
  info,
  id,
}: {
  project: Project;
  info: ContainerRef;
  /** 右の仕切りが指す id。 */
  id: string;
}) {
  const edit = useEditor((s) => s.edit);
  const requestConfirm = useEditor((s) => s.requestConfirm);
  const c = info.container;
  const kindLabel = info.kind === "screen" ? "画面" : "ダイアログ";
  const [kind, setKind] = useState<Kind | "">(c.kind ?? "");
  const [entity, setEntity] = useState(c.entity ?? project.entities[0]?.id ?? "");
  // 保存されている役割・エンティティが外から変わったら（元に戻す・やり直す）、選んでいるものも合わせる
  const [base, setBase] = useState({ kind: c.kind, entity: c.entity });
  if (base.kind !== c.kind || base.entity !== c.entity) {
    setBase({ kind: c.kind, entity: c.entity });
    setKind(c.kind ?? "");
    setEntity(c.entity ?? entity);
  }
  // 選んでいたエンティティが無くなったら（ER で消した・id を変えた・それを元に戻した）、あるものから選び直す
  if (!project.entities.some((e) => e.id === entity)) {
    const next = (project.entities.find((e) => e.id === c.entity) ?? project.entities[0])?.id ?? "";
    if (next !== entity) setEntity(next);
  }
  const issues = useEditor((s) => s.issues);
  const paramErrors = useMemo(() => errorsUnder(issues, [...info.path, "params"]), [issues, info]);
  const stateErrors = useMemo(() => errorsUnder(issues, ["state"]), [issues]);
  const mountProblems = useMemo(
    () =>
      problemsUnder(
        issues.flatMap((i) => (i.severity === "error" ? { rest: i.path, text: i.message } : [])),
        [...info.path, "events", "mount"],
      ),
    [issues, info],
  );
  const goal = useEditor((s) => s.fieldGoal);
  const panel = useRef<HTMLElement>(null);
  useFieldGoal((goal) => closestField(panel.current, goal));

  const apply = () => {
    if (!kind || !entity) return;
    const spec = { kind, entity };
    const run = () =>
      edit(`テンプレート（${KIND_LABELS[kind]}）を適用`, (d) => applyTemplate(d, c.id, spec));
    // 置き換わる部品と、一緒に消える遷移（フローの矢印が減る）の数を言ってから確かめる（screen/template-loss.ts）
    const loss = templateLoss(project, c.id, spec);
    const target = project.entities.find((e) => e.id === entity)?.name ?? entity;
    if (templateNeedsConfirm(loss))
      requestConfirm(
        `当てるテンプレート: ${KIND_LABELS[kind]}（${target}）\n${templateConfirmText(c.name, loss)}`,
        "置き換える",
        run,
      );
    else run();
  };

  return (
    <section ref={panel} className="container-settings" id={id} aria-label={`${kindLabel}の設定`}>
      <h4>{kindLabel}の設定</h4>
      <p className="muted small">
        {c.root
          ? "中央か「中身」で部品を選ぶと、ここで文言・バインディング・イベントを編集できます。"
          : "部品がまだありません。「中身」の「＋ 部品を追加…」で足すと、ここで文言・バインディング・イベントを編集できます。"}
      </p>
      <Section id="template">
        <label className="row">
          <span>役割</span>
          <select
            aria-label="役割"
            value={kind}
            onChange={(e) => setKind(e.target.value as Kind | "")}
          >
            <option value="">（選んでください）</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          <span>エンティティ</span>
          <select
            aria-label="エンティティ"
            value={entity}
            onChange={(e) => setEntity(e.target.value)}
          >
            {project.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}（{e.id}）
              </option>
            ))}
          </select>
        </label>
        <button
          className="primary template-apply"
          title="選んだ役割の中身（部品と遷移）を作って、今の中身と置き換える（消えるものがあれば、先に確かめる）"
          onClick={apply}
          disabled={!kind || !entity}
        >
          テンプレートを適用
        </button>
        <p className="muted small">
          今の設定: {c.kind ? KIND_LABELS[c.kind] : "役割なし"}
          {c.entity ? ` / ${c.entity}` : ""}
          {project.entities.length === 0 &&
            "（テンプレートは、ER ビューでエンティティを作ると使えます）"}
        </p>
      </Section>
      <Section id="params" problems={count(paramErrors)}>
        <ParamsEditor
          project={project}
          container={c}
          kindLabel={kindLabel}
          problems={paramErrors}
        />
      </Section>
      {info.kind === "screen" && (
        <Section id="mount" problems={mountProblems.length}>
          <p className="muted small">
            この画面が開くたびに、上から順に実行します。条件を付ければ、ほかの画面へ回すこともできます。
          </p>
          <ActionListEditor
            project={project}
            place={{ container: c.id, event: "mount" }}
            actions={("events" in c && c.events?.mount) || []}
            label={`${eventLabel("mount")}のアクション`}
            field="events.mount"
            problems={mountProblems}
            goal={goal?.[0] === "events" ? goal.slice(2) : undefined}
            onChange={({ actions, label, also }) =>
              void edit(label, (d) => {
                also?.(d);
                setMountActions(d, c.id, actions);
              })
            }
          />
        </Section>
      )}
      <Section id="state" problems={count(stateErrors)}>
        <StateEditor project={project} problems={stateErrors} />
      </Section>
    </section>
  );
}
