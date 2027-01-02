import {
  addContainer,
  addNode,
  addTransition,
  applyTemplate,
  extractTransitions,
  findContainer,
  findNode,
  setTrigger,
  updateNode,
  type Project,
} from "@ui-editor/poc-model";
import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import { applyMove } from "./move-node";
import {
  templateConfirmText,
  templateLoss,
  templateNeedsConfirm,
  templateRecheck,
  type TemplateAsk,
} from "./template-loss";

const example = loadExample();
const edited = (recipe: (draft: Project) => void) => produce(example, recipe);
const leaving = (project: Project, container: string) =>
  extractTransitions(project).filter((t) => t.from === container).length;
/** 実際に当てた後に、その画面から出ている遷移の数。 */
const after = (project: Project, container: string, spec: Parameters<typeof applyTemplate>[2]) =>
  leaving(
    produce(project, (d: Project) => applyTemplate(d, container, spec)),
    container,
  );

describe("templateLoss: テンプレートを当てると無くなるもの", () => {
  it("本物の部品から出ている遷移は、部品と一緒に消える数に入る", () => {
    const loss = templateLoss(example, "devices", { kind: "list", entity: "Device" });
    expect(loss.replaced).toEqual(["page", "title", "toolbar", "edit", "toDashboard", "table"]);
    expect(loss).toMatchObject({ fromReplaced: 3, fromPlaceholders: 0, keptFromPlaceholders: 0 });
    expect(after(example, "devices", { kind: "list", entity: "Device" })).toBe(0);
  });

  it("仮の部品（いちばん上も仮）は引き継がれる: 消える遷移は 0", () => {
    // 中身の無い画面から遷移を引くと、仮の page と仮のボタン btn1 ができる
    const project = edited((d) => {
      addContainer(d, "screen", { id: "fresh" });
      addTransition(d, "fresh", "devices");
    });
    expect(findNode(findContainer(project, "fresh")!.container.root, "btn1")?.placeholder).toBe(
      true,
    );
    const loss = templateLoss(project, "fresh", { kind: "detail", entity: "Device" });
    // 引き継がれた btn1 の遷移 1 本が残る
    expect(loss).toEqual({
      replaced: [],
      fromReplaced: 0,
      fromPlaceholders: 0,
      keptFromPlaceholders: 1,
    });
    expect(templateNeedsConfirm(loss)).toBe(false);
    expect(after(project, "fresh", { kind: "detail", entity: "Device" })).toBe(1);
  });

  it("仮の部品を本物の Box で包むと、引き継がれない: その遷移も数に入る（「包む」で作れる形）", () => {
    const project = edited((d) => {
      addContainer(d, "screen", { id: "fresh" });
      addTransition(d, "fresh", "devices");
      applyMove(d, "fresh", "btn1", "wrap");
    });
    const root = findContainer(project, "fresh")!.container.root;
    expect(root?.children?.map((n) => [n.id, n.placeholder === true])).toEqual([["box1", false]]);
    const loss = templateLoss(project, "fresh", { kind: "detail", entity: "Device" });
    // 残る遷移は無い（仮の部品はこの 1 つだけ）
    expect(loss).toEqual({
      replaced: ["box1"],
      fromReplaced: 0,
      fromPlaceholders: 1,
      keptFromPlaceholders: 0,
    });
    expect(templateNeedsConfirm(loss)).toBe(true);
    // 数は、実際に当てた結果と合う
    expect(after(project, "fresh", { kind: "detail", entity: "Device" })).toBe(0);
  });

  it("本物の Box の中へ移した仮の部品（前の Box の中へ）も同じ。外に残した仮の部品は引き継がれる", () => {
    const project = edited((d) => {
      addContainer(d, "screen", { id: "fresh" });
      addTransition(d, "fresh", "devices");
      addTransition(d, "fresh", "dashboard");
      // 仮の page の中: box1（本物）・btn1・btn2 → btn1 を box1 の中へ
      addNode(d, "fresh", "Box", { parent: "page", index: 0 });
      applyMove(d, "fresh", "btn1", "prev");
    });
    const loss = templateLoss(project, "fresh", { kind: "detail", entity: "Device" });
    // 外に残した btn2 の遷移 1 本は残る
    expect(loss).toEqual({
      replaced: ["box1"],
      fromReplaced: 0,
      fromPlaceholders: 1,
      keptFromPlaceholders: 1,
    });
    expect(after(project, "fresh", { kind: "detail", entity: "Device" })).toBe(1);
  });

  it("一覧を当てたとき、本物の部品の中の仮の表の遷移は引き継がれない（いちばん上が仮なら、表へ移る）", () => {
    // 行クリックの遷移にすると、仮の表ができる
    const rowClick = (d: Project) => {
      addContainer(d, "screen", { id: "fresh" });
      const key = addTransition(d, "fresh", "deviceDetail");
      setTrigger(d, key, { kind: "rowClick", entity: "Device" });
    };
    const carried = edited(rowClick);
    expect(templateLoss(carried, "fresh", { kind: "list", entity: "Device" })).toEqual({
      replaced: [],
      fromReplaced: 0,
      fromPlaceholders: 0,
      keptFromPlaceholders: 1,
    });
    // いちばん上の部品を本物にすると、仮の表は引き継がれない
    const dropped = edited((d) => {
      rowClick(d);
      updateNode(d, "fresh", "page", { placeholder: false });
    });
    const loss = templateLoss(dropped, "fresh", { kind: "list", entity: "Device" });
    expect(loss).toEqual({
      replaced: ["page"],
      fromReplaced: 0,
      fromPlaceholders: 1,
      keptFromPlaceholders: 0,
    });
    expect(after(dropped, "fresh", { kind: "list", entity: "Device" })).toBe(0);
  });

  it("画面を開いたときのアクションの遷移（部品から出ていない）は、残る遷移に数えない", () => {
    // 仮のボタンを本物の Box で包んだ画面（引き継がれない）に、開いたときの遷移を足す
    const project = edited((d) => {
      addContainer(d, "screen", { id: "fresh" });
      addTransition(d, "fresh", "devices");
      applyMove(d, "fresh", "btn1", "wrap");
      // 開いたときのアクションを持てるのは画面だけ（ダイアログには無い）
      d.screens.find((c) => c.id === "fresh")!.events = {
        mount: [{ type: "navigate", to: "dashboard" }],
      };
    });
    // 開いたときの遷移は、部品を持たない
    expect(
      extractTransitions(project)
        .filter((t) => t.from === "fresh")
        .map((t) => t.node),
    ).toEqual([undefined, "btn1"]);
    const spec = { kind: "detail", entity: "Device" } as const;
    const loss = templateLoss(project, "fresh", spec);
    // 開いたときの遷移は当てても残るが、仮の部品の遷移ではない（「ほかの仮の部品（遷移）は残ります」と言わない）
    expect(after(project, "fresh", spec)).toBe(1);
    expect(loss).toEqual({
      replaced: ["box1"],
      fromReplaced: 0,
      fromPlaceholders: 1,
      keptFromPlaceholders: 0,
    });
    expect(templateConfirmText("画面1", loss)).toContain(
      "仮の部品の遷移 1 本も、引き継げずに消えます。続けますか？",
    );
  });

  it("当てられないとき（エンティティが無い）は、分かる数だけ返す", () => {
    expect(templateLoss(example, "devices", { kind: "list", entity: "Nowhere" })).toMatchObject({
      fromReplaced: 3,
      fromPlaceholders: 0,
    });
    expect(templateLoss(example, "nowhere", { kind: "list", entity: "Device" })).toEqual({
      replaced: [],
      fromReplaced: 0,
      fromPlaceholders: 0,
      keptFromPlaceholders: 0,
    });
  });
});

describe("templateConfirmText: 確認の文", () => {
  const base = {
    replaced: ["title", "table"],
    fromReplaced: 0,
    fromPlaceholders: 0,
    keptFromPlaceholders: 0,
  };

  it("置き換わる部品の数と id を言う（8 個まで）。遷移が消えなければ、数は言わない", () => {
    expect(templateConfirmText("機器一覧", base)).toBe(
      "「機器一覧」の中身（仮の部品でない部品 2 個: title、table）がテンプレートで置き換わります。続けますか？（元に戻すで戻せます）",
    );
    const many = { ...base, replaced: ["a", "b", "c", "d", "e", "f", "g", "h", "i"] };
    expect(templateConfirmText("機器一覧", many)).toContain(
      "（仮の部品でない部品 9 個: a、b、c、d、e、f、g、h ほか）",
    );
  });

  it("置き換わる部品から出ている遷移の数を言う", () => {
    expect(templateConfirmText("機器一覧", { ...base, fromReplaced: 3 })).toContain(
      "がテンプレートで置き換わります。置き換わる部品から出ている遷移 3 本も消えます。続けますか？",
    );
  });

  it("「仮の部品（遷移）は残ります」と言うのは、残る遷移があるときだけ（仮の部品が無い画面では言わない）", () => {
    expect(templateConfirmText("機器一覧", base)).not.toContain("残ります");
    expect(templateConfirmText("機器一覧", { ...base, fromReplaced: 3 })).not.toContain("残ります");
    expect(templateConfirmText("機器一覧", { ...base, keptFromPlaceholders: 2 })).toBe(
      "「機器一覧」の中身（仮の部品でない部品 2 個: title、table）がテンプレートで置き換わります。仮の部品（遷移）は残ります。続けますか？（元に戻すで戻せます）",
    );
    expect(
      templateConfirmText("機器一覧", { ...base, fromReplaced: 3, keptFromPlaceholders: 1 }),
    ).toContain(
      "置き換わる部品から出ている遷移 3 本も消えます。仮の部品（遷移）は残ります。続けますか？",
    );
  });

  it("引き継がれない仮の部品の遷移があれば、その数を言い、「残ります」は「ほかの」に限る", () => {
    const wrapped = { replaced: ["box1"], fromReplaced: 0, fromPlaceholders: 1 };
    expect(templateConfirmText("画面1", { ...wrapped, keptFromPlaceholders: 1 })).toBe(
      "「画面1」の中身（仮の部品でない部品 1 個: box1）がテンプレートで置き換わります。仮の部品の遷移のうち 1 本も、引き継げずに消えます。ほかの仮の部品（遷移）は残ります。続けますか？（元に戻すで戻せます）",
    );
    expect(
      templateConfirmText("画面1", { ...wrapped, fromReplaced: 2, keptFromPlaceholders: 3 }),
    ).toContain(
      "置き換わる部品から出ている遷移 2 本も消えます。仮の部品の遷移のうち 1 本も、引き継げずに消えます。ほかの仮の部品（遷移）は残ります。",
    );
  });

  it("残る遷移が無ければ、「ほかの仮の部品（遷移）は残ります」とは言わない", () => {
    expect(
      templateConfirmText("画面1", {
        replaced: ["box1"],
        fromReplaced: 0,
        fromPlaceholders: 1,
        keptFromPlaceholders: 0,
      }),
    ).toBe(
      "「画面1」の中身（仮の部品でない部品 1 個: box1）がテンプレートで置き換わります。仮の部品の遷移 1 本も、引き継げずに消えます。続けますか？（元に戻すで戻せます）",
    );
  });

  it("置き換わる部品が無くても、引き継がれない遷移があれば確かめる", () => {
    const loss = { replaced: [], fromReplaced: 0, fromPlaceholders: 2, keptFromPlaceholders: 1 };
    expect(templateNeedsConfirm(loss)).toBe(true);
    expect(templateNeedsConfirm(base)).toBe(true);
    expect(templateNeedsConfirm({ ...base, replaced: [] })).toBe(false);
    expect(templateConfirmText("画面1", loss)).toBe(
      "「画面1」にテンプレートを当てます。仮の部品の遷移のうち 2 本も、引き継げずに消えます。ほかの仮の部品（遷移）は残ります。続けますか？（元に戻すで戻せます）",
    );
  });
});

describe("templateRecheck: 確認の「置き換える」を押した時点で決め直す", () => {
  const spec = { kind: "list", entity: "Device" } as const;
  const asked: TemplateAsk = {
    name: "機器一覧",
    spec,
    text: templateConfirmText("機器一覧", templateLoss(example, "devices", spec)),
  };
  const text = (r: ReturnType<typeof templateRecheck>) => (r.ok ? "ok" : r.text);
  /** 当てなかったとき、同じ画面でそのまま押し直せると言っているか。 */
  const again = (r: ReturnType<typeof templateRecheck>) => (r.ok ? undefined : r.again);

  it("確認を出したときのままなら、当てる", () => {
    expect(templateRecheck(asked, example, "devices", "devices", spec)).toEqual({ ok: true });
  });

  it("後ろで遷移を足していたら（消える数が、確認で言った数と違う）、当てない", () => {
    // 本物のボタン edit に遷移を 1 本足す（置き換わる部品から出ている遷移が 3 → 4 本）
    const more = edited((d) => {
      const button = findNode(findContainer(d, "devices")!.container.root, "edit")!;
      button.events!.click!.push({ type: "navigate", to: "dashboard" });
    });
    expect(templateLoss(more, "devices", spec).fromReplaced).toBe(4);
    const now = templateRecheck(asked, more, "devices", "devices", spec);
    expect(text(now)).toBe(
      "「機器一覧」の中身が変わったので、テンプレートを当てていません。もう一度、テンプレートを適用してください",
    );
    expect(again(now)).toBe(true);
  });

  it("後ろで部品を足していたら（置き換わる部品が違う）、当てない", () => {
    const more = edited((d) => void addNode(d, "devices", "Text", { parent: "page" }));
    expect(text(templateRecheck(asked, more, "devices", "devices", spec))).toContain(
      "「機器一覧」の中身が変わったので、テンプレートを当てていません",
    );
  });

  it("別の画面・別のビューを表示していたら、当てない（見えていない画面を置き換えない）", () => {
    const said = "「機器一覧」を表示していないので、テンプレートを当てていません";
    expect(text(templateRecheck(asked, example, "devices", "deviceDetail", spec))).toBe(said);
    expect(text(templateRecheck(asked, example, "devices", undefined, spec))).toBe(said);
    // 描かれている画面の選択が読めないとき（画面ビューの中身が描かれていない）も、表示していない扱い
    const none = templateRecheck(asked, example, "devices", "devices", undefined);
    expect(text(none)).toBe(said);
    // 押し直す相手が見えていないので、「もう一度」とは言わない
    expect(again(none)).toBe(false);
  });

  it("選んでいる役割・エンティティが、確認を出したときと違えば、当てない（欄に見えているものと違うテンプレートを当てない）", () => {
    const said =
      "役割かエンティティが、確認を出したときと違うので、テンプレートを当てていません。もう一度、テンプレートを適用してください";
    const check = (chosen: Parameters<typeof templateRecheck>[4]) =>
      templateRecheck(asked, example, "devices", "devices", chosen);
    expect(text(check({ kind: "detail", entity: "Device" }))).toBe(said);
    expect(text(check({ kind: "list", entity: "Alarm" }))).toBe(said);
    expect(again(check({ kind: "detail", entity: "Device" }))).toBe(true);
  });

  it("役割・エンティティを選んでいない間は「テンプレートを適用」が押せないので、先に選ぶように言う", () => {
    const said =
      "役割かエンティティが、確認を出したときと違うので、テンプレートを当てていません。役割とエンティティを選んで、もう一度、テンプレートを適用してください";
    const check = (chosen: Parameters<typeof templateRecheck>[4]) =>
      templateRecheck(asked, example, "devices", "devices", chosen);
    expect(text(check({ kind: "", entity: "Device" }))).toBe(said);
    expect(text(check({ kind: "list", entity: "" }))).toBe(said);
    // やり直す所（役割の欄）へフォーカスを移す
    expect(again(check({ kind: "", entity: "Device" }))).toBe(true);
  });

  it("確認の文が変わらない変更（名前の変更・部品の文言の変更）なら、当てる", () => {
    const renamed = edited((d) => {
      findContainer(d, "devices")!.container.name = "機器";
    });
    expect(templateRecheck(asked, renamed, "devices", "devices", spec)).toEqual({ ok: true });
    const relabeled = edited((d) => updateNode(d, "devices", "edit", { props: { label: "直す" } }));
    expect(templateRecheck(asked, relabeled, "devices", "devices", spec)).toEqual({ ok: true });
  });

  it("引き継がれる仮の部品を足していたら、確認の文に「仮の部品（遷移）は残ります。」が増えるので、当てない", () => {
    const more = edited((d) => void addTransition(d, "devices", "dashboard"));
    const loss = templateLoss(more, "devices", spec);
    // 消えるものは同じで、残るものが増える
    expect(loss).toMatchObject({ fromReplaced: 3, fromPlaceholders: 0, keptFromPlaceholders: 1 });
    expect(asked.text).not.toContain("残ります");
    expect(templateConfirmText("機器一覧", loss)).toContain("仮の部品（遷移）は残ります。");
    expect(text(templateRecheck(asked, more, "devices", "devices", spec))).toContain(
      "「機器一覧」の中身が変わったので、テンプレートを当てていません",
    );
  });

  it("画面が見つからなければ（消した・id を変えた）、当てない", () => {
    const said =
      "「機器一覧」が見つからない（id を変えたか、削除しました）ので、テンプレートを当てていません";
    const gone = edited((d) => {
      d.screens = d.screens.filter((c) => c.id !== "devices");
    });
    const now = templateRecheck(asked, gone, "devices", undefined, spec);
    expect(text(now)).toBe(said);
    expect(again(now)).toBe(false);
    // id を変えた画面を表示していても、確認を出したときの id では見つからない
    const renamed = edited((d) => {
      findContainer(d, "devices")!.container.id = "devices2";
    });
    expect(text(templateRecheck(asked, renamed, "devices", "devices2", spec))).toBe(said);
  });
});
