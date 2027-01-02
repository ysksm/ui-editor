import { findContainer, findNode, type Node, type Project } from "@ui-editor/poc-model";
import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import {
  applyMove,
  copyBlocked,
  moveChoices,
  moveLabel,
  stepBlocked,
  type MoveChoice,
  type MoveKind,
} from "./move-node";

const example = loadExample();
const rootOf = (project: Project, container: string) =>
  findContainer(project, container)!.container.root!;
const childIds = (project: Project, container: string, node: string) =>
  findNode(rootOf(project, container), node)!.children!.map((n) => n.id);
const moved = (project: Project, container: string, node: string, kind: MoveKind) =>
  produce(project, (d: Project) => applyMove(d, container, node, kind));
const choices = (root: Node | undefined, id: string) =>
  Object.fromEntries(moveChoices(root, id).map((c) => [c.kind, c])) as Record<MoveKind, MoveChoice>;

describe("moveChoices: 部品の移し方の選択肢", () => {
  const devices = rootOf(example, "devices");
  const detail = rootOf(example, "deviceDetail");

  it("いつも同じ 4 つを同じ並びで出す", () => {
    for (const id of ["page", "title", "toolbar", "edit", "table", "nowhere"])
      expect(moveChoices(devices, id).map((c) => c.kind)).toEqual(["out", "prev", "next", "wrap"]);
  });

  it("Box の中の部品は外へ出せる（行き先 = 親の後ろ、を文に入れる）。親がいちばん上なら出せない", () => {
    expect(choices(devices, "toDashboard").out).toEqual({
      kind: "out",
      label: "外へ出す（toolbar の後ろへ）",
      blocked: undefined,
    });
    expect(choices(devices, "title").out).toEqual({
      kind: "out",
      label: "外へ出す",
      blocked: "これより外はありません",
    });
  });

  it("すぐ前・すぐ後ろの兄弟が Box のときだけ、その中へ入れられる（Box の id を文に入れる）", () => {
    // 機器一覧: title → toolbar（Box）→ table
    expect(choices(devices, "title").next).toEqual({
      kind: "next",
      label: "次の Box（toolbar）の中へ",
      blocked: undefined,
    });
    expect(choices(devices, "title").prev).toEqual({
      kind: "prev",
      label: "前の Box の中へ",
      blocked: "前が Box ではありません",
    });
    expect(choices(devices, "table").prev).toEqual({
      kind: "prev",
      label: "前の Box（toolbar）の中へ",
      blocked: undefined,
    });
    expect(choices(devices, "table").next.blocked).toBe("次が Box ではありません");
    // 機器詳細の title: 前も次も Box でない
    expect(choices(detail, "title").prev.blocked).toBe("前が Box ではありません");
    expect(choices(detail, "title").next).toEqual({
      kind: "next",
      label: "次の Box の中へ",
      blocked: "次が Box ではありません",
    });
  });

  it("包めるのは、いちばん上の部品のほか全部。いちばん上の部品と、無い部品は 4 つともできない", () => {
    expect(choices(detail, "model").wrap).toEqual({
      kind: "wrap",
      label: "Box で包む",
      blocked: undefined,
    });
    const reasons = (root: Node | undefined, id: string) =>
      new Set(moveChoices(root, id).map((c) => c.blocked));
    expect(reasons(detail, "page")).toEqual(new Set(["いちばん上の部品です"]));
    expect(reasons(detail, "nowhere").has(undefined)).toBe(false);
    expect(reasons(undefined, "page").has(undefined)).toBe(false);
  });
});

describe("applyMove: 「部品を移す」を行う", () => {
  it("外へ出す: 親の Box のすぐ後ろへ。前の Box の中へ: 末尾へ（= 元に戻る）", () => {
    const out = moved(example, "devices", "toDashboard", "out");
    expect(childIds(out, "devices", "page")).toEqual(["title", "toolbar", "toDashboard", "table"]);
    expect(childIds(out, "devices", "toolbar")).toEqual(["edit"]);
    const back = moved(out, "devices", "toDashboard", "prev");
    expect(childIds(back, "devices", "page")).toEqual(["title", "toolbar", "table"]);
    expect(childIds(back, "devices", "toolbar")).toEqual(["edit", "toDashboard"]);
  });

  it("次の Box の中へ: 先頭へ（木の中で、元の場所のすぐ隣）", () => {
    const into = moved(example, "devices", "title", "next");
    expect(childIds(into, "devices", "page")).toEqual(["toolbar", "table"]);
    expect(childIds(into, "devices", "toolbar")).toEqual(["title", "edit", "toDashboard"]);
  });

  it("包む: 同じ場所に Box ができて、その中に入る。部品の設定は落ちない", () => {
    const before = findNode(rootOf(example, "deviceDetail"), "model")!;
    const wrapped = moved(example, "deviceDetail", "model", "wrap");
    const page = childIds(wrapped, "deviceDetail", "page");
    expect(page[1]).toBe("box1");
    expect(page).toHaveLength(childIds(example, "deviceDetail", "page").length);
    expect(childIds(wrapped, "deviceDetail", "box1")).toEqual(["model"]);
    expect(findNode(rootOf(wrapped, "deviceDetail"), "model")).toEqual(before);
    // 包んだ部品は、外へ出せる（Box の後ろへ）
    const out = moved(wrapped, "deviceDetail", "model", "out");
    expect(childIds(out, "deviceDetail", "page").slice(1, 3)).toEqual(["box1", "model"]);
  });

  it("イベント（遷移）を持つ部品を移しても、イベントは付いていく", () => {
    const before = findNode(rootOf(example, "devices"), "toDashboard")!.events;
    expect(before).toBeTruthy();
    const out = moved(example, "devices", "toDashboard", "out");
    expect(findNode(rootOf(out, "devices"), "toDashboard")!.events).toEqual(before);
  });

  it("できない場所では例外（edit がお知らせにする）。投げる前に、何も書き換えない", () => {
    for (const [node, kind] of [
      ["page", "wrap"],
      ["page", "out"],
      ["title", "out"],
      ["title", "prev"],
      ["table", "next"],
      ["nowhere", "wrap"],
    ] as const) {
      expect(() => moved(example, "devices", node, kind)).toThrow("この場所ではできません");
      // 書き換えられる写しに直に当てても、元と同じまま
      const copy = structuredClone(example);
      expect(() => applyMove(copy, "devices", node, kind)).toThrow("この場所ではできません");
      expect(copy).toEqual(example);
    }
  });

  it("履歴に出す名前", () => {
    expect(moveLabel("wrap")).toBe("部品を包む Box を追加");
    for (const kind of ["out", "prev", "next"] as const) expect(moveLabel(kind)).toBe("部品を移動");
  });
});

describe("stepBlocked・copyBlocked: 並べ替え・複製ができない理由", () => {
  const devices = rootOf(example, "devices");
  const top = "いちばん上の部品です";

  it("端と、いちばん上の部品では並べ替えられない", () => {
    const first = "いちばん前です";
    const last = "いちばん後ろです";
    expect(stepBlocked(devices, "title")).toEqual({ up: first, down: undefined });
    expect(stepBlocked(devices, "toolbar")).toEqual({ up: undefined, down: undefined });
    expect(stepBlocked(devices, "table")).toEqual({ up: undefined, down: last });
    expect(stepBlocked(devices, "page")).toEqual({ up: top, down: top });
  });

  it("いちばん上の部品のほかは、複製できる", () => {
    expect(copyBlocked(devices, "title")).toBeUndefined();
    expect(copyBlocked(devices, "toolbar")).toBeUndefined();
    expect(copyBlocked(devices, "page")).toBe(top);
    expect(copyBlocked(undefined, "page")).toBe(top);
  });
});
