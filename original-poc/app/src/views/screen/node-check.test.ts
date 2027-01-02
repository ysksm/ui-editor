import {
  containers,
  findContainer,
  findNode,
  generateScreens,
  type Container,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import { startAt } from "@ui-editor/poc-runtime";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import { sampleKey, sampleRecords } from "../../preview/sample-record";
import { projectIssues } from "../../state/project-issues";
import { createEditorStore } from "../../state/store";
import {
  eventMessage,
  fieldMessage,
  nodeChecks,
  placeChecks,
  sampleOpening,
  slotOf,
  treeReasons,
  type FieldCheck,
  type NodeChecks,
} from "./node-check";

const container = (project: Project, id: string): Container =>
  findContainer(project, id)!.container;
const node = (project: Project, cid: string, id: string): Node =>
  findNode(container(project, cid).root, id)!;

/** その画面・ダイアログの誤り（検証は今のプロジェクトで作り直す。表示するデータは主キーか ""）。 */
function check(project: Project, cid: string, sampleId?: string): NodeChecks {
  const c = container(project, cid);
  const sample = sampleRecords(project, c);
  const first = sample?.records[0];
  const id = sampleId ?? (sample && first ? sampleKey(sample, first) : "");
  return nodeChecks(project, c, projectIssues(project), sample, id);
}

/** 読みやすい形（部品 → 項目 → 種類 → 文）にする。空の種類は省く。 */
function plain(checks: NodeChecks) {
  const out: Record<string, Record<string, Partial<Record<keyof FieldCheck, string[]>>>> = {};
  for (const [id, fields] of checks) {
    out[id] = {};
    for (const [field, c] of fields) {
      out[id][field] = {};
      for (const kind of ["problems", "notes"] as const)
        if (c[kind].length > 0) out[id][field][kind] = c[kind].map((l) => l.text);
    }
  }
  return out;
}

describe("nodeChecks: 誤検出が無い", () => {
  /** 全部の画面・ダイアログを、表示するデータを 1 件ずつ替えて（レコードなしも）調べる。 */
  function all(project: Project) {
    const issues = projectIssues(project);
    const seen: string[] = [];
    for (const ref of containers(project)) {
      const sample = sampleRecords(project, ref.container);
      const ids = sample ? [...sample.records.map((r) => sampleKey(sample, r)), ""] : [""];
      for (const id of ids) {
        const checks = nodeChecks(project, ref.container, issues, sample, id);
        expect(plain(checks), `${ref.container.id} / ${id || "(レコードなし)"}`).toEqual({});
        seen.push(`${ref.container.id}:${id}`);
      }
    }
    return seen;
  }

  it("題材: 5 つの画面・ダイアログの全部の部品で 0 件（表示するデータを替えても・レコードなしでも）", () => {
    const seen = all(loadExample());
    // 機器詳細・機器の編集・削除の確認は、機器 5 件 + レコードなし
    expect(seen.filter((s) => s.startsWith("deviceDetail:"))).toHaveLength(6);
    expect(seen).toHaveLength(2 + 6 * 3);
  });

  it("ER の「画面を生成」で作った画面（全部のエンティティ）で 0 件", () => {
    const project = loadExample();
    project.screens = [];
    project.dialogs = [];
    delete project.entry;
    for (const e of project.entities) generateScreens(project, e.id);
    expect(containers(project).length).toBe(project.entities.length * 4);
    expect(projectIssues(project).filter((i) => i.severity === "error")).toEqual([]);
    all(project);
    // ストアに入れたもの（深く凍っている）でも
    all(createEditorStore({ project }).getState().project);
  });

  it("ストアのプロジェクト（深く凍っている）でも、題材は 0 件: 題材の式は、データを書き換えない", () => {
    const store = createEditorStore({ project: loadExample() });
    expect(Object.isFrozen(store.getState().project.data.Device)).toBe(true);
    expect(all(store.getState().project)).toHaveLength(2 + 6 * 3);
    // 編集した後（immer が凍らせた後）とも同じ
    store.getState().edit("名前を変更", (d) => void (d.name = "A"));
    expect(all(store.getState().project)).toHaveLength(2 + 6 * 3);
  });

  it("repeat を持つ部品と、その子孫は評価しない（1 件分の名前が、画面のスコープに無い）。式そのものの誤りは出す", () => {
    const project = loadExample();
    container(project, "dashboard").root!.children!.push({
      id: "list",
      type: "Box",
      repeat: { each: "{{ data.Device }}", as: "item", key: "{{ item.id }}" },
      props: { direction: "{{ item.kind }}" },
      visible: "{{ item.name }}",
      children: [
        { id: "itemName", type: "Text", props: { text: "{{ item.name }}（{{ index }}）" } },
        {
          id: "inner",
          type: "Box",
          children: [{ id: "deep", type: "Text", props: { text: "{{ item.alarms.length }}" } }],
        },
      ],
    });
    expect(plain(check(project, "dashboard"))).toEqual({});
    // 中の 1 件だけで取れない値は、注記にもしない
    findNode(container(project, "dashboard").root, "deep")!.props!.text = "{{ item.a.b.c }}";
    expect(plain(check(project, "dashboard"))).toEqual({});
    findNode(container(project, "dashboard").root, "list")!.repeat!.each = "{{ nope }}";
    findNode(container(project, "dashboard").root, "deep")!.props!.text = "{{ itm.name }}";
    expect(plain(check(project, "dashboard"))).toEqual({
      list: { repeat: { problems: ["nope は定義されていません"] } },
      deep: { "props.text": { problems: ["itm は定義されていません"] } },
    });
    findNode(container(project, "dashboard").root, "list")!.repeat!.each = "{{ data.Device }}";
    findNode(container(project, "dashboard").root, "deep")!.props!.text = "{{ item.name }}";
    // repeat の外の兄弟には、その名前が無い
    container(project, "dashboard").root!.children!.push({
      id: "outside",
      type: "Text",
      props: { text: "{{ item.name }}" },
    });
    expect(plain(check(project, "dashboard"))).toEqual({
      outside: { "props.text": { problems: ["item は定義されていません"] } },
    });
  });

  it("style とアクションの引数は評価しない（注記は出さない）。式そのものの誤りは出す", () => {
    const project = loadExample();
    const title = node(project, "dashboard", "title");
    const give = (expr: string) => {
      title.style = { color: expr };
      title.events = { click: [{ type: "setState", path: "x", value: expr, when: expr }] };
      return plain(check(project, "dashboard"));
    };
    const state = 'state に "x" がありません';
    expect(give("{{ params.a.b.c }}")).toEqual({
      title: { "events.click": { problems: [state] } },
    });
    const nope = "nope は定義されていません";
    expect(give("{{ nope }}")).toEqual({
      title: { style: { problems: [nope] }, "events.click": { problems: [state, nope, nope] } },
    });
  });
});

describe("nodeChecks: 式の誤りと評価できなかった注記", () => {
  it("無い名前・構文の誤りは、その項目の検証のエラー", () => {
    const project = loadExample();
    node(project, "deviceDetail", "status").props!.text = "{{ recrd.alarms.length }}";
    expect(plain(check(project, "deviceDetail"))).toEqual({
      status: { "props.text": { problems: ["recrd は定義されていません"] } },
    });
    node(project, "devices", "edit").visible = "{{ state.selection.Device != }}";
    expect(plain(check(project, "devices"))).toEqual({
      edit: { visible: { problems: ["構文エラー: Expression expected."] } },
    });
  });

  it("実行時の例外は注記。どのデータで開いた直後かを頭に付ける", () => {
    const project = loadExample();
    node(project, "deviceDetail", "status").props!.text = "{{ record.name }}";
    // レコードがあれば評価できる
    expect(plain(check(project, "deviceDetail", "dev-001"))).toEqual({});
    expect(plain(check(project, "deviceDetail", ""))).toEqual({
      status: {
        "props.text": {
          notes: [
            "レコードなしで開いた直後は評価できません（TypeError: Cannot read properties of null (reading 'name')）",
          ],
        },
      },
    });
    // レコードがあっても取れない値
    node(project, "deviceDetail", "status").props!.text = "{{ record.settings.nothing.x }}";
    expect(
      plain(check(project, "deviceDetail", "dev-002")).status!["props.text"]!.notes![0],
    ).toMatch(
      /^表示するデータ「コアスイッチ B（dev-002）」で開いた直後は評価できません（TypeError: .+）$/,
    );
    // レコードを受け取らない画面
    node(project, "dashboard", "title").props!.text = "{{ state.selection.Device.name }}";
    expect(plain(check(project, "dashboard")).title!["props.text"]!.notes![0]).toMatch(
      /^開いた直後は評価できません（TypeError: .+）$/,
    );
  });

  it("配列をその場で書き換える式: ストアのプロジェクト（深く凍っている）では注記になり、サンプルデータは変わらない。編集の前でも後でも同じ", () => {
    const loaded = loadExample();
    node(loaded, "devices", "table").props!.rows =
      "{{ data.Device.sort((a, b) => b.id.localeCompare(a.id)) }}";
    node(loaded, "devices", "title").props!.text = "{{ data.Device.reverse().length }} 台";
    const store = createEditorStore({ project: loaded });
    const ids = () => store.getState().project.data.Device!.map((d) => d.id);
    const said = () => plain(check(store.getState().project, "devices"));
    const first = said();
    // 表の行が評価できないので、列は空の行で評価する（列の注記は出ない）
    expect(Object.keys(first)).toEqual(["title", "table"]);
    expect(first.table).toEqual({
      "props.rows": {
        notes: [expect.stringMatching(/^開いた直後は評価できません（TypeError: .+）$/)],
      },
    });
    expect(first.title).toEqual({
      "props.text": {
        notes: [expect.stringMatching(/^開いた直後は評価できません（TypeError: .+）$/)],
      },
    });
    expect(ids()).toEqual(["dev-001", "dev-002", "dev-003", "dev-004", "dev-005"]);
    // 何度調べても・編集の後・元に戻した後も、同じ文で、データはそのまま
    expect(said()).toEqual(first);
    store.getState().edit("名前を変更", (d) => void (d.name = "A"));
    expect(said()).toEqual(first);
    store.getState().undo();
    expect(said()).toEqual(first);
    expect(ids()).toEqual(["dev-001", "dev-002", "dev-003", "dev-004", "dev-005"]);
    expect(store.getState().dirty).toBe(true);
    // 写しを並べ替える式なら、評価できる
    store.getState().edit("式を直す", (d) => {
      node(d, "devices", "table").props!.rows =
        "{{ [...data.Device].sort((a, b) => b.id.localeCompare(a.id)) }}";
      node(d, "devices", "title").props!.text = "{{ data.Device.length }} 台";
    });
    expect(said()).toEqual({});
    expect(ids()).toEqual(["dev-001", "dev-002", "dev-003", "dev-004", "dev-005"]);
  });

  it("開いた直後に表示されない部品（表示条件が偽）は、注記を出さない。式そのものの誤りは出す", () => {
    // 表示条件で守った式: レコードなしでは描かれない（プレビューは文言を評価しない）
    const project = loadExample();
    const status = node(project, "deviceDetail", "status");
    status.props!.text = "{{ record.name }}";
    status.visible = "{{ record }}";
    expect(plain(check(project, "deviceDetail", ""))).toEqual({});
    expect(plain(check(project, "deviceDetail", "dev-001"))).toEqual({});
    // 表示条件が真なら、今までどおり注記
    status.visible = "{{ !record }}";
    expect(plain(check(project, "deviceDetail", "")).status).toEqual({
      "props.text": {
        notes: [expect.stringMatching(/^レコードなしで開いた直後は評価できません/)],
      },
    });
    // 真偽値の false でも同じ
    status.visible = false;
    expect(plain(check(project, "deviceDetail", ""))).toEqual({});
    // 表示条件そのものが評価できない（値が取れない = 描かれない）: 表示条件の注記だけ
    status.visible = "{{ record.active }}";
    expect(plain(check(project, "deviceDetail", ""))).toEqual({
      status: {
        visible: {
          notes: [expect.stringMatching(/^レコードなしで開いた直後は評価できません（TypeError: /)],
        },
      },
    });
    // 式そのものの誤りは、描かれなくても出す（木の印も付く）
    status.visible = false;
    status.props!.text = "{{ recrd.name }}";
    const checks = check(project, "deviceDetail", "");
    expect(plain(checks)).toEqual({
      status: { "props.text": { problems: ["recrd は定義されていません"] } },
    });
    expect(treeReasons(status, checks.get("status"))).toEqual(["文言: recrd は定義されていません"]);
  });

  it("親が表示されないときは、子孫（表の列も）の注記を出さない。式そのものの誤りは出す", () => {
    const project = loadExample();
    const page = container(project, "devices").root!;
    node(project, "devices", "title").props!.text = "{{ state.selection.Device.name }}";
    const columns = node(project, "devices", "table").props!.columns as { value: string }[];
    columns[0]!.value = "{{ row.nmae.x }}";
    node(project, "devices", "edit").props!.label = "{{ nope }}";
    const error = { edit: { "props.label": { problems: ["nope は定義されていません"] } } };
    // 親が描かれる間は、子の注記も出る
    expect(plain(check(project, "devices"))).toEqual({
      ...error,
      title: { "props.text": { notes: [expect.stringMatching(/^開いた直後は評価できません/)] } },
      table: {
        "props.columns[0].value": { notes: [expect.stringMatching(/^開いた直後は評価できません/)] },
      },
    });
    // いちばん上の部品の表示条件が偽（値が無い）: 子孫は描かれない
    page.visible = "{{ params.nothing }}";
    expect(plain(check(project, "devices"))).toEqual(error);
    page.visible = false;
    expect(plain(check(project, "devices"))).toEqual(error);
    // 子の表示条件の注記も、親が描かれなければ出さない（プレビューは子の表示条件を評価しない）
    node(project, "devices", "title").visible = "{{ state.selection.Device.name }}";
    expect(plain(check(project, "devices"))).toEqual(error);
    page.visible = true;
    expect(Object.keys(plain(check(project, "devices")).title!)).toEqual(["visible"]);
  });

  it("1 つの文字列に式が 2 つ以上あるときだけ、どの式かを頭に付ける", () => {
    const project = loadExample();
    const status = node(project, "deviceDetail", "status");
    status.props!.text = "{{ a }} と {{ record?.name }} と {{ record.settings.nothing.x }}";
    expect(plain(check(project, "deviceDetail", "dev-001"))).toEqual({
      status: {
        "props.text": {
          problems: ["{{ a }}: a は定義されていません"],
          notes: [
            expect.stringMatching(
              /^表示するデータ「コアスイッチ A（dev-001）」で開いた直後は評価できません（\{\{ record\.settings\.nothing\.x \}\}: TypeError: .+）$/,
            ),
          ],
        },
      },
    });
  });

  it("表の列: 値は先頭の行を row・index 0 として評価する。見出しは外のスコープ", () => {
    const project = loadExample();
    const table = node(project, "devices", "table");
    const columns = table.props!.columns as { header: string; value: string }[];
    columns[0]!.value = "{{ row.nmae.x }}";
    columns[1]!.value = "{{ rw.name }}";
    columns[2]!.value = "{{ index + 1 }}: {{ row.name }}";
    columns[3]!.header = "{{ row.name }}";
    expect(plain(check(project, "devices"))).toEqual({
      table: {
        "props.columns[0].value": {
          notes: [
            "開いた直後は評価できません（TypeError: Cannot read properties of undefined (reading 'x')）",
          ],
        },
        "props.columns[1].value": { problems: ["rw は定義されていません"] },
        // 見出しには row が無い
        "props.columns[3].header": { problems: ["row は定義されていません"] },
      },
    });
  });

  it("表の行が 0 件・配列でないときは、列の値の注記は出さない（式の誤りは出す）", () => {
    for (const rows of ["{{ [] }}", "{{ data.Device[0] }}", "行", undefined]) {
      const project = loadExample();
      const table = node(project, "devices", "table");
      if (rows === undefined) delete table.props!.rows;
      else table.props!.rows = rows;
      const columns = table.props!.columns as { header: string; value: string }[];
      columns[0]!.value = "{{ row.nmae.x }}";
      columns[1]!.value = "{{ rw.name }}";
      expect(plain(check(project, "devices")), String(rows)).toEqual({
        table: { "props.columns[1].value": { problems: ["rw は定義されていません"] } },
      });
    }
  });

  it("選択肢: 行で持っていれば行の値・表示名ごと、式で渡していれば選択肢そのもの", () => {
    const project = loadExample();
    const status = node(project, "deviceEdit", "status");
    const options = status.props!.options as { value: string; label: string }[];
    options[0]!.label = "{{ nope }}";
    options[2]!.value = "{{ record.settings.nothing.x }}";
    expect(plain(check(project, "deviceEdit", "dev-001"))).toEqual({
      status: {
        "props.options[0].label": { problems: ["nope は定義されていません"] },
        "props.options[2].value": {
          notes: [expect.stringMatching(/^表示するデータ「コアスイッチ A（dev-001）」で/)],
        },
      },
    });
    status.props!.options = "{{ nope }}";
    expect(plain(check(project, "deviceEdit", "dev-001"))).toEqual({
      status: { "props.options": { problems: ["nope は定義されていません"] } },
    });
  });

  it("パネルに欄の無い props も、プレビューと同じに評価する", () => {
    const project = loadExample();
    node(project, "dashboard", "title").props!.tooltip = { text: ["{{ nope }}"] };
    expect(plain(check(project, "dashboard"))).toEqual({
      title: { "props.tooltip": { problems: ["nope は定義されていません"] } },
    });
  });

  it("開いた直後のフレームが取れない・評価の途中で投げたら、注記は出さない（検証のエラーは出す）", () => {
    const project = loadExample();
    const dashboard = container(project, "dashboard");
    node(project, "dashboard", "title").props!.text = "{{ record.name }}";
    node(project, "dashboard", "alarmsTitle").props!.text = "{{ record.name";
    const problems = { alarmsTitle: { "props.text": { problems: ["`{{` が閉じられていません"] } } };
    expect(plain(check(project, "dashboard"))).toEqual({
      title: { "props.text": { notes: [expect.stringMatching(/^開いた直後は評価できません/)] } },
      ...problems,
    });
    // 開いたときのアクションが自分へ遷移し続ける画面: 始めるところで投げる（エディタごと落とさない）
    (dashboard as Extract<Container, { events?: unknown }>).events = {
      mount: [{ type: "navigate", to: "dashboard" }],
    };
    expect(() => startAt(project, "dashboard")).toThrow();
    expect(plain(check(project, "dashboard"))).toEqual(problems);
    // プロジェクトに無い画面（フレームが作られない）
    const stray: Container = { ...dashboard, id: "stray" };
    delete (stray as { events?: unknown }).events;
    expect(plain(nodeChecks(project, stray, [], undefined, ""))).toEqual({});
  });
});

describe("nodeChecks: 検証のエラー", () => {
  it("その画面の部品を指すエラーだけを、項目ごとに集める（警告・ほかの画面・画面そのものは入れない）", () => {
    const project = loadExample();
    node(project, "deviceDetail", "status").props!.text = "{{ record.status";
    node(project, "deviceDetail", "model").style = { color: "{{", backgroundColor: "}}" };
    node(project, "deviceDetail", "delete").events!.click![0] = {
      type: "openDialog",
      dialog: "nope",
      params: { a: "{{" },
    };
    // 警告（式の中のエンティティが無い）と、画面そのもののエラー、ほかの画面のエラー
    node(project, "deviceDetail", "title").props!.text = "{{ data.Nope }}";
    container(project, "deviceDetail").entity = "Gadget";
    node(project, "devices", "edit").props!.label = "{{";
    const issues = projectIssues(project);
    expect(issues.filter((i) => i.severity === "warning").length).toBeGreaterThan(0);
    const checks = check(project, "deviceDetail", "");
    expect(plain(checks)).toEqual({
      model: {
        style: { problems: ["`{{` が閉じられていません", "`}}` に対応する `{{` がありません"] },
      },
      status: { "props.text": { problems: ["`{{` が閉じられていません"] } },
      delete: {
        "events.click": {
          problems: ['ダイアログ "nope" がありません', "`{{` が閉じられていません"],
        },
      },
    });
    // 行は、部品から先の path を持つ（項目名に使う）
    expect(
      checks
        .get("model")!
        .get("style")!
        .problems.map((l) => l.rest),
    ).toEqual([
      ["style", "color"],
      ["style", "backgroundColor"],
    ]);
  });

  it("同じ項目に検証のエラーがあれば、欄の下に出すのはそれだけ（注記は重ねない）", () => {
    const project = loadExample();
    // `}}` が先にある（検証のエラー）うえに、後ろの式は値が取れない（注記）。括弧が崩れている間は、式の中身の誤りは出さない
    node(project, "deviceDetail", "status").props!.text =
      "}} {{ record.settings.nothing.x }} {{ nope }}";
    const status = check(project, "deviceDetail").get("status")!.get("props.text")!;
    expect(status.problems.map((l) => l.text)).toEqual(["`}}` に対応する `{{` がありません"]);
    expect(status.notes).toHaveLength(1);
    expect(fieldMessage(status, "ほかの注記")).toEqual({
      problem: "`}}` に対応する `{{` がありません",
      note: undefined,
    });
  });
});

describe("fieldMessage（欄の下に出す 1 種類を選ぶ）", () => {
  const line = (text: string) => ({ rest: ["props", "text"], text });
  const of = (c: Partial<FieldCheck>): FieldCheck => ({
    problems: [],
    notes: [],
    ...c,
  });

  it("順は、検証のエラー（全部）→ 評価できなかった注記 → その欄のほかの注記", () => {
    const all = of({
      problems: [line("検証 1"), line("検証 2")],
      notes: [line("注記")],
    });
    expect(fieldMessage(all, "ほか")).toEqual({ problem: "検証 1\n検証 2", note: undefined });
    expect(fieldMessage(of({ notes: [line("注記")] }), "ほか")).toEqual({
      problem: undefined,
      note: "注記",
    });
    expect(fieldMessage(of({}), "ほか")).toEqual({ problem: undefined, note: "ほか" });
    expect(fieldMessage(undefined, "ほか")).toEqual({ problem: undefined, note: "ほか" });
    expect(fieldMessage(undefined)).toEqual({ problem: undefined, note: undefined });
  });
});

describe("slotOf・placeChecks（パネルの欄への割り当て）", () => {
  const select = (options: unknown): Node =>
    ({ id: "s", type: "Select", props: { options } }) as Node;

  it("欄がある項目はその欄、無い項目は undefined（見出しの下）", () => {
    const text: Node = { id: "t", type: "Text" };
    expect(slotOf(text, "props.text")).toBe("props.text");
    expect(slotOf(text, "visible")).toBe("visible");
    expect(slotOf(text, "id")).toBe("id");
    expect(slotOf(text, "events.click")).toBe("events.click");
    for (const field of [
      "type",
      "style",
      "repeat",
      "props.value",
      "events.change",
      "placeholder",
      "",
    ])
      expect(slotOf(text, field), field).toBeUndefined();
    const table: Node = { id: "t", type: "Table", props: { columns: "列" } };
    expect(slotOf(table, "props.columns[0].value")).toBe("props.columns[0].value");
    expect(slotOf(table, "props.columns")).toBeUndefined();
    expect(slotOf({ id: "x", type: "Chart" }, "props.text")).toBeUndefined();
  });

  it("選択肢: 行で出していれば行の欄だけ、式・壊れた保存の形なら全部が「選択肢」の欄", () => {
    const rows = select([{ value: "a", label: "A" }]);
    expect(slotOf(rows, "props.options[0].label")).toBe("props.options[0].label");
    expect(slotOf(rows, "props.options")).toBeUndefined();
    expect(slotOf(select(undefined), "props.options")).toBeUndefined();
    for (const value of ["{{ data.Device }}", "a,b", ["a", { value: "b" }], 3]) {
      expect(slotOf(select(value), "props.options")).toBe("props.options");
      expect(slotOf(select(value), "props.options[1].value")).toBe("props.options");
    }
  });

  it("欄の無い項目は、項目名を頭に付けて 1 行ずつ。項目ごとに 1 種類", () => {
    const project = loadExample();
    const model = node(project, "deviceDetail", "model");
    model.type = "Chart";
    model.style = { color: "{{" };
    model.repeat = { each: "}}", as: "x" };
    model.props = {
      text: "{{ nope }}",
      tooltip: "{{ record.settings.nothing.x }}",
      extra: "}} {{ nope }}",
    };
    model.events = { click: [{ type: "openDialog", dialog: "nope" }] };
    const placed = placeChecks(model, check(project, "deviceDetail", "dev-001").get("model"));
    // repeat を持つので評価はしない: 検証のエラーだけ
    expect(placed.others.problem!.split("\n")).toEqual([
      'type: type "Chart" は組み込みにありません（Box / Text / Button / TextInput / NumberInput / Checkbox / Select / Table）',
      "props.extra: `}}` に対応する `{{` がありません",
      "style.color: `{{` が閉じられていません",
      "repeat.each: `}}` に対応する `{{` がありません",
      'events.click[0].dialog: ダイアログ "nope" がありません',
      "props.text: nope は定義されていません",
    ]);
    expect(placed.others.note).toBeUndefined();
    expect([...placed.slots.keys()]).toEqual([]);

    // repeat を外すと、欄の無い props の注記も出る（検証のエラーがある項目は、それだけ）
    delete model.repeat;
    const evaluated = placeChecks(model, check(project, "deviceDetail", "dev-001").get("model"));
    expect(evaluated.others.problem!.split("\n")).toEqual([
      'type: type "Chart" は組み込みにありません（Box / Text / Button / TextInput / NumberInput / Checkbox / Select / Table）',
      "props.extra: `}}` に対応する `{{` がありません",
      "style.color: `{{` が閉じられていません",
      'events.click[0].dialog: ダイアログ "nope" がありません',
      "props.text: nope は定義されていません",
    ]);
    expect(evaluated.others.note).toMatch(
      /^props\.tooltip: 表示するデータ「コアスイッチ A（dev-001）」で開いた直後は評価できません（TypeError: .+）$/,
    );
  });

  it("式・壊れた保存の形の選択肢は、行の中の誤りも「選択肢」の欄に集める", () => {
    const project = loadExample();
    const status = node(project, "deviceEdit", "status");
    status.props!.options = ["{{", { value: "}}", label: "{{ nope }}" }];
    const placed = placeChecks(status, check(project, "deviceEdit", "dev-001").get("status"));
    expect([...placed.slots.keys()]).toEqual(["props.options"]);
    expect(fieldMessage(placed.slots.get("props.options"))).toEqual({
      problem:
        "`{{` が閉じられていません\n`}}` に対応する `{{` がありません\nnope は定義されていません",
      note: undefined,
    });
    expect(placed.others).toEqual({ problem: undefined, note: undefined });
  });

  it("文が無ければ空", () => {
    expect(placeChecks({ id: "t", type: "Text" }, undefined)).toEqual({
      slots: new Map(),
      others: { problem: undefined, note: undefined },
    });
  });
});

describe("eventMessage・treeReasons", () => {
  it("イベントの見出しの下: 「n 番目（項目）: 文」", () => {
    const project = loadExample();
    const ok = node(project, "deviceDelete", "ok");
    ok.events!.click = [
      { type: "deleteRecord", entity: "Nope", match: { id: "{{" } },
      { type: "closeDialog" },
      {
        type: "openDialog",
        dialog: "deviceEdit",
        onClose: { ok: [{ type: "navigate", to: "nope" }] },
      },
    ];
    const click = check(project, "deviceDelete", "dev-001").get("ok")!.get("events.click");
    expect(eventMessage(click)!.split("\n")).toEqual([
      '1 番目（entity）: エンティティ "Nope" がありません',
      "1 番目（match.id）: `{{` が閉じられていません",
      '3 番目（onClose.ok[0].to）: 画面 "nope" がありません',
    ]);
    expect(eventMessage(undefined)).toBeUndefined();
  });

  it("木の印の理由: 検証のエラーがある項目ごとに「見出し（無ければ項目名）: 文」。注記だけなら空", () => {
    const project = loadExample();
    const status = node(project, "deviceDetail", "status");
    status.props!.text = "{{ recrd.x }}";
    status.visible = "{{ record.status";
    status.style = { color: "{{" };
    status.events = {
      click: [{ type: "navigate", to: "nope" }],
      change: [{ type: "navigate", to: "nope" }],
    };
    const checks = check(project, "deviceDetail", "");
    expect(treeReasons(status, checks.get("status"))).toEqual([
      "style.color: `{{` が閉じられていません",
      "表示条件: `{{` が閉じられていません",
      'click のアクション 1 番目（to）: 画面 "nope" がありません',
      // Text は change を発火しないので、パネルに欄が無い = 項目名のまま
      'events.change[0].to: 画面 "nope" がありません',
      "文言: recrd は定義されていません",
    ]);
    // 注記だけの部品・何も無い部品
    const model = node(project, "deviceDetail", "model");
    model.props!.text = "{{ record.model }}";
    const next = check(project, "deviceDetail", "");
    expect(next.get("model")!.get("props.text")!.notes).toHaveLength(1);
    expect(treeReasons(model, next.get("model"))).toEqual([]);
    expect(treeReasons(model, undefined)).toEqual([]);
  });
});

describe("sampleOpening（どのデータで開いた直後か）", () => {
  const project = loadExample();
  it("レコードあり・レコードなし・レコードを受け取らない画面", () => {
    const sample = sampleRecords(project, container(project, "deviceDetail"))!;
    expect(sampleOpening(sample, "dev-002")).toBe(
      "表示するデータ「コアスイッチ B（dev-002）」で開いた直後",
    );
    expect(sampleOpening(sample, "")).toBe("レコードなしで開いた直後");
    // もう無いレコード（選び直す前の描画）は、レコードなしと同じ
    expect(sampleOpening(sample, "gone")).toBe("レコードなしで開いた直後");
    expect(sampleOpening(sampleRecords(project, container(project, "dashboard")), "")).toBe(
      "開いた直後",
    );
  });
});
