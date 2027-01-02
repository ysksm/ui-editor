import { wholeExpression } from "@ui-editor/poc-model";
import { evaluate } from "@ui-editor/poc-runtime";
import {
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  addOptions,
  insertion,
  isComplete,
  matchOptions,
  memberOptions,
  spotAt,
  type ExprOption,
} from "../../expr/complete";
import { exprResult } from "../../expr/result";
import { CommitInput } from "./CommitInput";
import { ExprHelpContext } from "./expr-help";
import { ExprPop } from "./ExprPop";
import { isComposingKey } from "./useCommitField";

/** 候補の一覧に出す数の上限（多いときは、打って絞り込む）。 */
const MAX_OPTIONS = 80;

/** フォーカスのある欄と、その中身・カーソル（選んでいる範囲）。 */
interface Typed {
  el: HTMLInputElement;
  text: string;
  from: number;
  to: number;
}

const read = (el: HTMLInputElement): Typed => ({
  el,
  text: el.value,
  from: el.selectionStart ?? el.value.length,
  to: el.selectionEnd ?? el.value.length,
});

/**
 * 選んでいる範囲を `text` で置き換える。ブラウザの「元に戻す」（打ちかけの欄の Cmd/Ctrl+Z）に残る入れ方を使う。
 * 使えない環境（jsdom など）では、値を書き換えて input を知らせる。
 */
function insertText(el: HTMLInputElement, text: string): void {
  if (typeof document.execCommand === "function" && document.execCommand("insertText", false, text))
    return;
  el.setRangeText(text, el.selectionStart ?? 0, el.selectionEnd ?? 0, "end");
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * バインディング（`{{ 式 }}`）を入れる欄（FR-UI-02）。
 * 使える候補と、評価に使う値（スコープ）は、まわりの `ExprHelpContext` から受け取る。
 *
 * - フォーカスがある間、欄のすぐ下に、打ちかけの式の結果と型を出す（ふつうの文字だけなら出さない）。
 * - 候補の一覧: 式を打っている間は自分から出て、打った名前で絞り込む。↓ か欄の右端のボタンなら、全部を出す。
 *   ↑ ↓ で選び、Enter / Tab かクリックで、打ちかけの名前を置き換える。
 * - Esc は、候補の一覧を閉じる → 打ちかけを捨てる（欄の取り消し）→ 結果の面を閉じる、の順に 1 つずつ効く。
 * - 欄は 1 行なので、収まらない式も読めるように、保存されている全文を title に入れる（title を渡せばそちらを使う）。
 *
 * `validate`・`settle`・`problem`・`note` は CommitInput にそのまま渡す（確定を止める理由・確定の後の表示・欄の下の文）。
 */
export function BindingInput({
  value,
  onCommit,
  effect,
  ...rest
}: {
  value: string;
  onCommit: (value: string) => void;
  /** 真偽として読む欄（表示条件など）: 結果の効き方の文。条件の形の候補（「機器を選んでいる」など）も先頭に出す。 */
  effect?: ((value: unknown) => string) | undefined;
  validate?: ((value: string) => string | undefined) | undefined;
  settle?: boolean | undefined;
  problem?: string | undefined;
  note?: ReactNode;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur" | "list">) {
  const help = useContext(ExprHelpContext);
  const { scope } = help;
  const popId = useId();
  /** フォーカスがある間の、欄の中身（無ければ null = 何も出さない）。 */
  const [typed, setTyped] = useState<Typed | null>(null);
  /** 候補の一覧: 打った名前で絞り込む（"typed"）・全部（"all"）・出さない（null）。 */
  const [listing, setListing] = useState<"typed" | "all" | null>(null);
  const [index, setIndex] = useState(0);
  /** Esc で面を閉じたか（下に隠れた欄が見えるように。打つか、候補を出すと、また出る）。 */
  const [dismissed, setDismissed] = useState(false);

  // 保存されている値が外から変わって（元に戻す・やり直す）、欄の中身が替わったときも、今の中身で評価する
  useLayoutEffect(() => {
    if (typed && typed.el.value !== typed.text) setTyped(read(typed.el));
  });

  const all = useMemo(
    () => (effect ? addOptions(help.conditions, help.options) : help.options),
    [effect, help.conditions, help.options],
  );
  const valueOf = (expression: string) => scope && evaluate(`{{ ${expression} }}`, scope).value;
  const spot = typed && listing ? spotAt(typed.text, typed.from, typed.to) : undefined;
  let options: readonly ExprOption[] = [];
  if (spot) {
    const known = addOptions(all, memberOptions(spot.typed, valueOf));
    if (listing === "all") options = known;
    else {
      const matched = matchOptions(known, spot.typed);
      options = isComplete(matched, spot.typed) ? [] : matched;
    }
    options = options.slice(0, MAX_OPTIONS);
  }
  const active = Math.min(index, options.length - 1);
  const open = options.length > 0;
  const evaluated = useMemo(
    () => (typed && scope ? exprResult(typed.text, scope) : undefined),
    [typed, scope],
  );
  // 候補を選んでいる間は、打ちかけなので、評価できないことはまだ言わない
  const result = open && evaluated?.ok === false ? undefined : evaluated;

  const openAll = (now: Typed) => {
    const at = spotAt(now.text, now.from, now.to);
    if (!at) return;
    setTyped(now);
    setDismissed(false);
    setListing("all");
    // 今の名前（カーソルの所。欄の全体が 1 つの式なら、その式）に合う候補から始める
    const name = at.typed || wholeExpression(now.text)?.trim();
    const first = name ? matchOptions(all, name)[0] : undefined;
    setIndex(first ? Math.max(0, all.indexOf(first)) : 0);
  };
  const accept = (option: ExprOption) => {
    if (!typed || !spot) return;
    const { el } = typed;
    const { text, caret } = insertion(spot, option.expression);
    el.setSelectionRange(spot.start, spot.end);
    insertText(el, text);
    el.setSelectionRange(spot.start + caret, spot.start + caret);
    setTyped(read(el));
    setListing(null);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (isComposingKey(e)) return;
    const mod = e.ctrlKey || e.metaKey || e.altKey || e.shiftKey;
    const handled = () => {
      // 欄の確定・取り消し（useCommitField）へは渡さない
      e.preventDefault();
      e.stopPropagation();
    };
    if (options.length > 0 && !mod) {
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (step !== 0) {
        handled();
        setIndex((active + step + options.length) % options.length);
      } else if (e.key === "Enter" || e.key === "Tab") {
        handled();
        accept(options[active]!);
      } else if (e.key === "Escape") {
        handled();
        setListing(null);
      }
      return;
    }
    const asks =
      (e.key === "ArrowDown" && !e.ctrlKey && !e.metaKey && !e.shiftKey) ||
      (e.key === " " && e.ctrlKey && !e.metaKey && !e.altKey);
    if (!asks) return;
    handled();
    openAll(read(e.currentTarget));
  };

  const shows = typed !== null && !dismissed && (open || result !== undefined);
  return (
    <>
      <CommitInput
        title={value || undefined}
        {...rest}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? `${popId}-list` : undefined}
        aria-activedescendant={open ? `${popId}-${active}` : undefined}
        aria-describedby={shows && result ? `${popId}-result` : undefined}
        className="binding-input"
        value={value}
        onCommit={onCommit}
        onFocus={(e) => {
          setTyped(read(e.currentTarget));
          setDismissed(false);
          rest.onFocus?.(e);
        }}
        onInput={(e) => {
          const now = read(e.currentTarget);
          setTyped(now);
          setDismissed(false);
          setListing(spotAt(now.text, now.from, now.to)?.eager ? "typed" : null);
          setIndex(0);
        }}
        onSelect={(e) => {
          const now = read(e.currentTarget);
          if (!typed || (now.from === typed.from && now.to === typed.to)) return;
          setTyped(now);
          // 打たずにカーソルを動かしたら、一覧は閉じる（置き換える名前が変わる）
          if (now.text === typed.text) setListing(null);
        }}
        onKeyDownCapture={onKey}
        onKeyDown={(e) => {
          // 欄の Esc は、打ちかけを捨てて保存されている値に戻す（useCommitField）。捨てるものが無ければ、面を閉じる
          if (e.key === "Escape" && !isComposingKey(e) && typed) {
            if (typed.text === value) setDismissed(true);
            else setTyped({ ...typed, text: value, from: value.length, to: value.length });
          }
          rest.onKeyDown?.(e);
        }}
        onBlurCapture={() => {
          setTyped(null);
          setListing(null);
        }}
        adornment={
          all.length > 0 && (
            // 一覧は ↓ でも出るので、Tab では止まらない
            <button
              type="button"
              className="expr-open"
              tabIndex={-1}
              aria-label="式の候補"
              title="式の候補を出す（↓ でも）"
              // 押しても、欄のフォーカス（と打ちかけ）は動かさない
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                const el = e.currentTarget.closest(".commit-input")?.querySelector("input");
                if (!el) return;
                el.focus();
                if (open) setListing(null);
                else openAll(read(el));
              }}
            >
              ▾
            </button>
          )
        }
      />
      {shows && typed && (
        <ExprPop
          id={popId}
          anchor={typed.el}
          result={result}
          explained={typed.text === value && Boolean(rest.problem ?? rest.note)}
          effect={effect}
          where={help.where}
          options={options}
          active={active}
          valueOf={scope ? valueOf : undefined}
          hint={all.length > 0}
          onPick={accept}
        />
      )}
    </>
  );
}
