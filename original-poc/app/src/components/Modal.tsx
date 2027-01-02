import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * エディタのモーダルの土台（確認・「ER から画面を生成…」・関係の種類・サンプルデータの生成・「探して開く」・ショートカットの一覧）。
 *
 * ブラウザの `<dialog>` を `showModal` で開く。次のことは、ブラウザに任せる:
 * - 開くと、中の最初の操作できるものへフォーカスが移る。
 * - 開いている間は、後ろを押せない・Tab でも後ろへ出ない・読み上げも後ろを読まない。
 * - Esc で閉じる（変換中の Esc は変換の取り消しに使われるので、閉じない）。
 * - 閉じると、開く前にいた所へフォーカスが戻る。
 *
 * 出している間だけ描く（閉じるのは、描くのをやめること）。暗い背景も `dialog` そのものが描く（`.modal-backdrop`）。
 * プレビューの中のアプリのダイアログは、これを使わない（プレビューの区画の中だけのモーダル）。
 */
export function Modal({
  label,
  onClose,
  role = "dialog",
  className,
  closeOnBackdrop = false,
  children,
}: {
  label: string;
  /** Esc（と、背景を押したとき）で閉じる。 */
  onClose: () => void;
  role?: "dialog" | "alertdialog";
  /** 中の面（`.modal`）に足すクラス。 */
  className?: string;
  /** 背景を押しても閉じるか（打った値を失わないものだけ）。 */
  closeOnBackdrop?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    el?.showModal();
    // DOM から外れる前に閉じる（外すだけだと、フォーカスが元の所へ戻らない）
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal-backdrop"
      role={role}
      aria-label={label}
      onCancel={(e) => {
        // 閉じるのは、描くのをやめたとき（上の後始末）。ここで閉じると、状態が「開いている」のまま残る
        e.preventDefault();
        onClose();
      }}
      // Esc を続けて押すと、ブラウザは cancel を出さずに閉じることがある。そのときも、状態を合わせる
      onClose={(e) => {
        if (!e.currentTarget.open) onClose();
      }}
      onPointerDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div className={className ? `modal ${className}` : "modal"}>{children}</div>
    </dialog>
  );
}
