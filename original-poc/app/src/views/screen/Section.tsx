import { useId, type ReactNode } from "react";
import { PANEL_SECTIONS, type PanelSection } from "../../state/panel-sections";
import { useEditor } from "../../state/store";

/**
 * 右の列（部品のパネル・画面の設定）の区分。見出しを押すと畳む・開く。
 *
 * 開閉は、部品・画面をまたいで覚える（panel-sections.ts）。畳んでも中身は消さない（`hidden`）:
 * 弾かれたままの打ちかけや、開いているアクションの欄を捨てないため。
 * 畳んでいる間は、中の欄にある直すものの数を、見出しに出す（`problems`）。
 */
export function Section({
  id,
  problems = 0,
  children,
}: {
  id: PanelSection;
  problems?: number;
  children: ReactNode;
}) {
  const open = useEditor((s) => !s.closedSections.includes(id));
  const setOpen = useEditor((s) => s.setSectionOpen);
  const headId = useId();
  const bodyId = useId();
  return (
    <div className="panel-section" role="group" aria-labelledby={headId}>
      <h5>
        <button
          id={headId}
          className="section-head"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(id, !open)}
        >
          {PANEL_SECTIONS[id]}
          {!open && problems > 0 && (
            <span
              className="section-problems"
              role="img"
              aria-label={`誤り ${problems} 件`}
              title={`この中に、直すものが ${problems} 件あります`}
            >
              ⚠ {problems}
            </span>
          )}
        </button>
      </h5>
      <div className="section-body" id={bodyId} hidden={!open}>
        {children}
      </div>
    </div>
  );
}
