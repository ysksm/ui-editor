import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { findContainer, findNode, type Node, type Project } from "@ui-editor/poc-model";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { PANEL_SECTIONS, sectionOf } from "../../state/panel-sections";
import { createEditorStore, EditorContext } from "../../state/store";
import { focusPanelField } from "./outline-focus";

afterEach(cleanup);

/** その画面の、その部品を選んだ状態で始める。 */
function renderAt(container: string, node: string, prepare?: (project: Project) => void) {
  const project = loadExample();
  prepare?.(project);
  const store = createEditorStore({ project, view: "screen" });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  act(() => store.getState().select({ kind: "node", container, node }));
  const now = () =>
    findNode(findContainer(store.getState().project, container)!.container.root, node)!;
  return { store, now };
}
const probe = (node: Omit<Node, "id">) => (p: Project) =>
  void findContainer(p, "dashboard")!.container.root!.children!.push({ id: "probe", ...node });

const panel = () => screen.getByRole("region", { name: "部品の編集" });
const field = (label: string) => within(panel()).getByLabelText<HTMLInputElement>(label);
const heads = () => [...panel().querySelectorAll<HTMLElement>(".section-head")];
const head = (name: string) => heads().find((h) => h.textContent!.startsWith(name))!;
const body = (name: string) =>
  document.getElementById(head(name).getAttribute("aria-controls")!) as HTMLElement;
const reset = (name: string) =>
  within(panel()).queryByRole("button", { name: new RegExp(`^${name}を既定`) });
const lastEdit = (store: ReturnType<typeof renderAt>["store"]) =>
  store.getState().history.past.at(-1)?.label;

describe("部品のパネルの区分", () => {
  it("種類ごとに、項目のある区分だけを「内容・見た目・動作」の順に出す", () => {
    const expected: Record<string, string[]> = {
      Box: ["見た目", "動作"],
      Text: ["内容", "見た目", "動作"],
      Button: ["内容", "見た目", "動作"],
      TextInput: ["内容", "動作"],
      NumberInput: ["内容", "動作"],
      Select: ["内容", "動作"],
      Checkbox: ["内容", "動作"],
      Table: ["内容", "動作"],
      // 組み込みにない種類（手書き）
      Chart: ["動作"],
    };
    for (const [type, names] of Object.entries(expected)) {
      renderAt("dashboard", "probe", probe({ type, props: { disabled: "{{ false }}" } }));
      expect(
        heads().map((h) => h.textContent),
        type,
      ).toEqual(names);
      // 欄は、決めた区分（sectionOf）の中にある。区分の外にあるのは、見出しの id だけ
      for (const el of panel().querySelectorAll<HTMLElement>("[data-field]")) {
        const section = sectionOf(el.dataset.field!);
        const at = el.closest(".panel-section")?.querySelector(".section-head")?.textContent;
        expect(at, `${type} ${el.dataset.field}`).toBe(section && PANEL_SECTIONS[section]);
      }
      cleanup();
    }
  });

  it("見出しを押すと畳む・開く。部品を選び直しても覚えている。畳んでも、弾かれた打ちかけは消えない", () => {
    const { store } = renderAt("deviceDetail", "toolbar");
    const gap = field("間隔（toolbar）");
    fireEvent.change(gap, { target: { value: "広め" } });
    fireEvent.blur(gap);
    expect(head("見た目").getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(head("見た目"));
    expect(head("見た目").getAttribute("aria-expanded")).toBe("false");
    expect(body("見た目").hidden).toBe(true);
    expect(body("動作").hidden).toBe(false);
    fireEvent.click(head("見た目"));
    expect(field("間隔（toolbar）").value).toBe("広め");

    fireEvent.click(head("見た目"));
    act(() => store.getState().select({ kind: "node", container: "deviceDetail", node: "status" }));
    expect(heads().map((h) => h.getAttribute("aria-expanded"))).toEqual(["true", "false", "true"]);
    // プロジェクトの編集ではない
    expect(store.getState().history.past).toEqual([]);
  });

  it("畳んでいる間だけ、中の誤りの数を見出しに出す", () => {
    renderAt("deviceDetail", "status", (p) => {
      const node = findNode(findContainer(p, "deviceDetail")!.container.root, "status")!;
      node.visible = "{{ nope }}";
      node.events = { click: [{ type: "setState", path: "nope", value: "{{ nope }}" }] };
      // 欄の無い項目の誤りは、区分の外（見出しの下）に出るので数えない
      node.style = { color: "{{ nope }}" };
    });
    const problems = () => within(panel()).queryAllByRole("img");
    expect(problems()).toEqual([]);
    fireEvent.click(head("動作"));
    expect(problems().map((e) => [e.getAttribute("aria-label"), e.textContent])).toEqual([
      ["誤り 3 件", "⚠ 3"],
    ]);
    fireEvent.click(head("内容"));
    expect(problems()).toHaveLength(1);
  });

  it("検証の行から来たときは、畳んだ区分を開いて、その欄へ移る", () => {
    const { store } = renderAt("deviceDetail", "toolbar", (p) => {
      findNode(findContainer(p, "deviceDetail")!.container.root, "status")!.visible = "{{ nope }}";
    });
    fireEvent.click(head("動作"));
    act(() => store.getState().openPanel("issues"));
    fireEvent.click(
      within(screen.getByRole("region", { name: "下のパネル" })).getByRole("button", {
        name: /nope は定義されていません/,
      }),
    );
    expect(store.getState().selection).toMatchObject({ node: "status" });
    expect(head("動作").getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(field("表示条件（status）"));
  });

  it("木から移る最初の欄: 畳んだ区分の中は飛ばす。全部畳んであれば、最初の区分の見出し", () => {
    renderAt("devices", "edit");
    focusPanelField();
    expect(document.activeElement).toBe(field("文言（edit）"));
    fireEvent.click(head("内容"));
    focusPanelField();
    expect(document.activeElement).toBe(field("見た目の種類（edit）"));
    fireEvent.click(head("見た目"));
    fireEvent.click(head("動作"));
    focusPanelField();
    expect(document.activeElement).toBe(head("内容"));
  });
});

describe("部品のパネル: 既定と違う値の印と、「既定に戻す」", () => {
  it("既定と違う項目だけ、見出しに印と ↺ を出す。押すと項目を消し、フォーカスはその欄へ移る", () => {
    const { store, now } = renderAt("deviceDetail", "toolbar");
    const label = () =>
      field("並び（toolbar）").closest(".prop-row")!.querySelector(".prop-label")!;
    expect(now().props!.direction).toBe("row");
    expect(label().className).toBe("prop-label changed");
    expect(reset("間隔")).toBeNull();
    const button = reset("並び")!;
    expect(button.getAttribute("aria-label")).toBe("並びを既定（縦）に戻す");
    fireEvent.click(button);
    expect(now().props).not.toHaveProperty("direction");
    expect(field("並び（toolbar）").value).toBe("column");
    expect(document.activeElement).toBe(field("並び（toolbar）"));
    expect(reset("並び")).toBeNull();
    expect(label().className).toBe("prop-label");
    expect(lastEdit(store)).toBe("並びを既定に戻す");
    act(() => store.getState().undo());
    expect(field("並び（toolbar）").value).toBe("row");
  });

  it("欄の名前（読み上げ）に、ボタンの名前は混ざらない", () => {
    renderAt("deviceDetail", "toolbar");
    const row = field("並び（toolbar）").closest("label")!;
    expect(row.textContent).toBe("並び縦横");
    expect(row.contains(reset("並び"))).toBe(false);
  });

  it("表示条件・間隔・無効（式）・要る選択・行の選択を戻す", () => {
    const { now } = renderAt(
      "dashboard",
      "probe",
      probe({
        type: "Button",
        props: { label: "押す", disabled: "{{ true }}", requires: "selection.Device" },
        visible: "{{ false }}",
      }),
    );
    fireEvent.click(reset("表示条件")!);
    expect(now()).not.toHaveProperty("visible");
    expect(document.activeElement).toBe(field("表示条件（probe）"));
    fireEvent.click(reset("無効")!);
    expect(now().props).not.toHaveProperty("disabled");
    // 式の欄は消えて、選ぶ欄に残る
    expect(within(panel()).queryByLabelText("無効の式（probe）")).toBeNull();
    expect(document.activeElement).toBe(field("無効（probe）"));
    fireEvent.click(reset("要る選択")!);
    expect(now().props).toEqual({ label: "押す" });
    cleanup();

    const table = renderAt("devices", "table");
    fireEvent.click(reset("選択")!);
    expect(table.now().props).not.toHaveProperty("selectable");
    expect(document.activeElement).toBe(field("行を選べる（table）"));
    cleanup();

    const box = renderAt("dashboard", "probe", probe({ type: "Box", props: { gap: "8" } }));
    // 壊れた保存（文字列の 8）も、既定と違う値
    fireEvent.click(reset("間隔")!);
    expect(box.now().props ?? {}).toEqual({});
    expect(field("間隔（probe）").placeholder).toBe("8（既定）");
  });

  it("「無効」をいいえに戻した（false が残る）・間隔を手で 8 にしただけなら、印は付かない", () => {
    const { now } = renderAt("dashboard", "toDevices");
    fireEvent.change(field("無効（toDevices）"), { target: { value: "yes" } });
    expect(reset("無効")).not.toBeNull();
    fireEvent.change(field("無効（toDevices）"), { target: { value: "no" } });
    expect(now().props!.disabled).toBe(false);
    expect(reset("無効")).toBeNull();
  });
});

describe("部品のパネル: 見た目の種類・要る選択の選び方", () => {
  const options = (label: string) =>
    [...(field(label) as unknown as HTMLSelectElement).options].map((o) => o.textContent);

  it("見た目の種類は、効いている種類を選んだ形で出す。既定のものを選ぶと、項目を消す", () => {
    const { now } = renderAt("dashboard", "toDevices");
    const label = "見た目の種類（toDevices）";
    expect(options(label)).toEqual(["控えめ（secondary）", "強調（primary）", "危険（danger）"]);
    expect(field(label).value).toBe("secondary");
    fireEvent.change(field(label), { target: { value: "danger" } });
    expect(now().props!.variant).toBe("danger");
    expect(reset("種類")!.title).toBe("既定（控えめ）に戻す");
    fireEvent.change(field(label), { target: { value: "secondary" } });
    expect(now().props).not.toHaveProperty("variant");
  });

  it("一覧に無い値（手書き）も、そのまま見せる", () => {
    renderAt("dashboard", "probe", probe({ type: "Text", props: { text: "", variant: "huge" } }));
    expect(field("見た目の種類（probe）").value).toBe("huge");
    expect(options("見た目の種類（probe）").at(-1)).toBe("huge");
  });

  it("要る選択は、エンティティの選択と state から選ぶ。もう無いもの・state の中のパスは、そのまま見せる", () => {
    const { now } = renderAt("dashboard", "toDevices", (p) => {
      p.state = { keyword: "", filter: { status: "" } };
      findNode(findContainer(p, "dashboard")!.container.root, "toDevices")!.props!.requires =
        "filter.status";
    });
    const label = "要る選択（toDevices）";
    expect(field(label).value).toBe("filter.status");
    expect(options(label)).toEqual([
      "（なし）",
      "機器を選んでいる（selection.Device）",
      "機器設定を選んでいる（selection.DeviceSettings）",
      "メトリクスを選んでいる（selection.Metric）",
      "アラームを選んでいる（selection.Alarm）",
      "state の keyword に値がある",
      "state の filter に値がある",
      "filter.status",
    ]);
    fireEvent.change(field(label), { target: { value: "keyword" } });
    expect(now().props!.requires).toBe("keyword");
    expect(options(label)).toHaveLength(7);
  });
});
