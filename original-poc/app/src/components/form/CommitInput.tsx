import {
  useContext,
  useEffect,
  useRef,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";
import { EditorContext } from "../../state/store";
import { messageLines } from "./FieldMessage";
import { useHeld } from "./press-hold";
import { useCommitField } from "./useCommitField";

/**
 * 入力中はローカルに持ち、確定（フォーカスが外れる・Enter）したときだけ `onCommit` を呼ぶ入力欄。
 * 編集のたびに履歴を積まないため。`validate` が理由を返したら確定せず、打った値を残して理由を出す
 * （Escape で元の値に戻る）。中身は useCommitField。
 *
 * 欄の下に出す文は 1 種類だけ: 打ちかけが弾かれた理由 → `problem`（確定した値の誤り。強い文）→ `note`（注記。弱い文）。
 * `problem`・文字列の `note` は、"\n" で区切ると 1 行ずつ出る（1 つの欄に誤りがいくつかあるとき）。
 *
 * 弾かれた理由を出したまま欄が消えたら（別の部品・画面を選んだ、ビューを替えた）、お知らせに理由を出す
 * （打った値は保存されていない。黙って捨てない）。
 *
 * `rows` を渡すと、その行数の複数行の欄になる（Enter は改行、⌘/Ctrl+Enter で確定）。
 *
 * 近くのボタンを押して確定されたときは、ポインタが押した場所を離れるまで、欄の高さを変えない（press-hold.ts）:
 * 替わった文はまだ見せず（hidden）、文が消えた分の場所は空けておく。
 */
export function CommitInput({
  value,
  onCommit,
  validate,
  settle,
  problem,
  note,
  adornment,
  rows,
  className,
  onKeyDown,
  ...rest
}: {
  value: string;
  onCommit: (value: string) => void;
  validate?: ((value: string) => string | undefined) | undefined;
  /** 確定した後、欄を保存値の表示に合わせる（保存するときに型へ直す欄用。useCommitField）。 */
  settle?: boolean | undefined;
  /** 確定した値の誤り（出ている間は、欄に aria-invalid を付ける）。 */
  problem?: string | undefined;
  /** 注記（中にボタンを置ける）。 */
  note?: ReactNode;
  /** 欄のすぐ後ろに置くもの（式の欄の「候補」のボタンなど）。 */
  adornment?: ReactNode;
  /** 複数行の欄の行数。 */
  rows?: number | undefined;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur">) {
  // ストアは無くてもよい（欄だけの単体テスト）。useEditor は無いと投げるので、コンテキストを直接読む
  const store = useContext(EditorContext);
  // 欄が最後に画面へ出たときのプロジェクト。欄が消えた理由を、消えるときのプロジェクトと比べて見分ける
  const shown = useRef(store?.getState().project);
  useEffect(() => {
    shown.current = store?.getState().project;
  });
  const name = rest["aria-label"];
  const field = useCommitField({
    value,
    onCommit,
    validate,
    settle,
    multiline: rows !== undefined,
    onKeyDown,
    onDropRejected: (reason) => {
      // プロジェクトが変わって欄が消えたとき（削除・テンプレートの適用・元に戻す・新規・開く）は出さない。
      // お知らせは 1 件だけなので、出すとその操作のお知らせを消してしまう
      if (!store || store.getState().project !== shown.current) return;
      store.getState().setNotice({
        kind: "error",
        text: `${name ? `${name}: ` : ""}${reason}（変更していません）`,
        about: "project",
      });
    },
  });
  const error = field.error || problem;
  // 欄の下に出している文（ホールドの始まりと比べる。ボタン入りの注記は、中身までは比べない）
  const message = error
    ? `error: ${error}`
    : typeof note === "string"
      ? `note: ${note}`
      : note
        ? "note"
        : "";
  const wrap = useRef<HTMLSpanElement>(null);
  const held = useHeld(() =>
    wrap.current ? { height: wrap.current.getBoundingClientRect().height, message } : null,
  );
  const waiting = held !== null && held.message !== message;
  return (
    <span
      ref={wrap}
      className={className ? `commit-input ${className}` : "commit-input"}
      style={held ? { minHeight: held.height } : undefined}
    >
      {rows === undefined ? (
        <input {...rest} {...field.inputProps} aria-invalid={error ? true : undefined} />
      ) : (
        <textarea
          {...(rest as TextareaHTMLAttributes<HTMLTextAreaElement>)}
          {...field.inputProps}
          rows={rows}
          aria-invalid={error ? true : undefined}
        />
      )}
      {adornment}
      {error ? (
        <span className="field-error" hidden={waiting}>
          {messageLines(error)}
        </span>
      ) : note ? (
        <span className="field-note" hidden={waiting}>
          {messageLines(note)}
        </span>
      ) : null}
    </span>
  );
}
