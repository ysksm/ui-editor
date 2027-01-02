import { useRef, type ReactNode } from "react";
import { thenFocus } from "../../components/form/keep-focus";

/**
 * パネルの項目 1 つの行: 見出しと欄（`label.row`）。
 *
 * 既定と違う値の項目（`initial` = 既定の呼び名を渡したとき）は、見出しを太くして、「既定に戻す」（↺）を出す。
 * 押すと項目を消して、フォーカスを欄へ移す（押したボタンは消えるので）。
 * ボタンは label の外に置く: 中に置くと、読み上げの名前や、見出しを押したときの行き先に混ざる。見た目は見出しの右
 * （欄の幅は変えない）。DOM の順は欄の後ろなので、Tab でも欄の次に来る。
 * 入れ物は、既定と同じ間もいつも置く（出し入れすると、欄が作り直されて、打ちかけとフォーカスが消える）。
 */
export function PropRow({
  label,
  hint,
  initial,
  onReset,
  children,
}: {
  label: string;
  /** 見出しに向けると出る、短い説明。 */
  hint?: string | undefined;
  /** 既定と違う値のときだけ、既定の呼び名。 */
  initial?: string | undefined;
  onReset?: (() => void) | undefined;
  children: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const changed = initial !== undefined && onReset !== undefined;
  return (
    <div className="prop-row" ref={row}>
      <label className="row">
        <span className={changed ? "prop-label changed" : "prop-label"} title={hint}>
          {label}
        </span>
        {children}
      </label>
      {changed && (
        <button
          className="link prop-reset"
          aria-label={`${label}を既定（${initial}）に戻す`}
          title={`既定（${initial}）に戻す`}
          onClick={() =>
            thenFocus(onReset, () => row.current?.querySelector<HTMLElement>("input, select"))
          }
        >
          ↺
        </button>
      )}
    </div>
  );
}
