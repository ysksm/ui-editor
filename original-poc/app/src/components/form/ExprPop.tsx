import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { ExprOption } from "../../expr/complete";
import type { ExprResult } from "../../expr/result";
import { describeValue } from "../../expr/value";

/** 幅の下限・上限と、窓の端・欄との間（px）。 */
const MIN_WIDTH = 300;
const MAX_WIDTH = 440;
const EDGE = 8;
const GAP = 4;
/** 欄の下がこれより低ければ、上の方が広いときは上に出す。 */
const ENOUGH = 220;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

/**
 * 欄のすぐ下（欄の下の文があれば、その下）に置く。下に余りが無ければ上に出す。
 * 欄がパネルの外へ流れている間は隠す（閉じはしない。戻せばまた見える）。
 */
function place(pop: HTMLElement, anchor: HTMLElement): void {
  const box = (anchor.closest(".commit-input") ?? anchor).getBoundingClientRect();
  const width = Math.min(clamp(box.width, MIN_WIDTH, MAX_WIDTH), window.innerWidth - EDGE * 2);
  const below = window.innerHeight - box.bottom - GAP - EDGE;
  const above = box.top - GAP - EDGE;
  const up = below < ENOUGH && above > below;
  pop.style.width = `${width}px`;
  pop.style.maxHeight = `${Math.max(0, up ? above : below)}px`;
  pop.style.left = `${clamp(box.left, EDGE, Math.max(EDGE, window.innerWidth - width - EDGE))}px`;
  pop.style.top = `${up ? box.top - GAP - pop.offsetHeight : box.bottom + GAP}px`;
  const view = anchor.closest(".node-panel")?.getBoundingClientRect();
  const field = anchor.getBoundingClientRect();
  const away =
    view !== undefined && view.height > 0 && (field.bottom <= view.top || field.top >= view.bottom);
  pop.style.visibility = away ? "hidden" : "";
}

/**
 * 式の欄の下に重ねる面: 候補の一覧・打ちかけの式の結果と型・何の値で評価したか。
 * パネルの中に入れるとスクロールで切れるので、body の直下に置いて、欄に合わせて動かす。
 * 候補のほかは押せない（下に隠れた欄を、そのまま押せる）。フォーカスは欄に残す。
 */
export function ExprPop({
  id,
  anchor,
  result,
  explained,
  effect,
  where,
  options,
  active,
  valueOf,
  hint,
  onPick,
}: {
  id: string;
  anchor: HTMLInputElement;
  result: ExprResult | undefined;
  /** 評価できない理由が、もう欄の下に出ている（確定した値の誤り）。同じ文を 2 か所に出さない。 */
  explained: boolean;
  effect?: ((value: unknown) => string) | undefined;
  where: string;
  options: readonly ExprOption[];
  active: number;
  /** 候補の今の値（評価に使う値が無ければ undefined）。 */
  valueOf?: ((expression: string) => unknown) | undefined;
  /** 候補の出し方を添えるか（一覧が出ていない間）。 */
  hint: boolean;
  onPick: (option: ExprOption) => void;
}) {
  const pop = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // 中身（高さ）が変わるたびに置き直す
  useLayoutEffect(() => {
    if (pop.current) place(pop.current, anchor);
  });
  useLayoutEffect(() => {
    const again = () => {
      if (pop.current) place(pop.current, anchor);
    };
    window.addEventListener("scroll", again, { capture: true, passive: true });
    window.addEventListener("resize", again);
    return () => {
      window.removeEventListener("scroll", again, { capture: true });
      window.removeEventListener("resize", again);
    };
  }, [anchor]);
  const open = options.length > 0;
  useLayoutEffect(() => {
    list.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [active, options]);

  return createPortal(
    <div ref={pop} className="expr-pop">
      {open && (
        <div
          ref={list}
          id={`${id}-list`}
          className="expr-options"
          role="listbox"
          aria-label="式の候補"
          // 欄のフォーカス（と打ちかけ）を動かさずに選ぶ・送る（スクロールバーを押したときも）
          onMouseDown={(e) => e.preventDefault()}
        >
          {options.map((o, i) => {
            const now = valueOf && describeValue(valueOf(o.expression));
            return (
              <div
                key={o.expression}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                onClick={() => onPick(o)}
              >
                <code className="expr-option-name">{o.expression}</code>
                <span className="expr-option-about">{o.label || now?.type}</span>
                {now && <code className="expr-option-now">{now.text}</code>}
              </div>
            );
          })}
        </div>
      )}
      {result && (
        <div id={`${id}-result`} className="expr-result">
          {result.ok ? (
            <>
              <code className="expr-value">{result.shown.text}</code>
              <span className="expr-type">{result.shown.type}</span>
              {effect && <span className="expr-effect">{effect(result.value)}</span>}
            </>
          ) : (
            <span className="expr-fail">
              {explained ? "評価できません（理由は欄の下）" : result.text}
            </span>
          )}
        </div>
      )}
      <div className="expr-foot">
        {(result || (open && valueOf)) && <span className="expr-where">{where}</span>}
        <span className="expr-keys">
          {open ? "↑ ↓ で選ぶ・Enter で入れる・Esc で閉じる" : hint ? "↓ で候補" : ""}
        </span>
      </div>
    </div>,
    document.body,
  );
}
