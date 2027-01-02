import { useEditor } from "../state/store";
import { Modal } from "./Modal";

/**
 * 画面内の確認ダイアログ（ブラウザの confirm は自動操作を止めてしまうので使わない）。
 * 開くと「やめる」にフォーカスがある。Esc も「やめる」と同じ。
 */
export function ConfirmDialog() {
  const confirm = useEditor((s) => s.confirm);
  const close = useEditor((s) => s.closeConfirm);
  if (!confirm) return null;
  return (
    // 続けて別の確認が出たときは、作り直す（フォーカスを「やめる」から始める）
    <Modal key={confirm.text} role="alertdialog" label="確認" onClose={close}>
      <p>{confirm.text}</p>
      <div className="modal-actions">
        <button onClick={close}>やめる</button>
        <button
          className="danger"
          onClick={() => {
            close();
            confirm.onOk();
          }}
        >
          {confirm.okLabel}
        </button>
      </div>
    </Modal>
  );
}
