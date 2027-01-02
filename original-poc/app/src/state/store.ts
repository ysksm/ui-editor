import type { Issue, IssuePath, Project, ReferenceTarget } from "@ui-editor/poc-model";
import { resetData, start, startAt, type RuntimeState } from "@ui-editor/poc-runtime";
import { freeze } from "immer";
import { createContext, useContext, useMemo } from "react";
import { createStore, useStore, type StoreApi } from "zustand";
import { newFailures } from "../preview/failure";
import { backTo, lostFrame, openingRuntime, showsNow, type SampleChoices } from "./canvas";
import type { FileHandle } from "./files";
import { applyEdit, EMPTY_HISTORY, redo, undo, type History, type Recipe } from "./history";
import { fieldOf } from "./issue-node";
import { sectionOf, type PanelSection } from "./panel-sections";
import type { PanelTab } from "./panel-size";
import { baseAfterOperation, followProject, followState, type PreviewData } from "./preview-sync";
import { PREVIEW_WIDTH_DEFAULT } from "./preview-width";
import { projectIssues } from "./project-issues";
import { targetAfterEdit } from "./reference-target";
import { INSPECTOR_WIDTH_DEFAULT, OUTLINE_WIDTH_DEFAULT } from "./screen-columns";
import type { UiPrefs } from "./ui-prefs";
import {
  placeAfterRename,
  placeOfSelection,
  placeOnEnter,
  renamedContainer,
  resolveScreenPlace,
  selectionAfterRename,
  type ScreenPlace,
} from "./screen-place";

export type ViewId = "er" | "data" | "flow" | "screen";

export const VIEWS: { id: ViewId; label: string }[] = [
  { id: "er", label: "ER" },
  { id: "data", label: "データ" },
  { id: "flow", label: "フロー" },
  { id: "screen", label: "画面" },
];

/** ビューで選んでいるもの（ファイルには書かない）。 */
export type Selection =
  | { kind: "entity"; id: string; field?: string | undefined }
  | { kind: "data"; entity: string; id?: string | undefined }
  | { kind: "container"; id: string }
  /** フロー図の遷移（key は extractTransitions が導くもの。編集のたびに選び直す）。 */
  | { kind: "transition"; key: string }
  /** 画面ビューで選んだ部品。 */
  | { kind: "node"; container: string; node: string }
  | null;

/** 開く場所（検証の行・使われている所・「探して開く」の行き先）。 */
export interface Place {
  view: ViewId;
  selection: Selection;
  /** 部品・遷移・画面から先の path（パネルが、この欄へフォーカスを移す）。 */
  goal?: IssuePath | undefined;
}

/** 画面の全体に重ねて出すもの（確認は別 = confirm）。 */
export type Overlay = "palette" | "shortcuts" | "generate" | "seed";

export interface FileInfo {
  name: string;
  /** 上書き保存先（File System Access API で開いた・保存したとき）。 */
  handle?: FileHandle | undefined;
}

export interface Notice {
  kind: "info" | "error";
  text: string;
  /**
   * 何についての知らせか。付けたお知らせは、その相手が変わったら消す（言っている状態がもう無いので）:
   * "project" はプロジェクトが変わったら、"preview-data" はプロジェクトか区画のデータが変わったら。
   * 付けないお知らせは、× を押すか次のお知らせが出るまで残る。
   */
  about?: "project" | "preview-data";
}

/** 直前に元に戻した・やり直したこと（ステータスバーに出す）。 */
export interface HistoryStep {
  dir: "undo" | "redo";
  /** まとめて動かした数（履歴の一覧で時点を選んだときは 2 以上になる）。 */
  count: number;
  /** 最後に戻した（やり直した）編集。 */
  label: string;
  place?: string | undefined;
}

/** 自動保存の結果（ステータスバーに出す）。 */
export interface AutosaveResult {
  ok: boolean;
  /** 書いた（書こうとした）時刻（ミリ秒）。 */
  at: number;
}

export interface ConfirmRequest {
  text: string;
  okLabel: string;
  onOk: () => void;
}

export interface EditorState {
  project: Project;
  /** 検証の結果（参照・整合性と、式そのものの誤り。編集のたびに作り直す）。 */
  issues: Issue[];
  history: History;
  /** 直前に元に戻した・やり直したこと。次の編集・プロジェクトの入れ替えで null に戻る。 */
  lastStep: HistoryStep | null;
  file: FileInfo | null;
  /** 保存してから変更があるか。 */
  dirty: boolean;
  /** 直前の自動保存の結果（まだ書いていなければ null）。 */
  autosave: AutosaveResult | null;
  view: ViewId;
  selection: Selection;
  notice: Notice | null;
  confirm: ConfirmRequest | null;
  /** 開いているダイアログ（「探して開く」・ショートカットの一覧・「ER から画面を生成…」・サンプルデータの生成）。 */
  overlay: Overlay | null;
  /** 「探して開く」で選んだもの（新しい順。行の id）。何も打っていないときに、先頭に出す。 */
  recentItems: readonly string[];
  /** 下のパネルの「使われている所」で調べている相手（まだ調べていなければ null）。 */
  references: ReferenceTarget | null;
  /** 下のパネルで開いているタブ（null = 閉じている）。表示の好みとしてブラウザに覚える（ui-prefs.ts）。 */
  panelTab: PanelTab | null;
  /**
   * 下のパネルの高さ（px）。利用者が仕切りで決めた値をそのまま持つ（決めていなければ null = 窓に合わせた既定の高さ）。
   * 今の窓に合わせて収めるのは表示のとき（panel-size.ts の clampPanelHeight）。
   */
  panelHeight: number | null;
  /**
   * 検証の行から開いたときに、パネルが移る欄（選んだ部品・遷移から先の path）。
   * パネルが受け取ったら null に戻る（form/field-goal.ts）。
   */
  fieldGoal: IssuePath | null;
  /** プレビューの区画を開いているか（ER・データ・フローのビューの右。画面ビューでは出さない）。 */
  previewOpen: boolean;
  /** プレビューの実行状態（開いていない・まだ始めていないなら null）。 */
  runtime: RuntimeState | null;
  /**
   * runtime がデータを取った時点の project.data（参照で比べる）。プレビューはサンプルデータの写しで動くので、
   * 写した後にサンプルデータが変わったことを、これとの違いで知る（state/preview-sync.ts）。
   */
  previewBase: PreviewData | null;
  /**
   * 区画のデータをサンプルデータにした（昇格した）ときに、置き換えられたほうのサンプルデータ
   * （昇格を元に戻したことを見分ける。state/preview-sync.ts の PreviewLink.prior）。
   */
  previewPrior: PreviewData | null;
  /**
   * 最初の画面から始めたまま、区画でまだ何も操作していないか（していなければ、画面を作った・消したときに始め直せる）。
   * 「データをリセット」は操作に数えない（画面を動かさない）。
   */
  previewUntouched: boolean;
  /** 区画の直前の操作で失敗したアクションの文（帯で出す。空なら出さない。次の操作がうまくいけば空に戻る）。 */
  previewFailure: readonly string[];
  /** ログのタブを開いていない間に失敗が記録されたか（ログのボタンとタブの印。ログを開くと消える）。 */
  previewUnread: boolean;
  /**
   * プレビュー区画の幅（px）。利用者が仕切りで決めた値をそのまま持つ。
   * 今の窓に合わせて収めるのは表示のとき（preview-width.ts の clampPreviewWidth）。ファイルには書かない。
   */
  previewWidth: number;
  /**
   * 画面ビューの左の列（一覧と木）と右の列（部品・画面の設定）の幅（px）。利用者が仕切りで決めた値をそのまま持つ。
   * 今の窓に合わせて収めるのは表示のとき（screen-columns.ts）。ファイルには書かない。
   */
  outlineWidth: number;
  inspectorWidth: number;
  /** 画面ビューの右の列で、畳んでいる区分（panel-sections.ts）。ファイルには書かない。 */
  closedSections: readonly PanelSection[];
  /** 画面ビューの木で、畳んでいる Box（画面・ダイアログの id → 部品の id）。ファイルには書かない。 */
  closedNodes: Readonly<Record<string, readonly string[]>>;
  /**
   * 画面ビューの中央を「動かす」にしているか（false = 「選ぶ」）。
   * 「選ぶ」の間は、中央を押すとその部品を選ぶ。「動かす」の間は、アプリとして動く。
   */
  running: boolean;
  /**
   * 画面ビューの中央に、動かしたアプリ（runtime）を出しているか。false の間は、開いている画面を開いた直後の状態を出す
   * （state/canvas.ts）。「動かす」にすると入り、「選ぶ」に戻しても、そのまま残る（動かした状態で、部品を選んで直せる）。
   */
  canvasLive: boolean;
  /** 「表示するデータ」で選んだレコード（選んだ画面・ダイアログの分だけ）。 */
  samples: SampleChoices;
  /**
   * 画面ビューで最後に開いていた画面・部品（selection とは別。ほかのビューで別のものを選んでも残る）。
   * 画面ビューにいる間の選択と、画面ビューへ切り替えたときの選択で書き換える。開く場所は screen-place.ts が決める
   * （画面ビューへ入るときは placeOnEnter: 同じ画面・ダイアログを選んで戻っただけなら、選んでいた部品を残す）。
   * 画面・ダイアログの id が変わったら、新しい id へ付け替える（changed）。
   */
  screenPlace: ScreenPlace | null;
  /**
   * 区画の「部品を選ぶ」が入か。入の間は、区画の中を押してもアクションを走らせず、その位置の部品を画面ビューで選ぶ。
   */
  picking: boolean;

  /** 編集操作を適用する（Undo できる）。操作が Error を投げたら何も変えずに通知に出し、false を返す。 */
  edit: (label: string, recipe: Recipe) => boolean;
  undo: () => void;
  redo: () => void;
  /** 履歴をまとめて動かす（負 = 元に戻す・正 = やり直す）。無い所まで来たら、そこで止まる。 */
  stepHistory: (steps: number) => void;
  /** プロジェクトを入れ替える（新規・開く）。履歴は消す。渡したプロジェクトは、その場で凍る（frozen）。 */
  replaceProject: (project: Project, file: FileInfo | null, options?: { dirty?: boolean }) => void;
  markSaved: (file: FileInfo) => void;
  setView: (view: ViewId) => void;
  select: (selection: Selection) => void;
  setNotice: (notice: Notice | null) => void;
  /** 未保存の変更があれば確かめてから実行する。 */
  confirmDiscard: (text: string, okLabel: string, onOk: () => void) => void;
  /** 確かめてから実行する（削除など）。 */
  requestConfirm: (text: string, okLabel: string, onOk: () => void) => void;
  closeConfirm: () => void;
  setOverlay: (overlay: Overlay | null) => void;
  /** 「探して開く」で選んだものを覚える。 */
  rememberItem: (id: string) => void;
  /** 使われている所を、下のパネルに出す。 */
  showReferences: (target: ReferenceTarget) => void;
  /** 下のパネルのタブを開く（null で閉じる）。 */
  openPanel: (tab: PanelTab | null) => void;
  /** 下のパネルのタブを開く。そのタブがもう開いていれば閉じる。 */
  togglePanel: (tab: PanelTab) => void;
  /** 下のパネルの高さを決める（利用者の選択として覚える。null で、決めていない = 既定の高さに戻す）。 */
  setPanelHeight: (height: number | null) => void;
  setAutosave: (result: AutosaveResult) => void;
  setFieldGoal: (goal: IssuePath | null) => void;
  /** プレビューを開閉する。開くときにまだ始めていなければ最初の画面から始める。 */
  togglePreview: (open?: boolean) => void;
  /** プレビューの状態を置き換える（イベントの実行結果）。その操作で失敗が記録されていれば、帯と印に出す。 */
  setRuntime: (runtime: RuntimeState) => void;
  /** 最初の画面からやり直す。 */
  restartPreview: () => void;
  /** プレビューで変えたデータを、今のサンプルデータに戻す（選択も外れる。画面はそのまま）。 */
  resetPreviewData: () => void;
  /** プレビューのデータを、今のサンプルデータに置き換える（画面・選択・入力中の値は残す）。 */
  reloadPreviewData: () => void;
  /** 失敗の帯を消す。 */
  dismissPreviewFailure: () => void;
  /** プレビュー区画の幅を決める（利用者の選択として覚える）。 */
  setPreviewWidth: (width: number) => void;
  /** 画面ビューの左・右の列の幅を決める（利用者の選択として覚える）。 */
  setScreenColumns: (width: Partial<Pick<EditorState, "outlineWidth" | "inspectorWidth">>) => void;
  /** 右の列の区分を、開く・畳む（利用者の選択として覚える）。 */
  setSectionOpen: (section: PanelSection, open: boolean) => void;
  /** 画面ビューの木の Box を、開く・畳む。 */
  setNodesOpen: (container: string, nodes: readonly string[], open: boolean) => void;
  /** 区画の「部品を選ぶ」を入・切にする。 */
  setPicking: (on: boolean) => void;
  /**
   * 画面ビューの中央を「動かす」・「選ぶ」にする。見えているものは変えない: 動かした状態が残っていれば、その続き。
   * 残っていなければ、開いている画面を開いた直後の状態から始める。
   */
  setRunning: (on: boolean) => void;
  /** 中央を、開いている画面を開いた直後の状態に戻す（動かして変えたデータも）。動かしている間は、そこから動かし直す。 */
  restartCanvas: () => void;
  /**
   * 中央での操作（部品のイベント・戻る・編集中の画面に戻る）の結果を入れる。`from` は、操作する前の状態
   * （まだ動かしていない画面の欄にキーボードで打ったときは、開いた直後の状態から始まる）。
   */
  operateCanvas: (from: RuntimeState, next: RuntimeState) => void;
  /** 「表示するデータ」を選ぶ（中央は、そのレコードで開いた直後の状態になる）。 */
  setSample: (container: string, key: string) => void;
  /**
   * その画面・ダイアログからプレビューを始める（区画が閉じていれば開く）。
   * ダイアログなら、下の画面なしでダイアログだけを開く。
   */
  startPreviewAt: (container: string, params?: Readonly<Record<string, unknown>>) => void;
  /**
   * 画面ビューを開いて、その画面・ダイアログ（と部品）を選ぶ。
   * 部品を渡さず、最後に開いていた場所が同じ画面なら、そのとき選んでいた部品を選び直す（placeOnEnter）。
   */
  openInScreenView: (container: string, node?: string) => void;
  /** その場所を開く（ビュー・選ぶもの・パネルが移る欄）。 */
  goTo: (place: Place) => void;
}

/**
 * 今見えているプレビュー（画面ビューでは中央、ほかのビューでは区画）が出しているアプリ。
 * 出していない（画面ビューの中央が、まだ動かしていない・区画を閉じている）なら null。
 */
export function shownApp(
  s: Pick<EditorState, "view" | "canvasLive" | "previewOpen" | "runtime">,
): RuntimeState | null {
  return (s.view === "screen" ? s.canvasLive : s.previewOpen) ? s.runtime : null;
}

export type EditorStore = StoreApi<EditorState>;

/** ストアの最初の状態。表示の好み（UiPrefs）は、ブラウザに覚えていたもの。 */
export interface InitialState extends UiPrefs {
  /** 最初のプロジェクト。渡したものは、その場で凍る（frozen）。 */
  project: Project;
  file?: FileInfo | null;
  dirty?: boolean;
  view?: ViewId;
  notice?: Notice | null;
}

/** 「探して開く」で覚えておく数。 */
const RECENT_LIMIT = 5;

/** 失敗なし（同じ配列を使い回して、失敗が無い間に区画を描き直させない）。 */
const NO_FAILURE: readonly string[] = [];

/** プレビューをまだ始めていないときの状態。 */
const NOT_BEGUN = {
  runtime: null,
  previewBase: null,
  previewPrior: null,
  previewUntouched: false,
  previewFailure: NO_FAILURE,
  previewUnread: false,
} satisfies Partial<EditorState>;

/** プレビューを始めた・始め直したときの状態（どのデータから始めたかを覚え、前の失敗の帯と印は消す）。 */
function begun(project: Project, runtime: RuntimeState, untouched: boolean) {
  return {
    ...NOT_BEGUN,
    runtime,
    previewBase: project.data,
    previewUntouched: untouched,
  } satisfies Partial<EditorState>;
}

/**
 * プロジェクトが 1 手変わった（編集・元に戻す・やり直す）ときに入れ替える状態。検証だけは、動かし終わった後で 1 回する。
 * 同じ set の中で、区画の実行状態にも追いかけさせる（preview-sync.ts。区画を閉じている間の編集もここで拾う）。
 */
function moved(s: EditorState, r: { project: Project; history: History }) {
  const link = followProject(
    {
      runtime: s.runtime,
      base: s.previewBase,
      untouched: s.previewUntouched,
      prior: s.previewPrior,
    },
    r.project,
    s.project.data,
  );
  // 画面・ダイアログの id が変わった（フローのパネルでの変更と、その元に戻す・やり直す）: 選択と、画面ビューが覚えた場所は
  // 古い id を指したままになるので、新しい id へ付け替える（付け替えないと、画面ビューが先頭の画面を開く）
  const renamed = renamedContainer(s.project, r.project);
  // 画面ビューの中央で動かしている画面が無くなった（元に戻すで、作る前に戻ったなど）: 編集中の画面の表示へ戻る
  const lost = s.canvasLive && link.runtime !== null && lostFrame(r.project, link.runtime);
  return {
    project: r.project,
    history: r.history,
    dirty: true,
    runtime: link.runtime && followState(link.runtime, s.project.state, r.project.state),
    previewBase: link.base,
    previewPrior: link.prior ?? null,
    previewUntouched: link.untouched,
    references: targetAfterEdit(s.references, s.project, r.project),
    ...(lost && { canvasLive: false, running: false }),
    ...(renamed && {
      selection: selectionAfterRename(s.selection, renamed),
      screenPlace: placeAfterRename(s.screenPlace, renamed),
      closedNodes: { ...s.closedNodes, [renamed.to]: s.closedNodes[renamed.from] ?? [] },
    }),
  } satisfies Partial<EditorState>;
}

/**
 * ストアに入れるプロジェクトを、深く凍らせる（その場で凍らせて、同じものを返す）。
 *
 * プロジェクトを変えるのは edit だけ（履歴・未保存の印・検証はそこで付く）。編集した後のプロジェクトは immer が凍らせているが、
 * 読み込んだばかりのもの（起動・開く・新規・題材）は凍っていない。そのまま式を評価すると、配列をその場で書き換える式
 * （`{{ data.Device.sort(…) }}` など。式の検査 = node-check と、プレビュー）が、画面を開いただけでサンプルデータを
 * 並べ替える（履歴にも未保存の印にも出ないまま、保存するファイルが変わる）。
 * 入口で凍らせておけば、書き換えは例外になって、式の誤りとして見える（最初の編集の前でも後でも、同じ結果になる）。
 */
function frozen(project: Project): Project {
  return freeze(project, true);
}

export function createEditorStore(initial: InitialState): EditorStore {
  const first = frozen(initial.project);
  const store = createStore<EditorState>()((set, get) => ({
    project: first,
    issues: projectIssues(first),
    history: EMPTY_HISTORY,
    lastStep: null,
    file: initial.file ?? null,
    dirty: initial.dirty ?? false,
    autosave: null,
    view: initial.view ?? "er",
    selection: null,
    notice: initial.notice ?? null,
    confirm: null,
    overlay: null,
    recentItems: [],
    references: null,
    panelTab: initial.panelTab ?? null,
    panelHeight: initial.panelHeight ?? null,
    fieldGoal: null,
    previewOpen: false,
    ...NOT_BEGUN,
    previewWidth: initial.previewWidth ?? PREVIEW_WIDTH_DEFAULT,
    outlineWidth: initial.outlineWidth ?? OUTLINE_WIDTH_DEFAULT,
    inspectorWidth: initial.inspectorWidth ?? INSPECTOR_WIDTH_DEFAULT,
    closedSections: initial.closedSections ?? [],
    closedNodes: {},
    running: false,
    canvasLive: false,
    samples: {},
    screenPlace: null,
    picking: false,

    edit: (label, recipe) => {
      const { project, history } = get();
      let r: ReturnType<typeof applyEdit>;
      try {
        r = applyEdit(project, history, label, recipe);
      } catch (e) {
        set({
          notice: { kind: "error", text: `${label}できませんでした: ${(e as Error).message}` },
        });
        return false;
      }
      if (!r) return true;
      set({ ...moved(get(), r), issues: projectIssues(r.project), lastStep: null });
      return true;
    },
    undo: () => get().stepHistory(-1),
    redo: () => get().stepHistory(1),
    stepHistory: (steps) => {
      const dir = steps < 0 ? "undo" : "redo";
      let now = get();
      let lastStep: HistoryStep | null = null;
      // 区画の追いかけ・id の付け替えは 1 手ずつ（途中の形を見て決めるため）
      for (let count = 1; count <= Math.abs(steps); count++) {
        const r = (dir === "undo" ? undo : redo)(now.project, now.history);
        if (!r) break;
        now = { ...now, ...moved(now, r) };
        lastStep = { dir, count, label: r.entry.label, place: r.entry.place };
      }
      if (lastStep) set({ ...now, issues: projectIssues(now.project), lastStep });
    },
    replaceProject: (loaded, file, options = {}) => {
      const project = frozen(loaded);
      set({
        project,
        issues: projectIssues(project),
        history: EMPTY_HISTORY,
        lastStep: null,
        file,
        dirty: options.dirty ?? false,
        selection: null,
        confirm: null,
        references: null,
        ...(get().previewOpen ? begun(project, start(project), true) : NOT_BEGUN),
        running: false,
        canvasLive: false,
        samples: {},
        screenPlace: null,
        closedNodes: {},
        picking: false,
      });
    },
    markSaved: (file) => set({ file, dirty: false }),
    setView: (view) =>
      set((s) => {
        if (view !== "screen") return { view };
        const screenPlace = placeOnEnter(s.project, s.selection, s.screenPlace);
        return { view, screenPlace, ...canvasOpens(s, screenPlace) };
      }),
    select: (selection) =>
      set((s) => {
        if (s.view !== "screen") return { selection };
        const screenPlace = remembered(s, selection);
        return { selection, screenPlace, ...canvasOpens(s, screenPlace) };
      }),
    setNotice: (notice) => set({ notice }),
    confirmDiscard: (text, okLabel, onOk) => {
      if (!get().dirty) onOk();
      else set({ confirm: { text, okLabel, onOk } });
    },
    requestConfirm: (text, okLabel, onOk) => set({ confirm: { text, okLabel, onOk } }),
    closeConfirm: () => set({ confirm: null }),
    setOverlay: (overlay) => set({ overlay }),
    rememberItem: (id) =>
      set((s) => ({
        recentItems: [id, ...s.recentItems.filter((x) => x !== id)].slice(0, RECENT_LIMIT),
      })),
    showReferences: (references) => {
      set({ references });
      get().openPanel("references");
    },
    openPanel: (panelTab) =>
      set((s) => ({ panelTab, previewUnread: panelTab === "log" ? false : s.previewUnread })),
    togglePanel: (tab) => get().openPanel(get().panelTab === tab ? null : tab),
    setPanelHeight: (height) => {
      if (height === null) set({ panelHeight: null });
      else if (Number.isFinite(height)) set({ panelHeight: Math.round(height) });
    },
    setAutosave: (autosave) => set({ autosave }),
    setFieldGoal: (fieldGoal) => set({ fieldGoal }),
    togglePreview: (open) => {
      const s = get();
      const next = open ?? !s.previewOpen;
      // 閉じても実行状態は残す（開き直すと続きから。下のパネルのログも、そのまま読める）
      if (!next) set({ previewOpen: false });
      else if (s.runtime) set({ previewOpen: true });
      else set({ previewOpen: true, ...begun(s.project, start(s.project), true) });
    },
    setRuntime: (runtime) =>
      set((s) => {
        const failed = s.runtime ? newFailures(s.runtime, runtime) : [];
        return {
          runtime,
          previewBase: baseAfterOperation(
            { runtime: s.runtime, base: s.previewBase },
            runtime,
            s.project.data,
          ),
          previewUntouched: false,
          previewFailure: failed.length > 0 ? failed : NO_FAILURE,
          previewUnread: s.previewUnread || (failed.length > 0 && s.panelTab !== "log"),
        };
      }),
    restartPreview: () => set((s) => begun(s.project, start(s.project), true)),
    resetPreviewData: () =>
      set((s) =>
        s.runtime
          ? {
              // 画面は動かさないので、「まだ何も操作していない」はそのまま（最初の画面の作成・id の変更に付いていける）
              runtime: resetData(s.project, s.runtime),
              previewBase: s.project.data,
              previewPrior: null,
              previewFailure: NO_FAILURE,
            }
          : {},
      ),
    reloadPreviewData: () =>
      set((s) =>
        s.runtime
          ? {
              runtime: { ...s.runtime, data: s.project.data },
              previewBase: s.project.data,
              previewPrior: null,
            }
          : {},
      ),
    dismissPreviewFailure: () => set({ previewFailure: NO_FAILURE }),
    setPreviewWidth: (width) => {
      if (Number.isFinite(width)) set({ previewWidth: Math.round(width) });
    },
    setScreenColumns: (width) =>
      set(
        Object.fromEntries(
          Object.entries(width).flatMap(([k, v]) =>
            Number.isFinite(v) ? [[k, Math.round(v)]] : [],
          ),
        ),
      ),
    setSectionOpen: (section, open) => set((s) => sections(s.closedSections, section, open)),
    setNodesOpen: (container, nodes, open) =>
      set((s) => {
        const others = (s.closedNodes[container] ?? []).filter((id) => !nodes.includes(id));
        return {
          closedNodes: { ...s.closedNodes, [container]: open ? others : [...others, ...nodes] },
        };
      }),
    setPicking: (on) => set({ picking: on }),
    setRunning: (on) =>
      set((s) => {
        if (!on || (s.canvasLive && s.runtime)) return { running: on };
        const runtime = opening(s);
        return runtime
          ? { running: true, canvasLive: true, ...begun(s.project, runtime, false) }
          : {};
      }),
    restartCanvas: () =>
      set((s) => {
        const runtime = s.running ? opening(s) : undefined;
        return runtime ? begun(s.project, runtime, false) : { canvasLive: false };
      }),
    operateCanvas: (from, next) => {
      if (!get().canvasLive) set((s) => ({ canvasLive: true, ...begun(s.project, from, false) }));
      get().setRuntime(next);
    },
    setSample: (container, key) =>
      set((s) => ({ samples: { ...s.samples, [container]: key }, canvasLive: false })),
    startPreviewAt: (container, params) =>
      set((s) => ({
        previewOpen: true,
        ...begun(s.project, startAt(s.project, container, params), false),
      })),
    openInScreenView: (container, node) =>
      set((s) => {
        const asked: Selection =
          node === undefined
            ? { kind: "container", id: container }
            : { kind: "node", container, node };
        // 頼まれた場所は必ず場所を指すので、返るのはその画面・ダイアログ（と、残す部品）
        const place = placeOnEnter(s.project, asked, s.screenPlace) ?? { container };
        const selection: Selection =
          place.node === undefined
            ? { kind: "container", id: place.container }
            : { kind: "node", container: place.container, node: place.node };
        return { view: "screen", selection, screenPlace: place, ...canvasOpens(s, place) };
      }),
    goTo: ({ view, selection, goal }) => {
      // 画面ビューの場所は、ビュー・選択・画面ビューが覚える場所を 1 回で替える（どのビューからでも、そこが開く）
      if (view === "screen" && selection?.kind === "node")
        get().openInScreenView(selection.container, selection.node);
      else if (view === "screen" && selection?.kind === "container") {
        get().openInScreenView(selection.id);
        // 画面そのものの欄（パラメータ・state）へ移るなら、前に選んでいた部品を残さない（画面の設定を出す）
        if (goal) get().select(selection);
      } else {
        get().setView(view);
        get().select(selection);
      }
      const section = goal && view === "screen" ? goalSection(goal) : undefined;
      set((s) => ({
        fieldGoal: goal ?? null,
        // 行き先の欄が畳んだ区分にあれば、開いておく（隠れた欄には、フォーカスを移せない）
        ...(section && sections(s.closedSections, section, true)),
      }));
    },
  }));
  // 相手のあるお知らせ（about）を、その相手が変わったら消す。消すのはここ 1 か所:
  // 同じお知らせが出たままでプロジェクトが変わったら（編集・元に戻す・やり直し・入れ替え）、
  // 言っている状態はもう無い（直した後も「書き出せません」が残ると、まだ直っていないように読める）。
  // 区画のデータについてのお知らせは、区画のデータが変わっても（読み直す・データをリセット・区画での操作）消す。
  // プロジェクトと同時に出たお知らせ（お知らせが入れ替わった）は、今の状態についての知らせなので消さない
  store.subscribe((state, prev) => {
    const notice = state.notice;
    if (!notice?.about || notice !== prev.notice) return;
    const changed =
      state.project !== prev.project ||
      (notice.about === "preview-data" && state.runtime?.data !== prev.runtime?.data);
    if (changed) store.setState({ notice: null });
  });
  return store;
}

/** 区分を開いた・畳んだ後の、畳んでいる区分（変わらなければ、何も変えない）。 */
function sections(
  closed: readonly PanelSection[],
  section: PanelSection,
  open: boolean,
): Pick<EditorState, "closedSections"> | Record<string, never> {
  if (closed.includes(section) !== open) return {};
  return {
    closedSections: open ? closed.filter((s) => s !== section) : [...closed, section],
  };
}

/** 行き先の欄（画面ビューの部品・画面から先の path）がある区分（区分に入らない欄なら undefined）。 */
function goalSection(goal: IssuePath): PanelSection | undefined {
  const [head, name] = goal;
  if (head === "params" || head === "state") return head;
  return head === "events" && name === "mount" ? "mount" : sectionOf(fieldOf(goal));
}

/** 画面ビューで開いている画面・ダイアログを、「表示するデータ」で開いた直後の実行状態。 */
function opening(
  s: Pick<EditorState, "project" | "selection" | "screenPlace" | "samples">,
): RuntimeState | undefined {
  const place = resolveScreenPlace(s.project, s.selection, s.screenPlace);
  return place && openingRuntime(s.project, place.container, s.samples);
}

/**
 * 画面ビューで画面・ダイアログ（とその部品）を開いたときに、中央に出すもの。
 *
 * - 「動かす」の間は、アプリに触らない（一覧・木・パネルは、動かしたまま使える）。
 * - 「選ぶ」の間は、選んだ画面を中央に出す: 動かした状態がその画面を持っていれば、そこまで戻した続き。無ければ、開いた直後の状態。
 * - ほかのビューから来たときは、区画で（または前に中央で）動かしていたアプリが、その画面を出しているときだけ、その続きを出す。
 *   まだ何も操作していなければ、開いた直後と同じなので、続きにはしない。
 */
function canvasOpens(s: EditorState, place: ScreenPlace | null): Partial<EditorState> {
  const container = place?.container ?? resolveScreenPlace(s.project, s.selection, null)?.container;
  if (s.running || container === undefined) return {};
  const shown = showsNow(s.runtime, container);
  if (s.view !== "screen")
    return { canvasLive: shown && !s.previewUntouched && (s.canvasLive || s.previewOpen) };
  if (!s.canvasLive || shown) return {};
  const back = s.runtime && backTo(s.runtime, container);
  return back ? { runtime: back, previewFailure: NO_FAILURE } : { canvasLive: false };
}

/** 選択が画面ビューの場所を指していればそこを、指していなければ今覚えている場所を返す。 */
function remembered(
  state: Pick<EditorState, "project" | "screenPlace">,
  selection: Selection,
): ScreenPlace | null {
  return placeOfSelection(state.project, selection) ?? state.screenPlace;
}

export const EditorContext = createContext<EditorStore | null>(null);

export function useEditorStore(): EditorStore {
  const store = useContext(EditorContext);
  if (!store) throw new Error("EditorContext がありません");
  return store;
}

export function useEditor<T>(selector: (state: EditorState) => T): T {
  return useStore(useEditorStore(), selector);
}

/**
 * 画面ビューで開く場所（選択 → 最後に開いていた場所 → 先頭の画面の順。screen-place.ts）。
 * 画面ビューと、区画の選択の枠が、同じ場所を読むために使う。
 */
export function useScreenPlace(): ScreenPlace | undefined {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const remembered = useEditor((s) => s.screenPlace);
  return useMemo(
    () => resolveScreenPlace(project, selection, remembered),
    [project, selection, remembered],
  );
}
