import type { JsonValue } from "@ui-editor/poc-model";
import type { ReactNode } from "react";
import { BindingInput } from "./BindingInput";
import { ChoiceField } from "./ChoiceField";
import { inputProblem, inputText, readInput, valueText, type InputType } from "./value-text";

/** 欄に入れる値の型。列挙は、選べる値を並べる（真偽は、いいえ・はい）。 */
export interface ValueKind {
  type: InputType | "boolean";
  choices?: readonly JsonValue[] | undefined;
}

const isExpr = (value: JsonValue | undefined): value is string =>
  typeof value === "string" && value.includes("{{");

/** 選べる値の、選択肢の文字。 */
const choiceLabel = (value: JsonValue) =>
  value === true ? "はい（true）" : value === false ? "いいえ（false）" : valueText(value);

/**
 * 型のある値を 1 つ入れる欄（見出しと欄の行）: 文字・数値・JSON は打ち、真偽・列挙は選ぶ。どれも式（{{ }}）で書ける。
 * 打った文字は、その型の値にして渡す（読めない文字は確定せず、理由を出す）。
 */
export function ValueField({
  label,
  name,
  hint,
  required = false,
  kind,
  value,
  empty,
  placeholder,
  message,
  onCommit,
  children,
}: {
  label: string;
  /** 読み上げの名前。 */
  name: string;
  hint?: string | undefined;
  required?: boolean | undefined;
  kind: ValueKind;
  value: JsonValue | undefined;
  /** 何も入れないことができる欄の、そのときの文（「渡さない」）。空にして確定すると undefined を渡す。 */
  empty?: string | undefined;
  placeholder?: string | undefined;
  message: { problem?: string | undefined; note?: ReactNode; "data-field"?: string | undefined };
  onCommit: (value: JsonValue | undefined) => void;
  /** 欄の右に置くもの（行を消す × など）。 */
  children?: ReactNode;
}) {
  const row = (control: ReactNode) => (
    <div className="value-row">
      <label className="row">
        <span className="prop-label" title={hint}>
          {label}
          {required && (
            <span className="required" title="必須">
              *
            </span>
          )}
        </span>
        {control}
      </label>
      {children}
    </div>
  );
  const { type } = kind;
  if (type !== "boolean" && !kind.choices) {
    const text = value === undefined ? "" : inputText(value, type);
    const clears = (t: string) => t === "" && empty !== undefined;
    return row(
      <BindingInput
        aria-label={name}
        placeholder={placeholder ?? empty}
        value={text}
        settle={type !== "string"}
        {...message}
        // 型の合わない保存（手書き・相手の型を変えた）は、注記で知らせる
        note={message.note ?? (clears(text) ? undefined : inputProblem(text, type))}
        validate={(t) => (clears(t) ? undefined : inputProblem(t, type))}
        onCommit={(t) => onCommit(clears(t) ? undefined : readInput(t, type))}
      />,
    );
  }
  const values = kind.choices ?? [false, true];
  const at = value === undefined ? -1 : values.indexOf(value);
  const choices = values.map((v, i) => ({ key: `v${i}`, label: choiceLabel(v) }));
  // 何も入れていない・選べる値に無い値（手書き）は、そのまま見せる
  if (empty !== undefined) choices.unshift({ key: "none", label: `（${empty}）` });
  if (at < 0 && value !== undefined && !isExpr(value))
    choices.push({ key: "other", label: valueText(value) });
  const first = values[0] ?? "";
  return (
    <ChoiceField
      name={name}
      exprLabel="式"
      exprName={`${name}の式`}
      choices={choices}
      current={at >= 0 ? `v${at}` : value === undefined ? "none" : "other"}
      expr={isExpr(value) ? value : undefined}
      onChoose={(key) => {
        if (key !== "other") onCommit(key === "none" ? undefined : values[Number(key.slice(1))]);
      }}
      onExpr={() => onCommit(`{{ ${JSON.stringify(value ?? first)} }}`)}
      onExprText={(t) => onCommit(t === "" ? (empty === undefined ? first : undefined) : t)}
      message={message}
      row={row}
    />
  );
}
