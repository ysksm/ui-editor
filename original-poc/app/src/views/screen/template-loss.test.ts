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
import { templateConfirmText, templateLoss, templateNeedsConfirm } from "./template-loss";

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
