import { RESERVED_STATE_KEYS } from "../builtins.js";
import {
  IDENTIFIER_PATTERN,
  type Action,
  type JsonValue,
  type Params,
  type Project,
  type Screen,
} from "../schema.js";
import { findContainer, findNode, walkNodes } from "../walk.js";

/**
 * アクションを書く場所（どの画面・ダイアログの、どの部品の、どのイベントか）から決まることと、
 * 画面を開いたときのアクション（mount）の書き換え。
 */
export interface ActionPlace {
  /** アクションが動く画面・ダイアログの id（onClose の中なら、openDialog を書いた側）。 */
  container: string;
  /** イベントを持つ部品の id（画面を開いたときなら undefined）。 */
  node?: string | undefined;
  event: string;
}

/** その場所で選ばれているレコード: 表の行のイベントならその行、「要る選択」のあるボタンならその選択。 */
function pickedRecord(
  project: Project,
  place: ActionPlace,
): { entity: string; id: string } | undefined {
  const c = findContainer(project, place.container)?.container;
  const node = place.node === undefined ? undefined : findNode(c?.root, place.node);
  const primaryKey = (id: string) => project.entities.find((e) => e.id === id)?.primaryKey;
  const { entity, requires } = node?.props ?? {};
  if (node?.type === "Table" && place.event.startsWith("row") && typeof entity === "string") {
    const pk = primaryKey(entity);
    return pk ? { entity, id: `{{ event.row.${pk} }}` } : undefined;
  }
  if (typeof requires === "string" && requires.startsWith("selection.")) {
    const selected = requires.slice("selection.".length);
    const pk = primaryKey(selected);
    return pk ? { entity: selected, id: `{{ state.selection.${selected}?.${pk} }}` } : undefined;
  }
  return undefined;
}

/** その場所で選ばれているレコード（表の行・要る選択）のエンティティ。無ければ undefined。 */
export const pickedEntity = (project: Project, place: ActionPlace): string | undefined =>
  pickedRecord(project, place)?.entity;

/** その画面・ダイアログが受け取るレコードの id（そのエンティティを指す ref パラメータの、最初のもの）。 */
function givenId(project: Project, containerId: string, entity: string): string | undefined {
  const params = findContainer(project, containerId)?.container.params;
  const own = Object.entries(params ?? {}).find(
    ([, def]) => def.type === "ref" && def.entity === entity,
  )?.[0];
  return own === undefined ? undefined : `{{ params.${own} }}`;
}

/** その画面に、そのエンティティの行を選べる表があれば、選んでいる行の id。 */
function selectedId(project: Project, containerId: string, entity: string): string | undefined {
  const root = findContainer(project, containerId)?.container.root;
  const pk = project.entities.find((e) => e.id === entity)?.primaryKey;
  let found = false;
  if (root)
    walkNodes(root, [], ({ type, props }) => {
      found ||= type === "Table" && props?.selectable === true && props.entity === entity;
    });
  return found && pk ? `{{ state.selection.${entity}?.${pk} }}` : undefined;
}

/**
 * その場所の手元にある、そのエンティティのレコードの id（式）。表の行・ボタンの要る選択 → 画面が受け取るパラメータ →
 * 同じ画面の表で選んでいる行、の順に探す。無ければ undefined。
 */
export function recordIdAt(
  project: Project,
  place: ActionPlace,
  entity: string,
): string | undefined {
  const picked = pickedRecord(project, place);
  if (picked?.entity === entity) return picked.id;
  return givenId(project, place.container, entity) ?? selectedId(project, place.container, entity);
}

/**
 * 遷移先へ渡す値。`given` のうち、遷移先にある名前のものを残し、レコードを指すパラメータ（ref）でまだ無いものは、
 * その場所から渡せるもの（表の行・要る選択 → 遷移元が受け取るパラメータ）で埋める。渡すものが無ければ undefined。
 */
export function transitionParams(
  project: Project,
  place: ActionPlace,
  to: string,
  given: Params = {},
): Params | undefined {
  const defs = findContainer(project, to)?.container.params ?? {};
  const picked = pickedRecord(project, place);
  const out: Params = {};
  let used = false;
  for (const [name, def] of Object.entries(defs)) {
    if (given[name] !== undefined) {
      out[name] = given[name];
      continue;
    }
    if (def.type !== "ref" || !def.entity) continue;
    // 選ばれているレコードは 1 件なので、渡すのは 1 つのパラメータだけ
    const mine = !used && picked?.entity === def.entity;
    if (mine) used = true;
    const id = mine ? picked?.id : givenId(project, place.container, def.entity);
    if (id !== undefined) out[name] = id;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 画面を開いたとき（mount）のアクション列を置き換える（空なら消す）。ダイアログには無い。 */
export function setMountActions(draft: Project, screenId: string, actions: Action[]): void {
  const ref = findContainer(draft, screenId);
  if (!ref) throw new Error(`画面 "${screenId}" がありません`);
  if (ref.kind !== "screen") throw new Error("画面を開いたとき（mount）は画面だけで使えます");
  const screen = ref.container as Screen;
  if (actions.length > 0) screen.events = { ...screen.events, mount: actions };
  else delete screen.events;
}

/** 書ける state の場所（`filter`・`filter.status` など。`selection` は予約語なので出さない）と、その初期値。 */
export function statePaths(project: Pick<Project, "state">): { path: string; value: JsonValue }[] {
  const out: { path: string; value: JsonValue }[] = [];
  const visit = (path: string, value: JsonValue) => {
    out.push({ path, value });
    if (value === null || typeof value !== "object" || Array.isArray(value)) return;
    for (const [key, inner] of Object.entries(value))
      if (IDENTIFIER_PATTERN.test(key)) visit(`${path}.${key}`, inner);
  };
  for (const [key, value] of Object.entries(project.state))
    if (!(RESERVED_STATE_KEYS as readonly string[]).includes(key)) visit(key, value);
  return out;
}
