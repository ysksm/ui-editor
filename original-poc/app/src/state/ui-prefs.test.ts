import { createEmptyProject } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { AUTOSAVE_KEY } from "./autosave";
import { createEditorStore } from "./store";
import { readUiPrefs, startUiPrefsSave, UI_PREFS_KEY } from "./ui-prefs";

function memoryStorage(saved?: unknown) {
  const map = new Map<string, string>();
  if (saved !== undefined)
    map.set(UI_PREFS_KEY, typeof saved === "string" ? saved : JSON.stringify(saved));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    map,
  };
}
const newStore = () => createEditorStore({ project: createEmptyProject() });
const written = (storage: ReturnType<typeof memoryStorage>) =>
  JSON.parse(storage.map.get(UI_PREFS_KEY)!);

describe("表示の好みを覚える", () => {
  it("変わるたびに、待たずに書く。自動保存とは別のキーで、プロジェクトには入れない", () => {
    const storage = memoryStorage();
    const store = newStore();
    const stop = startUiPrefsSave(store, storage);
    expect(storage.map.size).toBe(0);
    store.getState().setPreviewWidth(512);
    expect(written(storage)).toEqual({ previewWidth: 512 });
    store.getState().openPanel("log");
    store.getState().setPanelHeight(240);
    expect(written(storage)).toEqual({ previewWidth: 512, panelTab: "log", panelHeight: 240 });
    store.getState().openPanel(null);
    expect(written(storage).panelTab).toBeNull();
    store.getState().setScreenColumns({ outlineWidth: 280 });
    store.getState().setScreenColumns({ inspectorWidth: 360 });
    expect(written(storage)).toMatchObject({ outlineWidth: 280, inspectorWidth: 360 });
    // 右の列の区分は、畳んでいるものだけを覚える
    store.getState().setSectionOpen("style", false);
    store.getState().setSectionOpen("params", false);
    store.getState().setSectionOpen("style", true);
    expect(written(storage).closedSections).toEqual(["params"]);
    expect(UI_PREFS_KEY).not.toBe(AUTOSAVE_KEY);
    expect(JSON.stringify(store.getState().project)).not.toMatch(
      /previewWidth|panel|outlineWidth|inspectorWidth|closedSections/,
    );
    // 好みのほかの変化では書かない
    storage.map.clear();
    store.getState().edit("名前", (d) => void (d.name = "x"));
    store.getState().togglePreview(true);
    expect(storage.map.size).toBe(0);
    stop();
    store.getState().setPreviewWidth(600);
    expect(storage.map.size).toBe(0);
  });

  it("覚えたものを、次に開くストアの初期値にできる。覚えていなければ既定（パネルは閉じている）", () => {
    const saved = {
      previewWidth: 640,
      outlineWidth: 260,
      inspectorWidth: 420,
      closedSections: ["behavior", "state"],
      panelTab: "history",
      panelHeight: 300,
    };
    const storage = memoryStorage(saved);
    const store = createEditorStore({ project: createEmptyProject(), ...readUiPrefs(storage) });
    expect(store.getState()).toMatchObject(saved);
    expect(
      createEditorStore({
        project: createEmptyProject(),
        ...readUiPrefs(memoryStorage()),
      }).getState(),
    ).toMatchObject({
      previewWidth: 400,
      outlineWidth: 240,
      inspectorWidth: 340,
      closedSections: [],
      panelTab: null,
      panelHeight: null,
    });
  });

  it("無い・壊れている・範囲の外の項目は読まない（ほかの項目は読む）", () => {
    const none = { previewWidth: undefined, panelHeight: undefined, panelTab: undefined };
    expect(readUiPrefs(undefined)).toEqual(none);
    for (const raw of ["{", "null", "[]", "{}", '{"previewWidth":"400","panelTab":"x"}'])
      expect(readUiPrefs(memoryStorage(raw))).toEqual(none);
    expect(
      readUiPrefs(memoryStorage({ previewWidth: 12, panelHeight: 180.4, panelTab: null })),
    ).toEqual({ previewWidth: undefined, panelHeight: 180, panelTab: null });
    expect(
      readUiPrefs({
        getItem: () => {
          throw new Error("使えない");
        },
      }),
    ).toEqual(none);
  });

  it("同じキーのほかの項目は残して書く。壊れた値は上書きする", () => {
    const storage = memoryStorage({ other: "keep", previewWidth: 400 });
    const store = newStore();
    startUiPrefsSave(store, storage);
    store.getState().setPreviewWidth(480);
    expect(written(storage)).toEqual({ other: "keep", previewWidth: 480 });
    storage.setItem(UI_PREFS_KEY, "{こわれた");
    store.getState().setPreviewWidth(496);
    expect(written(storage)).toEqual({ previewWidth: 496 });
  });

  it("書けない環境でも投げない", () => {
    const store = newStore();
    startUiPrefsSave(store, {
      getItem: () => null,
      setItem: () => {
        throw new Error("容量超過");
      },
    });
    startUiPrefsSave(store, undefined);
    expect(() => store.getState().setPreviewWidth(500)).not.toThrow();
    expect(store.getState().previewWidth).toBe(500);
  });
});
