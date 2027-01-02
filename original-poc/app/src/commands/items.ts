import { listRecords } from "@ui-editor/poc-datastore";
import { containers, walkNodes, type Node, type ReferenceTarget } from "@ui-editor/poc-model";
import { flushSync } from "react-dom";
import { openPanelHere } from "../components/panel/panel-focus";
import { focusCanvasMode, focusPreviewPane } from "../preview/pane-focus";
import { fileActions } from "../state/file-actions";
import { entryText } from "../state/history";
import { resolveScreenPlace } from "../state/screen-place";
import { VIEWS, type EditorStore, type Place, type ViewId } from "../state/store";
import { addEntityTo } from "../views/er/add-entity";
import { addContainerTo } from "../views/flow/add-container";
import { nodeSummary } from "../views/screen/outline";
import { focusOutline } from "../views/screen/outline-focus";
import { searchScore, searchTerms, type SearchText } from "./search";
import type { ShortcutId } from "./shortcuts";

export type PaletteKind =
  "screen" | "dialog" | "entity" | "data" | "command" | "node" | "field" | "usage";

/** 「探して開く」の 1 行。 */
export interface PaletteItem {
  /** 最近使ったものとして覚える名前。 */
  id: string;
  kind: PaletteKind;
  label: string;
  /** 名前の後ろに薄く出すもの（id・部品の種類と文言）。引く相手にもなる。 */
  sub?: string | undefined;
  /** 右端に薄く出すもの（置き場所）。引く相手にもなる（名前より軽い）。 */
  where?: string | undefined;
  /** 出さないが、引く相手になる語。 */
  words?: readonly string[];
  shortcut?: ShortcutId;
  /** 打ったときだけ出す（属性・ほかの画面の部品・使われている所）。 */
  deep?: boolean;
  /** 選んだときの動き（「探して開く」を閉じた後に呼ぶ）。 */
  run: () => void;
}

export interface PaletteSection {
  label: string;
  items: PaletteItem[];
}

/** 「探して開く」で引けるもののすべて（並びは、同じくらい合うときの順）と、今の画面・ダイアログの名前。 */
export interface PaletteIndex {
  items: PaletteItem[];
  here: string | undefined;
}

export function paletteIndex(store: EditorStore): PaletteIndex {
  const { project, selection, screenPlace } = store.getState();
  const go = (place: Place) => () => {
    flushSync(() => store.getState().goTo(place));
    focusOpened(place.view);
  };
  const usage = (id: string, name: string, target: ReferenceTarget): PaletteItem => ({
    id: `usage:${id}`,
    kind: "usage",
    label: `${name}の使われている所`,
    where: "下のパネル",
    words: [name, id, "参照"],
    deep: true,
    run: () => openPanelHere(() => store.getState().showReferences(target)),
  });

  const all = containers(project);
  const here = resolveScreenPlace(project, selection, screenPlace)?.container;
  const screens = all.map(({ kind, container: c }): PaletteItem => ({
    id: `container:${c.id}`,
    kind,
    label: c.name,
    sub: c.id,
    words: "path" in c && c.path ? [c.path] : [],
    run: go({ view: "screen", selection: { kind: "container", id: c.id } }),
  }));
  const entities = project.entities.flatMap((e): PaletteItem[] => [
    {
      id: `entity:${e.id}`,
      kind: "entity",
      label: e.name,
      sub: e.id,
      where: "ER 図",
      run: go({ view: "er", selection: { kind: "entity", id: e.id } }),
    },
    {
      id: `data:${e.id}`,
      kind: "data",
      label: e.name,
      sub: e.id,
      where: `データ ${listRecords(project, project.data, e.id).length} 件`,
      run: go({ view: "data", selection: { kind: "data", entity: e.id } }),
    },
  ]);
  const fields = project.entities.flatMap((e) =>
    e.fields.map((f): PaletteItem => ({
      id: `field:${e.id}.${f.id}`,
      kind: "field",
      label: f.name ?? f.id,
      sub: f.name ? f.id : undefined,
      where: `${e.name} の属性`,
      words: [`${e.id}.${f.id}`],
      deep: true,
      run: go({ view: "er", selection: { kind: "entity", id: e.id, field: f.id } }),
    })),
  );
  const nodes = all.flatMap(({ container: c }) => {
    const out: PaletteItem[] = [];
    if (c.root)
      walkNodes(c.root, [], (node: Node) => {
        out.push({
          id: `node:${c.id}:${node.id}`,
          kind: "node",
          label: node.id,
          sub: [node.type, nodeSummary(node)].filter(Boolean).join(" "),
          where: c.name,
          deep: c.id !== here,
          run: go({ view: "screen", selection: { kind: "node", container: c.id, node: node.id } }),
        });
      });
    return out;
  });
  const usages = [
    ...all.map(({ container: c }) => usage(c.id, c.name, { container: c.id })),
    ...project.entities.flatMap((e) => [
      usage(e.id, e.name, { entity: e.id }),
      ...e.fields.map((f) =>
        usage(`${e.id}.${f.id}`, `${e.name}.${f.name ?? f.id}`, { entity: e.id, field: f.id }),
      ),
    ]),
  ];
  return {
    items: [
      ...screens,
      ...entities,
      ...commands(store),
      ...nodes.filter((n) => !n.deep),
      ...fields,
      ...nodes.filter((n) => n.deep),
      ...usages,
    ],
    here: all.find((r) => r.container.id === here)?.container.name,
  };
}

/** 開いた場所へフォーカスを移す（画面ビューは木、ほかはパネルの見出し。属性ならその行の最初の欄）。 */
function focusOpened(view: ViewId): void {
  if (view === "screen") {
    focusOutline();
    return;
  }
  const at =
    document.querySelector<HTMLElement>(".field-row.selected input") ??
    document.querySelector<HTMLElement>(".main [data-place]");
  at?.focus();
}

/** 操作。今できないもの（元に戻すものが無い、など）は出さない。 */
function commands(store: EditorStore): PaletteItem[] {
  const s = store.getState();
  const files = fileActions(store);
  const { past, future } = s.history;
  const command = (
    id: string,
    label: string,
    words: string[],
    run: () => void,
    more: Partial<PaletteItem> = {},
  ): PaletteItem => ({ id: `command:${id}`, kind: "command", label, words, run, ...more });
  const panel = (id: string, label: string, words: string[], tab: "issues" | "log" | "history") =>
    command(id, label, words, () => openPanelHere(() => store.getState().openPanel(tab)), {
      where: "下のパネル",
    });
  /** 足したものが見える所を開く（図のビューにいれば、そのまま）。 */
  const addContainer = (kind: "screen" | "dialog") => () => {
    flushSync(() => addContainerTo(store, kind));
    const { selection, view } = store.getState();
    if (view !== "flow" && selection?.kind === "container")
      flushSync(() => store.getState().openInScreenView(selection.id));
    focusOpened(store.getState().view);
  };
  const inScreenView = s.view === "screen";
  const place = resolveScreenPlace(s.project, s.selection, s.screenPlace);
  const run = (on: boolean) => () => {
    flushSync(() => store.getState().setRunning(on));
    focusCanvasMode();
  };
  // 画面ビューでは中央で動かし、ほかのビューでは右の区画を開く（ヘッダーの「▶ プレビュー」と同じ）
  const preview = inScreenView
    ? s.running
      ? command("preview", "プレビューを「選ぶ」に戻す", ["preview", "止める"], run(false))
      : command("preview", "プレビューを動かす", ["preview", "実行", "run"], run(true))
    : s.previewOpen
      ? command("preview", "プレビューを閉じる", ["preview"], () =>
          store.getState().togglePreview(false),
        )
      : command("preview", "プレビューを開く", ["preview", "実行", "動かす"], () => {
          flushSync(() => store.getState().togglePreview(true));
          focusPreviewPane();
        });
  return [
    ...(inScreenView && !place ? [] : [preview]),
    command("save", "保存", ["save"], () => void files.save(false), { shortcut: "save" }),
    command("saveAs", "名前を付けて保存", ["save as"], () => void files.save(true), {
      shortcut: "saveAs",
    }),
    ...(past.length > 0
      ? [
          command("undo", "元に戻す", ["undo"], () => store.getState().undo(), {
            sub: entryText(past.at(-1)!),
            shortcut: "undo",
          }),
        ]
      : []),
    ...(future.length > 0
      ? [
          command("redo", "やり直す", ["redo"], () => store.getState().redo(), {
            sub: entryText(future[0]!),
            shortcut: "redo",
          }),
        ]
      : []),
    ...VIEWS.filter((v) => v.id !== s.view).map((v) =>
      command(`view:${v.id}`, `${v.label} ビューを開く`, ["view", "切り替え"], () =>
        store.getState().setView(v.id),
      ),
    ),
    panel("issues", "問題（検証の結果）を開く", ["エラー", "警告", "issues"], "issues"),
    panel("log", "プレビューのログを開く", ["log"], "log"),
    panel("history", "編集の履歴を開く", ["history"], "history"),
    command("add:screen", "画面を追加", ["add", "新しい画面"], addContainer("screen")),
    command("add:dialog", "ダイアログを追加", ["add", "新しいダイアログ"], addContainer("dialog")),
    command("add:entity", "エンティティを追加", ["add", "新しいエンティティ"], () => {
      flushSync(() => store.getState().setView("er"));
      flushSync(() => addEntityTo(store));
      focusOpened("er");
    }),
    ...(s.project.entities.length > 0
      ? [
          command("generate", "ER から画面を生成…", ["テンプレート", "generate"], () =>
            store.getState().setOverlay("generate"),
          ),
          command("seed", "サンプルデータを生成…", ["seed"], () =>
            store.getState().setOverlay("seed"),
          ),
        ]
      : []),
    ...(s.previewOpen && !inScreenView
      ? [
          command(
            "pick",
            s.picking ? "「部品を選ぶ」を切にする" : "「部品を選ぶ」を入にする",
            ["pick", "プレビュー"],
            () => store.getState().setPicking(!s.picking),
          ),
        ]
      : []),
    command("export", "コードを書き出す", ["export", "コード生成"], () => void files.exportCode()),
    command("new", "新規", ["new", "新しいプロジェクト"], files.newProject),
    command("open", "開く", ["open", "ファイルを開く"], files.open),
    command("example", "題材を開く", ["example", "サンプル"], files.openExample),
    command(
      "shortcuts",
      "ショートカットの一覧",
      ["キーボード", "keyboard", "ヘルプ"],
      () => store.getState().setOverlay("shortcuts"),
      { shortcut: "shortcuts" },
    ),
  ];
}

/** 何も打っていない間の組（最近使ったもの → 画面 → エンティティ → 操作 → 今の画面の部品）。 */
export function startSections(
  { items, here }: PaletteIndex,
  recent: readonly string[],
): PaletteSection[] {
  const shown = items.filter((i) => !i.deep);
  const of = (...kinds: PaletteKind[]) => shown.filter((i) => kinds.includes(i.kind));
  return [
    {
      label: "最近使ったもの",
      items: recent.flatMap((id) => items.find((i) => i.id === id) ?? []),
    },
    { label: "画面とダイアログ", items: of("screen", "dialog") },
    { label: "エンティティ", items: of("entity", "data") },
    { label: "操作", items: of("command") },
    { label: `「${here ?? ""}」の部品`, items: of("node") },
  ].filter((section) => section.items.length > 0);
}

/** 打った語をすべて含むものを、良く合う順に（使われている所は、それと分かる語を足したときに先に来ればよいので、軽く見る）。 */
export function searchItems({ items }: PaletteIndex, query: string): PaletteItem[] {
  const terms = searchTerms(query);
  return items
    .flatMap((item) => {
      const score = searchScore(terms, textsOf(item));
      return score === undefined
        ? []
        : [{ item, score: item.kind === "usage" ? score / 4 : score }];
    })
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}

const textsOf = (item: PaletteItem): SearchText[] => [
  { text: item.label, weight: 1 },
  { text: item.sub, weight: 0.9 },
  ...(item.words ?? []).map((text) => ({ text, weight: 0.85 })),
  { text: item.where, weight: 0.5 },
];
