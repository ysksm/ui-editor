import { afterEach, describe, expect, it, vi } from "vitest";
import {
  commitFocusedDraft,
  editorModalOpen,
  escapeIsFree,
  isCommittedField,
  leavesUndoToBrowser,
  rewindsCommittedField,
  unlessEditorModal,
} from "./draft";

afterEach(() => {
  document.body.innerHTML = "";
});

/** body に HTML を置いて、data-t の付いた要素を返す。 */
function el(html: string): HTMLElement {
  document.body.innerHTML = html;
  return document.querySelector<HTMLElement>("[data-t]")!;
}

describe("leavesUndoToBrowser（元に戻すのショートカットをブラウザに任せる場所）", () => {
  it("確定済みの欄・切り替え・選択・ボタン・欄の外では、エディタの元に戻すにする", () => {
    expect(leavesUndoToBrowser(el(`<input data-t data-draft="clean" value="a" />`))).toBe(false);
    expect(leavesUndoToBrowser(el(`<input data-t type="checkbox" />`))).toBe(false);
    expect(leavesUndoToBrowser(el(`<input data-t type="radio" />`))).toBe(false);
    expect(leavesUndoToBrowser(el(`<select data-t><option>a</option></select>`))).toBe(false);
    expect(leavesUndoToBrowser(el(`<button data-t>押す</button>`))).toBe(false);
    expect(leavesUndoToBrowser(document.body)).toBe(false);
    // window に届いたキー（target が要素でない）
    expect(leavesUndoToBrowser(window)).toBe(false);
    expect(leavesUndoToBrowser(null)).toBe(false);
  });

  it("打ちかけの欄・複数行の欄・印の無い文字の欄では、ブラウザに任せる", () => {
    expect(leavesUndoToBrowser(el(`<input data-t data-draft="dirty" value="a" />`))).toBe(true);
    expect(leavesUndoToBrowser(el(`<textarea data-t></textarea>`))).toBe(true);
    // ダイアログの中のローカルな欄（サンプルデータ生成の件数など）
    expect(leavesUndoToBrowser(el(`<input data-t type="number" value="3" />`))).toBe(true);
    expect(leavesUndoToBrowser(el(`<input data-t value="a" />`))).toBe(true);
  });

  it("プレビューの中のアプリの欄（文字・切り替え・選択）では、ブラウザに任せる", () => {
    const inFrame = (html: string) =>
      el(`<section class="pv-frame"><label>${html}</label></section>`);
    expect(leavesUndoToBrowser(inFrame(`<input data-t value="a" />`))).toBe(true);
    expect(leavesUndoToBrowser(inFrame(`<input data-t type="checkbox" />`))).toBe(true);
    expect(leavesUndoToBrowser(inFrame(`<input data-t type="radio" />`))).toBe(true);
    expect(leavesUndoToBrowser(inFrame(`<select data-t><option>a</option></select>`))).toBe(true);
    // 欄でないもの（ボタン）は今までどおりエディタ
    expect(leavesUndoToBrowser(inFrame(`<button data-t>保存</button>`))).toBe(false);
  });
});

describe("editorModalOpen（エディタのモーダルが開いているか）", () => {
  it("確認・生成などのモーダル（.modal-backdrop）があれば開いている", () => {
    expect(editorModalOpen()).toBe(false);
    el(
      `<div class="modal-backdrop"><div class="modal" role="dialog"><button data-t>やめる</button></div></div>`,
    );
    expect(editorModalOpen()).toBe(true);
    document.body.innerHTML = "";
    expect(editorModalOpen()).toBe(false);
  });

  it("プレビュー区画の中のアプリのダイアログは数えない", () => {
    el(
      `<aside aria-label="プレビュー"><div class="preview-dialog-backdrop"><div class="preview-dialog" role="dialog"><button data-t>保存</button></div></div></aside>`,
    );
    expect(editorModalOpen()).toBe(false);
  });

  it("渡した文書で調べる", () => {
    const other = document.implementation.createHTMLDocument("");
    other.body.innerHTML = `<div class="modal-backdrop"></div>`;
    expect(editorModalOpen(other)).toBe(true);
    expect(editorModalOpen(document)).toBe(false);
  });
});

describe("unlessEditorModal（履歴を動かすボタンの onClick）", () => {
  it("モーダルが開いている間は実行しない。押した時点で調べる（閉じれば実行する）", () => {
    const run = vi.fn();
    const onClick = unlessEditorModal(run);
    onClick();
    expect(run).toHaveBeenCalledTimes(1);
    el(`<div class="modal-backdrop"><div class="modal"><button data-t>やめる</button></div></div>`);
    onClick();
    expect(run).toHaveBeenCalledTimes(1);
    document.body.innerHTML = "";
    onClick();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("プレビュー区画の中のアプリのダイアログが開いていても実行する", () => {
    const run = vi.fn();
    el(
      `<aside aria-label="プレビュー"><div class="preview-dialog-backdrop"><div class="preview-dialog" role="dialog"><button data-t>保存</button></div></div></aside>`,
    );
    unlessEditorModal(run)();
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("rewindsCommittedField（ブラウザの取り消しが確定済みの欄に届いたか）", () => {
  const event = (target: EventTarget, inputType: string) => ({ target, inputType });

  it("フォーカスの無い確定済みの欄への取り消し・やり直しだけを止める", () => {
    const clean = el(`<input data-t data-draft="clean" value="a" /><input id="other" />`);
    document.getElementById("other")!.focus();
    expect(isCommittedField(clean)).toBe(true);
    expect(rewindsCommittedField(event(clean, "historyUndo"))).toBe(true);
    expect(rewindsCommittedField(event(clean, "historyRedo"))).toBe(true);
    // ふつうの入力は止めない
    expect(rewindsCommittedField(event(clean, "insertText"))).toBe(false);
    // フォーカスのある欄は止めない（その欄で取り消した打ちかけを、やり直しで戻せるように）
    clean.focus();
    expect(rewindsCommittedField(event(clean, "historyRedo"))).toBe(false);
  });

  it("打ちかけの欄・印の無い欄は止めない", () => {
    const dirty = el(`<input data-t data-draft="dirty" value="a" />`);
    expect(isCommittedField(dirty)).toBe(false);
    expect(rewindsCommittedField(event(dirty, "historyUndo"))).toBe(false);
    expect(rewindsCommittedField(event(el(`<input data-t value="a" />`), "historyUndo"))).toBe(
      false,
    );
    expect(rewindsCommittedField(event(window, "historyUndo"))).toBe(false);
  });
});

describe("commitFocusedDraft（保存の前に、打ちかけの欄を確定する）", () => {
  it("フォーカスのある打ちかけの欄のフォーカスを外して（確定）、戻す", () => {
    const input = el(`<input data-t data-draft="dirty" value="a" />`);
    const onBlur = vi.fn();
    input.addEventListener("blur", onBlur);
    input.focus();
    commitFocusedDraft();
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input);
  });

  it("確定済みの欄・欄でないものには何もしない", () => {
    const input = el(`<input data-t data-draft="clean" value="a" />`);
    const onBlur = vi.fn();
    input.addEventListener("blur", onBlur);
    input.focus();
    commitFocusedDraft();
    expect(onBlur).not.toHaveBeenCalled();
    (document.activeElement as HTMLElement).blur();
    expect(() => commitFocusedDraft()).not.toThrow();
  });

  it("確定で欄が無くなったら、フォーカスを戻さない", () => {
    const input = el(`<input data-t data-draft="dirty" value="a" />`);
    input.addEventListener("blur", () => input.remove());
    input.focus();
    commitFocusedDraft();
    expect(input.isConnected).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });
});

describe("escapeIsFree（Escape を「部品を選ぶ」の解除に使ってよいか）", () => {
  const esc = (target: EventTarget | null, more: Partial<KeyboardEvent> = {}) => ({
    key: "Escape",
    isComposing: false,
    keyCode: 27,
    target,
    ...more,
  });

  it("欄の外・確定済みの欄・ボタンでは使ってよい", () => {
    expect(escapeIsFree(esc(document.body))).toBe(true);
    expect(escapeIsFree(esc(el(`<input data-t data-draft="clean" value="a" />`)))).toBe(true);
    expect(escapeIsFree(esc(el(`<button data-t>押す</button>`)))).toBe(true);
    expect(escapeIsFree(esc(window))).toBe(true);
  });

  it("打ちかけの欄の Escape（値を戻す）は横取りしない", () => {
    expect(escapeIsFree(esc(el(`<input data-t data-draft="dirty" value="a" />`)))).toBe(false);
    // 式の候補の一覧が出ている欄（その Escape は一覧を閉じる）
    const combo = (open: boolean) =>
      el(`<input data-t role="combobox" aria-expanded="${open}" data-draft="clean" value="a" />`);
    expect(escapeIsFree(esc(combo(true)))).toBe(false);
    expect(escapeIsFree(esc(combo(false)))).toBe(true);
  });

  it("エディタのモーダルが開いている間は使わない（プレビューの中のアプリのダイアログは数えない）", () => {
    const button = el(`<div class="modal-backdrop"></div><button data-t>押す</button>`);
    expect(escapeIsFree(esc(button))).toBe(false);
    expect(escapeIsFree(esc(el(`<div class="preview-dialog-backdrop"></div><p data-t></p>`)))).toBe(
      true,
    );
  });

  it("変換中の Escape（変換の取り消し）・ほかのキーでは使わない", () => {
    expect(escapeIsFree(esc(document.body, { isComposing: true }))).toBe(false);
    expect(escapeIsFree(esc(document.body, { keyCode: 229 }))).toBe(false);
    expect(escapeIsFree(esc(document.body, { key: "Enter", keyCode: 13 }))).toBe(false);
  });
});
