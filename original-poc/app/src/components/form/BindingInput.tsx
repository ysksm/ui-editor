import type { InputHTMLAttributes, ReactNode } from "react";
import { CommitInput } from "./CommitInput";

/**
 * バインディング（`{{ 式 }}`）を入れる欄。`candidates` を datalist にして、ブラウザの補完で候補を出す（FR-UI-02）。
 * 同じ画面の欄で共通の datalist を使うので、`listId` には BindingCandidates の id を渡す。
 * 欄は 1 行なので、収まらない式も読めるように、保存されている全文を title に入れる（title を渡せばそちらを使う）。
 * `validate`・`settle`・`problem`・`note` は CommitInput にそのまま渡す（確定を止める理由・確定の後の表示・欄の下の文）。
 */
export function BindingInput({
  value,
  onCommit,
  listId,
  ...rest
}: {
  value: string;
  onCommit: (value: string) => void;
  listId: string;
  validate?: ((value: string) => string | undefined) | undefined;
  settle?: boolean | undefined;
  problem?: string | undefined;
  note?: ReactNode;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur" | "list">) {
  return (
    <CommitInput
      title={value || undefined}
      {...rest}
      className="binding-input"
      list={listId}
      value={value}
      onCommit={onCommit}
    />
  );
}

export function BindingCandidates({
  id,
  candidates,
}: {
  id: string;
  candidates: readonly string[];
}) {
  return (
    <datalist id={id}>
      {candidates.map((c) => (
        <option key={c} value={c} />
      ))}
    </datalist>
  );
}
