import { useLayoutEffect, useRef } from "react";
import { entryValue, type HistoryEntry } from "../../state/history";
import { useEditor } from "../../state/store";
import { unlessEditorModal } from "../form/draft";

/**
 * 編集の履歴（FR-PRJ-04）。新しいものが上。行を押すと、その編集をした直後の時点へ移る
 * （元に戻す・やり直すを、そこまで続けて押したのと同じ。移った後も、上の行でやり直せる）。
 * 今の時点より後の行（やり直せる編集）は薄く出す。次に編集すると、薄い行は消える。
 */
export function HistoryList() {
  const { past, future, trimmed } = useEditor((s) => s.history);
  const stepHistory = useEditor((s) => s.stepHistory);
  const all = [...past, ...future];
  const now = past.length;
  const current = useRef<HTMLLIElement>(null);
  // 今の時点の行を、いつも見える所に置く（ショートカットで動かしたときも）
  useLayoutEffect(() => {
    // 返り値は捨てる（新しいブラウザでは Promise が返る。返すと、React が後始末の関数と取り違える）
    current.current?.scrollIntoView?.({ block: "nearest" });
  }, [now]);

  /** n 個目までの編集が済んだ時点の行（0 = いちばん古い時点）。 */
  const row = (n: number, entry?: HistoryEntry) => {
    const value = entry && entryValue(entry);
    return (
      <li key={n} ref={n === now ? current : undefined}>
        <button
          className={n > now ? "history-row undone" : "history-row"}
          aria-current={n === now ? "step" : undefined}
          title={n === now ? "今の時点" : n > now ? "ここまでやり直す" : "この時点に戻す"}
          onClick={unlessEditorModal(() => stepHistory(n - now))}
        >
          <span className="history-mark" aria-hidden="true">
            {n === now ? "▶" : ""}
          </span>
          <span className="history-label">
            {entry
              ? entry.label
              : trimmed
                ? "いちばん古い時点（これより前の編集は残していません）"
                : "開いたとき"}
          </span>
          {entry?.place && <span className="history-place muted">{entry.place}</span>}
          {value !== undefined && <span className="history-value muted">→ {value}</span>}
          {entry && (
            <time className="history-time muted" dateTime={new Date(entry.at).toISOString()}>
              {new Date(entry.at).toLocaleTimeString("ja-JP", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })}
            </time>
          )}
        </button>
      </li>
    );
  };

  if (all.length === 0)
    return <p className="muted">まだ編集していません。編集すると、ここから前の時点へ戻せます</p>;
  return (
    <ol className="history-list" aria-label="履歴" reversed>
      {all.map((entry, i) => row(i + 1, entry)).reverse()}
      {row(0)}
    </ol>
  );
}
