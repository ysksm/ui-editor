import { createEmptyProject } from "@ui-editor/poc-model";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { loadExample } from "../example";
import { createEditorStore, EditorContext } from "../state/store";

afterEach(cleanup);

function renderWith(project = createEmptyProject()) {
  const store = createEditorStore({ project });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  return store;
}

const panel = () => screen.getByRole("complementary", { name: "エンティティの編集" });
const commit = (label: string, value: string) => {
  const input = within(panel()).getByLabelText(label) as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};

describe("ER ビュー", () => {
  it("エンティティを追加し、名前・id・属性・関係をパネルで編集できる", () => {
    const store = renderWith();
    fireEvent.click(screen.getByRole("button", { name: "＋ エンティティ" }));
    commit("エンティティの名前", "機器");
    commit("エンティティの id", "Device");
    fireEvent.click(within(panel()).getByRole("button", { name: "＋ 属性" }));
    commit("属性 field1 の id", "status");
    fireEvent.change(within(panel()).getByLabelText("属性 status の型"), {
      target: { value: "enum" },
    });
    commit("属性 status の値", "online, offline");
    expect(store.getState().project.entities[0]).toEqual({
      id: "Device",
      name: "機器",
      primaryKey: "id",
      fields: [
        { id: "id", type: "id" },
        { id: "status", type: "enum", values: ["online", "offline"] },
      ],
    });

    // 2 つ目のエンティティを作って、1 対多（入れ子）でつなぐ
    fireEvent.click(screen.getByRole("button", { name: "＋ エンティティ" }));
    commit("エンティティの id", "Alarm");
    act(() => store.getState().select({ kind: "entity", id: "Device" }));
    fireEvent.change(within(panel()).getByLabelText("関係の相手"), { target: { value: "Alarm" } });
    fireEvent.click(within(panel()).getByRole("button", { name: "追加" }));
    expect(store.getState().project.entities[0]!.fields.at(-1)).toEqual({
      id: "alarms",
      name: "エンティティ1",
      type: "children",
      entity: "Alarm",
    });
    expect(store.getState().selection).toEqual({ kind: "entity", id: "Device", field: "alarms" });
    expect(store.getState().issues).toEqual([]);
  });

  it("id の誤りはその場で示し、変えない", () => {
    const store = renderWith(loadExample());
    act(() => store.getState().select({ kind: "entity", id: "Alarm" }));
    commit("エンティティの id", "alarm");
    expect(within(panel()).getByText(/PascalCase/)).toBeTruthy();
    expect(store.getState().project.entities[3]!.id).toBe("Alarm");
    commit("エンティティの id", "Device");
    expect(within(panel()).getByText('"Device" は既にあります')).toBeTruthy();
  });

  it("エンティティを消すときは影響を示して確かめる", () => {
    const store = renderWith(loadExample());
    act(() => store.getState().select({ kind: "entity", id: "Alarm" }));
    fireEvent.click(within(panel()).getByRole("button", { name: "エンティティを削除" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("機器.alarms（入れ子）");
    expect(dialog.textContent).toContain("アラームのデータ 10 件");
    expect(dialog.textContent).toContain("（式。書き換わりません）");
    fireEvent.click(within(dialog).getByRole("button", { name: "削除する" }));
    expect(store.getState().project.entities.map((e) => e.id)).toEqual([
      "Device",
      "DeviceSettings",
      "Metric",
    ]);
    expect(store.getState().selection).toBeNull();
  });

  it("入れ子にすると消えるデータがあれば確かめる", () => {
    const store = renderWith(loadExample());
    act(() => {
      store.getState().edit("準備", (d) => {
        d.entities.push({
          id: "Site",
          name: "拠点",
          primaryKey: "id",
          fields: [{ id: "id", type: "id" }],
        });
        d.data.Site = [{ id: "site-1" }];
      });
      store.getState().select({ kind: "entity", id: "Device" });
    });
    fireEvent.change(within(panel()).getByLabelText("関係の相手"), { target: { value: "Site" } });
    fireEvent.click(within(panel()).getByRole("button", { name: "追加" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("Site のデータ 1 件は消えます");
  });
});

describe("ER 図の要約と一覧", () => {
  const overview = () => screen.getByRole("complementary", { name: "ER 図の要約" });
  const list = () => screen.getByRole("navigation", { name: "エンティティ" });

  it("何も選んでいないときは、図の数と直すものを出す。件数を押すと「問題」を開く", () => {
    const store = renderWith(loadExample());
    expect(overview().textContent).toContain("エンティティ4");
    expect(overview().textContent).toContain("関係3（入れ子 3・参照 0）");
    expect(overview().textContent).toContain("直すものありません");

    act(() => store.getState().edit("準備", (d) => void (d.entities[1]!.name = "")));
    act(() =>
      store.getState().edit("準備", (d) => void (d.entities[1]!.fields[1]!.type = "enum" as never)),
    );
    const count = within(overview()).getByRole("button", { name: /^エラー \d+・警告 \d+$/ });
    fireEvent.click(count);
    expect(store.getState().panelTab).toBe("issues");
  });

  it("左の一覧から選ぶと、右のパネルで編集できる。一覧の選んだものに印が付く", () => {
    const store = renderWith(loadExample());
    const row = within(list()).getByRole("button", { name: /機器設定/ });
    expect(row.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(row);
    expect(store.getState().selection).toEqual({ kind: "entity", id: "DeviceSettings" });
    expect(row.getAttribute("aria-pressed")).toBe("true");
    expect(within(panel()).getByRole("heading", { name: "機器設定" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "ER 図の要約" })).toBeNull();
  });

  it("「整列」は、並びが変わったときだけ、元に戻せることを知らせる", () => {
    const store = renderWith(loadExample());
    const arrange = () => fireEvent.click(screen.getByRole("button", { name: "整列" }));
    arrange();
    expect(store.getState().notice?.text).toBe("図を並べ直しました（元に戻すで戻せます）");
    act(() => store.getState().setNotice(null));
    arrange();
    expect(store.getState().notice).toBeNull();
    act(() => store.getState().undo());
    expect(store.getState().project.layout).toEqual(loadExample().layout);
  });
});

describe("ER の変更の影響（FR-ER-08）", () => {
  it("属性を消すときは参照を示して確かめる。id を変えるときは書き換わらない式を示す", () => {
    const store = renderWith(loadExample());
    act(() => store.getState().select({ kind: "entity", id: "Device" }));
    fireEvent.click(within(panel()).getByRole("button", { name: "属性 model を削除" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("画面「機器一覧」の部品 table: {{ row.model }}");
    fireEvent.click(within(dialog).getByRole("button", { name: "やめる" }));
    expect(store.getState().project.entities[0]!.fields.some((f) => f.id === "model")).toBe(true);

    commit("属性 model の id", "modelName");
    const confirm = screen.getByRole("alertdialog");
    expect(confirm.textContent).toContain("次の式は書き換わりません");
    fireEvent.click(within(confirm).getByRole("button", { name: "変える" }));
    expect(store.getState().project.entities[0]!.fields.some((f) => f.id === "modelName")).toBe(
      true,
    );
  });
});
