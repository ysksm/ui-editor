import type { Severity } from "@ui-editor/poc-model";
import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  clampPanelHeight,
  defaultPanelHeight,
  PANEL_TABS,
  panelHeightRange,
  type PanelTab,
} from "../../state/panel-size";
import { useEditor } from "../../state/store";
import { Splitter } from "../Splitter";
import { HistoryList } from "./HistoryList";
import { IssuesPanel } from "./IssuesPanel";
import { LogList } from "./LogList";
import { ReferencesList } from "./ReferencesList";
import { focusPanelOpener, PANEL_ID } from "./panel-focus";

const LABELS: Record<PanelTab, string> = {
  issues: "問題",
  log: "ログ",
  history: "履歴",
  references: "使われている所",
};
const FILTERS: Record<Severity | "all", string> = {
  all: "すべて",
  error: "エラー",
  warning: "警告",
};
const BODY_ID = `${PANEL_ID}-body`;
const tabId = (tab: PanelTab) => `${PANEL_ID}-tab-${tab}`;

/**
 * 下のパネル（FR-PRJ-02・FR-RUN-06・FR-PRJ-04）。検証の結果・プレビューのログ・編集の履歴・使われている所を、
 * タブで切り替える。開くのは、ステータスバーの検証の件数・ヘッダーの「履歴」・プレビューの「ログ」・
 * ER とフローのパネルの「使われている所」・「探して開く」。高さは上端の仕切りで変える。
 * 開いているタブと高さは、ブラウザに覚える（ui-prefs.ts）。
 */
export function BottomPanel() {
  const tab = useEditor((s) => s.panelTab);
  return tab && <OpenPanel tab={tab} />;
}

function OpenPanel({ tab }: { tab: PanelTab }) {
  const openPanel = useEditor((s) => s.openPanel);
  const chosen = useEditor((s) => s.panelHeight);
  const setPanelHeight = useEditor((s) => s.setPanelHeight);
  const [filter, setFilter] = useState<Severity | "all">("all");
  const [ref, appHeight] = useParentHeight<HTMLElement>();
  // 決めた高さ（ストア）は書き換えず、表示のときに今の窓へ収める（窓を広げれば元の高さに戻る）
  const range = panelHeightRange(appHeight);
  const height = clampPanelHeight(chosen, appHeight);
  const initial = defaultPanelHeight(appHeight);

  /** タブの上の矢印キー: 隣のタブを開いて、フォーカスも移す（WAI-ARIA の tabs）。 */
  const onTabKey = (e: KeyboardEvent<HTMLElement>) => {
    const i = PANEL_TABS.indexOf(tab);
    const n = PANEL_TABS.length;
    const to =
      e.key === "ArrowRight"
        ? PANEL_TABS[(i + 1) % n]
        : e.key === "ArrowLeft"
          ? PANEL_TABS[(i - 1 + n) % n]
          : e.key === "Home"
            ? PANEL_TABS[0]
            : e.key === "End"
              ? PANEL_TABS[n - 1]
              : undefined;
    if (!to) return;
    e.preventDefault();
    openPanel(to);
    document.getElementById(tabId(to))?.focus();
  };

  return (
    <section
      className="bottom-panel"
      id={PANEL_ID}
      aria-label="下のパネル"
      ref={ref}
      style={{ height }}
    >
      <Splitter
        side="bottom"
        className="panel-resizer"
        label="下のパネルの高さ"
        title="ドラッグでパネルの高さを変える（↑/↓ キーでも。ダブルクリックで既定の高さ）"
        controls={PANEL_ID}
        size={height}
        min={range.min}
        max={range.max}
        initial={initial}
        onResize={(next) => {
          const to = clampPanelHeight(next, appHeight);
          // 既定の高さにしたら、決めていないことに戻す（窓の高さを変えたら、既定の高さも付いてくるように）
          if (next === initial) setPanelHeight(null);
          // 高さが動かない操作（上限での ↑ など）では、決めた高さを書き換えない
          else if (to !== height) setPanelHeight(to);
        }}
      />
      <div className="panel-head">
        <div role="tablist" aria-label="下のパネルのタブ" onKeyDown={onTabKey}>
          {PANEL_TABS.map((t) => (
            <button
              key={t}
              id={tabId(t)}
              role="tab"
              aria-selected={t === tab}
              aria-controls={t === tab ? BODY_ID : undefined}
              tabIndex={t === tab ? 0 : -1}
              onClick={() => openPanel(t)}
            >
              {LABELS[t]} <TabCount tab={t} />
            </button>
          ))}
        </div>
        {tab === "issues" && (
          <div className="panel-tools" role="group" aria-label="問題の絞り込み">
            {(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {FILTERS[f]}
              </button>
            ))}
          </div>
        )}
        <button
          className="link close"
          aria-label="下のパネルを閉じる"
          title="下のパネルを閉じる（下端の検証の件数・上の「履歴」・プレビューの「ログ」で、また開く）"
          onClick={(e) => {
            openPanel(null);
            // キーボードで閉じたら（click の detail が 0）、開いたボタンへ戻す
            if (e.detail === 0) focusPanelOpener();
          }}
        >
          ×
        </button>
      </div>
      <div className="panel-body" id={BODY_ID} role="tabpanel" aria-labelledby={tabId(tab)}>
        {tab === "issues" ? (
          <IssuesPanel filter={filter} />
        ) : tab === "log" ? (
          <LogList />
        ) : tab === "history" ? (
          <HistoryList />
        ) : (
          <ReferencesList />
        )}
      </div>
    </section>
  );
}

/** タブに添える件数。ログを見ていない間に失敗が記録されたら、印を付ける。 */
function TabCount({ tab }: { tab: PanelTab }): ReactNode {
  const errors = useEditor((s) => s.issues.some((i) => i.severity === "error"));
  const unread = useEditor((s) => s.previewUnread);
  const count = useEditor((s) =>
    tab === "issues"
      ? s.issues.length
      : tab === "log"
        ? (s.runtime?.log.length ?? 0)
        : tab === "history"
          ? s.history.past.length + s.history.future.length
          : 0,
  );
  const tone =
    tab === "issues" ? (errors ? " error" : " warning") : tab === "log" && unread ? " unread" : "";
  // 0 件でも場所は取っておく（押している最中に件数が付いて、隣のボタンが動かないように）
  return <span className={count ? `tab-count${tone}` : "tab-count none"}>{count || ""}</span>;
}

/** 置かれている所（エディタ全体）の高さ（px）を測って追う。レイアウトの無い環境（単体テスト）では 0 のまま。 */
function useParentHeight<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    const measure = () => setHeight(el.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, height];
}
