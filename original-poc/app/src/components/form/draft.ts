/**
 * 確定式の欄（useCommitField）が input に出す印と、それを読むショートカットの判定。
 * 印は `data-draft`: 今の表示が保存されている値と同じなら "clean"、打ちかけなら "dirty"。
 */

export const DRAFT_ATTR = "data-draft";
export type DraftState = "clean" | "dirty";

function draftState(el: Element): DraftState | undefined {
  const v = el.getAttribute(DRAFT_ATTR);
  return v === "clean" || v === "dirty" ? v : undefined;
}

/** 文字を打たない input（切り替え・ボタンの類）。 */
const NON_TEXT_INPUTS: ReadonlySet<string> = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "image",
  "file",
  "range",
  "color",
]);

/**
 * 元に戻す / やり直すのショートカットを、ブラウザの文字の取り消しに任せる場所か。
 * 任せないときは、エディタの元に戻す / やり直すにする。
 */
export function leavesUndoToBrowser(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const field = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
  // プレビューの中のアプリの欄はブラウザに任せる（そこからエディタの元に戻すが走ると、見えないところでプロジェクトが変わる）
  if (field && target.closest(".pv-frame")) return true;
  if (!field || target.tagName === "SELECT") return false;
  if (NON_TEXT_INPUTS.has((target as HTMLInputElement).type)) return false;
  // 文字の欄は、確定済み（今の表示 = 保存されている値）のときだけエディタ。
  // 打ちかけの欄と、印の無い欄（ダイアログの中のローカルな欄など）は文字の取り消しのまま
  return draftState(target) !== "clean";
}

/** 文字のキー（「?」など）を、欄が受け取る場所か。プレビューの中も、アプリのものにしておく。 */
export function typesText(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest(".pv-frame")) return true;
  if (target.tagName === "INPUT") return !NON_TEXT_INPUTS.has((target as HTMLInputElement).type);
  return target.tagName === "TEXTAREA" || target.tagName === "SELECT";
}

/**
 * エディタのモーダル（確認・「探して開く」・「ER から画面を生成…」・関係の種類・サンプルデータの生成）が開いているか。
 * 開いている間は、元に戻す / やり直すのショートカットでエディタの履歴を動かさない
 * （モーダルの下で、見えないままプロジェクトが変わるため）。
 * プレビュー区画の中のアプリのダイアログ（`.preview-dialog-backdrop`）は数えない。
 */
export function editorModalOpen(doc: Document = document): boolean {
  return doc.querySelector(".modal-backdrop") !== null;
}

/**
 * その Escape を、エディタのモード（プレビューの「部品を選ぶ」）の解除に使ってよいか。
 * 使わないのは、変換中（変換の取り消し）・エディタのモーダルが開いている間・打ちかけの欄にいる間
 * （その Escape は、欄の値を元に戻すために使われる）・式の候補の一覧やメニューが出ている間（それを閉じるために使われる）。
 * 欄の Escape の処理より先（capture）に呼ぶこと。後だと、欄はもう確定済みの表示に戻っていて、打ちかけだったことが分からない。
 */
export function escapeIsFree(
  e: Pick<KeyboardEvent, "key" | "isComposing" | "keyCode" | "target">,
  doc: Document = document,
): boolean {
  if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return false;
  if (editorModalOpen(doc)) return false;
  if (!(e.target instanceof Element)) return true;
  if (e.target.closest('[role="combobox"][aria-expanded="true"], [role="menu"]')) return false;
  return draftState(e.target) !== "dirty";
}

/** 確定済みの欄（今の表示 = 保存されている値）か。 */
export function isCommittedField(target: EventTarget | null): boolean {
  return target instanceof Element && draftState(target) === "clean";
}

/**
 * ブラウザの取り消し・やり直しが、フォーカスの無い確定済みの欄を書き換えようとしているか（`beforeinput`）。
 * ブラウザの取り消しの履歴は文書で 1 本なので、プレビューの欄・複数行の欄・メニューから取り消すと、
 * 別の確定済みの欄の表示だけが巻き戻る。それを止めるために使う。
 * フォーカスのある欄は止めない（その欄で取り消した打ちかけを、やり直しで戻せるように）。
 */
export function rewindsCommittedField(e: {
  inputType: string;
  target: EventTarget | null;
}): boolean {
  if (e.inputType !== "historyUndo" && e.inputType !== "historyRedo") return false;
  return (
    isCommittedField(e.target) && (e.target as Element).ownerDocument.activeElement !== e.target
  );
}

/**
 * フォーカスのある打ちかけの欄を確定する（保存の前に呼ぶ）。
 * 確定はフォーカスが外れたときに行う作りなので、外してから戻す。確定で欄が作り直されたら戻さない。
 */
export function commitFocusedDraft(): void {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || draftState(el) !== "dirty") return;
  el.blur();
  if (el.isConnected) el.focus({ preventScroll: true });
}
