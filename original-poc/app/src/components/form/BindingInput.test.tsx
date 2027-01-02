import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BindingInput } from "./BindingInput";
import { ExprHelpContext, type ExprHelp } from "./expr-help";

afterEach(cleanup);

const help: ExprHelp = {
  options: [
    { expression: "record?.name", label: "名前・文字列" },
    { expression: "record?.status", label: "状態・列挙" },
    { expression: "record?.alarms ?? []", label: "アラームの一覧" },
    { expression: "data.Device.length", label: "機器の件数" },
  ],
  conditions: [{ expression: "state.selection.Device != null", label: "機器を選んでいる" }],
  scope: {
    record: {
      name: "コアスイッチ A",
      status: "online",
      alarms: [{ id: "a1" }],
      settings: { dhcp: true },
    },
    data: { Device: [{}, {}, {}] },
    state: { selection: { Device: null } },
  },
  where: "表示するデータ: コアスイッチ A",
};

/** 確定した値を持つ親（ストアの代わり）。 */
function Field({
  initial = "{{ record?.name }}",
  onCommit,
  effect,
  given = help,
}: {
  initial?: string;
  onCommit?: (value: string) => void;
  effect?: (value: unknown) => string;
  given?: ExprHelp;
}) {
  const [value, setValue] = useState(initial);
  return (
    <ExprHelpContext.Provider value={given}>
      <BindingInput
        aria-label="文言"
        value={value}
        effect={effect}
        onCommit={(v) => {
          onCommit?.(v);
          setValue(v);
        }}
      />
    </ExprHelpContext.Provider>
  );
}

const input = () => screen.getByRole("combobox", { name: "文言" }) as HTMLInputElement;
const focus = () => act(() => input().focus());
/** 欄に打つ（カーソルは末尾）。 */
const type = (value: string) => {
  focus();
  fireEvent.input(input(), { target: { value } });
};
const key = (name: string, init = {}) => fireEvent.keyDown(input(), { key: name, ...init });
const result = () => document.querySelector(".expr-result")?.textContent ?? null;
const names = () =>
  screen.queryAllByRole("option").map((o) => o.querySelector(".expr-option-name")!.textContent!);
const current = () =>
  screen.queryByRole("option", { selected: true })?.querySelector(".expr-option-name")?.textContent;

describe("BindingInput: 式の結果", () => {
  it("フォーカスがある間だけ、結果と型・何の値で評価したかを出す。欄の説明としても結び付ける", () => {
    render(<Field />);
    expect(result()).toBeNull();
    focus();
    expect(result()).toBe('"コアスイッチ A"文字列');
    expect(document.querySelector(".expr-where")!.textContent).toBe(
      "表示するデータ: コアスイッチ A",
    );
    expect(document.getElementById(input().getAttribute("aria-describedby")!)!.textContent).toBe(
      '"コアスイッチ A"文字列',
    );
    fireEvent.blur(input());
    expect(result()).toBeNull();
    expect(input().hasAttribute("aria-describedby")).toBe(false);
  });

  it("打つたびに、打ちかけの式で評価し直す（確定はしない）。評価できない間は理由を出す", () => {
    const onCommit = vi.fn();
    render(<Field onCommit={onCommit} />);
    type("型番: {{ record?.status }}");
    expect(result()).toBe('"型番: online"文字列');
    type("{{ record?.alarms }}");
    expect(result()).toBe('[{ id: "a1" }]配列・1 件');
    type("{{ recrod.name }}");
    expect(result()).toBe("recrod は定義されていません");
    type("{{ record.nothing.x }}");
    expect(result()).toMatch(/^今の値では評価できません（TypeError: /);
    // 候補を選んでいる間は、打ちかけなので理由は出さない
    type("{{ record?.na");
    expect(names()).toEqual(["record?.name"]);
    expect(result()).toBeNull();
    expect(onCommit).not.toHaveBeenCalled();
    // 1 回目の Esc は候補を閉じる
    key("Escape");
    expect(input().value).toBe("{{ record?.na");
    expect(result()).toBe("`{{` が閉じられていません");
    // 2 回目は取り消し。戻した値の結果になる
    key("Escape");
    expect(input().value).toBe("{{ record?.name }}");
    expect(result()).toBe('"コアスイッチ A"文字列');
  });

  it("捨てるものが無いときの Esc は、面を閉じる（下に隠れた欄が見える）。打つか、候補を出すと、また出る", () => {
    render(<Field />);
    focus();
    expect(result()).not.toBeNull();
    key("Escape");
    expect(document.querySelector(".expr-pop")).toBeNull();
    expect(document.activeElement).toBe(input());
    type("{{ record?.name + 1 }}");
    expect(result()).toBe('"コアスイッチ A1"文字列');
    key("Escape");
    key("Escape");
    expect(document.querySelector(".expr-pop")).toBeNull();
    key("ArrowDown");
    expect(names()).not.toEqual([]);
  });

  it("ふつうの文字だけなら、何も出さない。真偽として読む欄では、効き方も出す", () => {
    const view = render(<Field initial="一覧へ戻る" />);
    focus();
    expect(document.querySelector(".expr-pop")).toBeNull();
    view.unmount();
    render(
      <Field
        initial="{{ state.selection.Device != null }}"
        effect={(v) => (v ? "表示されます" : "表示されません")}
      />,
    );
    focus();
    expect(result()).toBe("false真偽表示されません");
  });

  it("評価に使う値が無い所では、結果を出さない（候補は出る）", () => {
    render(<Field given={{ ...help, scope: undefined }} />);
    focus();
    expect(result()).toBeNull();
    key("ArrowDown");
    expect(names()).toContain("record?.name");
    expect(document.querySelector(".expr-option-now")).toBeNull();
  });
});

describe("BindingInput: 候補", () => {
  it("式を打っている間は自分から出て、打った名前で絞り込む。説明と今の値が付く", () => {
    render(<Field initial="" />);
    type("{{ record?.");
    expect(names()).toEqual([
      "record?.name",
      "record?.status",
      "record?.alarms ?? []",
      // 候補に無い項目も、今の値をたどって出す
      "record?.settings",
    ]);
    expect(input().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("option")[1]!.textContent).toBe('record?.status状態・列挙"online"');
    type("{{ record?.st");
    expect(names()).toEqual(["record?.status"]);
    // 打ち終わった名前・ふつうの文字では出さない
    type("{{ record?.status");
    expect(names()).toEqual([]);
    type("文字");
    expect(names()).toEqual([]);
    expect(input().getAttribute("aria-expanded")).toBe("false");
  });

  it("↑ ↓ で選び、Enter / Tab で入れる（確定はしない。フォーカスも動かさない）", () => {
    const onCommit = vi.fn();
    render(<Field initial="" onCommit={onCommit} />);
    type("{{ record?.");
    expect(current()).toBe("record?.name");
    key("ArrowDown");
    expect(current()).toBe("record?.status");
    expect(document.getElementById(input().getAttribute("aria-activedescendant")!)).toBe(
      screen.getByRole("option", { selected: true }),
    );
    key("ArrowUp");
    key("ArrowUp");
    expect(current()).toBe("record?.settings");
    key("ArrowDown");
    key("ArrowDown");
    key("Enter");
    expect(input().value).toBe("{{ record?.status }}");
    // 続けて書けるように、カーソルは式のすぐ後ろ
    expect(input().selectionStart).toBe("{{ record?.status".length);
    expect(names()).toEqual([]);
    expect(result()).toBe('"online"文字列');
    expect(document.activeElement).toBe(input());
    expect(onCommit).not.toHaveBeenCalled();
    key("Enter");
    expect(onCommit.mock.calls).toEqual([["{{ record?.status }}"]]);
  });

  it("↓ と右端のボタンは、全部を出す（打ってある名前の候補から始める）。Esc は一覧だけを閉じる", () => {
    render(<Field initial="{{ record?.status }}" />);
    focus();
    input().setSelectionRange(17, 17);
    fireEvent.select(input());
    key("ArrowDown");
    expect(names()).toEqual([...help.options.map((o) => o.expression), "record?.settings"]);
    expect(current()).toBe("record?.status");
    key("Escape");
    expect(names()).toEqual([]);
    expect(input().value).toBe("{{ record?.status }}");

    // カーソルが式の外（末尾）でも、欄の全体が 1 つの式なら、その候補から始める
    const end = input().value.length;
    input().setSelectionRange(end, end);
    fireEvent.select(input());
    key("ArrowDown");
    expect(current()).toBe("record?.status");
    key("Escape");

    const button = screen.getByRole("button", { name: "式の候補" });
    fireEvent.click(button);
    expect(names()).toEqual(help.options.map((o) => o.expression));
    fireEvent.click(button);
    expect(names()).toEqual([]);
  });

  it("クリックでも入る。欄の全体が 1 つの式なら置き換え、文の途中なら {{ }} で包んで差し込む", () => {
    const onCommit = vi.fn();
    render(<Field onCommit={onCommit} />);
    focus();
    key("ArrowDown");
    const option = screen.getByText("data.Device.length");
    // 押した時点で欄のフォーカスが外れない（外れると、確定して一覧が消える）
    expect(fireEvent.mouseDown(option)).toBe(false);
    fireEvent.click(option);
    expect(input().value).toBe("{{ data.Device.length }}");
    fireEvent.input(input(), { target: { value: "全部で " } });
    key("ArrowDown");
    fireEvent.click(screen.getByText("data.Device.length"));
    expect(input().value).toBe("全部で {{ data.Device.length }}");
    expect(result()).toBe('"全部で 3"文字列');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("変換中のキーには手を出さない（変換を確定する Enter で、候補を入れない）", () => {
    render(<Field initial="" />);
    type("{{ record?.");
    expect(names()).not.toEqual([]);
    key("Enter", { isComposing: true });
    key("ArrowDown", { keyCode: 229 });
    expect(input().value).toBe("{{ record?.");
    expect(current()).toBe("record?.name");
  });

  it("真偽として読む欄では、条件の形の候補を先頭に足す", () => {
    render(<Field initial="" effect={() => ""} />);
    focus();
    key("ArrowDown");
    expect(names()[0]).toBe("state.selection.Device != null");
    expect(within(screen.getByRole("listbox")).getByText("機器を選んでいる")).toBeTruthy();
  });

  it("候補が渡されていない所では、ふつうの欄のまま（ボタンも出さない）", () => {
    render(<BindingInput aria-label="文言" value="a" onCommit={() => {}} />);
    focus();
    key("ArrowDown");
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.querySelector(".expr-pop")).toBeNull();
  });
});
