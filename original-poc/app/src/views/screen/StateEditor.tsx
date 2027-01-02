import {
  addStateKey,
  deleteStateKey,
  describeReferences,
  findReferences,
  renameStateKey,
  setStateValue,
  stateKeyProblem,
  type Issue,
  type JsonValue,
  type Project,
} from "@ui-editor/poc-model";
import { useRef } from "react";
import { confirmExpressions } from "../../components/confirm-rename";
import { CommitInput } from "../../components/form/CommitInput";
import { removeRowThenFocus, thenFocus } from "../../components/form/keep-focus";
import { useEditor } from "../../state/store";
import { swallowEnterRepeat } from "./outline-focus";
import {
  convertValue,
  readValue,
  VALUE_TYPES,
  valueText,
  valueProblem,
  valueType,
  type ValueType,
} from "../../components/form/value-text";
import { UsesButton } from "./UsesButton";

const TYPE_LABELS: Record<ValueType, string> = {
  string: "文字列",
  number: "数値",
  boolean: "真偽",
  json: "JSON",
};

/**
 * アプリの state（画面をまたいで使う値）の定義: 名前と初期値。プロジェクト全体で 1 つなので、
 * どの画面・ダイアログの設定にも同じものを出す。
 *
 * 名前を変えると、アクション（state を変える）とボタンの「要る選択」も書き換わる。
 * 式の中の `state.名前` は書き換わらないので、あれば先に示して確かめる。
 */
export function StateEditor({
  project,
  problems,
}: {
  project: Project;
  /** state の検証のエラー（名前 → 文）。 */
  problems: ReadonlyMap<string, readonly Issue[]>;
}) {
  const edit = useEditor((s) => s.edit);
  const requestConfirm = useEditor((s) => s.requestConfirm);
  const list = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const entries = Object.entries(project.state);
  const setValue = (key: string, value: JsonValue) =>
    void edit("state の初期値を変更", (d) => setStateValue(d, key, value));

  const rename = (key: string, to: string) =>
    confirmExpressions(
      project,
      { state: key },
      requestConfirm,
      `state の名前を ${to} に変える`,
      () => void edit("state の名前を変更", (d) => renameStateKey(d, key, to)),
      "アクションと、ボタンの「要る選択」",
    );

  const remove = (key: string, pressed: HTMLElement) => {
    const run = () =>
      removeRowThenFocus(
        pressed,
        () => void edit("state を削除", (d) => deleteStateKey(d, key)),
        () => add.current,
        ".def-remove",
      );
    const refs = findReferences(project, { state: key });
    if (refs.length === 0) return run();
    requestConfirm(
      `state ${key} を削除しますか？\n次の参照に影響します（残るので、検証で指摘されます）:\n${describeReferences(refs)}`,
      "削除する",
      () => {
        run();
        swallowEnterRepeat();
      },
    );
  };

  return (
    <div className="defs" role="group" aria-label="アプリの state" ref={list}>
      <p className="muted small">
        {entries.length === 0
          ? "ありません。足すと、画面をまたいで使う値（検索の文字など）を持てます。"
          : "画面をまたいで使う値です（プロジェクト全体で 1 つ）。"}
        式では <code>{"{{ state.名前 }}"}</code>、変えるのはアクションの「state を変える」です。
      </p>
      {entries.map(([key, value], i) => {
        const type = valueType(value);
        return (
          <div className="def" key={i}>
            <div className="def-main">
              <CommitInput
                aria-label={`state ${key} の名前`}
                data-field={`state.${key}`}
                className="def-name"
                value={key}
                settle
                validate={(v) => stateKeyProblem(project, v, key)}
                problem={problems
                  .get(key)
                  ?.map((issue) => issue.message)
                  .join("\n")}
                onCommit={(v) => rename(key, v)}
              />
              <select
                aria-label={`state ${key} の型`}
                value={type}
                onChange={(e) =>
                  void edit("state の型を変更", (d) =>
                    setStateValue(d, key, convertValue(value, e.target.value as ValueType)),
                  )
                }
              >
                {VALUE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
              <button
                className="link def-remove"
                aria-label={`state ${key} を削除`}
                onClick={(e) => remove(key, e.currentTarget)}
              >
                ×
              </button>
            </div>
            <div className="def-detail">
              <label className="def-initial">
                <span>初期値</span>
                {type === "boolean" ? (
                  <select
                    aria-label={`state ${key} の初期値`}
                    value={String(value)}
                    onChange={(e) => setValue(key, e.target.value === "true")}
                  >
                    <option value="false">いいえ（false）</option>
                    <option value="true">はい（true）</option>
                  </select>
                ) : (
                  <CommitInput
                    // 型を替えたら、欄を作り直す（前の型の打ちかけと理由を残さない）
                    key={type}
                    aria-label={`state ${key} の初期値`}
                    inputMode={type === "number" ? "decimal" : undefined}
                    placeholder={type === "string" ? "（空の文字列）" : undefined}
                    value={valueText(value)}
                    settle={type !== "string"}
                    validate={(v) => valueProblem(v, type)}
                    onCommit={(v) => setValue(key, readValue(v, type)!)}
                  />
                )}
              </label>
              <UsesButton project={project} target={{ state: key }} name={`state ${key}`} />
            </div>
          </div>
        );
      })}
      <button
        ref={add}
        onClick={() =>
          // 足した行の名前の欄へ移り、中身を選ぶ（そのまま名前を打てる）
          thenFocus(
            () => void edit("state を追加", (d) => void addStateKey(d)),
            () =>
              [...(list.current?.querySelectorAll<HTMLElement>(".def-name input") ?? [])].at(-1),
          )
        }
      >
        ＋ state
      </button>
    </div>
  );
}
