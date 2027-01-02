import {
  ACTION_LABELS,
  addStateKey,
  findContainer,
  findField,
  nestParents,
  pickedEntity,
  recordIdAt,
  statePaths,
  transitionParams,
  walkActions,
  type Action,
  type ActionPlace,
  type ActionType,
  type Entity,
  type Field,
  type JsonValue,
  type Params,
  type Project,
} from "@ui-editor/poc-model";
import type { ValueKind } from "../form/ValueField";
import { valueType } from "../form/value-text";

/** アクションの種類と、足すときの初期値・欄の型（純関数。アクションのフォームが使う）。 */

const GROUPS: readonly {
  name: string;
  kinds: readonly { type: ActionType; note: string }[];
}[] = [
  {
    name: "移動",
    kinds: [
      { type: "navigate", note: "別の画面へ移る" },
      { type: "openDialog", note: "ダイアログを、今の画面に重ねて開く" },
      { type: "closeDialog", note: "このダイアログを閉じて、開いた側の続きへ" },
      { type: "back", note: "1 つ前の画面へ。ダイアログの中なら、閉じる" },
    ],
  },
  {
    name: "値",
    kinds: [
      { type: "setState", note: "アプリの state に値を入れる" },
      { type: "select", note: "選んでいるレコードを替える・外す" },
    ],
  },
  {
    name: "データ",
    kinds: [
      { type: "createRecord", note: "新しいレコードを 1 件足す" },
      { type: "updateRecord", note: "レコードの項目に値を入れる" },
      { type: "deleteRecord", note: "レコードを消す" },
    ],
  },
  {
    name: "フォーム",
    kinds: [
      { type: "setDraft", note: "入力中の値を 1 つ変える" },
      { type: "saveDraft", note: "入力中の値を確かめて、レコードに保存する" },
    ],
  },
];

export interface KindChoice {
  type: ActionType;
  label: string;
  group: string;
  note: string;
  /** その場所では使えない理由（使えるなら undefined）。 */
  unusable: string | undefined;
}

/** アクションの種類の 1 行の説明。 */
export const kindNote = (type: ActionType): string =>
  GROUPS.flatMap((g) => g.kinds).find((k) => k.type === type)?.note ?? "";

function unusable(project: Project, place: ActionPlace, type: ActionType): string | undefined {
  const here = findContainer(project, place.container);
  switch (type) {
    case "navigate":
      return project.screens.length === 0 ? "画面がまだありません" : undefined;
    case "openDialog":
      return project.dialogs.length === 0
        ? "ダイアログがまだありません（「＋ ダイアログ」で作れます）"
        : undefined;
    case "closeDialog":
      return here?.kind === "dialog" ? undefined : "ダイアログの中だけで使えます";
    case "select":
    case "createRecord":
    case "updateRecord":
    case "deleteRecord":
      return project.entities.length === 0
        ? "エンティティがまだありません（ER ビューで作れます）"
        : undefined;
    case "setDraft":
    case "saveDraft":
      return here?.container.kind === "form" && here.container.entity
        ? undefined
        : "役割がフォームの画面・ダイアログだけで使えます";
    default:
      return undefined;
  }
}

/** その場所で足せるアクションの種類（使えないものも、理由を付けて出す）。 */
export function kindChoices(project: Project, place: ActionPlace): KindChoice[] {
  return GROUPS.flatMap(({ name, kinds }) =>
    kinds.map(({ type, note }) => ({
      type,
      label: ACTION_LABELS[type],
      group: name,
      note,
      unusable: unusable(project, place, type),
    })),
  );
}

// ---- エンティティの項目 ----

/** アクションで値を入れられる項目（入れ子の一覧は除く）。 */
export const valueFields = (entity: Entity | undefined): Field[] =>
  (entity?.fields ?? []).filter((f) => f.type !== "children");

/** 項目の値を入れる欄の型（知らない項目なら、型を決めない）。 */
export function fieldKind(field: Field | undefined): ValueKind {
  switch (field?.type) {
    case undefined:
    case "children":
      return { type: "any" };
    case "number":
    case "boolean":
      return { type: field.type };
    case "enum":
      return { type: "string", ...(field.values?.length && { choices: field.values }) };
    default:
      return { type: "string" };
  }
}

/** 足したばかりの項目に入れておく値（型に合う、空の値）。 */
export function blankValue(field: Field | undefined): JsonValue {
  if (field?.default !== undefined) return field.default;
  if (field?.type === "number") return Math.max(field.min ?? 0, 0);
  if (field?.type === "boolean") return false;
  return (field?.type === "enum" && field.values?.[0]) || "";
}

/** レコードを作るときに、入れないと弾かれる項目（主キーは、空なら自動で付く）。 */
export const requiredFields = (entity: Entity | undefined): Field[] =>
  valueFields(entity).filter((f) => f.required && f.id !== entity?.primaryKey);

/** 入れ子のエンティティなら、その親のエンティティの id。 */
export const parentEntity = (project: Project, entity: string): string | undefined =>
  nestParents(project.entities).get(entity)?.parent;

/** その場所の手元にあるレコードを指す `match`（無ければ、主キーの欄だけを空で出す）。 */
const matchHere = (project: Project, place: ActionPlace, entity: Entity | undefined): Params => ({
  [entity?.primaryKey ?? "id"]: (entity && recordIdAt(project, place, entity.id)) ?? "",
});

// ---- state ----

/** state に入れる値の欄の型（初期値の型に合わせる。初期値が null・無い state では、型を決めない）。 */
export function stateKind(project: Project, path: string): ValueKind {
  const initial = statePaths(project).find((s) => s.path === path)?.value;
  return { type: initial === undefined || initial === null ? "any" : valueType(initial) };
}

/** 変わった値を受け取れるイベントなら、その値。そうでなければ、型に合う値（`otherwise`）。 */
const givenValue = (place: ActionPlace, otherwise: JsonValue): JsonValue =>
  place.event === "change" ? "{{ event.value }}" : otherwise;

// ---- 足す・種類を変える ----

export interface NewAction {
  action: Action;
  /** 同じ編集で、一緒に行うこと（入れる先の state を足すなど）。 */
  also?: (draft: Project) => void;
}

/**
 * その場所に足すアクション。手元にあるもので埋める: 遷移先へ渡すレコード・対象のレコード・変わった値。
 * `entity` は、扱うエンティティを決めてあるとき（省くと、押した行・要る選択 → 画面のエンティティ →
 * 手元にレコードがあるもの → 先頭）。
 */
export function newAction(
  project: Project,
  place: ActionPlace,
  type: ActionType,
  entity?: string,
): NewAction {
  const here = findContainer(project, place.container)?.container;
  const entityOf = (): Entity | undefined => {
    const byId = (id: string | undefined) => project.entities.find((e) => e.id === id);
    return (
      byId(entity ?? pickedEntity(project, place)) ??
      byId(here?.entity) ??
      project.entities.find((e) => recordIdAt(project, place, e.id) !== undefined) ??
      project.entities[0]
    );
  };
  switch (type) {
    case "navigate": {
      const to = (project.screens.find((s) => s.id !== place.container) ?? project.screens[0])?.id;
      return { action: withParams({ type, to: to ?? "" }, project, place, to) };
    }
    case "openDialog": {
      const dialog = (project.dialogs.find((d) => d.id !== place.container) ?? project.dialogs[0])
        ?.id;
      return { action: withParams({ type, dialog: dialog ?? "" }, project, place, dialog) };
    }
    case "closeDialog":
      return { action: { type, result: "ok" } };
    case "back":
    case "saveDraft":
      return { action: { type } };
    case "setState": {
      const first = statePaths(project)[0];
      if (first)
        return { action: { type, path: first.path, value: givenValue(place, first.value) } };
      // 入れる先がまだ無ければ、1 つ足す
      const added = { ...project, state: {} };
      const path = addStateKey(added);
      return {
        action: { type, path, value: givenValue(place, "") },
        also: (d) => void addStateKey(d, { key: path }),
      };
    }
    case "select": {
      const e = entityOf();
      return {
        action: {
          type,
          entity: e?.id ?? "",
          id: (e && recordIdAt(project, place, e.id)) ?? null,
        },
      };
    }
    case "createRecord": {
      const e = entityOf();
      const parent = e && parentEntity(project, e.id);
      return {
        action: {
          type,
          entity: e?.id ?? "",
          values: Object.fromEntries(requiredFields(e).map((f) => [f.id, blankValue(f)])),
          ...(parent !== undefined && { parent: recordIdAt(project, place, parent) ?? "" }),
        },
      };
    }
    case "updateRecord": {
      const e = entityOf();
      return {
        action: { type, entity: e?.id ?? "", match: matchHere(project, place, e), set: {} },
      };
    }
    case "deleteRecord": {
      const e = entityOf();
      return { action: { type, entity: e?.id ?? "", match: matchHere(project, place, e) } };
    }
    case "setDraft": {
      const e = project.entities.find((x) => x.id === here?.entity);
      const field = valueFields(e).find((f) => f.id !== e?.primaryKey) ?? valueFields(e)[0];
      return {
        action: { type, field: field?.id ?? "", value: givenValue(place, blankValue(field)) },
      };
    }
  }
}

function withParams<A extends Action & { type: "navigate" | "openDialog" }>(
  action: A,
  project: Project,
  place: ActionPlace,
  to: string | undefined,
  given?: Params,
): A {
  const params = to === undefined ? undefined : transitionParams(project, place, to, given);
  return params ? { ...action, params } : action;
}

/** 種類を変える。条件と、どちらの種類にもある項目（渡す値・エンティティ・対象）は引き継ぐ。 */
export function changeKind(
  project: Project,
  place: ActionPlace,
  action: Action,
  type: ActionType,
): NewAction {
  const made = newAction(project, place, type, "entity" in action ? action.entity : undefined);
  let next = made.action;
  if ("match" in next && "match" in action) next = { ...next, match: action.match };
  if ("params" in action && (next.type === "navigate" || next.type === "openDialog"))
    next = withParams(
      next,
      project,
      place,
      next.type === "navigate" ? next.to : next.dialog,
      action.params,
    );
  if (action.when !== undefined) next = { ...next, when: action.when };
  return { ...made, action: next };
}

/** 扱うエンティティを変える。対象は手元のレコードに、入れる値は、新しいエンティティにもある項目だけを残す。 */
export function changeEntity(
  project: Project,
  place: ActionPlace,
  action: Action & { entity: string },
  entity: string,
): Action {
  const { action: made } = newAction(project, place, action.type, entity);
  const e = project.entities.find((x) => x.id === entity);
  const kept = (values: Params) =>
    Object.fromEntries(Object.entries(values).filter(([name]) => e && findField(e, name)));
  let next = made;
  if (next.type === "createRecord" && action.type === "createRecord")
    next = { ...next, values: { ...next.values, ...kept(action.values) } };
  if (next.type === "updateRecord" && action.type === "updateRecord")
    next = { ...next, set: kept(action.set) };
  return action.when === undefined ? next : { ...next, when: action.when };
}

/** 遷移先・開くダイアログを変える。渡す値は、新しい相手にもある名前のものを残し、レコードは手元のもので埋める。 */
export function changeTarget<A extends Action & { type: "navigate" | "openDialog" }>(
  project: Project,
  place: ActionPlace,
  action: A,
  to: string,
): A {
  const { params, ...rest } = action;
  const next = (rest.type === "navigate" ? { ...rest, to } : { ...rest, dialog: to }) as A;
  return withParams(next, project, place, to, params);
}

// ---- ダイアログの結果 ----

/** 何も決めずに閉じたときの結果。 */
export const DEFAULT_RESULT = "ok";
/** 戻る・外側を押す・Esc で閉じたときの結果。 */
export const CANCEL_RESULT = "cancel";

/** ダイアログを閉じる結果: そのダイアログの中で決めているもの・ok・cancel と、もう続きのあるもの。 */
export function dialogResults(
  project: Project,
  dialog: string,
  onClose: Readonly<Record<string, readonly Action[]>> = {},
): string[] {
  const out = new Set<string>([DEFAULT_RESULT]);
  walkActions(project, ({ action, container }) => {
    if (container.container.id === dialog && action.type === "closeDialog")
      out.add(action.result ?? DEFAULT_RESULT);
  });
  out.delete(CANCEL_RESULT);
  for (const name of Object.keys(onClose)) if (name !== CANCEL_RESULT) out.add(name);
  return [...out, CANCEL_RESULT];
}

/** そのダイアログが、その結果で閉じたときの続きを持っている画面・ダイアログの名前。 */
export function followers(project: Project, dialog: string, result: string): string[] {
  const out = new Set<string>();
  walkActions(project, ({ action, container }) => {
    if (action.type !== "openDialog" || action.dialog !== dialog) return;
    if (action.onClose?.[result]?.length) out.add(container.container.name);
  });
  return [...out];
}
