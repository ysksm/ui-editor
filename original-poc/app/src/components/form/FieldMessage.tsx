import { Fragment, useRef, type ReactNode } from "react";
import { boxOf, useHeld } from "./press-hold";

/**
 * 欄の下の文を、行ごとに分けて出す: "\n" で区切った文（1 つの欄に誤りがいくつかある）は、1 行ずつにする。
 * 文字列でないもの（ボタン入りの注記）と、1 行の文は、そのまま。
 */
export function messageLines(message: ReactNode): ReactNode {
  if (typeof message !== "string" || !message.includes("\n")) return message;
  return message.split("\n").map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {line}
    </Fragment>
  ));
}

/**
 * 欄の下に出す文（select・チェックボックスの欄用。文字の欄は `CommitInput` の `problem`・`note` で出す）。
 * `problem` は強い文（誤り）、`note` は弱い文（注記。中にボタンを置ける）。出すのは 1 種類で、`problem` が先。
 * 部品のパネルでは、その欄の `label.row` のすぐ後ろに置く（`label.row` は 2 列の grid なので、中には入れない）。
 * 欄ではない場所（パネルの見出しの下・イベントの見出しの下）に置くときは、`className` で余白を決める。
 *
 * 近くのボタンを押して確定された（ほかの欄の）値で文が替わるときは、ポインタが押した場所を離れるまで、
 * 高さを変えない（press-hold.ts）: 替わった文はまだ見せず（hidden）、文が消えた分の場所は空けておく。
 * そのために、出したり消したりする文でも、この部品は置いたままにする（条件で外すと、場所を空けられない）。
 */
export function FieldMessage({
  problem,
  note,
  className,
}: {
  problem?: string | undefined;
  note?: ReactNode;
  /** 文の要素に足すクラス（`field-error`・`field-note` の後ろに付く）。 */
  className?: string | undefined;
}) {
  // 出している文（ホールドの始まりと比べる。ボタン入りの注記は、中身までは比べない）
  const message = problem
    ? `problem: ${problem}`
    : typeof note === "string"
      ? `note: ${note}`
      : note
        ? "note"
        : "";
  const text = useRef<HTMLParagraphElement>(null);
  const held = useHeld(() => ({ message, box: text.current && boxOf(text.current) }));
  const waiting = held !== null && held.message !== message;
  return (
    <>
      {waiting && held.box && <div className="field-held" style={held.box} aria-hidden="true" />}
      {problem ? (
        <p
          ref={text}
          className={className ? `field-error ${className}` : "field-error"}
          hidden={waiting}
        >
          {messageLines(problem)}
        </p>
      ) : note ? (
        <p
          ref={text}
          className={className ? `field-note ${className}` : "field-note"}
          hidden={waiting}
        >
          {messageLines(note)}
        </p>
      ) : null}
    </>
  );
}
