import { serializeProject } from "@ui-editor/poc-model";
import type { EditorStore } from "./store";

/** ブラウザ内への自動保存（FR-PRJ-05）。 */

export const AUTOSAVE_KEY = "poc-editor:autosave:v1";

export interface AutosavePayload {
  /** プロジェクトの JSON（serializeProject の出力）。 */
  text: string;
  fileName: string | null;
  dirty: boolean;
  /** ISO 8601 */
  savedAt: string;
}

/** ブラウザの localStorage。使えない環境（サイトのデータを禁止している等）では undefined。 */
export function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** 保存されている内容を読む。無い・壊れているなら null。 */
export function readAutosave(
  storage: Pick<Storage, "getItem"> | undefined,
): AutosavePayload | null {
  try {
    const raw = storage?.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<AutosavePayload>;
    if (typeof v.text !== "string" || typeof v.savedAt !== "string") return null;
    return {
      text: v.text,
      fileName: typeof v.fileName === "string" ? v.fileName : null,
      dirty: v.dirty === true,
      savedAt: v.savedAt,
    };
  } catch {
    return null;
  }
}

export function clearAutosave(storage: Pick<Storage, "removeItem"> | undefined): void {
  try {
    storage?.removeItem(AUTOSAVE_KEY);
  } catch {
    // 書けない環境（プライベートモードなど）では何もしない
  }
}

/** 今の状態から、保存する内容を作る。 */
function payloadOf(store: EditorStore, now: () => Date): AutosavePayload {
  const { project, file, dirty } = store.getState();
  return {
    text: serializeProject(project),
    fileName: file?.name ?? null,
    dirty,
    savedAt: now().toISOString(),
  };
}

/**
 * 今の内容を、待たずに書く。書けたら true。
 * 書けない環境（localStorage が使えない・容量超過）では false。読み戻して確かめるので、
 * 前に書けた古い内容が残っているだけのときも false。
 * 例外は投げない（今の内容を文字にできないときも false）。ビューの例外の案内の中から呼ぶので、
 * ここが投げると案内ごと出せなくなる。
 */
export function writeAutosave(
  store: EditorStore,
  storage: Pick<Storage, "getItem" | "setItem"> | undefined,
  now: () => Date = () => new Date(),
): boolean {
  if (!storage) return false;
  try {
    const payload = payloadOf(store, now);
    storage.setItem(AUTOSAVE_KEY, JSON.stringify(payload));
    return readAutosave(storage)?.text === payload.text;
  } catch {
    return false;
  }
}

/**
 * 作業中の内容を残して読み直す（ビューの例外の案内の「再読み込み」）。
 * 自動保存は編集の少し後に書くので、待たずに今の内容を書いてから読み直す（起動時に復元される）。
 * 書けない環境では、保存していない変更があれば確かめてから読み直す。そのとき、前に書けた古い自動保存は消す
 * （読み直した後に古い内容が「復元」されて、今の内容と取り違えないように。読み直した後は題材が開く）。
 */
export function reloadKeepingWork(
  store: EditorStore,
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined,
  reload: () => void,
): void {
  if (writeAutosave(store, storage)) {
    reload();
    return;
  }
  store
    .getState()
    .confirmDiscard(
      "保存していない変更があります。このブラウザでは自動保存に書けないので、再読み込みすると消えます。残すときは「やめる」を押して、先に「保存」でファイルに保存してください。破棄して再読み込みしますか？",
      "破棄して再読み込み",
      () => {
        clearAutosave(storage);
        reload();
      },
    );
}

/**
 * プロジェクト・ファイル名・未保存フラグが変わるたびに、少し待ってから保存する。
 * 書けたかどうかは、ストアの `autosave` に残す（ステータスバーに出す）。止める関数を返す。
 */
export function startAutosave(
  store: EditorStore,
  storage: Pick<Storage, "getItem" | "setItem"> | undefined,
  delayMs = 500,
  now: () => Date = () => new Date(),
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    timer = undefined;
    const ok = writeAutosave(store, storage, now);
    store.getState().setAutosave({ ok, at: now().getTime() });
  };
  const unsubscribe = store.subscribe((state, prev) => {
    if (state.project === prev.project && state.file === prev.file && state.dirty === prev.dirty)
      return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, delayMs);
  });
  return () => {
    unsubscribe();
    if (timer) {
      clearTimeout(timer);
      save();
    }
  };
}
