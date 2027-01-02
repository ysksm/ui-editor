import { findContainer, findNode, moveNodeInto, type Node } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import { applyDrop, dropLabel, dropPlace, type DropPlace } from "./drop-place";
import { shownNodes } from "./outline";

/** page(title, toolbar(edit, toDashboard), table) */
const project = loadExample();
const root = findContainer(project, "devices")!.container.root!;

const NONE: ReadonlySet<string> = new Set();
/** 1 行 20px。イベントのある部品は、その下に説明が 10px ある。 */
const ROW = 20;
const layout = (root: Node, closed: ReadonlySet<string>) => {
  let top = 0;
  return shownNodes(root, closed).map((node) => {
    const at = top;
    top += ROW + (node.events ? 10 : 0);
    return { node, top: at, height: ROW, bottom: top };
  });
};
/** 部品 `over` の行の、上から `y` px の所で `id` を放したときに入る場所。 */
const drop = (id: string, over: string, y: number, closed = NONE, tree = root) => {
  const rows = layout(tree, closed);
  return dropPlace(tree, closed, id, rows, rows.find((r) => r.node.id === over)!.top + y);
};

describe("dropPlace: 木の中で放したときに入る場所", () => {
  it("Box でない部品: 上半分ならその前、下半分なら後ろ（イベントの説明までで半分に分ける）", () => {
    expect(drop("table", "title", 9)).toEqual({ parent: "page", index: 0 });
    expect(drop("table", "title", 11)).toEqual({ parent: "page", index: 1 });
    expect(drop("title", "edit", 14)).toEqual({ parent: "toolbar", index: 0 });
    expect(drop("title", "edit", 16)).toEqual({ parent: "toolbar", index: 1 });
    expect(drop("title", "toDashboard", 29)).toEqual({ parent: "toolbar", index: 2 });
  });

  it("Box: 真ん中なら中の末尾、上の端ならその前、下の端なら中の先頭", () => {
    expect(drop("table", "toolbar", 4)).toEqual({ parent: "page", index: 1 });
    expect(drop("table", "toolbar", 10)).toEqual({ parent: "toolbar", index: 2 });
    expect(drop("table", "toolbar", 16)).toEqual({ parent: "toolbar", index: 0 });
  });

  it("中が見えていない Box の下の端は、その後ろ", () => {
    const closed = new Set(["toolbar"]);
    expect(drop("title", "toolbar", 10, closed)).toEqual({ parent: "toolbar", index: 2 });
    expect(drop("title", "toolbar", 16, closed)).toEqual({ parent: "page", index: 2 });
    const empty: Node = {
      id: "page",
      type: "Box",
      children: [
        { id: "a", type: "Text" },
        { id: "box1", type: "Box", children: [] },
      ],
    };
    expect(drop("a", "box1", 10, NONE, empty)).toEqual({ parent: "box1", index: 0 });
    expect(drop("a", "box1", 16, NONE, empty)).toEqual({ parent: "page", index: 2 });
  });

  it("いちばん上の Box は、真ん中と上の端なら中の末尾、下の端なら中の先頭。最後の行より下も、中の末尾", () => {
    expect(drop("title", "page", 1)).toEqual({ parent: "page", index: 3 });
    expect(drop("title", "page", 10)).toEqual({ parent: "page", index: 3 });
    expect(drop("table", "page", 19)).toEqual({ parent: "page", index: 0 });
    expect(drop("title", "table", 200)).toEqual({ parent: "page", index: 3 });
  });

  it("動かしても変わらない所と、自分の中には置けない", () => {
    // 自分の行・すぐ前の部品の後ろ・すぐ後ろの部品の前・もう末尾にいる Box の中の末尾
    expect(drop("toDashboard", "toDashboard", 1)).toBeUndefined();
    expect(drop("toDashboard", "toDashboard", 29)).toBeUndefined();
    expect(drop("toDashboard", "edit", 29)).toBeUndefined();
    expect(drop("edit", "toDashboard", 1)).toBeUndefined();
    expect(drop("toDashboard", "toolbar", 10)).toBeUndefined();
    expect(drop("table", "page", 10)).toBeUndefined();
    // 自分と、自分の中
    expect(drop("toolbar", "toolbar", 10)).toBeUndefined();
    expect(drop("toolbar", "edit", 5)).toBeUndefined();
    // いちばん上の部品・無い部品
    expect(drop("page", "table", 5)).toBeUndefined();
    expect(drop("nowhere", "table", 5)).toBeUndefined();
  });
});

describe("dropLabel: 入る場所の文", () => {
  it("入る Box を先に言う", () => {
    expect(dropLabel(root, { parent: "toolbar", index: 0 })).toBe("toolbar の中の先頭へ");
    expect(dropLabel(root, { parent: "toolbar", index: 1 })).toBe("toolbar の中、edit の後ろへ");
    expect(dropLabel(root, { parent: "toolbar", index: 2 })).toBe("toolbar の中の末尾へ");
    const empty: Node = { id: "page", type: "Box", children: [] };
    expect(dropLabel(empty, { parent: "page", index: 0 })).toBe("page の中へ");
  });
});

describe("applyDrop: 置いた場所へ移す", () => {
  const after = (id: string, place: DropPlace) => {
    const next = structuredClone(project);
    applyDrop(next, "devices", id, place);
    const page = findContainer(next, "devices")!.container.root!;
    return [page, findNode(page, "toolbar")!].map((n) => n.children!.map((c) => c.id).join(" "));
  };

  it("番号は、動かす前の並びで数える（同じ Box の中で後ろへ動かしても、ずれない）", () => {
    expect(after("title", { parent: "page", index: 2 })[0]).toBe("toolbar title table");
    expect(after("title", { parent: "page", index: 3 })[0]).toBe("toolbar table title");
    expect(after("table", { parent: "page", index: 0 })[0]).toBe("table title toolbar");
    expect(after("table", { parent: "toolbar", index: 1 })).toEqual([
      "title toolbar",
      "edit table toDashboard",
    ]);
    expect(after("edit", { parent: "page", index: 3 })).toEqual([
      "title toolbar table edit",
      "toDashboard",
    ]);
  });

  it("dropPlace の言う場所へ置いたら、その場所は「今の場所」になる", () => {
    for (const { node } of layout(root, NONE).slice(1))
      for (let y = 0; y < 150; y += 1) {
        const place = dropPlace(root, NONE, node.id, layout(root, NONE), y);
        if (!place) continue;
        const next = structuredClone(project);
        applyDrop(next, "devices", node.id, place);
        const page = findContainer(next, "devices")!.container.root!;
        const box = findNode(page, place.parent)!.children!;
        const before = findNode(root, place.parent)!.children!.filter((n) => n.id !== node.id);
        // 入った Box に 1 つだけ増え、ほかの部品の並びは変わらない
        expect(box.filter((n) => n.id !== node.id).map((n) => n.id)).toEqual(
          before.map((n) => n.id),
        );
        const left = findNode(root, place.parent)!.children![place.index - 1]?.id;
        const at = box.findIndex((n) => n.id === node.id);
        expect(at).toBeGreaterThanOrEqual(0);
        expect(box[at - 1]?.id).toBe(left);
      }
  });

  it("自分の中へは移せない（木が変わっていて、行き先が無いときも、何も変えない）", () => {
    const next = structuredClone(project);
    expect(() => applyDrop(next, "devices", "toolbar", { parent: "toolbar", index: 0 })).toThrow();
    expect(() => applyDrop(next, "devices", "title", { parent: "nowhere", index: 0 })).toThrow();
    expect(next).toEqual(project);
    expect(() => moveNodeInto(next, "devices", "page", "toolbar")).toThrow("root は移せません");
  });
});
