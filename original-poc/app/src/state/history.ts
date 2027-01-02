import type { Project } from "@ui-editor/poc-model";
import { applyPatches, enablePatches, produceWithPatches, type Patch } from "immer";
import { editPlace } from "./edit-place";

enablePatches();

/** 編集操作（poc-model の `(draft: Project) => void`）。 */
export type Recipe = (draft: Project) => void;

export interface HistoryEntry {
  /** 何をしたか（履歴の一覧・「元に戻す」の説明に出す）。例: 「エンティティを追加」 */
  label: string;
  /** どこを変えたか（「機器詳細 › model」など。1 か所に決められない編集には無い → edit-place.ts）。 */
  place?: string | undefined;
  /** いつ変えたか（ミリ秒）。 */
  at: number;
  patches: Patch[];
  inverse: Patch[];
}

export interface History {
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** 上限を超えて、古い編集を捨てたか（いちばん古い時点が、開いたときではなくなる）。 */
  trimmed: boolean;
}

/** 履歴に残す件数。 */
export const HISTORY_LIMIT = 200;

export const EMPTY_HISTORY: History = { past: [], future: [], trimmed: false };

/** 1 つの編集の説明（何を・どこの）。 */
export const entryText = ({ label, place }: Pick<HistoryEntry, "label" | "place">): string =>
  place ? `${label}（${place}）` : label;

/** 1 つの値だけを変えた編集なら、変えた後の値（同じ説明が並ぶときに見分けるため、履歴の一覧に出す）。 */
export function entryValue({ patches }: Pick<HistoryEntry, "patches">): string | undefined {
  const [patch, ...more] = patches;
  if (!patch || more.length > 0 || patch.op === "remove") return undefined;
  // 末尾を消した編集は、配列の長さの変更になる（長さは、変えた後の値ではない）
  if (patch.path.at(-1) === "length" && typeof patch.path.at(-2) === "string") return undefined;
  const value: unknown = patch.value;
  if (value === "") return "（空）";
  return ["string", "number", "boolean"].includes(typeof value) ? String(value) : undefined;
}

/** JSON の値として同じか（項目の並び順は見ない。保存するファイルでは、いつも同じ順になる）。 */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a) as (keyof typeof a)[];
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && sameJson(a[k], b[k]))
  );
}

/** 同じ中身に書き直しただけか（JSON の欄で、空白や改行だけを変えて確定したなど）。 */
const rewritten = (project: Project, patches: readonly Patch[]): boolean =>
  patches.every(({ op, path, value }) => {
    const before = path.reduce<unknown>(
      (at, key) => (at as Record<string | number, unknown>)[key],
      project,
    );
    return op === "replace" && sameJson(before, value);
  });

/** 編集を適用し、逆パッチを履歴に積む。何も変わらなければ（同じ中身への書き直しも）undefined。 */
export function applyEdit(
  project: Project,
  history: History,
  label: string,
  recipe: Recipe,
  now: number = Date.now(),
): { project: Project; history: History } | undefined {
  const [next, patches, inverse] = produceWithPatches(project, recipe);
  if (rewritten(project, patches)) return undefined;
  const entry = { label, place: editPlace(project, next, patches), at: now, patches, inverse };
  const past = [...history.past, entry];
  const trimmed = history.trimmed || past.length > HISTORY_LIMIT;
  return { project: next, history: { past: past.slice(-HISTORY_LIMIT), future: [], trimmed } };
}

export function undo(
  project: Project,
  history: History,
): { project: Project; history: History; entry: HistoryEntry } | undefined {
  const entry = history.past.at(-1);
  if (!entry) return undefined;
  return {
    project: applyPatches(project, entry.inverse),
    history: { ...history, past: history.past.slice(0, -1), future: [entry, ...history.future] },
    entry,
  };
}

export function redo(
  project: Project,
  history: History,
): { project: Project; history: History; entry: HistoryEntry } | undefined {
  const entry = history.future[0];
  if (!entry) return undefined;
  return {
    project: applyPatches(project, entry.patches),
    history: { ...history, past: [...history.past, entry], future: history.future.slice(1) },
    entry,
  };
}
