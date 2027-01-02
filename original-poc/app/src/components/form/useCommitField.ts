import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { DRAFT_ATTR, type DraftState } from "./draft";
import { holdWhilePressed } from "./press-hold";

type InputKeyEvent = KeyboardEvent<HTMLInputElement>;
type Field = HTMLInputElement | HTMLTextAreaElement;

/**
 * 日本語などの変換中のキーか（変換を確定する Enter・取り消す Escape を含む）。
 * Safari は確定の Enter が変換の終わりの後に届くので、keyCode 229 も見る。
 */
export function isComposingKey(e: { nativeEvent: { isComposing: boolean }; keyCode: number }) {
  return e.nativeEvent.isComposing || e.keyCode === 229;
}

/**
 * 打っている間はローカルに持ち、確定（フォーカスが外れる・Enter）したときだけ `onCommit` を呼ぶ欄の中身。
 * 編集のたびに履歴を積まないため。`inputProps` を `<input>` に渡して使う。
 *
 * - 変換中の Enter / Escape は、欄の確定・取り消しにしない。
 * - 複数行の欄（`multiline`。`<textarea>` に渡す）では、Enter は改行。確定は ⌘/Ctrl+Enter（とフォーカスが外れたとき）。
 * - `validate` が理由を返したら確定しない。打った値は欄に残して理由を出す（Escape で元の値に戻る）。
 * - `settle` を付けた欄は、確定の後、保存されている値の表示に合わせる。保存するときに型へ直す欄で、
 *   書き方だけが違う文字（保存しても `value` が変わらない）を確定したときに、打った文字と打ちかけの印を残さない。
 * - 打ちかけかどうかを `data-draft` に出す（ショートカットと保存が読む。draft.ts）。
 * - 弾かれた理由を出したまま欄が外されたら（別のものを選んだ・ビューを替えた）、`onDropRejected` に理由を渡す
 *   （打った値は欄と一緒に消える。黙って捨てないために、呼ぶ側がお知らせに出す）。
 * - 近くのボタンを押してフォーカスが外れた確定では、押した場所を離れるまで、欄の周りの高さを変えない（press-hold.ts）。
 */
export function useCommitField({
  value,
  onCommit,
  validate,
  settle,
  multiline = false,
  onKeyDown,
  onDropRejected,
}: {
  value: string;
  onCommit: (value: string) => void;
  validate?: ((value: string) => string | undefined) | undefined;
  /** 確定した後、欄を保存値の表示に合わせる（保存するときに型へ直す欄用。前後の空白・「16.0」など）。 */
  settle?: boolean | undefined;
  multiline?: boolean | undefined;
  onKeyDown?: ((e: InputKeyEvent) => void) | undefined;
  onDropRejected?: ((reason: string) => void) | undefined;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | undefined>();
  // 保存されている値が外から変わったら（元に戻す・ほかの編集）、打ちかけも理由も捨てる。
  // effect ではなく描画の中で合わせる。effect だと古い下書きのまま 1 回画面に出て、その間に届いたキーが
  // 欄を打ちかけと読む（元に戻すがブラウザに回る・戻したはずの値が確定し直される）
  const [base, setBase] = useState(value);
  if (base !== value) {
    setBase(value);
    setDraft(value);
    setError(undefined);
  }

  // 確定の直後の描画（保存値はもう新しい）で、欄を保存値の表示に合わせる（settle）
  const [settling, setSettling] = useState(false);
  if (settling) {
    setSettling(false);
    setDraft(value);
  }

  // 外すときに読むのは、最後に画面へ出た時点の理由と口（外すときの cleanup は最初の描画の値しか見えないので、ref に写す）
  const last = useRef({ error, onDropRejected });
  useEffect(() => {
    last.current = { error, onDropRejected };
  });
  useEffect(
    () => () => {
      const { error: reason, onDropRejected: drop } = last.current;
      if (reason) drop?.(reason);
    },
    [],
  );

  const problemOf = (text: string) => (text === value ? undefined : validate?.(text));
  const reset = () => {
    setDraft(value);
    setError(undefined);
  };
  const state: DraftState = draft === value ? "clean" : "dirty";

  return {
    draft,
    error,
    /** 打ちかけを捨てて、保存されている値に戻す。 */
    reset,
    inputProps: {
      value: draft,
      "aria-invalid": error ? (true as const) : undefined,
      [DRAFT_ATTR]: state,
      onChange: (e: ChangeEvent<Field>) => {
        const text = e.target.value;
        setDraft(text);
        // 理由を出している間は、直ったらすぐ消す
        if (error) setError(problemOf(text));
      },
      // 確定はここだけ（Enter も保存のショートカットも、フォーカスを外してここを通す）。
      // レンダーをまたがずに呼ばれても古い下書きを見ないよう、欄の今の値で確定する
      onBlur: (e: FocusEvent<Field>) => {
        const text = e.target.value;
        const problem = problemOf(text);
        const commits = text !== value && !problem;
        // 近くのボタンを押してフォーカスが外れたのなら、押した場所を離れるまで、欄の周りの高さを変えない
        // （理由・注記・行の出入りでボタンが動くと、押した操作が効かない。press-hold.ts）
        if (commits || problem !== error) holdWhilePressed(e.target);
        setError(problem);
        if (!commits) return;
        onCommit(text);
        if (settle) setSettling(true);
      },
      onKeyDown: (e: KeyboardEvent<Field>) => {
        if (!isComposingKey(e)) {
          if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey)) {
            // この Enter の続き（keypress）が、確定で移った先のボタンを押さないように止める
            // （確認が開くと「やめる」へ移る。止めないと、出たばかりの確認が閉じる）
            e.preventDefault();
            // 弾かれる値なら、理由を出して欄に残る（そのまま直せるように）
            const problem = problemOf(e.currentTarget.value);
            if (problem) setError(problem);
            else e.currentTarget.blur();
          } else if (e.key === "Escape") reset();
        }
        onKeyDown?.(e as InputKeyEvent);
      },
    },
  };
}
