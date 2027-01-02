import { createEmptyProject } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { AUTOSAVE_KEY } from "./autosave";
import {
  clampPreviewWidth,
  PREVIEW_WIDTH_DEFAULT,
  PREVIEW_WIDTH_MIN,
  previewWidthRange,
  readPreviewWidth,
  startPreviewWidthSave,
  UI_PREFS_KEY,
} from "./preview-width";
import { createEditorStore } from "./store";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    map,
  };
}

describe("プレビュー区画の幅の範囲", () => {
  it("上限は、本体の 6 割と、編集域を残せる幅の小さいほう", () => {
    // 1100: 6 割は 660、編集域を残すと 1100 - 548 = 552
    expect(previewWidthRange(1100)).toEqual({ min: 320, max: 552 });
    // 1400 と 1920 は 6 割のほうが小さい
    expect(previewWidthRange(1400)).toEqual({ min: 320, max: 840 });
    expect(previewWidthRange(1920)).toEqual({ min: 320, max: 1152 });
    expect(previewWidthRange(1024).max).toBe(476);
  });

  it("狭い窓でも、上限は下限より小さくならない", () => {
    expect(previewWidthRange(800)).toEqual({ min: 320, max: 320 });
    expect(previewWidthRange(200)).toEqual({ min: 320, max: 320 });
  });

  it("本体の幅が分からない（0・数でない）ときは、窓による上限を掛けない", () => {
    expect(previewWidthRange(0)).toEqual({ min: 320, max: Number.POSITIVE_INFINITY });
    expect(previewWidthRange(Number.NaN).max).toBe(Number.POSITIVE_INFINITY);
    expect(clampPreviewWidth(900, 0)).toBe(900);
    expect(clampPreviewWidth(100, 0)).toBe(PREVIEW_WIDTH_MIN);
  });

  it("表示する幅は、決めた幅を今の本体の幅の範囲へ収めたもの", () => {
    expect(clampPreviewWidth(PREVIEW_WIDTH_DEFAULT, 1400)).toBe(400);
    expect(clampPreviewWidth(1000, 1920)).toBe(1000);
    // 広い窓で決めた幅は、狭い窓では上限まで。窓を戻せば元の幅（決めた値は変えない）
    expect(clampPreviewWidth(1000, 1100)).toBe(552);
    expect(clampPreviewWidth(10, 1400)).toBe(320);
    expect(clampPreviewWidth(480.4, 1100)).toBe(480);
    expect(clampPreviewWidth(Number.NaN, 1400)).toBe(PREVIEW_WIDTH_DEFAULT);
  });
});

describe("プレビュー区画の幅を覚える", () => {
  it("幅が変わるたびに、待たずに書く。自動保存とは別のキーで、プロジェクトには入れない", () => {
    const storage = memoryStorage();
    const store = createEditorStore({ project: createEmptyProject() });
    const stop = startPreviewWidthSave(store, storage);
    expect(storage.map.size).toBe(0);
    store.getState().setPreviewWidth(512);
    expect(JSON.parse(storage.map.get(UI_PREFS_KEY)!)).toEqual({ previewWidth: 512 });
    expect(UI_PREFS_KEY).not.toBe(AUTOSAVE_KEY);
    expect(readPreviewWidth(storage)).toBe(512);
    expect(JSON.stringify(store.getState().project)).not.toContain("previewWidth");
    // 幅のほかの変化では書かない
    storage.map.clear();
    store.getState().edit("名前", (d) => void (d.name = "x"));
    store.getState().togglePreview(true);
    expect(storage.map.size).toBe(0);
    stop();
    store.getState().setPreviewWidth(600);
    expect(storage.map.size).toBe(0);
  });

  it("覚えた幅を、次に開くストアの初期値にできる", () => {
    const storage = memoryStorage();
    storage.setItem(UI_PREFS_KEY, JSON.stringify({ previewWidth: 640 }));
    const store = createEditorStore({
      project: createEmptyProject(),
      previewWidth: readPreviewWidth(storage),
    });
    expect(store.getState().previewWidth).toBe(640);
  });

  it("無い・壊れている・範囲の外の値は読まない", () => {
    const storage = memoryStorage();
    expect(readPreviewWidth(undefined)).toBeUndefined();
    expect(readPreviewWidth(storage)).toBeUndefined();
    for (const raw of ["{", "null", "[]", '{"previewWidth":"400"}', '{"previewWidth":12}', "{}"]) {
      storage.setItem(UI_PREFS_KEY, raw);
      expect(readPreviewWidth(storage)).toBeUndefined();
    }
    expect(
      readPreviewWidth({
        getItem: () => {
          throw new Error("使えない");
        },
      }),
    ).toBeUndefined();
  });

  it("同じキーのほかの項目は残して書く。壊れた値は上書きする", () => {
    const storage = memoryStorage();
    storage.setItem(UI_PREFS_KEY, JSON.stringify({ other: "keep", previewWidth: 400 }));
    const store = createEditorStore({ project: createEmptyProject() });
    startPreviewWidthSave(store, storage);
    store.getState().setPreviewWidth(480);
    expect(JSON.parse(storage.map.get(UI_PREFS_KEY)!)).toEqual({
      other: "keep",
      previewWidth: 480,
    });
    storage.setItem(UI_PREFS_KEY, "{こわれた");
    store.getState().setPreviewWidth(496);
    expect(JSON.parse(storage.map.get(UI_PREFS_KEY)!)).toEqual({ previewWidth: 496 });
  });

  it("書けない環境でも投げない", () => {
    const store = createEditorStore({ project: createEmptyProject() });
    startPreviewWidthSave(store, {
      getItem: () => null,
      setItem: () => {
        throw new Error("容量超過");
      },
    });
    expect(() => store.getState().setPreviewWidth(500)).not.toThrow();
    expect(store.getState().previewWidth).toBe(500);
    startPreviewWidthSave(store, undefined);
    expect(() => store.getState().setPreviewWidth(520)).not.toThrow();
  });
});
