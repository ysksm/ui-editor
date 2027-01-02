import { useId, useRef, type ReactNode } from "react";
import { BindingInput } from "./BindingInput";
import { FieldMessage } from "./FieldMessage";
import { enterThenFocus, thenFocus, useFocusHandoff } from "./keep-focus";
import { boxOf, useHeld } from "./press-hold";
import { exprOnly } from "./value-text";

/** 選択肢。`key` は `"expr"`（式で決める）以外の、重ならない文字。 */
export interface Choice {
  key: string;
  label: string;
}

/**
 * 決まった値から選ぶか、式で決める欄（真偽・列挙）。式で決めるときだけ、すぐ下に式の欄を出す。
 * 確定した値の誤り（`message`）は、式で決めているときは式の欄の下、そうでなければ選ぶ欄の下に出す。
 */
export function ChoiceField({
  name,
  exprLabel,
  exprName,
  choices,
  current,
  expr,
  onChoose,
  onExpr,
  onExprText,
  effect,
  message,
  row,
}: {
  /** 選ぶ欄の、読み上げの名前。 */
  name: string;
  /** 式の欄の見出しと、読み上げの名前。 */
  exprLabel: string;
  exprName: string;
  choices: readonly Choice[];
  /** 今の値の選択肢の `key`（選択肢に、必ず入れておく）。 */
  current: string;
  /** 式で決めているときの、その式（そうでなければ undefined）。 */
  expr: string | undefined;
  onChoose: (key: string) => void;
  /** 「式で決める」を選んだ: 今の値を式にして保存する（選んだだけでは、効き方を変えない）。 */
  onExpr: () => void;
  /** 式の欄を確定した（消したら ""）。 */
  onExprText: (text: string) => void;
  /** 真偽として読む式の、効き方の文（結果の隣に出す）。 */
  effect?: ((value: unknown) => string) | undefined;
  message: { problem?: string | undefined; note?: ReactNode; "data-field"?: string | undefined };
  /** 選ぶ欄を、見出しの付いた行に入れる。 */
  row: (control: ReactNode) => ReactNode;
}) {
  const exprId = useId();
  const select = useRef<HTMLSelectElement>(null);
  // 式の欄が消えたら（空にして確定・「式で決める」を元に戻す）、選ぶ欄へ
  const toSelect = () => select.current;
  const handoff = useFocusHandoff(toSelect);
  // 式の欄を空にしたまま下のボタンを押すと、確定で式の行が消える。押した場所を離れるまで、行の場所を空けておく
  const heldRow = useHeld(() => {
    const row = document.getElementById(exprId)?.closest(".row");
    return row ? boxOf(row) : null;
  });
  const byExpr = expr !== undefined;
  return (
    <>
      {row(
        <select
          ref={select}
          data-field={byExpr ? undefined : message["data-field"]}
          aria-label={name}
          aria-invalid={!byExpr && message.problem ? true : undefined}
          value={byExpr ? "expr" : current}
          onChange={(e) => {
            // 式にして保存し、式の欄へ移る
            if (e.target.value === "expr") thenFocus(onExpr, () => document.getElementById(exprId));
            else onChoose(e.target.value);
          }}
        >
          {choices.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
          <option value="expr">式で決める</option>
        </select>,
      )}
      <FieldMessage {...(byExpr ? {} : { problem: message.problem, note: message.note })} />
      {byExpr ? (
        <label className="row" ref={handoff}>
          <span className="prop-label">{exprLabel}</span>
          <BindingInput
            id={exprId}
            aria-label={exprName}
            effect={effect}
            value={expr}
            {...message}
            validate={exprOnly("式は {{ }} で囲んでください")}
            onCommit={onExprText}
            onKeyDown={enterThenFocus(toSelect)}
          />
        </label>
      ) : (
        heldRow && <div className="field-held" style={heldRow} aria-hidden="true" />
      )}
    </>
  );
}
