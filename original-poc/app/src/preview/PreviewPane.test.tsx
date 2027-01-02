import {
  addField,
  createEmptyProject,
  findNode,
  renameContainerId,
  renameField,
  type Project,
} from "@ui-editor/poc-model";
import { currentFrame, startAt } from "@ui-editor/poc-runtime";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { loadExample } from "../example";
import { createEditorStore, EditorContext, type InitialState } from "../state/store";
import { FrameView } from "./PreviewPane";
import { restrictExample } from "./restrict-example.test-util";

afterEach(cleanup);

function renderApp(initial: Partial<InitialState> = {}) {
  const store = createEditorStore({ project: loadExample(), view: "er", ...initial });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  return store;
}

const toggle = () => screen.getByRole("button", { name: "▶ プレビュー" });

function renderWithPreview(view: "er" | "flow" = "er", initial: Partial<InitialState> = {}) {
  const store = renderApp({ view, ...initial });
  fireEvent.click(toggle());
  return store;
}

const pane = () => screen.getByRole("complementary", { name: "プレビュー" });
const frame = (name: string) => within(pane()).getByRole("region", { name });

describe("プレビュー", () => {
  it("最初の画面から、ボタン・行クリックで辿り、戻れる", () => {
    renderWithPreview();
    expect(frame("画面: ダッシュボード")).toBeTruthy();
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    const list = frame("画面: 機器一覧");
    fireEvent.click(within(list).getByText("コアスイッチ B"));
    const detail = frame("画面: 機器詳細");
    expect(within(detail).getByRole("heading", { name: "コアスイッチ B" })).toBeTruthy();
    expect(within(detail).getByText("型番: CS-9000")).toBeTruthy();
    fireEvent.click(within(pane()).getByRole("button", { name: "戻る" }));
    expect(frame("画面: 機器一覧")).toBeTruthy();
  });

  it("ダイアログを重ねて表示し、閉じると呼び出し元に戻る。削除すると一覧から消える", () => {
    renderWithPreview();
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    fireEvent.click(within(frame("画面: 機器一覧")).getByText("無線 AP 2F"));
    fireEvent.click(within(frame("画面: 機器詳細")).getByRole("button", { name: "削除" }));
    const dialog = within(pane()).getByRole("dialog", { name: "削除の確認" });
    expect(dialog.textContent).toContain("「無線 AP 2F」を削除しますか？");
    fireEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));
    expect(within(pane()).queryByRole("dialog")).toBeNull();
    expect(frame("画面: 機器詳細")).toBeTruthy();
    fireEvent.click(within(frame("画面: 機器詳細")).getByRole("button", { name: "削除" }));
    fireEvent.click(
      within(within(pane()).getByRole("dialog")).getByRole("button", { name: "削除する" }),
    );
    const list = frame("画面: 機器一覧");
    expect(within(list).queryByText("無線 AP 2F")).toBeNull();
    // データをリセットすると戻る（元のサンプルデータは変わらない）
    fireEvent.click(within(pane()).getByRole("button", { name: "データをリセット" }));
    expect(within(frame("画面: 機器一覧")).getByText("無線 AP 2F")).toBeTruthy();
  });

  it("選択＋ボタン: 選ぶまで「編集」は押せない。フォームで直して保存すると一覧に反映される", () => {
    renderWithPreview();
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    const list = () => frame("画面: 機器一覧");
    const edit = () => within(list()).getByRole("button", { name: "編集" }) as HTMLButtonElement;
    expect(edit().disabled).toBe(true);
    fireEvent.click(within(list()).getByLabelText("dev-005 を選ぶ"));
    expect(edit().disabled).toBe(false);
    fireEvent.click(edit());
    const form = within(pane()).getByRole("dialog", { name: "機器の編集" });
    const name = within(form).getByLabelText("名前") as HTMLInputElement;
    expect(name.value).toBe("環境センサー サーバー室");
    fireEvent.change(name, { target: { value: "" } });
    fireEvent.click(within(form).getByRole("button", { name: "保存" }));
    expect(within(form).getByText("必須の項目です")).toBeTruthy();
    fireEvent.change(within(form).getByLabelText(/^名前/), { target: { value: "温度センサー" } });
    fireEvent.click(within(form).getByRole("button", { name: "保存" }));
    expect(within(pane()).queryByRole("dialog")).toBeNull();
    expect(within(list()).getByText("温度センサー")).toBeTruthy();
    fireEvent.click(within(pane()).getByRole("button", { name: /ログ/ }));
    expect(within(pane()).getByRole("list", { name: "ログ" }).textContent).toContain(
      "機器 dev-005 を保存",
    );
  });

  it("プレビューで変えたデータを、サンプルデータとして保存できる（元に戻すで戻る）", () => {
    const store = renderWithPreview();
    const save = () =>
      within(pane()).getByRole("button", {
        name: "このデータをサンプルデータにする",
      }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    fireEvent.click(within(frame("画面: 機器一覧")).getByText("無線 AP 2F"));
    fireEvent.click(within(frame("画面: 機器詳細")).getByRole("button", { name: "削除" }));
    fireEvent.click(
      within(within(pane()).getByRole("dialog")).getByRole("button", { name: "削除する" }),
    );
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    expect(store.getState().project.data.Device!.map((d) => d.id)).not.toContain("dev-004");
    expect(save().disabled).toBe(true);
    // 何が起きたかと戻し方を、お知らせで伝える
    expect(screen.getByText("サンプルデータを置き換えました（元に戻すで戻せます）")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "↶ 元に戻す" }));
    expect(store.getState().project.data.Device!.map((d) => d.id)).toContain("dev-004");
  });

  it("フロー図で、今いる画面とたどった遷移を強調する", () => {
    const store = renderWithPreview("flow");
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    const node = document.querySelector('[data-container="devices"]')!;
    expect(node.className).toContain("current");
    expect(document.querySelector('[data-container="dashboard"]')!.className).toContain("visited");
    act(() => store.getState().togglePreview(false));
    expect(document.querySelector('[data-container="devices"]')!.className).not.toContain(
      "current",
    );
  });
});

describe("プレビューの表: 評価できない式の印", () => {
  it("見出し・値の式が評価できなければ、その場所に ⚠（理由は title）。ほかのセルはそのまま", () => {
    const project = loadExample();
    const table = findNode(project.screens[1]!.root, "table")!;
    const columns = table.props!.columns as { header: string; value: string }[];
    columns[0]!.header = "{{ nope }}";
    columns[2]!.value = "{{ rw.name }}";
    renderApp({ project });
    fireEvent.click(toggle());
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    const list = frame("画面: 機器一覧");
    const marks = (scope: string) =>
      [...list.querySelectorAll(`${scope} .pv-binding-error`)].map((e) => e.getAttribute("title"));
    expect(marks("thead")).toEqual(["{{ nope }}: nope は定義されていません"]);
    // 行ごとに 1 つずつ（機器は 5 件）
    expect(marks("tbody")).toEqual(Array(5).fill("{{ rw.name }}: rw は定義されていません"));
    expect(within(list).getByText("コアスイッチ B")).toBeTruthy();
  });
});

describe("プレビュー区画の外枠", () => {
  const ops = () => pane().querySelector<HTMLElement>(".preview-toolbar-ops")!;
  const head = () => pane().querySelector<HTMLElement>(".preview-toolbar-head")!;

  it("ツールバー: 1 段目に見出し・移動・「部品を選ぶ」・×、2 段目にデータの操作とログ。全部のボタンに説明（title）がある", () => {
    renderWithPreview();
    expect(head().textContent).toContain("プレビュー");
    const name = (b: HTMLElement) => b.getAttribute("aria-label") ?? b.textContent;
    // DOM の順 = Tab の順。× だけは見た目（1 段目の右端）より先で、見出しのすぐ後（開いて Tab 1 回で閉じられる）
    expect(head().firstElementChild?.id).toBe("preview-heading");
    expect(within(head()).getAllByRole("button").map(name)).toEqual([
      "プレビューを閉じる",
      "戻る",
      "最初から",
      "部品を選ぶ",
    ]);
    const names = within(ops()).getAllByRole("button").map(name);
    expect(names.slice(0, 2)).toEqual(["データをリセット", "このデータをサンプルデータにする"]);
    expect(names[2]).toMatch(/^ログ（\d+）$/);
    expect(names).toHaveLength(3);
    // 2 段に収めるために見える文字は縮めてある。名前（aria-label）は元のまま
    expect(
      within(ops()).getByRole("button", { name: "このデータをサンプルデータにする" }).textContent,
    ).toBe("サンプルデータにする");
    for (const b of within(pane().querySelector<HTMLElement>(".preview-toolbar")!).getAllByRole(
      "button",
    ))
      expect(b.title, b.textContent ?? "").not.toBe("");
    // 「最初から」は、データも元に戻ることを伝える
    expect(within(head()).getByRole("button", { name: "最初から" }).title).toContain("データ");
  });

  it("画面はスクロールする層の中、ダイアログの暗幕はその外（装置の枠の直下）に置く", () => {
    renderWithPreview();
    const device = pane().querySelector(".preview-device")!;
    const layer = device.querySelector(":scope > .preview-scroll")!;
    expect(layer.contains(frame("画面: ダッシュボード"))).toBe(true);
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    fireEvent.click(within(frame("画面: 機器一覧")).getByLabelText("dev-003 を選ぶ"));
    fireEvent.click(within(frame("画面: 機器一覧")).getByRole("button", { name: "編集" }));
    const dialog = within(pane()).getByRole("dialog", { name: "機器の編集" });
    const backdrop = dialog.closest(".preview-dialog-backdrop")!;
    expect(backdrop.parentElement).toBe(device);
    expect(layer.contains(dialog)).toBe(false);
    // ダイアログの下の画面は残す
    expect(layer.contains(frame("画面: 機器一覧"))).toBe(true);
  });

  it("帯: パラメータは「名前: 値」の札で出す（生の JSON にしない）。画面名は別の要素で、全文を title に持つ", () => {
    renderWithPreview();
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    // パラメータの無い画面には札を出さない
    expect(frame("画面: 機器一覧").querySelector(".pv-frame-params")).toBeNull();
    fireEvent.click(within(frame("画面: 機器一覧")).getByText("コアスイッチ B"));
    const band = frame("画面: 機器詳細").querySelector<HTMLElement>(".pv-frame-title")!;
    const chip = within(band).getByText("deviceId: dev-002");
    expect(chip.title).toBe("deviceId: dev-002");
    expect(band.textContent).not.toMatch(/[{}"]/);
    const name = band.querySelector<HTMLElement>(".pv-frame-name")!;
    expect(name.textContent).toBe("機器詳細");
    expect(name.title).toBe("機器詳細");
    expect(band.querySelector(".pv-frame-missing")).toBeNull();
  });

  it("帯: 必須のパラメータが渡されていなければ、その名前を出す（「この画面のプレビュー」と共通の FrameView）", () => {
    const project = loadExample();
    const runtime = startAt(project, "deviceDetail", {});
    render(
      <FrameView
        project={project}
        runtime={runtime}
        frame={currentFrame(runtime)!}
        active
        onRuntime={() => {}}
      />,
    );
    const band = screen
      .getByRole("region", { name: "画面: 機器詳細" })
      .querySelector<HTMLElement>(".pv-frame-title")!;
    const missing = within(band).getByText("deviceId が渡されていません");
    // 帯が狭いと省略されるので、title も「どのパラメータか」から始める
    expect(missing.title).toMatch(/^deviceId が渡されていません。必須のパラメータに/);
    expect(band.querySelector(".pv-frame-params")).toBeNull();
    // × と「画面ビューで開く」は、渡したときだけ出す
    expect(screen.queryByRole("button", { name: "閉じる" })).toBeNull();
    expect(screen.queryByRole("button", { name: "画面ビューで開く" })).toBeNull();
  });

  /** 機器の編集ダイアログの中から、もう 1 つダイアログ（削除の確認）を開けるようにした題材。 */
  function nestedDialogs(): Project {
    const project = structuredClone(loadExample());
    const edit = project.dialogs.find((d) => d.id === "deviceEdit")!;
    edit.root!.children!.push({
      id: "toDelete",
      type: "Button",
      props: { label: "この機器を消す" },
      events: {
        click: [
          {
            type: "openDialog",
            dialog: "deviceDelete",
            params: { deviceId: "{{ params.deviceId }}" },
          },
        ],
      },
    });
    return project;
  }

  it("ダイアログの帯の × で閉じる（キャンセルと同じ）。× は最前面のダイアログにだけ出す", () => {
    const store = renderWithPreview("er", { project: nestedDialogs() });
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    const list = () => frame("画面: 機器一覧");
    fireEvent.click(within(list()).getByLabelText("dev-003 を選ぶ"));
    fireEvent.click(within(list()).getByRole("button", { name: "編集" }));
    const form = () => within(pane()).getByRole("dialog", { name: "機器の編集" });
    // 画面の帯には出さない。区画の中の「閉じる」は、開いているダイアログの × の 1 つだけ
    expect(within(list()).queryByRole("button", { name: "閉じる" })).toBeNull();
    expect(within(pane()).getAllByRole("button", { name: "閉じる" })).toHaveLength(1);
    expect(within(form()).getByText("deviceId: dev-003")).toBeTruthy();
    // 重ねて開くと、× は上のダイアログに移る
    fireEvent.click(within(form()).getByRole("button", { name: "この機器を消す" }));
    const confirm = within(pane()).getByRole("dialog", { name: "削除の確認" });
    expect(within(form()).queryByRole("button", { name: "閉じる" })).toBeNull();
    fireEvent.click(within(confirm).getByRole("button", { name: "閉じる" }));
    expect(within(pane()).queryByRole("dialog", { name: "削除の確認" })).toBeNull();
    // 打ちかけを捨てて閉じる（保存しない）
    fireEvent.change(within(form()).getByLabelText("名前"), { target: { value: "書きかけ" } });
    fireEvent.click(within(form()).getByRole("button", { name: "閉じる" }));
    expect(within(pane()).queryByRole("dialog")).toBeNull();
    expect(within(list()).queryByText("書きかけ")).toBeNull();
    expect(within(list()).getByText("エッジルーター 1F")).toBeTruthy();
    expect(store.getState().runtime!.data).toBe(store.getState().project.data);
  });

  /** 区画の見出し（キーボードで開いたときのフォーカスの移し先）。 */
  const heading = () => head().querySelector<HTMLElement>("strong")!;

  it("キーボードで開くと区画の見出しへフォーカスを移し、キーボードで閉じると「▶ プレビュー」へ戻す。マウスでは動かさない", () => {
    renderApp();
    // マウス（click の detail が 1 以上）: フォーカスはそのまま
    fireEvent.click(toggle(), { detail: 1 });
    expect(pane().contains(document.activeElement)).toBe(false);
    fireEvent.click(within(pane()).getByRole("button", { name: "プレビューを閉じる" }), {
      detail: 1,
    });
    expect(screen.queryByRole("complementary", { name: "プレビュー" })).toBeNull();
    expect(document.activeElement).not.toBe(toggle());
    // キーボード（Enter・Space で押すと detail は 0）
    fireEvent.click(toggle());
    expect(heading().textContent).toBe("プレビュー");
    expect(document.activeElement).toBe(heading());
    fireEvent.click(within(pane()).getByRole("button", { name: "プレビューを閉じる" }));
    expect(document.activeElement).toBe(toggle());
  });

  it("区画そのものと画面の層は、フォーカスを受ける要素にしない（受けるのは見出しだけ。Tab の順には入れない）", () => {
    // 区画が受けると、中の押せない所（画面の文字・余白）のクリックで区画がフォーカスを取り、
    // キーでの画面・ダイアログ・ログの送りと Tab の続きが、押した場所からではなくなる
    renderWithPreview();
    expect(pane().hasAttribute("tabindex")).toBe(false);
    for (const cls of [".preview-toolbar", ".preview-device", ".preview-scroll"])
      expect(pane().querySelector(cls)!.hasAttribute("tabindex"), cls).toBe(false);
    expect(heading().getAttribute("tabindex")).toBe("-1");
    // 仕切りが指す id は、区画に残す
    expect(pane().id).toBe("preview-pane");
    expect(heading().id).not.toBe(pane().id);
  });

  it("区画を開閉しても、ビュー（main）とビュー切替は作り直さない（スクロール位置や図の表示位置が残る）", () => {
    renderApp({ view: "screen" });
    const main = screen.getByRole("main");
    const nav = screen.getByRole("navigation", { name: "ビュー" });
    const list = screen.getByRole("navigation", { name: "画面とダイアログ" });
    // マウス・キーボードのどちらで開閉しても、同じ要素のまま
    for (const detail of [1, 0]) {
      fireEvent.click(toggle(), { detail });
      expect(pane()).toBeTruthy();
      expect(screen.getByRole("main")).toBe(main);
      expect(screen.getByRole("navigation", { name: "ビュー" })).toBe(nav);
      expect(screen.getByRole("navigation", { name: "画面とダイアログ" })).toBe(list);
      fireEvent.click(within(pane()).getByRole("button", { name: "プレビューを閉じる" }), {
        detail,
      });
      expect(screen.queryByRole("complementary", { name: "プレビュー" })).toBeNull();
      expect(screen.getByRole("main")).toBe(main);
      expect(screen.getByRole("navigation", { name: "ビュー" })).toBe(nav);
      expect(screen.getByRole("navigation", { name: "画面とダイアログ" })).toBe(list);
    }
  });

  it("区画の幅: ストアの幅を --preview-width で渡し、仕切りのキーで変えるとストアに入る", () => {
    const store = renderWithPreview("er", { previewWidth: 512 });
    const body = document.querySelector<HTMLElement>(".body.with-preview")!;
    const sep = screen.getByRole("separator", { name: "プレビューの幅" });
    expect(body.style.getPropertyValue("--preview-width")).toBe("512px");
    expect(sep.getAttribute("aria-valuenow")).toBe("512");
    expect(sep.getAttribute("aria-controls")).toBe(pane().id);
    // 仕切りは、メインと区画の間に置く（Tab の順もその順）
    expect(sep.previousElementSibling?.tagName).toBe("MAIN");
    expect(sep.nextElementSibling).toBe(pane());
    fireEvent.keyDown(sep, { key: "ArrowLeft" });
    expect(store.getState().previewWidth).toBe(528);
    expect(body.style.getPropertyValue("--preview-width")).toBe("528px");
    fireEvent.keyDown(sep, { key: "Home" });
    expect(store.getState().previewWidth).toBe(320);
    fireEvent.keyDown(sep, { key: "ArrowRight" });
    expect(store.getState().previewWidth).toBe(320);
    fireEvent.doubleClick(sep);
    expect(store.getState().previewWidth).toBe(400);
    // 閉じると仕切りも幅の指定も無くなり、開き直すと同じ幅
    act(() => store.getState().setPreviewWidth(480));
    act(() => store.getState().togglePreview(false));
    expect(screen.queryByRole("separator")).toBeNull();
    expect(
      document.querySelector<HTMLElement>(".body")!.style.getPropertyValue("--preview-width"),
    ).toBe("");
    act(() => store.getState().togglePreview(true));
    expect(
      document.querySelector<HTMLElement>(".body")!.style.getPropertyValue("--preview-width"),
    ).toBe("480px");
  });

  it("窓に入らない幅は表示だけを収める（決めた幅は書き換えない）。動かせば、表示している幅から変わる", () => {
    // jsdom はレイアウトしないので、本体（.body）の幅だけ 1100px と答えさせる
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("body") ? 1100 : 0;
      },
    });
    try {
      const store = renderWithPreview("er", { previewWidth: 1000 });
      const body = document.querySelector<HTMLElement>(".body.with-preview")!;
      const sep = screen.getByRole("separator", { name: "プレビューの幅" });
      // 1100px の本体では 552px まで
      expect(body.style.getPropertyValue("--preview-width")).toBe("552px");
      expect(sep.getAttribute("aria-valuenow")).toBe("552");
      expect(sep.getAttribute("aria-valuemax")).toBe("552");
      expect(store.getState().previewWidth).toBe(1000);
      // 上限でさらに広げようとしても動かないので、決めた幅はそのまま（窓を広げれば 1000px に戻る）
      fireEvent.keyDown(sep, { key: "ArrowLeft" });
      fireEvent.keyDown(sep, { key: "End" });
      expect(store.getState().previewWidth).toBe(1000);
      // 狭めると、表示している 552px から 16px 動く（1000px からではない）
      fireEvent.keyDown(sep, { key: "ArrowRight" });
      expect(store.getState().previewWidth).toBe(536);
      expect(body.style.getPropertyValue("--preview-width")).toBe("536px");
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, "clientWidth", original);
      else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    }
  });
});

describe("プレビュー区画と編集の連動", () => {
  const marks = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(".pv-mark")];
  const pick = () => within(pane()).getByRole("button", { name: "部品を選ぶ" });

  /** jsdom はレイアウトしないので、その位置に重なっている要素（手前から）を決めて答えさせる。 */
  function withElementsAt(stack: () => Element[], run: () => void) {
    const doc = document as { elementsFromPoint?: unknown };
    const original = doc.elementsFromPoint;
    doc.elementsFromPoint = () => stack();
    try {
      run();
    } finally {
      if (original) doc.elementsFromPoint = original;
      else delete doc.elementsFromPoint;
    }
  }

  it("木で選んだ部品に枠を出す。区画に出すのは、画面ビューを開いていて、区画がその画面を表示しているときだけ", () => {
    const store = renderWithPreview("er");
    act(() => {
      store.getState().setView("screen");
      store.getState().select({ kind: "node", container: "devices", node: "toDashboard" });
    });
    // 区画はダッシュボード: 枠なし
    expect(marks(pane())).toHaveLength(0);
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    const [mark] = marks(pane());
    expect(marks(pane())).toHaveLength(1);
    // ラベルは属性に持ち、CSS で出す（DOM の文字にしない）。層は読み上げ・フォーカスに関わらない
    expect(mark!.dataset.label).toBe("Button toDashboard");
    const layer = mark!.closest<HTMLElement>(".pv-marks")!;
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    expect(layer.textContent).toBe("");
    expect(layer.querySelector("[tabindex]")).toBeNull();
    // 送る箱の中（フレームの兄弟）に置く
    expect(layer.parentElement).toBe(pane().querySelector(".preview-scroll"));
    expect(layer.previousElementSibling).toBe(frame("画面: 機器一覧"));
    // 部品の選択を外す・ほかのビューへ移ると消える
    act(() => store.getState().select({ kind: "container", id: "devices" }));
    expect(pane().querySelector(".pv-marks")).toBeNull();
    act(() => store.getState().select({ kind: "node", container: "devices", node: "table" }));
    expect(marks(pane())).toHaveLength(1);
    act(() => store.getState().setView("flow"));
    expect(marks(pane())).toHaveLength(0);
  });

  it("区画のダイアログの中の部品にも枠を出す", () => {
    const store = renderWithPreview("er");
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    fireEvent.click(within(frame("画面: 機器一覧")).getByLabelText("dev-003 を選ぶ"));
    fireEvent.click(within(frame("画面: 機器一覧")).getByRole("button", { name: "編集" }));
    act(() => store.getState().openInScreenView("deviceEdit", "save"));
    const dialog = within(pane()).getByRole("dialog", { name: "機器の編集" });
    expect(marks(dialog).map((m) => m.dataset.label)).toEqual(["Button save"]);
    // 下の画面（機器一覧）には出さない
    expect(marks(pane().querySelector<HTMLElement>(".preview-scroll")!)).toHaveLength(0);
  });

  it("「部品を選ぶ」が入の間は、区画の中を押してもアクションを動かさず、画面ビューでその部品を選ぶ。Esc で切に戻る", () => {
    const store = renderWithPreview("flow");
    expect(pick().getAttribute("aria-pressed")).toBe("false");
    expect(pane().querySelector(".pv-pick")).toBeNull();
    fireEvent.click(pick());
    expect(pick().getAttribute("aria-pressed")).toBe("true");
    const surface = pane().querySelector<HTMLElement>(".preview-scroll .pv-pick")!;
    // 面はフォーカスを受けない
    expect(surface.hasAttribute("tabindex")).toBe(false);
    const button = within(frame("画面: ダッシュボード")).getByRole("button", {
      name: "機器一覧へ",
    });
    withElementsAt(
      () => [surface, button, button.parentElement!],
      () => fireEvent.click(surface),
    );
    // 遷移していない（区画はダッシュボードのまま）。画面ビューが開いて、押した部品が選ばれている
    expect(frame("画面: ダッシュボード")).toBeTruthy();
    expect(store.getState().runtime!.history).toHaveLength(1);
    expect(store.getState().view).toBe("screen");
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "dashboard",
      node: button.getAttribute("data-node"),
    });
    expect(
      within(screen.getByRole("region", { name: "中身" }))
        .getByText(button.getAttribute("data-node")!)
        .closest(".outline-row")!
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByRole("region", { name: "部品の編集" }).textContent).toContain("文言");
    // 選んだ部品に枠が出る（ラベルの置き場所は測った位置で決まるので、ここでは見ない）
    expect(marks(pane()).map((m) => m.classList.contains("pv-mark-selected"))).toEqual([true]);
    // 部品の無い所を押しても何も起きない
    const before = store.getState().selection;
    withElementsAt(
      () => [surface, pane().querySelector(".pv-frame-body")!],
      () => fireEvent.click(surface),
    );
    expect(store.getState().selection).toBe(before);
    // Esc で切。切のときは今までどおり動く
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(store.getState().picking).toBe(false);
    expect(pick().getAttribute("aria-pressed")).toBe("false");
    expect(pane().querySelector(".pv-pick")).toBeNull();
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    expect(frame("画面: 機器一覧")).toBeTruthy();
  });

  it("「部品を選ぶ」が入の間は、キーボードで中のボタンを押しても（面を通らない click）、アクションの代わりにその部品を選ぶ", () => {
    const store = renderWithPreview("flow");
    fireEvent.click(pick());
    // キーボードの Enter・Space は、フォーカスのあるボタンに click を起こす（面は通らない）
    const button = within(frame("画面: ダッシュボード")).getByRole("button", {
      name: "機器一覧へ",
    });
    fireEvent.click(button);
    expect(frame("画面: ダッシュボード")).toBeTruthy();
    expect(store.getState().runtime!.history).toHaveLength(1);
    expect(store.getState().selection).toEqual({
      kind: "node",
      container: "dashboard",
      node: button.getAttribute("data-node"),
    });
    // 帯のボタン（フレームの中身の外）は、入の間も今までどおり動く
    act(() => store.getState().setView("flow"));
    fireEvent.click(within(pane()).getByRole("button", { name: "画面ビューで開く" }));
    expect(store.getState().view).toBe("screen");
    // 切にすれば、同じ押し方でアクションが動く
    fireEvent.click(pick());
    fireEvent.click(
      within(frame("画面: ダッシュボード")).getByRole("button", { name: "機器一覧へ" }),
    );
    expect(frame("画面: 機器一覧")).toBeTruthy();
  });

  it("Esc は、打ちかけの欄にいる間とモーダルが開いている間は「部品を選ぶ」を切にしない", () => {
    const store = renderWithPreview("er");
    fireEvent.click(pick());
    const name = screen.getByLabelText("プロジェクト名") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "打ちかけ" } });
    fireEvent.keyDown(name, { key: "Escape" });
    // 欄の値が戻るだけ
    expect(name.value).toBe(store.getState().project.name);
    expect(store.getState().picking).toBe(true);
    act(() => store.getState().requestConfirm("確かめる", "はい", () => {}));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(store.getState().picking).toBe(true);
    act(() => store.getState().closeConfirm());
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(store.getState().picking).toBe(false);
  });

  it("帯の「画面ビューで開く」は最前面のフレームにだけ出し、押すと画面ビューでその画面・ダイアログが開く", () => {
    const store = renderWithPreview("er");
    const open = () => within(pane()).getAllByRole("button", { name: "画面ビューで開く" });
    expect(open()).toHaveLength(1);
    expect(frame("画面: ダッシュボード").contains(open()[0]!)).toBe(true);
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    fireEvent.click(within(frame("画面: 機器一覧")).getByLabelText("dev-003 を選ぶ"));
    fireEvent.click(within(frame("画面: 機器一覧")).getByRole("button", { name: "編集" }));
    // ダイアログが開いている間は、ダイアログの帯にだけ（× の左）
    const dialog = within(pane()).getByRole("dialog", { name: "機器の編集" });
    expect(open()).toHaveLength(1);
    expect(dialog.contains(open()[0]!)).toBe(true);
    expect(open()[0]!.nextElementSibling).toBe(
      within(dialog).getByRole("button", { name: "閉じる" }),
    );
    fireEvent.click(open()[0]!);
    expect(store.getState().view).toBe("screen");
    expect(store.getState().selection).toEqual({ kind: "container", id: "deviceEdit" });
    expect(screen.getByRole("region", { name: "役割とエンティティ" }).textContent).toContain(
      "機器の編集",
    );
    // 区画はそのまま（ダイアログは開いたまま）
    expect(within(pane()).getByRole("dialog", { name: "機器の編集" })).toBeTruthy();
    // 「この画面のプレビュー」の帯には出さない
    fireEvent.click(
      within(screen.getByRole("region", { name: "この画面のプレビュー" })).getByRole("button", {
        name: "この画面のプレビュー",
      }),
    );
    expect(
      within(screen.getByRole("region", { name: "この画面のプレビュー" })).queryByRole("button", {
        name: "画面ビューで開く",
      }),
    ).toBeNull();
  });

  it("ダイアログから始めたときは、下の画面が無いことを伝える。閉じた後は「最初から」を案内する", () => {
    const store = renderWithPreview("er");
    act(() => store.getState().startPreviewAt("deviceDelete", { deviceId: "dev-001" }));
    const dialog = within(pane()).getByRole("dialog", { name: "削除の確認" });
    expect(dialog.textContent).toContain("「コアスイッチ A」を削除しますか？");
    const layer = pane().querySelector<HTMLElement>(".preview-scroll")!;
    expect(layer.textContent).toBe("下の画面はありません（このダイアログだけを開いています）");
    fireEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));
    expect(within(pane()).queryByRole("dialog")).toBeNull();
    expect(layer.textContent).toBe(
      "表示する画面がありません（「最初から」で最初の画面から始められます）",
    );
    fireEvent.click(within(pane()).getByRole("button", { name: "最初から" }));
    expect(frame("画面: ダッシュボード")).toBeTruthy();
  });
});

describe("プレビュー区画の鮮度と手応え", () => {
  const bands = () => [...pane().querySelectorAll<HTMLElement>(".preview-band")];
  const save = () =>
    within(pane()).getByRole("button", {
      name: "このデータをサンプルデータにする",
    }) as HTMLButtonElement;
  /** データビューのセルを直して確定する。 */
  const setCell = (label: string, value: string) => {
    const cell = screen.getByLabelText(label);
    fireEvent.change(cell, { target: { value } });
    fireEvent.blur(cell);
  };
  const rowOf = (name: string) =>
    within(frame("画面: 機器一覧")).getByText(name).closest("tr")!.textContent;
  /** 区画の一覧で機器（既定は dev-003）を選び、名前を直して保存する（区画のデータが変わる）。 */
  const renameInPane = (id = "dev-003", name = "区画で直した名前") => {
    fireEvent.click(within(frame("画面: 機器一覧")).getByLabelText(`${id} を選ぶ`));
    fireEvent.click(within(frame("画面: 機器一覧")).getByRole("button", { name: "編集" }));
    const dialog = within(pane()).getByRole("dialog", { name: "機器の編集" });
    fireEvent.change(within(dialog).getByLabelText(/^名前/), { target: { value: name } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存" }));
  };

  it("データビューで直したサンプルデータが、開いている区画にすぐ出る（区画の選択は残る）", () => {
    renderApp({ view: "data" });
    fireEvent.click(toggle());
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    fireEvent.click(within(frame("画面: 機器一覧")).getByLabelText("dev-003 を選ぶ"));
    setCell("dev-001 の 型番", "CS-9000X");
    expect(rowOf("コアスイッチ A")).toContain("CS-9000X");
    const radio = within(frame("画面: 機器一覧")).getByLabelText("dev-003 を選ぶ");
    expect((radio as HTMLInputElement).checked).toBe(true);
    // 区画は自分ではデータを変えていないので、帯は出ず、昇格のボタンも押せないまま
    expect(bands()).toHaveLength(0);
    expect(save().disabled).toBe(true);
  });

  it("区画でデータを変えた後にサンプルデータが変わると、差し替えずに帯で知らせる。昇格は確かめてから。「読み直す」で取り込む", () => {
    const store = renderApp({ view: "data" });
    fireEvent.click(toggle());
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    renameInPane();
    expect(bands()).toHaveLength(0);
    setCell("dev-002 の 型番", "CS-9000Y");
    // 区画は自分の変更を持ったまま（データビューの編集は入っていない）
    expect(rowOf("コアスイッチ B")).not.toContain("CS-9000Y");
    expect(rowOf("区画で直した名前")).toBeTruthy();
    expect(bands()).toHaveLength(1);
    expect(within(bands()[0]!).getByRole("status").textContent).toBe(
      "サンプルデータが変わりました",
    );

    // 帯はツールバーと装置の枠の間。フレームと送る箱の外で、フォーカスを受けない
    const box = bands()[0]!.parentElement!;
    expect(box.className).toBe("preview-bands");
    expect(box.previousElementSibling?.className).toBe("preview-toolbar");
    expect(box.nextElementSibling?.className).toBe("preview-device");
    expect(box.hasAttribute("tabindex")).toBe(false);
    expect(bands()[0]!.hasAttribute("tabindex")).toBe(false);

    // 昇格: データビューの編集を上書きするので、確かめてから
    fireEvent.click(save());
    const confirm = screen.getByRole("alertdialog");
    expect(confirm.textContent).toContain("読み込んだ後に変わっています");
    expect(store.getState().project.data.Device![1]!.model).toBe("CS-9000Y");
    fireEvent.click(within(confirm).getByRole("button", { name: "やめる" }));
    expect(store.getState().project.data.Device![1]!.model).toBe("CS-9000Y");
    expect(bands()).toHaveLength(1);

    // 読み直す: 区画が今のサンプルデータになる（区画で変えたデータは無くなる）
    fireEvent.click(within(pane()).getByRole("button", { name: "読み直す" }));
    expect(rowOf("コアスイッチ B")).toContain("CS-9000Y");
    expect(within(frame("画面: 機器一覧")).queryByText("区画で直した名前")).toBeNull();
    expect(bands()).toHaveLength(0);
    expect(save().disabled).toBe(true);

    // もう一度区画で変えて、今度は置き換える
    renameInPane();
    setCell("dev-001 の 型番", "CS-9000X");
    fireEvent.click(save());
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "置き換える" }),
    );
    const devices = store.getState().project.data.Device!;
    expect(devices[2]!.name).toBe("区画で直した名前");
    expect(devices[0]!.model).toBe("CS-9000");
    expect(bands()).toHaveLength(0);
    expect(screen.getByText("サンプルデータを置き換えました（元に戻すで戻せます）")).toBeTruthy();

    // 置き換えを元に戻す: サンプルデータは CS-9000X の版に戻る。区画の変更は黙って消さず、帯で知らせる
    act(() => store.getState().undo());
    expect(store.getState().project.data.Device![0]!.model).toBe("CS-9000X");
    expect(rowOf("区画で直した名前")).toBeTruthy();
    expect(rowOf("コアスイッチ A")).not.toContain("CS-9000X");
    expect(bands()).toHaveLength(1);
    expect(within(bands()[0]!).getByRole("status").textContent).toBe(
      "サンプルデータが変わりました",
    );
  });

  it("区画がデータを変えていても、サンプルデータが変わっていなければ、昇格は確かめずに実行する", () => {
    const store = renderWithPreview();
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    renameInPane();
    fireEvent.click(save());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(store.getState().project.data.Device![2]!.name).toBe("区画で直した名前");
  });

  it("区画が読んだ後に属性の id を変えたら、古い形のままの区画のデータはサンプルデータにしない（確認も出さず、理由を知らせる）。「読み直す」の後はできる", () => {
    const store = renderApp({ view: "data" });
    const errors = () => store.getState().issues.filter((i) => i.severity === "error");
    fireEvent.click(toggle());
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    renameInPane();
    // ER で機器の属性 model の id を変える（サンプルデータは新しい名前に移る。区画は自分の変更を持っているので、帯が出る）
    act(
      () =>
        void store
          .getState()
          .edit("属性の id を変更", (d) => renameField(d, "Device", "model", "modelName")),
    );
    expect(errors()).toEqual([]);
    expect(bands()).toHaveLength(1);
    const before = store.getState().project;
    fireEvent.click(save());
    // 置き換えない: サンプルデータも履歴もそのまま。確認は出さず、合わない所と、先にすることを知らせる
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(store.getState().project).toBe(before);
    expect(errors()).toEqual([]);
    const notice = document.querySelector(".notice-error .notice-text")!.textContent;
    expect(notice).toContain("サンプルデータにできません");
    expect(notice).toContain(
      'data.Device[0].model: Device にフィールド "model" はありません。ほか 4 件',
    );
    expect(notice).toContain("帯の「読み直す」");
    expect(bands()).toHaveLength(1);

    // 読み直す: 区画が今の形のデータになる。そこから区画で変えたデータは、今までどおり昇格できる。
    // お知らせの言う状態（区画のデータが合わない）はもう無いので、お知らせも消える
    fireEvent.click(within(pane()).getByRole("button", { name: "読み直す" }));
    expect(bands()).toHaveLength(0);
    expect(document.querySelector(".notice")).toBeNull();
    renameInPane("dev-002", "読み直した後に直した名前");
    fireEvent.click(save());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    const device = store.getState().project.data.Device![1]!;
    expect(device).toMatchObject({ name: "読み直した後に直した名前", modelName: "CS-9000" });
    expect(device).not.toHaveProperty("model");
    expect(errors()).toEqual([]);
    expect(screen.getByText("サンプルデータを置き換えました（元に戻すで戻せます）")).toBeTruthy();
  });

  it("帯が出ていなくても、区画のデータが今の定義に合わなければサンプルデータにしない（「データをリセット」を案内する）", () => {
    const store = renderApp({ view: "data" });
    const s = () => store.getState();
    // 属性を足す → 区画で機器を作る（足した属性が空の値で入る）→ その属性の id を変える。
    // サンプルデータのレコードにはその値が無いので、サンプルデータは変わらない = 帯は出ない
    act(() => void s().edit("属性を追加", (d) => void addField(d, "Device", { id: "note" })));
    act(() => s().startPreviewAt("deviceEdit"));
    const dialog = within(pane()).getByRole("dialog", { name: "機器の編集" });
    fireEvent.change(within(dialog).getByLabelText(/^名前/), {
      target: { value: "区画で作った機器" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存" }));
    expect(s().runtime!.data.Device).toHaveLength(6);
    act(() => void s().edit("属性の id を変更", (d) => renameField(d, "Device", "note", "memo")));
    expect(bands()).toHaveLength(0);
    const before = s().project;
    fireEvent.click(save());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(s().project).toBe(before);
    const notice = document.querySelector(".notice-error .notice-text")!.textContent;
    expect(notice).toContain('data.Device[5].note: Device にフィールド "note" はありません）');
    expect(notice).toContain("「データをリセット」");
    expect(notice).not.toContain("読み直す");
    // データをリセット: 区画が今のサンプルデータに戻る（昇格するものが無くなる）。お知らせも消える
    fireEvent.click(within(pane()).getByRole("button", { name: "データをリセット" }));
    expect(save().disabled).toBe(true);
    expect(document.querySelector(".notice")).toBeNull();
  });

  it("昇格の確認を開いている間に後ろが変わったら、「置き換える」を押した時点の区画のデータで決める（古いデータ・古い形を入れない）", () => {
    const store = renderApp({ view: "data" });
    const s = () => store.getState();
    const replace = () =>
      fireEvent.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: "置き換える" }),
      );
    fireEvent.click(toggle());
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    renameInPane();
    setCell("dev-001 の 型番", "CS-9000X");
    fireEvent.click(save());
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    // 確認の後ろの区画で、もう一度データを変える（確認はフォーカスを閉じ込めないので、キーボードでは操作できる）
    renameInPane("dev-002", "確認の後ろで直した名前");
    replace();
    // 区画が今表示しているデータになる（確認を開いた時点のデータではない）。帯は消える
    expect(s().project.data).toBe(s().runtime!.data);
    expect(
      s()
        .project.data.Device!.map((d) => d.name)
        .slice(1, 3),
    ).toEqual(["確認の後ろで直した名前", "区画で直した名前"]);
    expect(bands()).toHaveLength(0);
    expect(screen.getByText("サンプルデータを置き換えました（元に戻すで戻せます）")).toBeTruthy();

    // 確認の後ろで属性の id が変わった: 区画のデータは古い形になったので、置き換えない
    act(() => s().setNotice(null));
    renameInPane("dev-004", "もう一度直した名前");
    setCell("dev-001 の 型番", "CS-9000Z");
    fireEvent.click(save());
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    act(() => void s().edit("属性の id を変更", (d) => renameField(d, "Device", "firmware", "fw")));
    const before = s().project;
    replace();
    expect(s().project).toBe(before);
    expect(s().issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(document.querySelector(".notice-error .notice-text")!.textContent).toContain(
      'サンプルデータにできません。プレビューのデータが、今のエンティティの定義に合いません（data.Device[0].firmware: Device にフィールド "firmware" はありません。ほか 4 件）',
    );
    expect(bands()).toHaveLength(1);
    // 定義の変更を元に戻すと（区画のデータが合うようになる）、お知らせは消える
    act(() => s().undo());
    expect(document.querySelector(".notice")).toBeNull();
  });

  it("昇格の確認の後ろで「読み直す」を押してから「置き換える」を押しても、何も置き換えない（「置き換えました」とも言わない）", () => {
    const store = renderApp({ view: "data" });
    const s = () => store.getState();
    fireEvent.click(toggle());
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    renameInPane();
    setCell("dev-001 の 型番", "CS-9000X");
    fireEvent.click(save());
    const confirm = screen.getByRole("alertdialog");
    // 確認の後ろの帯の「読み直す」: 区画のデータが今のサンプルデータになる（置き換えるものが無くなる）
    fireEvent.click(within(pane()).getByRole("button", { name: "読み直す" }));
    expect(s().runtime!.data).toBe(s().project.data);
    const before = s().project;
    const past = s().history.past.length;
    fireEvent.click(within(confirm).getByRole("button", { name: "置き換える" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(s().project).toBe(before);
    expect(s().history.past).toHaveLength(past);
    expect(s().notice).toBeNull();
    expect(save().disabled).toBe(true);
  });

  it("昇格の後は、データビューで直すと区画の表にすぐ出る。区画でもう一度データを変えても、帯も昇格の確認も出さない", () => {
    const store = renderApp({ view: "data" });
    fireEvent.click(toggle());
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    renameInPane();
    fireEvent.click(save());
    // 昇格の直後: 区画とサンプルデータは同じ中身。データビューで直すと、区画も付いていく（帯にしない）
    setCell("dev-001 の 型番", "CS-9000X");
    expect(rowOf("コアスイッチ A")).toContain("CS-9000X");
    expect(rowOf("区画で直した名前")).toBeTruthy();
    expect(bands()).toHaveLength(0);
    expect(save().disabled).toBe(true);
    // 区画でもう一度データを変える: サンプルデータは変わっていないので、帯は出さず、昇格も確かめずに実行する
    renameInPane("dev-002", "区画でもう一度直した名前");
    expect(bands()).toHaveLength(0);
    fireEvent.click(save());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    const devices = store.getState().project.data.Device!;
    expect(devices.map((d) => d.name).slice(1, 3)).toEqual([
      "区画でもう一度直した名前",
      "区画で直した名前",
    ]);
    expect(devices[0]!.model).toBe("CS-9000X");
    // その後にデータビューで直すと、今度は区画が自分の変更を持っていないので、また付いていく
    setCell("dev-004 の 型番", "AP-X");
    expect(rowOf("区画でもう一度直した名前")).toBeTruthy();
    expect(pane().textContent).toContain("AP-X");
    expect(bands()).toHaveLength(0);
  });

  it("新規のプロジェクトで区画を開き、あとで画面を作ると、区画がその画面を表示する", () => {
    renderWithPreview("flow", { project: createEmptyProject() });
    const layer = () => pane().querySelector<HTMLElement>(".preview-scroll")!;
    expect(layer().textContent).toBe("最初の画面がありません（フローで画面を作ってください）");
    fireEvent.click(screen.getByRole("button", { name: "＋ 画面" }));
    expect(frame("画面: 画面1")).toBeTruthy();
    // 何も操作していない区画は、表示している画面の id を変えても付いていく
    const id = screen.getByLabelText("画面の id");
    fireEvent.change(id, { target: { value: "home" } });
    fireEvent.blur(id);
    expect(frame("画面: 画面1")).toBeTruthy();
    expect(pane().querySelector(".pv-error")).toBeNull();
  });

  it("操作した後の区画が見ている画面が無くなったら、id を変えたか削除したと伝える", () => {
    const store = renderWithPreview("flow");
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    act(() => {
      store.getState().edit("id を変更", (d) => renameContainerId(d, "devices", "deviceList"));
    });
    expect(pane().querySelector(".pv-error")!.textContent).toBe(
      "「devices」が見つかりません（id を変えたか、削除しました）。「最初から」でやり直してください。",
    );
    fireEvent.click(within(pane()).getByRole("button", { name: "最初から" }));
    expect(frame("画面: ダッシュボード")).toBeTruthy();
  });

  it("アクションが失敗すると、ツールバーの下に帯で理由を出す（× か、次にうまくいった操作で消える）。ログのボタンに未読の印を付ける", () => {
    renderWithPreview("er", { project: restrictExample() });
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    fireEvent.click(within(frame("画面: 機器一覧")).getByText("コアスイッチ B"));
    fireEvent.click(within(frame("画面: 機器詳細")).getByRole("button", { name: "削除" }));
    const dialog = () => within(pane()).getByRole("dialog", { name: "削除の確認" });
    const log = () => within(pane()).getByRole("button", { name: /^ログ（\d+）$/ });
    expect(bands()).toHaveLength(0);
    expect(log().className).toBe("preview-log-toggle");

    fireEvent.click(within(dialog()).getByRole("button", { name: "削除する" }));
    // ダイアログは開いたまま。理由が帯に出る（フレームとダイアログの外）
    expect(dialog()).toBeTruthy();
    expect(bands()).toHaveLength(1);
    const alert = within(bands()[0]!).getByRole("alert");
    expect(alert.textContent).toContain("削除できません");
    expect(alert.title).toBe(alert.textContent);
    expect(bands()[0]!.closest(".pv-frame, [role=dialog], .preview-device")).toBeNull();
    // 帯のボタンの名前は、区画の中のボタンを引く語（戻る・最初から・編集・ログ・ダイアログ・閉じる）を含まない
    for (const b of within(bands()[0]!).getAllByRole("button")) {
      expect(b.getAttribute("aria-label") ?? b.textContent).not.toMatch(
        /戻る|最初から|編集|ログ|閉じる|削除|保存/,
      );
      expect(b.title).not.toBe("");
    }
    expect(within(pane()).getAllByRole("button", { name: "閉じる" })).toHaveLength(1);
    // ログのボタン: 名前（文字）は変えず、印はクラスで付ける
    expect(log().className).toBe("preview-log-toggle has-unread");
    expect(log().title).toContain("まだ見ていない失敗");

    // × で消える
    fireEvent.click(within(bands()[0]!).getByRole("button", { name: "この知らせを消す" }));
    expect(bands()).toHaveLength(0);
    // もう一度失敗させて、次にうまくいった操作（キャンセル）で消える
    fireEvent.click(within(dialog()).getByRole("button", { name: "削除する" }));
    expect(bands()).toHaveLength(1);
    fireEvent.click(within(dialog()).getByRole("button", { name: "キャンセル" }));
    expect(bands()).toHaveLength(0);
    // 印は、ログを開くまで残る。開くと消え、閉じても戻らない
    expect(log().className).toContain("has-unread");
    fireEvent.click(log());
    expect(log().className).toBe("preview-log-toggle");
    expect(within(pane()).getByRole("list", { name: "ログ" }).textContent).toContain(
      "削除できません",
    );
    fireEvent.click(log());
    expect(log().className).toBe("preview-log-toggle");
  });

  it("必須の項目が空の保存も、帯で伝える（項目の横のエラーはそのまま）", () => {
    renderWithPreview();
    fireEvent.click(within(pane()).getByRole("button", { name: "機器一覧へ" }));
    fireEvent.click(within(frame("画面: 機器一覧")).getByLabelText("dev-001 を選ぶ"));
    fireEvent.click(within(frame("画面: 機器一覧")).getByRole("button", { name: "編集" }));
    const dialog = within(pane()).getByRole("dialog", { name: "機器の編集" });
    fireEvent.change(within(dialog).getByLabelText(/^名前/), { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存" }));
    expect(within(dialog).getByText("必須の項目です")).toBeTruthy();
    expect(within(pane()).getByRole("alert").textContent).toContain("保存できませんでした");
    // 直し始める（入力はうまくいった操作）と、帯は消える
    fireEvent.change(within(dialog).getByLabelText(/^名前/), { target: { value: "直した" } });
    expect(within(pane()).queryByRole("alert")).toBeNull();
  });
});
