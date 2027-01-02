import { createEmptyProject, loadProject, serializeProject } from "@ui-editor/poc-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTOSAVE_KEY,
  clearAutosave,
  readAutosave,
  reloadKeepingWork,
  startAutosave,
  writeAutosave,
} from "./autosave";
import { createEditorStore } from "./store";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  };
}

describe("自動保存", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("編集して少し待つと保存し、読み戻せる", () => {
    const storage = memoryStorage();
    const store = createEditorStore({
      project: createEmptyProject(),
      file: { name: "a.poc.json" },
    });
    const stop = startAutosave(store, storage, 500, () => new Date("2026-10-23T00:00:00Z"));
    store.getState().edit("名前", (d) => void (d.name = "保存される"));
    expect(storage.map.has(AUTOSAVE_KEY)).toBe(false);
    vi.advanceTimersByTime(500);
    const saved = readAutosave(storage);
    expect(saved).toMatchObject({
      fileName: "a.poc.json",
      dirty: true,
      savedAt: "2026-10-23T00:00:00.000Z",
    });
    const loaded = loadProject(saved!.text);
    expect(loaded.success && loaded.project.name).toBe("保存される");
    stop();
  });

  it("止めるときに保留中の保存を書き出す", () => {
    const storage = memoryStorage();
    const store = createEditorStore({ project: createEmptyProject() });
    const stop = startAutosave(store, storage);
    store.getState().edit("名前", (d) => void (d.name = "x"));
    stop();
    expect(readAutosave(storage)).not.toBeNull();
  });

  it("書けたか（書いた時刻）を、ストアに残す。書けない環境では失敗として残す", () => {
    const at = new Date("2026-10-23T00:00:00Z");
    const run = (storage: Parameters<typeof startAutosave>[1]) => {
      const store = editedStore("前から");
      const stop = startAutosave(store, storage, 500, () => at);
      // 始めただけでは、まだ書いていない
      expect(store.getState().autosave).toBeNull();
      store.getState().edit("名前", (d) => void (d.name = "変えた"));
      vi.advanceTimersByTime(500);
      const { autosave } = store.getState();
      // 結果を残したことでは、もう一度書かない
      vi.advanceTimersByTime(5000);
      expect(store.getState().autosave).toBe(autosave);
      stop();
      return autosave;
    };
    expect(run(memoryStorage())).toEqual({ ok: true, at: at.getTime() });
    expect(run(fullStorage())).toEqual({ ok: false, at: at.getTime() });
    expect(run(undefined)).toEqual({ ok: false, at: at.getTime() });
  });

  it("壊れた内容・無い内容は null", () => {
    const storage = memoryStorage();
    expect(readAutosave(storage)).toBeNull();
    storage.setItem(AUTOSAVE_KEY, "{");
    expect(readAutosave(storage)).toBeNull();
    clearAutosave(storage);
    expect(storage.map.size).toBe(0);
    expect(readAutosave(undefined)).toBeNull();
  });
});

/** 名前を変えたプロジェクトを持つストア（保存していない変更あり）。 */
function editedStore(name: string) {
  const store = createEditorStore({ project: createEmptyProject(), file: { name: "a.poc.json" } });
  store.getState().edit("名前", (d) => void (d.name = name));
  return store;
}
const savedName = (storage: Pick<Storage, "getItem">) => {
  const saved = readAutosave(storage);
  if (!saved) return null;
  const loaded = loadProject(saved.text);
  return loaded.success ? loaded.project.name : null;
};
/** JSON にできない値（BigInt）がデータに入った状態。serializeProject が投げる。 */
function unserializableStore() {
  const store = editedStore("文字にできない");
  store.getState().edit("データ", (d) => void (d.data.Broken = [{ n: 1n as never }]));
  return store;
}
/** 書き込みが失敗する保存領域（容量超過）。前に書けた内容は残る。 */
function fullStorage(old?: string) {
  const storage = memoryStorage();
  if (old) writeAutosave(editedStore(old), storage);
  return {
    ...storage,
    setItem: () => {
      throw new DOMException("exceeded the quota", "QuotaExceededError");
    },
  };
}

describe("writeAutosave（待たずに書く）", () => {
  it("今の内容を書いて、読み戻せたら true", () => {
    const storage = memoryStorage();
    const store = editedStore("今の内容");
    expect(writeAutosave(store, storage, () => new Date("2026-10-23T00:00:00Z"))).toBe(true);
    expect(readAutosave(storage)).toMatchObject({
      fileName: "a.poc.json",
      dirty: true,
      savedAt: "2026-10-23T00:00:00.000Z",
    });
    expect(savedName(storage)).toBe("今の内容");
  });

  it("保存領域が無い・書き込みが失敗する・書いたはずの内容が入っていないなら false", () => {
    const store = editedStore("今の内容");
    expect(writeAutosave(store, undefined)).toBe(false);
    // 容量超過。前に書けた古い内容が残っていても、書けたことにしない
    const full = fullStorage("古い内容");
    expect(writeAutosave(store, full)).toBe(false);
    expect(savedName(full)).toBe("古い内容");
    // 例外を投げずに捨てる保存領域
    const ignoring = { ...memoryStorage(), setItem: () => {} };
    expect(writeAutosave(store, ignoring)).toBe(false);
  });

  it("今の内容を文字にできないときも、投げずに false（エラーの案内の中から呼ぶ）", () => {
    const storage = memoryStorage();
    const store = unserializableStore();
    expect(() => serializeProject(store.getState().project)).toThrow();
    expect(writeAutosave(store, storage)).toBe(false);
    expect(readAutosave(storage)).toBeNull();
  });
});

describe("reloadKeepingWork（作業中の内容を残して読み直す）", () => {
  afterEach(() => vi.useRealTimers());

  it("自動保存の待ちの間でも、今の内容を書いてから読み直す", () => {
    vi.useFakeTimers();
    const storage = memoryStorage();
    const store = createEditorStore({ project: createEmptyProject() });
    const stop = startAutosave(store, storage);
    store.getState().edit("名前", (d) => void (d.name = "直前の編集"));
    // まだ待ちの間（自動保存は書いていない）
    expect(storage.map.has(AUTOSAVE_KEY)).toBe(false);
    const reload = vi.fn(() => expect(savedName(storage)).toBe("直前の編集"));
    reloadKeepingWork(store, storage, reload);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.getState().confirm).toBeNull();
    stop();
  });

  it.each([
    ["保存領域が無い", () => undefined],
    ["書き込みが失敗する（古い自動保存が残っている）", () => fullStorage("古い内容")],
  ])("%s: 保存していない変更があれば、確かめるまで読み直さない", (_, make) => {
    const storage = make();
    const store = editedStore("1 時間ぶんの作業");
    const reload = vi.fn();
    reloadKeepingWork(store, storage, reload);
    expect(reload).not.toHaveBeenCalled();
    const confirm = store.getState().confirm!;
    expect(confirm.okLabel).toBe("破棄して再読み込み");
    expect(confirm.text).toContain("保存していない変更があります");
    // やめれば何も起きない（作業中の内容も、古い自動保存もそのまま）
    store.getState().closeConfirm();
    expect(reload).not.toHaveBeenCalled();
    expect(store.getState().project.name).toBe("1 時間ぶんの作業");
    if (storage) expect(savedName(storage)).toBe("古い内容");

    // 破棄して進むなら読み直す。古い自動保存は消す（読み直した後に古い内容が「復元」されないように）
    confirm.onOk();
    expect(reload).toHaveBeenCalledTimes(1);
    if (storage) expect(readAutosave(storage)).toBeNull();
  });

  it("今の内容を文字にできないときも、投げずに確かめる", () => {
    const store = unserializableStore();
    const reload = vi.fn();
    reloadKeepingWork(store, memoryStorage(), reload);
    expect(reload).not.toHaveBeenCalled();
    expect(store.getState().confirm?.okLabel).toBe("破棄して再読み込み");
  });

  it("書けなくても、保存していない変更が無ければ確かめずに読み直す（古い自動保存は消す）", () => {
    const storage = fullStorage("古い内容");
    const store = editedStore("ファイルに保存した内容");
    store.getState().markSaved({ name: "a.poc.json" });
    const reload = vi.fn();
    reloadKeepingWork(store, storage, reload);
    expect(store.getState().confirm).toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(readAutosave(storage)).toBeNull();
  });
});
