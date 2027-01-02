import {
  applyTemplate,
  KIND_LABELS,
  KINDS,
  type ContainerRef,
  type Kind,
  type Project,
} from "@ui-editor/poc-model";
import { useState } from "react";
import { useEditor } from "../../state/store";
import { templateConfirmText, templateLoss, templateNeedsConfirm } from "./template-loss";

/**
 * 画面・ダイアログそのものを選んでいるときの、画面ビューの右の列（D3・FR-GEN-04）:
 * 役割とエンティティを選んでテンプレートを当てる。受け取るパラメータもここに出す。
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
  const params = Object.entries(c.params ?? {});

  const apply = () => {
    if (!kind || !entity) return;
    const spec = { kind, entity };
    const run = () =>
      edit(`テンプレート（${KIND_LABELS[kind]}）を適用`, (d) => applyTemplate(d, c.id, spec));
    // 置き換わる部品と、一緒に消える遷移（フローの矢印が減る）の数を言ってから確かめる（screen/template-loss.ts）
    const loss = templateLoss(project, c.id, spec);
    if (templateNeedsConfirm(loss))
      requestConfirm(templateConfirmText(c.name, loss), "置き換える", run);
    else run();
  };

  return (
    <section className="container-settings" id={id} aria-label={`${kindLabel}の設定`}>
      <h4>{kindLabel}の設定</h4>
      <p className="muted small">
        {c.root
          ? "中央か「中身」で部品を選ぶと、ここで文言・バインディング・イベントを編集できます。"
          : "部品がまだありません。「中身」の「＋ 部品を追加…」で足すと、ここで文言・バインディング・イベントを編集できます。"}
      </p>
      <h5>テンプレート</h5>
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
      {params.length > 0 && (
        <>
          <h5>受け取るパラメータ</h5>
          <p className="small">
            {params.map(([name, def]) => (
              <code key={name} className="param-chip">
                {name}: {def.type}
                {def.entity ? `<${def.entity}>` : ""}
                {def.required ? "（必須）" : ""}
              </code>
            ))}
          </p>
        </>
      )}
    </section>
  );
}
