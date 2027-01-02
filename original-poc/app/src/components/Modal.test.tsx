import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Modal } from "./Modal";

afterEach(cleanup);

function Opener({ closeOnBackdrop }: { closeOnBackdrop?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>開く</button>
      {open && (
        <Modal
          label="例"
          onClose={() => setOpen(false)}
          {...(closeOnBackdrop === undefined ? {} : { closeOnBackdrop })}
        >
          <p>文</p>
          <button onClick={() => setOpen(false)}>やめる</button>
          <button>進む</button>
        </Modal>
      )}
    </>
  );
}

const open = () => {
  const button = screen.getByRole("button", { name: "開く" });
  button.focus();
  fireEvent.click(button);
  return screen.getByRole("dialog", { name: "例" });
};

describe("モーダルの土台", () => {
  it("開くと中の最初のボタンへフォーカスが移り、閉じると開いたボタンへ戻る", () => {
    render(<Opener />);
    const dialog = open();
    // 後ろを押せない形（showModal）で開いている
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(document.activeElement?.textContent).toBe("やめる");
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.textContent).toBe("開く");
  });

  it("Esc（ブラウザは cancel にして届ける）で閉じる", () => {
    render(<Opener />);
    const cancel = new Event("cancel", { cancelable: true });
    fireEvent(open(), cancel);
    // 閉じるのは描くのをやめたとき（ブラウザの既定の動きでは閉じない）
    expect(cancel.defaultPrevented).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.textContent).toBe("開く");
  });

  it("背景を押して閉じるのは、そう決めたものだけ（面の中を押しても閉じない）", () => {
    const first = render(<Opener />);
    fireEvent.pointerDown(open());
    expect(screen.getByRole("dialog")).toBeTruthy();
    first.unmount();
    render(<Opener closeOnBackdrop />);
    const dialog = open();
    fireEvent.pointerDown(screen.getByText("文"));
    expect(screen.getByRole("dialog")).toBe(dialog);
    fireEvent.pointerDown(dialog);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
