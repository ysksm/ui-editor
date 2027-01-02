import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import { flowAutoPositions, flowGraph, nextContainerPosition, triggerLabel } from "./graph";

describe("flowGraph", () => {
  const project = loadExample();

  it("画面・ダイアログをノード、遷移を線にする（最初の画面・仮の部品の数）", () => {
    const g = flowGraph(project, []);
    expect(
      g.nodes.map((n) => [n.id, n.data.kind, n.data.entry, n.data.outgoing, n.data.warnings]),
    ).toEqual([
      ["dashboard", "screen", true, 1, 0],
      ["devices", "screen", false, 3, 0],
      ["deviceDetail", "screen", false, 2, 0],
      ["deviceEdit", "dialog", false, 0, 0],
      ["deviceDelete", "dialog", false, 1, 0],
    ]);
    expect(g.edges.map((e) => [e.source, e.target, e.data.label])).toEqual([
      ["dashboard", "devices", "機器一覧へ"],
      ["devices", "deviceEdit", "編集"],
      ["devices", "dashboard", "ダッシュボードへ"],
      ["devices", "deviceDetail", "行クリック（table）"],
      ["deviceDetail", "deviceDelete", "削除"],
      ["deviceDetail", "devices", "一覧へ戻る"],
      ["deviceDelete", "devices", "削除する"],
    ]);
  });

  it("同じ 2 つの間に同じ向きの遷移が 2 本あれば、線をずらす。自動の配置では、ラベルが間に入る", () => {
    const g = flowGraph(project, []);
    expect(g.edges.map((e) => e.data.shift)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    const twice = structuredClone(project);
    const dashboard = twice.screens[0]!.root!;
    dashboard.children!.push({
      id: "again",
      type: "Button",
      props: { label: "もう一度" },
      events: { click: [{ type: "navigate", to: "devices" }] },
    });
    const toDevices = flowGraph(twice, []).edges.filter(
      (e) => e.source === "dashboard" && e.target === "devices",
    );
    expect(toDevices.map((e) => e.data.shift)).toEqual([0, -24]);
  });

  it("onClose の中の遷移と mount の説明", () => {
    expect(
      triggerLabel({
        key: "k",
        from: "a",
        fromKind: "screen",
        to: "b",
        kind: "navigate",
        node: "btn1",
        nodeType: "Button",
        event: "click",
        label: "削除",
        placeholder: true,
        onClose: { dialog: "confirm", result: "ok" },
        params: undefined,
        path: [],
      }),
    ).toBe("削除 → confirm を閉じたら（ok）");
  });

  it("同じ遷移先へのボタンが複数あっても、自動配置で落ちない（フローを開くと真っ白になった形）", () => {
    // 機器一覧の toolbar に、機器詳細・削除の確認へ遷移するボタンを足す（機器一覧 → 機器詳細 が 2 本になる）
    const p = structuredClone(project);
    const toolbar = p.screens.find((s) => s.id === "devices")!.root!.children![1]!;
    toolbar.children!.push(
      {
        id: "button1",
        type: "Button",
        props: { label: "ボタン" },
        events: { click: [{ type: "navigate", to: "deviceDetail" }] },
      },
      {
        id: "button2",
        type: "Button",
        props: { label: "ボタン" },
        events: { click: [{ type: "openDialog", dialog: "deviceDelete" }] },
      },
    );
    const g = flowGraph(p, []);
    expect(
      g.edges.filter((e) => e.source === "devices" && e.target === "deviceDetail"),
    ).toHaveLength(2);
    expect(g.edges).toHaveLength(9);
    const positions = g.nodes.map((n) => n.position);
    expect(positions.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))).toBe(true);
    expect(new Set(positions.map((q) => `${q.x},${q.y}`)).size).toBe(5);
    expect(flowAutoPositions(p).dashboard!.x).toBeLessThan(flowAutoPositions(p).devices!.x);
  });

  it("位置が無ければ自動配置し、最初の画面が左に来る。新しいノードは下に置く", () => {
    const pos = flowAutoPositions(project);
    expect(pos.dashboard!.x).toBeLessThan(pos.devices!.x);
    expect(pos.devices!.x).toBeLessThan(pos.deviceDetail!.x);
    const next = nextContainerPosition(project);
    expect(next.y).toBeGreaterThan(Math.max(...Object.values(pos).map((p) => p.y)));
  });
});
