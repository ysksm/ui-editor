import { findContainer, moveNode, type Node } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import { nodePlace, rowKeeper, shownNodes } from "./outline";

const tree: Node = {
  id: "page",
  type: "Box",
  children: [
    { id: "title", type: "Text" },
    {
      id: "toolbar",
      type: "Box",
      children: [
        { id: "edit", type: "Button" },
        { id: "remove", type: "Button" },
      ],
    },
  ],
};

describe("nodePlace: 木の中での部品の場所", () => {
  it("root からの子の添字の並びを返す。無い id・木が無いときは undefined", () => {
    expect(nodePlace(tree, "page")).toBe("");
    expect(nodePlace(tree, "title")).toBe("0");
    expect(nodePlace(tree, "toolbar")).toBe("1");
    expect(nodePlace(tree, "remove")).toBe("1/1");
    expect(nodePlace(tree, "nowhere")).toBeUndefined();
    expect(nodePlace(undefined, "page")).toBeUndefined();
  });

  it("並べ替えると変わり、ほかの部品の編集では変わらない", () => {
    const project = loadExample();
    const root = () => findContainer(project, "deviceDetail")!.container.root!;
    const before = nodePlace(root(), "model");
    expect(before).toBeDefined();
    findContainer(project, "deviceDetail")!.container.name = "名前だけ変える";
    expect(nodePlace(root(), "model")).toBe(before);
    moveNode(project, "deviceDetail", "model", -1);
    expect(nodePlace(root(), "model")).not.toBe(before);
  });
});

describe("shownNodes: 木の行になる部品", () => {
  const ids = (...closed: string[]) => shownNodes(tree, new Set(closed)).map((n) => n.id);

  it("上から順（親 → 子）に並べる。畳んだ Box の中は出さない", () => {
    expect(ids()).toEqual(["page", "title", "toolbar", "edit", "remove"]);
    expect(ids("toolbar")).toEqual(["page", "title", "toolbar"]);
    expect(ids("page")).toEqual(["page"]);
    // 中の Box も畳んであっても、外の Box を開けば、その行は出る
    expect(ids("toolbar", "nowhere")).toEqual(["page", "title", "toolbar"]);
  });

  it("木が無ければ空", () => {
    expect(shownNodes(undefined, new Set())).toEqual([]);
  });
});

describe("rowKeeper: 木の表示域の大きさが変わったときに、選んでいる行を見える位置へ戻す", () => {
  /** 高さ view の表示域と、上端が top・高さ 22 の選択行。reveal は行を表示域の下端に合わせる。 */
  function setup(view: number, top: number | undefined) {
    const state = { view, top, revealed: 0 };
    const keeper = rowKeeper({
      visible: () => {
        if (state.top === undefined) return "none";
        if (state.top + 22 <= 0 || state.top >= state.view) return "none";
        return state.top >= 0 && state.top + 22 <= state.view ? "all" : "part";
      },
      size: () => `200x${state.view}`,
      reveal: () => {
        state.revealed++;
        state.top = state.view - 22;
      },
    });
    return { state, keeper };
  }

  it("見えていた行が、表示域が縮んで外へ出たら戻す（一部が欠けただけでも）", () => {
    const { state, keeper } = setup(600, 560);
    state.view = 300;
    keeper.resized();
    expect(state.revealed).toBe(1);
    // 欠けただけ（下の 10px が外）でも戻す
    state.view = 290;
    keeper.resized();
    expect(state.revealed).toBe(2);
  });

  it("縮んでも全部見えているなら送らない。見張りはじめの知らせ（大きさは同じ）でも送らない", () => {
    const { state, keeper } = setup(600, 100);
    keeper.resized();
    state.view = 300;
    keeper.resized();
    state.view = 600;
    keeper.resized();
    expect(state.revealed).toBe(0);
  });

  it("利用者が自分で送って外した行は戻さない。送って戻した行は、また見張る", () => {
    const { state, keeper } = setup(600, 560);
    state.top = -200;
    keeper.scrolled();
    state.view = 300;
    keeper.resized();
    expect(state.revealed).toBe(0);
    state.top = 270;
    keeper.scrolled();
    state.view = 200;
    keeper.resized();
    expect(state.revealed).toBe(1);
  });

  it("大きさが変わった後に、その知らせより先にスクロールが来ても戻す（縮んだ表示域に合わせて、ブラウザが先に木を送ったとき）", () => {
    const { state, keeper } = setup(600, 560);
    // 表示域が縮んで、行が外へ出た。知らせ（resized）の前に、スクロールの知らせが届く
    state.view = 300;
    keeper.scrolled();
    keeper.resized();
    expect(state.revealed).toBe(1);
    // 大きさが同じ間のスクロール（利用者が送った）は、今までどおり覚え直す
    state.top = -200;
    keeper.scrolled();
    state.view = 200;
    keeper.resized();
    expect(state.revealed).toBe(1);
  });

  it("縮んで外へ出た後、続けて縮んでも戻す（戻した位置から見張り直す）", () => {
    const { state, keeper } = setup(683, 660);
    state.view = 645;
    keeper.resized();
    state.view = 390;
    keeper.resized();
    expect(state.revealed).toBe(2);
    expect(state.top).toBe(368);
  });

  it("選んでいる行が無ければ何もしない", () => {
    const { state, keeper } = setup(600, undefined);
    state.view = 300;
    keeper.resized();
    expect(state.revealed).toBe(0);
  });
});
