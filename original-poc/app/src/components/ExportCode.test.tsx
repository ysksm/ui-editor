import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { findNode } from "@ui-editor/poc-model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { EXAMPLE_FILE_NAME, loadExample } from "../example";
import { memoryDirectory } from "../state/memory-directory.test-util";
import { createEditorStore, EditorContext } from "../state/store";

type PickerWindow = Window & { showDirectoryPicker?: unknown };

afterEach(() => {
  cleanup();
  delete (window as PickerWindow).showDirectoryPicker;
  vi.restoreAllMocks();
});

function renderEditor() {
  const store = createEditorStore({ project: loadExample() });
  act(() => store.getState().markSaved({ name: EXAMPLE_FILE_NAME }));
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  return store;
}

describe("ヘッダーの「コードを書き出す」", () => {
  it("フォルダを選べるなら、そのフォルダに書く（空でなければ確かめる）", async () => {
    const { dir, files } = memoryDirectory("device-monitor");
    (window as PickerWindow).showDirectoryPicker = vi.fn(async () => dir);
    renderEditor();
    fireEvent.click(screen.getByRole("button", { name: "コードを書き出す" }));
    await waitFor(
      () => expect(screen.getByRole("status").textContent).toContain("書き出しました"),
      {
        timeout: 5000,
      },
    );
    expect(files.get("src/App.tsx")).toContain("BrowserRouter");
    const count = files.size;
    // 2 回目は空でないので確かめる
    fireEvent.click(screen.getByRole("button", { name: "コードを書き出す" }));
    const confirm = await screen.findByRole("alertdialog", {}, { timeout: 5000 });
    expect(confirm.textContent).toContain("既にファイルがあります");
    fireEvent.click(screen.getByRole("button", { name: "上書きして書き出す" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("書き出しました"));
    expect(files.size).toBe(count);
  });

  it("選べないブラウザでは zip をダウンロードする", async () => {
    // jsdom には URL.createObjectURL が無いので置く
    const created = vi.fn<(blob: Blob) => string>(() => "blob:zip");
    URL.createObjectURL = created;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const store = renderEditor();
    fireEvent.click(screen.getByRole("button", { name: "コードを書き出す" }));
    await waitFor(
      () => expect(screen.getByRole("status").textContent).toContain("device-monitor.zip"),
      {
        timeout: 5000,
      },
    );
    expect(click).toHaveBeenCalled();
    expect(created.mock.calls[0]![0].type).toBe("application/zip");
    // 書き出した後に編集しても、結果のお知らせは残る（消えるのは「書き出せません」だけ）
    act(() => void store.getState().edit("名前を変更", (d) => void (d.name = "別の名前")));
    expect(screen.getByRole("status").textContent).toContain("device-monitor.zip");
  });

  it("式の誤りがあると、理由をお知らせに出して書き出さない。直すと（編集・元に戻す）お知らせは消える", async () => {
    const store = renderEditor();
    const breakIt = () =>
      act(
        () =>
          void store.getState().edit("文言を変更", (d) => {
            findNode(d.screens.find((c) => c.id === "deviceDetail")!.root, "status")!.props!.text =
              "状態: {{ record?.status";
          }),
      );
    const failed = async () => {
      fireEvent.click(screen.getByRole("button", { name: "コードを書き出す" }));
      const alert = await screen.findByRole("alert", {}, { timeout: 5000 });
      expect(alert.textContent).toContain("コードを書き出せません");
    };
    // 元に戻して直す
    breakIt();
    await failed();
    act(() => store.getState().undo());
    expect(screen.queryByRole("alert")).toBeNull();
    // 編集で直す
    breakIt();
    await failed();
    // プロジェクトが変わらない操作（選択・ビューの切り替え）では残る
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    act(() => store.getState().setView("flow"));
    expect(screen.getByRole("alert").textContent).toContain("コードを書き出せません");
    act(
      () =>
        void store.getState().edit("文言を変更", (d) => {
          findNode(d.screens.find((c) => c.id === "deviceDetail")!.root, "status")!.props!.text =
            "状態: {{ record?.status }}";
        }),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
