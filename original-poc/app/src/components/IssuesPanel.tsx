import type { Severity } from "@ui-editor/poc-model";
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { issuePlace } from "../state/issue-node";
import { issueTarget } from "../state/issue-target";
import { useEditor } from "../state/store";

/** 修飾キー。これだけの押下では、押下が済んだことにしない（Shift や Cmd を押しながらのクリックの手前）。 */
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta"]);

/**
 * マウスで押している間（押下から、その押下の click が届くまで）は、押した時点の値を返す。
 *
 * 欄に打ったまま（Enter なし）検証の行を押すと、押下でフォーカスが外れて確定が走り、検証の結果が変わる。
 * そこで行が増減すると、押して離すまでの間にポインタの下の行が入れ替わる（行は添字で使い回され、パネルの高さも変わる）:
 * 押した行と違う問題へ移る・押した操作が効かない。だから、押している間は、一覧を押した時点のまま出す。
 * 確定そのもの（保存・検証）は遅らせない。見せ方だけを待たせる（欄の周りのホールド = form/press-hold.ts と同じ考え）。
 * 押下が済んだら、すぐ今の値に戻す（ポインタが離れるまでは待たない。一覧を古いまま残さない）。
 */
function useHeldWhilePressed<T>(live: T): { shown: T; onPress: (e: ReactPointerEvent) => void } {
  const [held, setHeld] = useState<{ value: T } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const holding = held !== null;
  useLayoutEffect(() => {
    if (!holding) return;
    const release = () => setHeld(null);
    // click は pointerup のすぐ後に届く。行が click を受けた後で、今の値に戻す
    const afterPress = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(release, 0);
    };
    // 離したことを受け取れなかったとき（窓の外で離した・メニューが出た）にも、古い値を残さない:
    // ボタンを押していないポインタの動き・キー・窓を離れた、で戻す
    const moved = (e: PointerEvent) => {
      if (e.buttons === 0) release();
    };
    const typed = (e: KeyboardEvent) => {
      if (!MODIFIERS.has(e.key)) release();
    };
    const left = (e: FocusEvent) => {
      // 窓そのものの blur だけ（capture なので、中の要素の blur も通る）
      if (!(e.target instanceof Node)) release();
    };
    const on = { capture: true, passive: true };
    window.addEventListener("pointerup", afterPress, on);
    window.addEventListener("pointercancel", release, on);
    window.addEventListener("pointermove", moved, on);
    window.addEventListener("keydown", typed, on);
    window.addEventListener("contextmenu", release, on);
    window.addEventListener("blur", left, on);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("pointerup", afterPress, on);
      window.removeEventListener("pointercancel", release, on);
      window.removeEventListener("pointermove", moved, on);
      window.removeEventListener("keydown", typed, on);
      window.removeEventListener("contextmenu", release, on);
      window.removeEventListener("blur", left, on);
    };
  }, [holding]);
  return {
    shown: held ? held.value : live,
    onPress: (e) => {
      // マウスの主ボタンだけ。タッチ・ペンは、指を離した後でフォーカスが移る（押している最中の確定にならない）
      if (e.pointerType === "touch" || e.pointerType === "pen" || e.button > 0) return;
      // 前の押下の後始末がまだなら取り消して、出ているもの（前に控えた値）のまま、この押下が済むのを待つ
      clearTimeout(timer.current);
      setHeld((prev) => prev ?? { value: live });
    },
  };
}

/**
 * 検証の問題の一覧（FR-PRJ-02）。行を選ぶと該当のビューを開く（部品の問題は、画面ビューでその部品を選ぶ）。
 * 部品・遷移のパネルに、その問題の欄があれば、フォーカスもそこへ移る（form/field-goal.ts）。
 * 部品の問題の場所は名前で出す（「機器詳細 › status › 文言」。添字のパスは title）。
 * パネルをマウスで押している間は、一覧を押した時点のまま出す（押した行の問題へ移る。useHeldWhilePressed）。
 */
export function IssuesPanel() {
  const open = useEditor((s) => s.issuesOpen);
  const issues = useEditor((s) => s.issues);
  const project = useEditor((s) => s.project);
  const setView = useEditor((s) => s.setView);
  const select = useEditor((s) => s.select);
  const openInScreenView = useEditor((s) => s.openInScreenView);
  const toggle = useEditor((s) => s.toggleIssues);
  const setFieldGoal = useEditor((s) => s.setFieldGoal);
  const [filter, setFilter] = useState<Severity | "all">("all");
  // 出す一覧と、場所の名前を引くプロジェクト（押している間は、押した時点のもの）
  const { shown: listed, onPress } = useHeldWhilePressed({ issues, project });
  if (!open) return null;
  const shown = listed.issues.filter((i) => filter === "all" || i.severity === filter);
  return (
    <section className="issues-panel" aria-label="検証の結果" onPointerDownCapture={onPress}>
      <div className="issues-head">
        <strong>検証の結果</strong>
        {(["all", "error", "warning"] as const).map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === "all" ? "すべて" : f === "error" ? "エラー" : "警告"}
          </button>
        ))}
        <button className="link close" onClick={() => toggle(false)} aria-label="閉じる">
          ×
        </button>
      </div>
      {shown.length === 0 ? (
        <p className="muted">問題はありません</p>
      ) : (
        <ul className="issues-list">
          {shown.map((issue, i) => {
            const place = issuePlace(listed.project, issue.path);
            return (
              <li key={i}>
                <button
                  className={`issue issue-${issue.severity}`}
                  onClick={() => {
                    // 行き先は、今のプロジェクトで引く（押下で確定した値が id を変えていても、今の id で開く）
                    const target = issueTarget(project, issue);
                    if (!target) return;
                    // 部品は、ビュー・選択・画面ビューが覚える場所を 1 回で替える（どのビューから押しても、その部品が開く）
                    if (target.view === "screen" && target.selection?.kind === "node")
                      openInScreenView(target.selection.container, target.selection.node);
                    else {
                      setView(target.view);
                      select(target.selection);
                    }
                    setFieldGoal(target.goal ?? null);
                  }}
                >
                  <span className="issue-mark">
                    {issue.severity === "error" ? "エラー" : "警告"}
                  </span>
                  <code className="issue-path" title={place.title}>
                    {place.text}
                  </code>
                  <span>{issue.message}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
