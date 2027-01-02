import { describe, expect, it } from "vitest";
import {
  createViewKeeper,
  MOVE_SLOP,
  panIntoView,
  REVEAL_MARGIN,
  type DiagramState,
  type DiagramView,
} from "./diagram-view";

const SIZE = { width: 600, height: 400 };
const at = (x: number, y: number, zoom = 1): DiagramView => ({ x, y, zoom });

describe("panIntoView（ノードを視界へ入れる表示位置）", () => {
  it("全部見えていれば動かさない（端に寄っていても）", () => {
    expect(panIntoView(at(0, 0), SIZE, { x: 100, y: 100, width: 200, height: 80 })).toBeUndefined();
    // 端にぴったり・余白より内側でも、見えていれば動かさない
    expect(panIntoView(at(0, 0), SIZE, { x: 0, y: 0, width: 200, height: 80 })).toBeUndefined();
    expect(panIntoView(at(0, 0), SIZE, { x: 400, y: 320, width: 200, height: 80 })).toBeUndefined();
    // 端数の誤差（0.5px まで）は、はみ出しにしない
    expect(
      panIntoView(at(0.3, 0), SIZE, { x: 400, y: 100, width: 200, height: 80 }),
    ).toBeUndefined();
  });

  it("右・下にはみ出していれば、縮尺を変えずに、余白を空けて入るだけ動かす", () => {
    // 右へ 50px はみ出す → 左へ 50 + 余白
    expect(panIntoView(at(0, 0), SIZE, { x: 450, y: 100, width: 200, height: 80 })).toEqual({
      x: -(50 + REVEAL_MARGIN),
      y: 0,
      zoom: 1,
    });
    // 下へ 30px はみ出す → 上へ 30 + 余白。横は動かさない
    expect(panIntoView(at(10, 0), SIZE, { x: 100, y: 350, width: 200, height: 80 })).toEqual({
      x: 10,
      y: -(30 + REVEAL_MARGIN),
      zoom: 1,
    });
  });

  it("左・上にはみ出していれば（全部が外でも）、余白を空けて入れる", () => {
    expect(panIntoView(at(-120, -40), SIZE, { x: 100, y: 20, width: 200, height: 80 })).toEqual({
      x: REVEAL_MARGIN - 100,
      y: REVEAL_MARGIN - 20,
      zoom: 1,
    });
    // 全部が右の外
    const next = panIntoView(at(0, 0), SIZE, { x: 2000, y: 100, width: 200, height: 80 })!;
    expect(2000 + next.x + 200).toBe(SIZE.width - REVEAL_MARGIN);
    expect(next.y).toBe(0);
  });

  it("縮尺を掛けた画面上の位置で判断する", () => {
    const box = { x: 500, y: 100, width: 200, height: 80 };
    // 等倍では右へはみ出す。0.5 倍なら全部見えている
    expect(panIntoView(at(0, 0, 1), SIZE, box)).toBeDefined();
    expect(panIntoView(at(0, 0, 0.5), SIZE, box)).toBeUndefined();
    // 2 倍: 画面上は x 1000〜1400 → 右端から余白を空けた位置へ
    const next = panIntoView(at(0, 0, 2), SIZE, box)!;
    expect(next.zoom).toBe(2);
    expect(box.x * 2 + next.x + box.width * 2).toBe(SIZE.width - REVEAL_MARGIN);
    // 縦は見えている（200〜360）ので動かさない
    expect(next.y).toBe(0);
  });

  it("余白を空けきれない狭さなら、空けられる分だけ空ける（真ん中に置く）", () => {
    // 幅 600 に 580 のノード: 余白は 10 ずつ
    const next = panIntoView(at(-300, 0), SIZE, { x: 0, y: 100, width: 580, height: 80 })!;
    expect(next.x).toBe(10);
    // 余白 0 を指定したら端に付ける
    expect(panIntoView(at(0, 0), SIZE, { x: 450, y: 100, width: 200, height: 80 }, 0)!.x).toBe(-50);
  });

  it("図の領域より大きいノードは、左上を合わせる", () => {
    const next = panIntoView(at(-50, -900, 2), SIZE, { x: 100, y: 100, width: 400, height: 300 })!;
    // 画面上の幅 800・高さ 600 は入りきらない → ノードの左上が領域の左上に来る
    expect(100 * 2 + next.x).toBe(0);
    expect(100 * 2 + next.y).toBe(0);
    expect(next.zoom).toBe(2);
  });
});

/** 呼ばれた順を記録するドライバ。 */
function setup() {
  const calls: string[] = [];
  const keeper = createViewKeeper({
    fit: () => calls.push("fit"),
    reveal: (id, { seenIn, soon, all } = {}) =>
      calls.push(
        `reveal:${id}${seenIn ? `@${seenIn}` : ""}${soon ? " soon" : ""}${all ? " all" : ""}`,
      ),
  });
  /** 状態を伝える。右のパネルの幅は、渡さなければ 300px で変わらない。 */
  const sync = ({ panel = 300, ...state }: Omit<DiagramState, "frame"> & { panel?: number }) =>
    keeper.sync({ ...state, frame: state.width + panel });
  /** 記録を取り出して空にする。 */
  const taken = () => calls.splice(0);
  return { keeper, sync, taken };
}

describe("createViewKeeper（合わせ直すか・現在地を入れるかの判断）", () => {
  it("最初の 1 回は合わせない。幅が変わったら全体を合わせ直す", () => {
    const { sync, taken } = setup();
    sync({ width: 732, ready: true });
    expect(taken()).toEqual([]);
    // 同じ幅で何度呼ばれても何もしない
    sync({ width: 732, ready: true });
    expect(taken()).toEqual([]);
    sync({ width: 612, ready: true });
    expect(taken()).toEqual(["fit"]);
    sync({ width: 732, ready: true });
    expect(taken()).toEqual(["fit"]);
  });

  it("まだ測れていない間（幅 0・ノードの寸法なし）は待ち、測れたときにまとめて見る", () => {
    const { sync, taken } = setup();
    sync({ width: 0, ready: false });
    sync({ width: 732, ready: false });
    sync({ width: 0, ready: true });
    expect(taken()).toEqual([]);
    sync({ width: 732, ready: true });
    expect(taken()).toEqual([]);
    // 寸法を測り直している間に幅が変わった → 測れたときに合わせ直す
    sync({ width: 612, ready: false });
    expect(taken()).toEqual([]);
    sync({ width: 612, ready: true });
    expect(taken()).toEqual(["fit"]);
  });

  it("利用者がドラッグで動かした後は、幅が変わっても合わせ直さない", () => {
    const { keeper, sync, taken } = setup();
    sync({ width: 732, ready: true });
    keeper.moveStart(true, at(50, 300, 0.5));
    keeper.move(true, at(50 + MOVE_SLOP + 1, 300, 0.5));
    expect(keeper.touched).toBe(true);
    sync({ width: 612, ready: true });
    expect(taken()).toEqual([]);
  });

  it("利用者がズームした後は、位置が同じでも合わせ直さない", () => {
    const { keeper, sync, taken } = setup();
    sync({ width: 732, ready: true });
    keeper.moveStart(true, at(50, 300, 0.5));
    keeper.move(true, at(50, 300, 0.55));
    expect(keeper.touched).toBe(true);
    sync({ width: 612, ready: true });
    expect(taken()).toEqual([]);
  });

  it("空の所のクリック（動かない・手ぶれ）は、動かしたことにしない", () => {
    const { keeper, sync, taken } = setup();
    sync({ width: 732, ready: true });
    // 押して離すだけ
    keeper.moveStart(true, at(50, 300, 0.5));
    expect(keeper.touched).toBe(false);
    // 手ぶれ（始まりから MOVE_SLOP 以内。途中の 1 歩ずつではなく、始まりからの距離で見る）
    keeper.moveStart(true, at(50, 300, 0.5));
    keeper.move(true, at(52, 301, 0.5));
    keeper.move(true, at(50 + MOVE_SLOP, 300, 0.5));
    expect(keeper.touched).toBe(false);
    sync({ width: 612, ready: true });
    expect(taken()).toEqual(["fit"]);
    // 小刻みでも、始まりから離れれば動かしたことにする
    keeper.moveStart(true, at(0, 0, 1));
    for (let x = 1; x <= MOVE_SLOP + 1; x++) keeper.move(true, at(x, 0, 1));
    expect(keeper.touched).toBe(true);
  });

  it("プログラムからの移動（合わせ直し・整列）は、動かしたことにしない", () => {
    const { keeper, sync, taken } = setup();
    sync({ width: 732, ready: true });
    keeper.moveStart(false, at(50, 300, 0.5));
    keeper.move(false, at(400, 20, 0.9));
    expect(keeper.touched).toBe(false);
    sync({ width: 612, ready: true });
    expect(taken()).toEqual(["fit"]);
  });

  it("＋／− のボタンは動かしたことにし、全体表示・整列で元に戻る", () => {
    const { keeper, sync, taken } = setup();
    sync({ width: 732, ready: true });
    keeper.touch();
    sync({ width: 612, ready: true });
    expect(taken()).toEqual([]);
    keeper.reset();
    expect(keeper.touched).toBe(false);
    sync({ width: 732, ready: true });
    expect(taken()).toEqual(["fit"]);
  });

  it("現在地が変わったら、そのノードを視界へ入れる（同じなら何もしない）", () => {
    const { sync, taken } = setup();
    sync({ width: 732, ready: true });
    sync({ width: 732, ready: true, current: "dashboard" });
    expect(taken()).toEqual(["reveal:dashboard"]);
    sync({ width: 732, ready: true, current: "dashboard" });
    expect(taken()).toEqual([]);
    sync({ width: 732, ready: true, current: "devices" });
    expect(taken()).toEqual(["reveal:devices"]);
    // プレビューを閉じた（現在地なし）
    sync({ width: 732, ready: true });
    expect(taken()).toEqual([]);
  });

  it("ビューに入ったとき現在地があれば、最初の 1 回でも視界へ入れる（合わせはしない）", () => {
    const { sync, taken } = setup();
    sync({ width: 207, ready: false, current: "dashboard" });
    expect(taken()).toEqual([]);
    sync({ width: 207, ready: true, current: "dashboard" });
    expect(taken()).toEqual(["reveal:dashboard"]);
  });

  it("幅が変わったら、合わせ直した後で現在地を見る（倍率の下限で入りきらないことがある）", () => {
    const { sync, taken } = setup();
    sync({ width: 732, ready: true, current: "deviceDelete" });
    taken();
    sync({ width: 207, ready: true, current: "deviceDelete" });
    expect(taken()).toEqual(["fit", "reveal:deviceDelete"]);
  });

  it("自分で動かした後は、幅が変わっても合わせ直さず、変わる前に見えていた現在地だけ視界へ入れる", () => {
    const { keeper, sync, taken } = setup();
    sync({ width: 732, ready: true });
    keeper.touch();
    // 区画を開く: 先に現在地が付き、その後で幅が変わる
    sync({ width: 732, ready: true, current: "dashboard" });
    sync({ width: 612, ready: true, current: "dashboard" });
    expect(taken()).toEqual(["reveal:dashboard", "reveal:dashboard@732"]);
  });

  it("選んだものに合わせて右のパネルが広がったら、その場では動かさず、隠れたものがあれば全体を入れる", () => {
    const { keeper, sync, taken } = setup();
    sync({ width: 400, panel: 200, ready: true });
    // 図の外で選んだ: すぐに
    sync({ width: 260, panel: 340, ready: true, selected: { id: "Device" } });
    expect(taken()).toEqual(["reveal:Device all"]);
    // 選ぶのをやめた（パネルが狭まる）: 動かさない
    sync({ width: 400, panel: 200, ready: true });
    expect(taken()).toEqual([]);
    // 図の中を押して選んだ: 少し後で
    keeper.pressed();
    const alarm = { id: "Alarm" };
    sync({ width: 260, panel: 340, ready: true, selected: alarm });
    expect(taken()).toEqual(["reveal:Alarm soon all"]);
    // パネルの幅が同じまま、図の中で選び直した: 動かさない
    keeper.pressed();
    sync({ width: 260, panel: 340, ready: true, selected: { id: "Metric" } });
    expect(taken()).toEqual([]);
  });

  it("自分でズーム・移動した後に右のパネルが広がったら、縮尺は変えず、選んだものだけを視界へ入れる", () => {
    const { keeper, sync, taken } = setup();
    sync({ width: 400, panel: 200, ready: true });
    keeper.touch();
    keeper.pressed();
    sync({ width: 260, panel: 340, ready: true, selected: { id: "Alarm" } });
    expect(taken()).toEqual(["reveal:Alarm soon"]);
  });

  it("区画を開くのと同時に選択が変わったら、合わせ直してから、選んだものを視界へ入れる", () => {
    const { sync, taken } = setup();
    sync({ width: 700, ready: true });
    sync({ width: 300, ready: true, selected: { id: "Device" } });
    expect(taken()).toEqual(["fit", "reveal:Device"]);
  });

  it("図の幅が同じまま、ビューの幅だけが変わった後でも、次にパネルが広がったのを取り違えない", () => {
    const { keeper, sync, taken } = setup();
    // 窓を狭めると、左の一覧が隠れて右のパネルも狭まり、図の幅は変わらないことがある
    sync({ width: 672, panel: 640, ready: true });
    sync({ width: 672, panel: 240, ready: true });
    expect(taken()).toEqual([]);
    keeper.pressed();
    sync({ width: 492, panel: 420, ready: true, selected: { id: "Device" } });
    expect(taken()).toEqual(["reveal:Device soon all"]);
  });

  it("図の外で選び直したら、そのノードを視界へ入れる（同じものの選び直しでも）。図の中を押して選んだときは動かさない", () => {
    const { keeper, sync, taken } = setup();
    const at = (selected?: { id: string }) => sync({ width: 732, ready: true, selected });
    at({ id: "Device" });
    expect(taken()).toEqual(["reveal:Device"]);
    const same = { id: "Device" };
    at(same);
    expect(taken()).toEqual(["reveal:Device"]);
    at(same);
    expect(taken()).toEqual([]);
    keeper.pressed();
    const pressed = { id: "Alarm" };
    at(pressed);
    at(pressed);
    at(undefined);
    expect(taken()).toEqual([]);
    // 押した印は、1 回の選び直しで消える
    at({ id: "Metric" });
    expect(taken()).toEqual(["reveal:Metric"]);
  });

  it("寸法が測れる前に選んだものは、測れてから視界へ入れる", () => {
    const { sync, taken } = setup();
    const selected = { id: "Device" };
    sync({ width: 0, ready: false, selected });
    expect(taken()).toEqual([]);
    sync({ width: 732, ready: true, selected });
    expect(taken()).toEqual(["reveal:Device"]);
  });
});
