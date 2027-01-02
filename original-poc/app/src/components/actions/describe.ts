import {
  ACTION_LABELS,
  containers,
  findField,
  type Action,
  type JsonValue,
  type Project,
} from "@ui-editor/poc-model";

const containerName = (project: Project, id: string) =>
  containers(project).find((c) => c.container.id === id)?.container.name ?? id;
const entityName = (project: Project, id: string) =>
  project.entities.find((e) => e.id === id)?.name ?? id;

/** 式と文字はそのまま。空の文字と、文字でない値は、保存する形で書く（`""`・`true`）。 */
const text = (v: JsonValue) => (typeof v === "string" && v !== "" ? v : JSON.stringify(v));

/**
 * アクションを 1 行で説明する（アクションの並びの行）。種類の呼び名と、画面・エンティティ・項目の名前で書く。
 * `entity` は、そのアクションがある画面・ダイアログのエンティティ（下書きの項目の名前を引く）。
 */
export function describeAction(project: Project, a: Action, entity?: string): string {
  const nameOf = (id: string) => containerName(project, id);
  const fieldName = (of: string | undefined, id: string) => {
    const e = project.entities.find((e) => e.id === of);
    return (e && findField(e, id)?.name) ?? id;
  };
  /** 「名前 = 値、…」。`of` があれば、そのエンティティの項目の名前で書く。 */
  const pairs = (values: Readonly<Record<string, JsonValue>>, of?: string) =>
    Object.entries(values)
      .map(([k, v]) => `${of === undefined ? k : fieldName(of, k)} = ${text(v)}`)
      .join("、");
  const given = (values: string) => (values ? `（${values}）` : "");
  const body = (): string => {
    switch (a.type) {
      case "navigate":
        return ` → ${nameOf(a.to)}${given(pairs(a.params ?? {}))}`;
      case "openDialog": {
        const after = Object.keys(a.onClose ?? {})
          .map((result) => `「${result}」`)
          .join("");
        return ` → ${nameOf(a.dialog)}${given(pairs(a.params ?? {}))}${after && `、${after}で閉じたら続きあり`}`;
      }
      case "closeDialog":
        return `（結果: ${a.result ?? "ok"}）`;
      case "setState":
        return `: ${a.path} = ${text(a.value)}`;
      case "select":
        return `: ${entityName(project, a.entity)}${a.id === null ? "の選択を外す" : `（${a.id}）`}`;
      case "createRecord":
        return `: ${entityName(project, a.entity)}${given(pairs(a.values, a.entity))}`;
      case "updateRecord":
        return `: ${entityName(project, a.entity)}${given(pairs(a.match))}${Object.keys(a.set).length > 0 ? `の ${pairs(a.set, a.entity)}` : ""}`;
      case "deleteRecord":
        return `: ${entityName(project, a.entity)}${given(pairs(a.match))}`;
      case "setDraft":
        return `: ${fieldName(entity, a.field)} = ${text(a.value)}`;
      case "back":
      case "saveDraft":
        return "";
    }
  };
  return `${ACTION_LABELS[a.type]}${body()}${a.when === undefined ? "" : `（条件: ${a.when}）`}`;
}

/**
 * 幅の狭い所（木のイベントの行）に出す、短い説明: 行き先の名前（◇ はダイアログ）か、種類の呼び名と扱うエンティティ。
 * 渡す値・入れる値・条件は省く。
 */
export function briefAction(project: Project, a: Action): string {
  if (a.type === "navigate") return `→ ${containerName(project, a.to)}`;
  if (a.type === "openDialog") return `→ ◇ ${containerName(project, a.dialog)}`;
  return `${ACTION_LABELS[a.type]}${"entity" in a ? `（${entityName(project, a.entity)}）` : ""}`;
}
