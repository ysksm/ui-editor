import { ActionSchema, formatPath, type Action } from "@ui-editor/poc-model";
import { CommitInput } from "../form/CommitInput";

const ListSchema = ActionSchema.array();

/** 打ったコードを、アクションの並びとして読む。読めなければ、その理由。 */
function read(text: string): { actions: Action[] } | { problem: string } {
  let value: unknown;
  try {
    value = text.trim() === "" ? [] : JSON.parse(text);
  } catch (e) {
    return { problem: `JSON として読めません: ${(e as Error).message}` };
  }
  const r = ListSchema.safeParse(value);
  if (r.success) return { actions: r.data };
  return {
    problem: r.error.issues
      .map((i) => `${formatPath(i.path as (string | number)[]) || "(全体)"}: ${i.message}`)
      .join("\n"),
  };
}

/** アクションの並びを、保存する形（JSON）のまま見て直す欄。スキーマに合わなければ、理由を出して確定しない。 */
export function ActionCode({
  label,
  actions,
  onChange,
}: {
  label: string;
  actions: readonly Action[];
  onChange: (actions: Action[]) => void;
}) {
  const text = JSON.stringify(actions, null, 2);
  return (
    <CommitInput
      className="action-code"
      aria-label={`${label}のコード`}
      rows={Math.min(18, Math.max(4, text.split("\n").length + 1))}
      spellCheck={false}
      value={text}
      settle
      validate={(t) => {
        const r = read(t);
        return "problem" in r ? r.problem : undefined;
      }}
      note="外をクリックするか ⌘/Ctrl+Enter で確定、Esc で元の中身に戻ります。"
      onCommit={(t) => {
        const r = read(t);
        if ("actions" in r) onChange(r.actions);
      }}
    />
  );
}
