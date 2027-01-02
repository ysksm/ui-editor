import {
  addContainer,
  addNode,
  addTransition,
  applyTemplate,
  extractTransitions,
  findContainer,
  setTrigger,
  updateNode,
  type Kind,
  type Project,
} from "@ui-editor/poc-model";
import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import { applyMove } from "./move-node";
import { templateConfirmText, templateLoss, templateNeedsConfirm } from "./template-loss";

const example = loadExample();
const edited = (recipe: (draft: Project) => void) => produce(example, recipe);
const KINDS: Kind[] = ["list", "detail", "form", "confirm"];
/** 実際に当てた後に、その画面から出ている遷移の数。 */
const after = (project: Project, container: string, kind: Kind) =>
  extractTransitions(
    produce(project, (d: Project) => applyTemplate(d, container, { kind, entity: "Device" })),
  ).filter((t) => t.from === container).length;
/** 中身の無い画面 fresh を足し、遷移を引く（仮の page と、仮のボタン btn1… ができる）。 */
const fresh = (d: Project, ...to: string[]) => {
  addContainer(d, "screen", { id: "fresh" });
  for (const t of to) addTransition(d, "fresh", t);
};

describe("templateLoss: テンプレートを当てると変わるもの", () => {
  it("本物の部品から出ている遷移は、部品と一緒に消える", () => {
    const loss = templateLoss(example, "devices");
    expect(loss).toEqual({
      replaced: ["page", "title", "toolbar", "edit", "toDashboard", "table"],
      gone: 3,
      kept: 0,
    });
    expect(templateNeedsConfirm(loss)).toBe(true);
    for (const kind of KINDS) expect(after(example, "devices", kind), kind).toBe(0);
  });

  it("仮の部品だけの画面: 遷移は残り、確かめずに当てる", () => {
    const project = edited((d) => fresh(d, "devices"));
    const loss = templateLoss(project, "fresh");
    expect(loss).toEqual({ replaced: [], gone: 0, kept: 1 });
    expect(templateNeedsConfirm(loss)).toBe(false);
    for (const kind of KINDS) expect(after(project, "fresh", kind), kind).toBe(1);
  });

  it("仮の部品は、本物の Box で包んでも、Box の中へ入れても残る", () => {
    const wrapped = edited((d) => {
      fresh(d, "devices");
      applyMove(d, "fresh", "btn1", "wrap");
    });
    // 仮の page の中: box1（本物）・btn1・btn2 → btn1 を box1 の中へ
    const moved = edited((d) => {
      fresh(d, "devices", "dashboard");
      addNode(d, "fresh", "Box", { parent: "page", index: 0 });
      applyMove(d, "fresh", "btn1", "prev");
    });
    for (const [project, kept] of [
      [wrapped, 1],
      [moved, 2],
    ] as const) {
      const box = findContainer(project, "fresh")!.container.root!.children![0]!;
      expect([box.id, box.children?.map((n) => n.id)]).toEqual(["box1", ["btn1"]]);
      expect(templateLoss(project, "fresh")).toEqual({ replaced: ["box1"], gone: 0, kept });
      // 数は、実際に当てた結果と合う
      for (const kind of KINDS) expect(after(project, "fresh", kind), kind).toBe(kept);
    }
  });

  it("仮の表の遷移も残る（いちばん上の部品が本物でも。一覧なら、テンプレートの表へ移る）", () => {
    const project = edited((d) => {
      fresh(d, "deviceDetail");
      const key = extractTransitions(d).find((t) => t.from === "fresh")!.key;
      // 行クリックの遷移にすると、仮の表ができる
      setTrigger(d, key, { kind: "rowClick", entity: "Device" });
      updateNode(d, "fresh", "page", { placeholder: false });
    });
    expect(templateLoss(project, "fresh")).toEqual({ replaced: ["page"], gone: 0, kept: 1 });
    for (const kind of KINDS) expect(after(project, "fresh", kind), kind).toBe(1);
  });

  it("画面を開いたときの遷移（部品から出ていない）は、変わらないので数えない", () => {
    const project = edited((d) => {
      addContainer(d, "screen", { id: "fresh" });
      addNode(d, "fresh", "Text");
      // 開いたときのアクションを持てるのは画面だけ（ダイアログには無い）
      d.screens.find((c) => c.id === "fresh")!.events = {
        mount: [{ type: "navigate", to: "dashboard" }],
      };
    });
    expect(templateLoss(project, "fresh")).toMatchObject({ gone: 0, kept: 0 });
    expect(after(project, "fresh", "detail")).toBe(1);
  });

  it("無い画面では、何も数えない", () => {
    expect(templateLoss(example, "nowhere")).toEqual({ replaced: [], gone: 0, kept: 0 });
  });
});

describe("templateConfirmText: 確認の文", () => {
  const base = { replaced: ["title", "table"], gone: 0, kept: 0 };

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
    expect(templateConfirmText("機器一覧", { ...base, gone: 3 })).toContain(
      "がテンプレートで置き換わります。置き換わる部品から出ている遷移 3 本も消えます。続けますか？",
    );
  });

  it("「仮の部品（遷移）は残ります」と言うのは、残る遷移があるときだけ（仮の部品が無い画面では言わない）", () => {
    expect(templateConfirmText("機器一覧", { ...base, gone: 3 })).not.toContain("残ります");
    expect(templateConfirmText("機器一覧", { ...base, kept: 2 })).toBe(
      "「機器一覧」の中身（仮の部品でない部品 2 個: title、table）がテンプレートで置き換わります。仮の部品（遷移）は残ります。続けますか？（元に戻すで戻せます）",
    );
    expect(templateConfirmText("機器一覧", { ...base, gone: 3, kept: 1 })).toContain(
      "置き換わる部品から出ている遷移 3 本も消えます。仮の部品（遷移）は残ります。続けますか？",
    );
  });
});
