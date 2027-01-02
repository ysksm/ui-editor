import { readSections, type PanelSection } from "./panel-sections";
import { PANEL_HEIGHT_MIN, PANEL_TABS, type PanelTab } from "./panel-size";
import { PREVIEW_WIDTH_MIN } from "./preview-width";
import { INSPECTOR_WIDTH_MIN, OUTLINE_WIDTH_MIN } from "./screen-columns";
import type { EditorStore } from "./store";

/**
 * 表示の好み（プレビュー区画と、画面ビューの左右の列の幅、右の列で畳んでいる区分、下のパネルの開閉・タブ・高さ）。
 * プロジェクトのファイルには書かず、自動保存（AUTOSAVE_KEY）とは別のキーでブラウザに覚える。
 * 値は 1 つのオブジェクト。ほかの好みを足すときは、同じオブジェクトに項目を足す。
 */
export const UI_PREFS_KEY = "poc-editor:ui:v1";

export interface UiPrefs {
  /** プレビュー区画の幅（px）。 */
  previewWidth?: number | undefined;
  /** 画面ビューの左の列（一覧と木）・右の列（部品・画面の設定）の幅（px）。 */
  outlineWidth?: number | undefined;
  inspectorWidth?: number | undefined;
  /** 画面ビューの右の列（部品・画面の設定）で、畳んでいる区分。 */
  closedSections?: readonly PanelSection[] | undefined;
  /** 下のパネルの高さ（px）。 */
  panelHeight?: number | undefined;
  /** 下のパネルで開いているタブ（null = 閉じている）。 */
  panelTab?: PanelTab | null | undefined;
}

/** 覚えているもの（オブジェクトでなければ空）。 */
function readRaw(storage: Pick<Storage, "getItem"> | undefined): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(storage?.getItem(UI_PREFS_KEY) ?? "null");
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** 覚えている好み。無い・壊れている・範囲の外の項目は undefined。 */
export function readUiPrefs(storage: Pick<Storage, "getItem"> | undefined): UiPrefs {
  const raw = readRaw(storage);
  const px = (v: unknown, min: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= min ? Math.round(v) : undefined;
  return {
    previewWidth: px(raw.previewWidth, PREVIEW_WIDTH_MIN),
    outlineWidth: px(raw.outlineWidth, OUTLINE_WIDTH_MIN),
    inspectorWidth: px(raw.inspectorWidth, INSPECTOR_WIDTH_MIN),
    closedSections: readSections(raw.closedSections),
    panelHeight: px(raw.panelHeight, PANEL_HEIGHT_MIN),
    panelTab:
      PANEL_TABS.find((t) => t === raw.panelTab) ?? (raw.panelTab === null ? null : undefined),
  };
}

/**
 * 好みが変わるたびに覚える。待たずに書く（変えた直後に再読み込みしても残るように）。
 * 同じキーのほかの項目は残す。止める関数を返す。
 */
export function startUiPrefsSave(
  store: EditorStore,
  storage: Pick<Storage, "getItem" | "setItem"> | undefined,
): () => void {
  return store.subscribe((state, prev) => {
    const keys = (
      [
        "previewWidth",
        "outlineWidth",
        "inspectorWidth",
        "closedSections",
        "panelHeight",
        "panelTab",
      ] as const
    ).filter((k) => state[k] !== prev[k]);
    if (keys.length === 0) return;
    const changed = Object.fromEntries(keys.map((k) => [k, state[k]]));
    try {
      storage?.setItem(UI_PREFS_KEY, JSON.stringify({ ...readRaw(storage), ...changed }));
    } catch {
      // 書けない環境（プライベートモード・容量超過）では覚えないだけ
    }
  });
}
