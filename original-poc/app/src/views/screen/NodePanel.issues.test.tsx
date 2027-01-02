import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  BUILTIN_NODE_TYPES,
  eventLabel,
  findNode,
  NODE_EVENTS,
  type BuiltinNodeType,
  type JsonValue,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../App";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext } from "../../state/store";

afterEach(cleanup);

// ---- 確定した値の誤りを、その項目の欄の下と、木の行に出す ----

type Store = ReturnType<typeof createEditorStore>;

function renderAt(container: string, prepare?: (project: Project) => void) {
  const project = loadExample();
  prepare?.(project);
  const store = createEditorStore({ project, view: "screen" });
  render(
    <EditorContext.Provider value={store}>
      <App />
    </EditorContext.Provider>,
  );
  act(() => store.getState().select({ kind: "container", id: container }));
  return store;
}
const outline = () => screen.getByRole("region", { name: "中身" });
const panel = () => screen.getByRole("region", { name: "部品の編集" });
const sample = () => screen.getByRole("region", { name: "この画面のプレビュー" });
const rootOf = (project: Project, container: string) =>
  [...project.screens, ...project.dialogs].find((c) => c.id === container)!.root!;
const nodeIn = (store: Store, container: string, node: string) =>
  findNode(rootOf(store.getState().project, container), node)!;
const row = (id: string) =>
  within(outline()).getByText(id, { exact: true }).closest(".outline-row") as HTMLElement;
const pick = (id: string) => fireEvent.click(row(id));
const field = (label: string) => within(panel()).getByLabelText(label) as HTMLInputElement;
const commit = (label: string, value: string) => {
  const input = field(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
/** 木の行の誤りの印（無ければ null）。 */
const mark = (id: string) => row(id).querySelector(".outline-issue");
/** 印の付いている行の id。 */
const marked = () =>
  [...outline().querySelectorAll(".outline-row")]
    .filter((r) => r.querySelector(".outline-issue"))
    .map((r) => r.querySelector(".outline-id")!.textContent);

/** 文の中身（<br> で分けた行を、改行でつなぐ）。 */
function textOf(e: Element): string {
  const copy = e.cloneNode(true) as Element;
  copy.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
  return copy.textContent ?? "";
}
/** その文が出ている場所: 欄の名前（aria-label）・「見出しの下」・アクションの行（並びの名前と番号）。 */
function placeOf(e: Element): string {
  const input = e.closest(".commit-input")?.querySelector("input");
  if (input) return input.getAttribute("aria-label") ?? "?";
  if (e.closest("h4")) return "見出しの中";
  if (e.classList.contains("node-issues")) {
    // 見出しのすぐ下（間にあるのは、同じ場所のもう 1 つの文だけ）
    let prev = e.previousElementSibling;
    while (prev?.classList.contains("node-issues")) prev = prev.previousElementSibling;
    return prev?.tagName === "H4" ? "見出しの下" : "?";
  }
  if (e.classList.contains("event-issues")) {
    const number = e.previousElementSibling?.querySelector(".action-number")?.textContent;
    const list = e.closest(".action-list")!.getAttribute("aria-label");
    return number ? `${list} ${number}` : "?";
  }
  // select・チェックボックスの欄: その欄の行（.prop-row）のすぐ後ろ
  const before = e.previousElementSibling;
  const control = before?.matches(".prop-row") ? before.querySelector("select, input") : null;
  return control?.getAttribute("aria-label") ?? "?";
}
/** パネルに出ている文（誤り・注記）と、その場所。 */
const shown = (kind: "error" | "note") =>
  [...panel().querySelectorAll(`.field-${kind}`)]
    .filter((e) => !(e as HTMLElement).hidden)
    .map((e) => ({ at: placeOf(e), text: textOf(e) }));
/** aria-invalid が付いている欄。 */
const invalid = () =>
  [...panel().querySelectorAll('[aria-invalid="true"]')].map((e) => e.getAttribute("aria-label"));

const UNCLOSED = "`{{` が閉じられていません";

describe("部品のパネル: 式の誤りを、その欄の下と木の行に出す", () => {
  it("文言に無い名前の式を確定すると、保存されて、欄の下に誤り・欄に aria-invalid・木の行に印が出る。直すと消える", () => {
    const store = renderAt("deviceDetail");
    pick("status");
    expect(shown("error")).toEqual([]);
    expect(marked()).toEqual([]);
    commit("文言（status）", "{{ recrd.alarms.length }}");
    // 保存は止めない
    expect(nodeIn(store, "deviceDetail", "status").props!.text).toBe("{{ recrd.alarms.length }}");
    expect(shown("error")).toEqual([{ at: "文言（status）", text: "recrd は定義されていません" }]);
    expect(invalid()).toEqual(["文言（status）"]);
    expect(marked()).toEqual(["status"]);
    // 検証の一覧にも同じ文で入る（欄と木には、二重に出ない）
    expect(store.getState().issues.map((i) => i.message)).toEqual(["recrd は定義されていません"]);
    // 印は絵（role="img"）で、名前は「誤りあり」。理由は title。行の文字は変えない
    const issue = within(row("status")).getByRole("img", { name: "誤りあり" });
    expect(issue.getAttribute("title")).toBe("文言: recrd は定義されていません");
    expect(issue.textContent).toBe("");
    expect(row("status").textContent).toBe("Textstatus{{ recrd.alarms.length }}");
    // 印は、要約の後ろ
    expect(issue.previousElementSibling?.className).toBe("outline-summary");

    commit("文言（status）", "{{ record?.alarms.length }}");
    expect(shown("error")).toEqual([]);
    expect(invalid()).toEqual([]);
    expect(marked()).toEqual([]);
  });

  it("表示条件の構文の誤りも同じ。ほかの部品を選んでいても、木の印は残る", () => {
    renderAt("devices");
    pick("edit");
    commit("表示条件（edit）", "{{ state.selection.Device != }}");
    expect(shown("error")).toEqual([
      { at: "表示条件（edit）", text: "構文エラー: Expression expected." },
    ]);
    expect(invalid()).toEqual(["表示条件（edit）"]);
    expect(mark("edit")!.getAttribute("title")).toBe("表示条件: 構文エラー: Expression expected.");
    pick("title");
    expect(shown("error")).toEqual([]);
    expect(marked()).toEqual(["edit"]);
  });

  it("仮の部品では、印は「仮」の手前", () => {
    renderAt("devices", (p) => {
      rootOf(p, "devices").children!.push({
        id: "later",
        type: "Button",
        placeholder: true,
        props: { label: "{{ nope }}" },
      });
    });
    const kids = [...row("later").children].map((e) => e.className);
    expect(kids).toEqual([
      "outline-type",
      "outline-id",
      "outline-summary",
      "outline-issue",
      "placeholder-count",
    ]);
  });

  it("1 つの欄に式の誤りが 2 つあれば、1 行ずつ（どの式かを頭に付ける）", () => {
    renderAt("deviceDetail");
    pick("status");
    commit("文言（status）", "{{ a }} と {{ b.c }}");
    expect(shown("error")).toEqual([
      {
        at: "文言（status）",
        text: "{{ a }}: a は定義されていません\n{{ b.c }}: b は定義されていません",
      },
    ]);
    // 1 つの要素の中で、行を <br> で分ける
    expect(panel().querySelectorAll(".field-error")).toHaveLength(1);
    expect(panel().querySelectorAll(".field-error br")).toHaveLength(1);
    expect(mark("status")!.getAttribute("title")).toBe(
      "文言: {{ a }}: a は定義されていません\n文言: {{ b.c }}: b は定義されていません",
    );
  });
});

describe("部品のパネル: 評価できなかっただけの式は、注記（誤りにしない）", () => {
  const pickSample = (value: string) =>
    fireEvent.change(within(sample()).getByLabelText("表示するデータ"), { target: { value } });

  it("レコードなしで開くと評価できない式: 欄の下に弱い文。aria-invalid・木の印は付かない。?. にすると消える", () => {
    renderAt("deviceDetail");
    pick("status");
    commit("文言（status）", "{{ record.name }}");
    // レコード（先頭の機器）があれば評価できる
    expect(shown("note")).toEqual([]);
    pickSample("");
    expect(shown("note")).toEqual([
      {
        at: "文言（status）",
        text: "レコードなしで開いた直後は評価できません（TypeError: Cannot read properties of null (reading 'name')）",
      },
    ]);
    expect(shown("error")).toEqual([]);
    expect(invalid()).toEqual([]);
    expect(marked()).toEqual([]);
    // 表示するデータを選び直すと、そのデータで評価し直す
    pickSample("dev-003");
    expect(shown("note")).toEqual([]);
    pickSample("");
    commit("文言（status）", "{{ record?.name }}");
    expect(shown("note")).toEqual([]);
  });

  it("レコードがあっても取れない値は、どのデータで評価したかを添える", () => {
    renderAt("deviceDetail");
    pick("status");
    commit("文言（status）", "{{ record.settings.nothing.x }}");
    expect(shown("note")).toEqual([
      {
        at: "文言（status）",
        text: expect.stringMatching(
          /^表示するデータ「コアスイッチ A（dev-001）」で開いた直後は評価できません（TypeError: .+）$/,
        ),
      },
    ]);
    pickSample("dev-002");
    expect(shown("note")[0]!.text).toMatch(/^表示するデータ「コアスイッチ B（dev-002）」で/);
    expect(marked()).toEqual([]);
  });

  it("表の列の値: 行の無い項目を深く読む式は注記、無い名前は誤り", () => {
    renderAt("devices");
    pick("table");
    commit("列 1 の値", "{{ row.nmae.x }}");
    expect(shown("note")).toEqual([
      {
        at: "列 1 の値",
        text: "開いた直後は評価できません（TypeError: Cannot read properties of undefined (reading 'x')）",
      },
    ]);
    expect(shown("error")).toEqual([]);
    expect(invalid()).toEqual([]);
    expect(marked()).toEqual([]);
    commit("列 1 の値", "{{ rw.name }}");
    expect(shown("note")).toEqual([]);
    expect(shown("error")).toEqual([{ at: "列 1 の値", text: "rw は定義されていません" }]);
    expect(invalid()).toEqual(["列 1 の値"]);
    expect(mark("table")!.getAttribute("title")).toBe("列 1 の値: rw は定義されていません");
  });

  it("その欄のほかの注記（式でない表示条件）は、誤りも評価の注記も無いときだけ出る", () => {
    renderAt("deviceDetail");
    pick("status");
    commit("表示条件（status）", "いつも");
    expect(shown("note")).toEqual([
      { at: "表示条件（status）", text: "式ではないので、いつも表示されます" },
    ]);
    commit("表示条件（status）", "いつも {{ nope }}");
    expect(shown("note")).toEqual([]);
    expect(shown("error")).toEqual([
      { at: "表示条件（status）", text: "nope は定義されていません" },
    ]);
  });
});

describe("部品のパネル: 検証のエラーを、その欄の下に出す", () => {
  it("検証のエラーがあれば、出すのはそれだけ（式の誤りは重ねない）", () => {
    const store = renderAt("deviceDetail");
    pick("status");
    commit("文言（status）", "{{ record.status");
    expect(shown("error")).toEqual([{ at: "文言（status）", text: UNCLOSED }]);
    expect(shown("note")).toEqual([]);
    expect(invalid()).toEqual(["文言（status）"]);
    expect(mark("status")!.getAttribute("title")).toBe(`文言: ${UNCLOSED}`);
    expect(store.getState().issues.map((i) => i.message)).toEqual([UNCLOSED]);
    // 閉じ忘れ（検証）と無い名前（式）が同じ欄にあるとき
    commit("文言（status）", "}} {{ nope }}");
    expect(shown("error")).toEqual([
      { at: "文言（status）", text: "`}}` に対応する `{{` がありません" },
    ]);
  });

  it("選択肢の行: 表示名の閉じ忘れは、その行の表示名の欄の下", () => {
    renderAt("deviceEdit");
    pick("status");
    commit("選択肢 1 の表示名", "{{ record.name");
    expect(shown("error")).toEqual([{ at: "選択肢 1 の表示名", text: UNCLOSED }]);
    expect(invalid()).toEqual(["選択肢 1 の表示名"]);
    expect(mark("status")!.getAttribute("title")).toBe(`選択肢 1 の表示名: ${UNCLOSED}`);
  });

  it("欄の無い項目（style・repeat・type・欄の無い props）は、見出しのすぐ下に、項目名を付けて 1 行ずつ", () => {
    renderAt("deviceDetail", (p) => {
      const model = findNode(rootOf(p, "deviceDetail"), "model")!;
      model.style = { color: "{{ record.color", backgroundColor: "}}" };
      model.props!.tooltip = "{{ record.settings.nothing.x }}";
    });
    pick("model");
    expect(shown("error")).toEqual([
      {
        at: "見出しの下",
        text: `style.color: ${UNCLOSED}\nstyle.backgroundColor: \`}}\` に対応する \`{{\` がありません`,
      },
    ]);
    // 欄の無い props の評価の注記も、同じ場所に（誤りとは別の文で）
    expect(shown("note")).toEqual([
      {
        at: "見出しの下",
        text: expect.stringMatching(
          /^props\.tooltip: 表示するデータ「コアスイッチ A（dev-001）」で開いた直後は評価できません（TypeError: .+）$/,
        ),
      },
    ]);
    // 見出しの中には入れない（中の文は「部品の id」の欄の理由）
    expect(panel().querySelector("h4 .field-error, h4 .field-note")).toBeNull();
    expect(invalid()).toEqual([]);
    expect(mark("model")!.getAttribute("title")).toBe(
      `style.color: ${UNCLOSED}\nstyle.backgroundColor: \`}}\` に対応する \`{{\` がありません`,
    );
  });

  it("アクションの検証のエラーは、閉じていればその行の下に「欄の名前: 文」、開いていれば欄の下", () => {
    renderAt("deviceDetail", (p) => {
      findNode(rootOf(p, "deviceDetail"), "back")!.events!.click = [
        { type: "navigate", to: "nope" },
        { type: "setState", path: "nope", value: "{{" },
      ];
    });
    pick("back");
    const first = { at: "押したときのアクション 1", text: '遷移先: 画面 "nope" がありません' };
    expect(shown("error")).toEqual([
      first,
      {
        at: "押したときのアクション 2",
        text: `state: state に "nope" がありません\n値: ${UNCLOSED}`,
      },
    ]);
    expect(mark("back")!.getAttribute("title")).toBe(
      `押したときのアクション 1 番目（遷移先）: 画面 "nope" がありません\n押したときのアクション 2 番目（state）: state に "nope" がありません\n押したときのアクション 2 番目（値）: ${UNCLOSED}`,
    );
    fireEvent.click(within(panel()).getByRole("button", { name: /^2state を変える/ }));
    expect(shown("error").map((e) => e.text)).toEqual([
      first.text,
      'state に "nope" がありません',
      UNCLOSED,
    ]);
    expect(invalid()).toEqual(["state", "値"]);
  });

  it("部品の id の重複は、id の欄の理由として出る（打ちかけが弾かれた理由のほうが先）", () => {
    renderAt("deviceDetail", (p) => {
      findNode(rootOf(p, "deviceDetail"), "model")!.id = "status";
    });
    fireEvent.click(outline().querySelectorAll(".outline-row")[2]!);
    expect(field("部品の id").value).toBe("status");
    expect(shown("error")).toEqual([
      {
        at: "部品の id",
        text: 'ノード id "status" が重複しています（screens[2].root.children[1].id と同じ）',
      },
    ]);
    expect(invalid()).toEqual(["部品の id"]);
    // 打ちかけが弾かれたら、その理由を出す
    const id = field("部品の id");
    id.focus();
    fireEvent.change(id, { target: { value: "title" } });
    fireEvent.blur(id);
    expect(shown("error")).toEqual([{ at: "部品の id", text: '"title" は既にあります' }]);
  });

  it("警告は、欄にも木にも出さない（検証の一覧にだけ出る）", () => {
    const store = renderAt("deviceDetail", (p) => {
      // Text は change を発火しない（警告）
      findNode(rootOf(p, "deviceDetail"), "status")!.events = { change: [] };
    });
    expect(store.getState().issues.map((i) => i.severity)).toEqual(["warning"]);
    pick("status");
    expect(shown("error")).toEqual([]);
    expect(shown("note")).toEqual([]);
    expect(marked()).toEqual([]);
  });
});

/**
 * パネルが欄を出している項目（組み込みの型ごと）と、その欄の名前（aria-label）。
 * state/issue-node.ts の見出しの表・node-check.ts の割り当てと、パネルの実際の欄を、ここで突き合わせる。
 */
const FIELDS: Record<BuiltinNodeType, Record<string, string>> = {
  Box: { direction: "並び（probe）", gap: "間隔（probe）" },
  Text: { text: "文言（probe）", variant: "見た目の種類（probe）" },
  Button: {
    label: "文言（probe）",
    requires: "要る選択（probe）",
    // 式（{{ を含む文字列）で持っているので、式の欄に出る
    disabled: "無効の式（probe）",
    variant: "見た目の種類（probe）",
  },
  TextInput: { label: "ラベル（probe）", value: "値（probe）", error: "エラー（probe）" },
  NumberInput: { label: "ラベル（probe）", value: "値（probe）", error: "エラー（probe）" },
  Select: {
    label: "ラベル（probe）",
    value: "値（probe）",
    error: "エラー（probe）",
    options: "選択肢（probe）",
  },
  Checkbox: { label: "ラベル（probe）", checked: "チェックの式（probe）" },
  Table: {
    rows: "行（probe）",
    entity: "行の種類（probe）",
    selectable: "行を選べる（probe）",
  },
};
/** どの型かの欄になる props の名前（全部の型の分）。 */
const ALL_KEYS = [...new Set(Object.values(FIELDS).flatMap((f) => Object.keys(f)))];

describe("部品のパネル: どの項目の誤りも、必ずどこかに 1 回だけ出る（組み込みの型ごと）", () => {
  /** ダッシュボードに、その型の部品 `probe` を足して選ぶ。 */
  function open(type: string, extra: Partial<Node>) {
    const store = renderAt("dashboard", (p) => {
      rootOf(p, "dashboard").children!.push({ id: "probe", type, ...extra });
    });
    pick("probe");
    return store;
  }

  for (const type of BUILTIN_NODE_TYPES) {
    it(`${type}: props のどの名前に検証のエラーがあっても、欄があればその欄の下、無ければ見出しの下に出る`, () => {
      for (const key of [...ALL_KEYS, "columns", "zzz"]) {
        open(type, { props: { [key]: "{{ 閉じ忘れ" } });
        const at = FIELDS[type][key];
        const errors = shown("error");
        expect(errors, `${type}.${key}`).toHaveLength(1);
        if (at) {
          expect(errors[0]!.at, `${type}.${key}`).toBe(at);
          // 欄の下の文に、項目名は付けない
          expect(errors[0]!.text.split("\n"), `${type}.${key}`).toContain(UNCLOSED);
          expect(invalid(), `${type}.${key}`).toEqual([at]);
        } else {
          expect(errors[0]!.at, `${type}.${key}`).toBe("見出しの下");
          expect(errors[0]!.text.split("\n"), `${type}.${key}`).toContain(
            `props.${key}: ${UNCLOSED}`,
          );
          expect(invalid(), `${type}.${key}`).toEqual([]);
        }
        expect(mark("probe"), `${type}.${key}`).not.toBeNull();
        cleanup();
      }
    });

    it(`${type}: 式の誤り・評価の注記も、同じ場所に出る`, () => {
      for (const key of [...ALL_KEYS, "zzz"]) {
        const at = FIELDS[type][key] ?? "見出しの下";
        const head = FIELDS[type][key] ? "" : `props.${key}: `;
        // 検証が先に弾く項目（選択のパス・エンティティの id）は、検証のエラーだけになる
        const checked =
          (type === "Button" && key === "requires") || (type === "Table" && key === "entity");

        open(type, { props: { [key]: "{{ nope }}" } });
        expect(
          shown("error").map((m) => m.at),
          `${type}.${key} 誤り`,
        ).toEqual([at]);
        if (!checked)
          expect(shown("error")[0]!.text, `${type}.${key} 誤り`).toBe(
            `${head}nope は定義されていません`,
          );
        expect(shown("note").filter((m) => /評価できません/.test(m.text))).toEqual([]);
        expect(mark("probe"), `${type}.${key} 誤り`).not.toBeNull();
        cleanup();

        open(type, { props: { [key]: "{{ state.selection.Device.name }}" } });
        if (checked) {
          expect(
            shown("error").map((m) => m.at),
            `${type}.${key} 注記`,
          ).toEqual([at]);
        } else {
          expect(shown("error"), `${type}.${key} 注記`).toEqual([]);
          expect(
            shown("note").filter((m) => /評価できません/.test(m.text)),
            `${type}.${key} 注記`,
          ).toEqual([
            {
              at,
              text: expect.stringMatching(
                new RegExp(
                  `^${head.replace(".", "\\.")}開いた直後は評価できません（TypeError: .+）$`,
                ),
              ),
            },
          ]);
          expect(invalid(), `${type}.${key} 注記`).toEqual([]);
          expect(mark("probe"), `${type}.${key} 注記`).toBeNull();
        }
        cleanup();
      }
    });

    it(`${type}: 表示条件・style・repeat・イベントのアクション`, () => {
      const bad = [{ type: "navigate", to: "nope" }] as Node["events"] extends infer E
        ? E extends Record<string, infer A>
          ? A
          : never
        : never;
      const events = Object.fromEntries(
        [...new Set(Object.values(NODE_EVENTS).flat())].map((event) => [event, bad]),
      );
      open(type, {
        visible: "{{ 閉じ忘れ",
        style: { color: "{{ 閉じ忘れ" },
        repeat: { each: "{{ 閉じ忘れ", as: "item" },
        events,
      });
      const fired = NODE_EVENTS[type];
      const others = Object.keys(events).filter((e) => !fired.includes(e));
      expect(shown("error")).toEqual([
        {
          at: "見出しの下",
          text: [
            `style.color: ${UNCLOSED}`,
            `repeat.each: ${UNCLOSED}`,
            // この型が発火しないイベントのアクションには、欄が無い
            ...others.map((e) => `events.${e}[0].to: 画面 "nope" がありません`),
          ].join("\n"),
        },
        { at: "表示条件（probe）", text: UNCLOSED },
        ...fired.map((e) => ({
          at: `${eventLabel(e)}のアクション 1`,
          text: '遷移先: 画面 "nope" がありません',
        })),
      ]);
      expect(invalid()).toEqual(["表示条件（probe）"]);
    });
  }

  it("組み込みにない型: type の誤りも、props・イベントの誤りも、見出しの下", () => {
    open("Chart", {
      props: { text: "{{ 閉じ忘れ" },
      visible: "{{ 閉じ忘れ",
      events: { click: [{ type: "navigate", to: "nope" }] },
    });
    expect(shown("error")).toEqual([
      {
        at: "見出しの下",
        text: [
          `type: type "Chart" は組み込みにありません（${BUILTIN_NODE_TYPES.join(" / ")}）`,
          `props.text: ${UNCLOSED}`,
          'events.click[0].to: 画面 "nope" がありません',
        ].join("\n"),
      },
      { at: "表示条件（probe）", text: UNCLOSED },
    ]);
  });

  it("表の列・選択肢の行: 行の欄ごと。列が配列でなければ、見出しの下", () => {
    open("Table", {
      props: {
        rows: "{{ data.Device }}",
        columns: [
          { header: "{{ 見出し", value: "{{ 値" },
          { header: "名前", value: "}} 逆" },
        ] as unknown as JsonValue,
      },
    });
    expect(shown("error")).toEqual([
      { at: "列 1 の見出し", text: UNCLOSED },
      { at: "列 1 の値", text: UNCLOSED },
      { at: "列 2 の値", text: "`}}` に対応する `{{` がありません" },
    ]);
    cleanup();
    open("Table", { props: { columns: "{{ 列" } });
    expect(shown("error")).toEqual([
      {
        at: "見出しの下",
        text: `props.columns: ${UNCLOSED}\nprops.columns: 列（{ header, value } の配列）ではありません`,
      },
    ]);
    cleanup();
    open("Select", {
      props: { options: [{ value: "{{ 値", label: "{{ 表示名" }] as unknown as JsonValue },
    });
    expect(shown("error")).toEqual([
      { at: "選択肢 1 の値", text: UNCLOSED },
      { at: "選択肢 1 の表示名", text: UNCLOSED },
    ]);
    cleanup();
    // 値と表示名の形になっていない行（壊れた保存）は、行の欄が出ないので、全部を「選択肢」の欄に
    open("Select", { props: { options: ["{{ 一", { value: "}} 二" }] as unknown as JsonValue } });
    expect(shown("error")).toEqual([
      {
        at: "選択肢（probe）",
        text: `${UNCLOSED}\n\`}}\` に対応する \`{{\` がありません`,
      },
    ]);
    // 壊れた保存の注記は、誤りが無くなれば出る
    expect(shown("note")).toEqual([]);
  });

  it("真偽の欄: 式で決めていれば式の欄の下、そうでなければ選ぶ欄の下", () => {
    open("Button", { props: { label: "押す", disabled: "{{ nope }}" } });
    expect(shown("error")).toEqual([
      { at: "無効の式（probe）", text: "nope は定義されていません" },
    ]);
    expect(invalid()).toEqual(["無効の式（probe）"]);
    cleanup();
    // 真偽値でも式でもない値（壊れた保存）: 誤りは無いので、壊れた保存の注記が出る
    open("Button", { props: { label: "押す", disabled: "はい" } });
    expect(shown("error")).toEqual([]);
    expect(shown("note").map((m) => m.at)).toEqual(["無効（probe）"]);
  });
});

describe("検証の一覧の行を押すと、その欄へ移る", () => {
  const issues = () => screen.getByRole("region", { name: "検証の結果" });
  const press = (place: string | RegExp) =>
    fireEvent.click(within(issues()).getByRole("button", { name: place }));
  const openIssues = (store: Store) => act(() => store.getState().openPanel("issues"));
  const focused = () => document.activeElement?.getAttribute("aria-label");

  it("部品の問題: 欄の種類（文字・選ぶ欄・行の中・式の欄・アクション）ごとに、その欄へ。同じ行をもう一度押しても移る", () => {
    const store = renderAt("dashboard", (d) => {
      const edit = findNode(rootOf(d, "deviceEdit"), "status")!;
      (edit.props!.options as { value: string; label: string }[])[1]!.label = "{{ opt }}";
      const save = findNode(rootOf(d, "deviceEdit"), "save")!;
      save.props!.disabled = "{{ off }}";
      save.props!.requires = "{{ need }}";
      save.events!.click!.push({ type: "setState", path: "x", value: "{{ act }}" });
      const table = findNode(rootOf(d, "devices"), "table")!;
      (table.props!.columns as { header: string; value: string }[])[2]!.value = "{{ rw.ip }}";
      table.visible = "{{ seen }}";
    });
    openIssues(store);
    const expected: [RegExp, string][] = [
      [/rw は定義/, "列 3 の値"],
      [/seen は定義/, "表示条件（table）"],
      [/opt は定義/, "選択肢 2 の表示名"],
      [/off は定義/, "無効の式（save）"],
      [/need は定義/, "要る選択（save）"],
      [/act は定義/, "値"],
    ];
    for (const [message, name] of [...expected, ...expected.toReversed()]) {
      press(message);
      expect(focused(), String(message)).toBe(name);
      expect(panel().contains(document.activeElement)).toBe(true);
      // 受け取ったら、行き先は残さない（後から開いたパネルが、勝手にフォーカスを動かさない）
      expect(store.getState().fieldGoal).toBeNull();
    }
    // 開いている欄の問題をもう一度押しても、その欄へ戻る
    press(/rw は定義/);
    act(() => (document.activeElement as HTMLElement).blur());
    press(/rw は定義/);
    expect(focused()).toBe("列 3 の値");
  });

  it("パネルに欄の無い項目（style など）では、フォーカスを動かさない", () => {
    const store = renderAt("dashboard", (d) => {
      findNode(rootOf(d, "deviceDetail"), "model")!.style = { color: "{{ tint }}" };
    });
    openIssues(store);
    press(/tint は定義/);
    expect(shown("error")).toEqual([
      { at: "見出しの下", text: "style.color: tint は定義されていません" },
    ]);
    expect(document.activeElement).toBe(document.body);
    expect(store.getState().fieldGoal).toBeNull();
  });
});
