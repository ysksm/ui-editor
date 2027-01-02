import {
  addNode,
  addTransition,
  extractTransitions,
  removeNode,
  setTrigger,
  type Project,
} from "@ui-editor/poc-model";
import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import {
  confirmText,
  needsConfirm,
  recheck,
  removalOf,
  removedText,
  transitionsFrom,
} from "./remove-node";

const example = loadExample();
const edited = (recipe: (draft: Project) => void) => produce(example, recipe);

describe("removalOf: 部品を消すときに決まること", () => {
  it("遷移の無い葉: 中の部品も遷移も 0。次に選ぶのは次の兄弟", () => {
    expect(removalOf(example, "deviceDetail", "model")).toEqual({
      node: "model",
      kind: "screen",
      inside: 0,
      transitions: 0,
      root: false,
      next: "status",
    });
  });

  it("次に選ぶ部品: 次の兄弟 → 前の兄弟 → 親 → いちばん上を消したら無し", () => {
    // toolbar は page の最後の子（次の兄弟が無いので、前の兄弟）
    expect(removalOf(example, "deviceDetail", "toolbar")?.next).toBe("alarms");
    // delete は toolbar の先頭（次の兄弟 back）
    expect(removalOf(example, "deviceDetail", "delete")?.next).toBe("back");
    expect(removalOf(example, "deviceDetail", "back")?.next).toBe("delete");
    // ひとりっ子は親
    const alone = edited((d) => removeNode(d, "deviceDetail", "back"));
    expect(removalOf(alone, "deviceDetail", "delete")?.next).toBe("toolbar");
    expect(removalOf(example, "deviceDetail", "page")?.next).toBeUndefined();
  });

  it("子を持つ部品: 中の部品（子孫）と、その部品・中の部品から出ている遷移を数える", () => {
    const toolbar = removalOf(example, "deviceDetail", "toolbar")!;
    expect(toolbar).toMatchObject({ inside: 2, transitions: 2, root: false });
    // 入れ子の中も数える（toolbar の中の Box の中の部品）
    const nested = edited((d) => {
      const box = addNode(d, "deviceDetail", "Box", { parent: "toolbar" });
      addNode(d, "deviceDetail", "Text", { parent: box });
    });
    expect(removalOf(nested, "deviceDetail", "toolbar")).toMatchObject({
      inside: 4,
      transitions: 2,
    });
    // 遷移を持つ葉（ボタン）
    expect(removalOf(example, "deviceDetail", "back")).toMatchObject({ inside: 0, transitions: 1 });
  });

  it("いちばん上の部品: 中身の全部と、この画面から出ている部品の遷移の全部。ほかの画面の同じ id の部品は数えない", () => {
    const page = removalOf(example, "devices", "page")!;
    expect(page.root).toBe(true);
    expect(page.kind).toBe("screen");
    expect(page.inside).toBe(5);
    expect(page.transitions).toBe(3);
    // 機器詳細にも page がある: 数は画面ごと
    expect(removalOf(example, "deviceDetail", "page")!.transitions).toBe(2);
    // ダイアログのいちばん上の部品
    expect(removalOf(example, "deviceEdit", "body")).toMatchObject({ kind: "dialog", root: true });
  });

  it("画面・ダイアログか部品が無ければ undefined", () => {
    expect(removalOf(example, "deviceDetail", "nowhere")).toBeUndefined();
    expect(removalOf(example, "nowhere", "page")).toBeUndefined();
    const empty = edited((d) => removeNode(d, "deviceDetail", "page"));
    expect(removalOf(empty, "deviceDetail", "page")).toBeUndefined();
  });

  it("transitionsFrom は、開いたときのアクション（部品の無い遷移）を数えない", () => {
    const ids = new Set(["page", "title", "toolbar", "edit", "toDashboard", "table"]);
    expect(transitionsFrom(example, "devices", ids)).toBe(3);
    expect(transitionsFrom(example, "devices", new Set())).toBe(0);
    // 開いたときに別の画面へ移る遷移を足す: この画面から出ている遷移は 1 本増えるが、部品からの数は同じ
    const mounted = edited((d) => {
      const key = addTransition(d, "devices", "dashboard");
      setTrigger(d, key, { kind: "mount" });
    });
    const leaving = (p: Project) => extractTransitions(p).filter((t) => t.from === "devices");
    expect(leaving(mounted).length).toBe(leaving(example).length + 1);
    expect(leaving(mounted).filter((t) => t.node === undefined).length).toBe(1);
    expect(transitionsFrom(mounted, "devices", ids)).toBe(3);
  });
});

describe("確認とお知らせの文", () => {
  const leaf = removalOf(example, "deviceDetail", "model")!;
  const toolbar = removalOf(example, "deviceDetail", "toolbar")!;
  const back = removalOf(example, "deviceDetail", "back")!;
  const page = removalOf(example, "deviceDetail", "page")!;

  it("確かめるのは、子を持つ・遷移が出ている・いちばん上の部品。遷移の無い葉は確かめない", () => {
    expect(needsConfirm(leaf)).toBe(false);
    expect(needsConfirm(toolbar)).toBe(true);
    expect(needsConfirm(back)).toBe(true);
    expect(needsConfirm(page)).toBe(true);
    // 子の無い Box は葉
    const box = produce(example, (d: Project) => void addNode(d, "deviceDetail", "Box"));
    expect(needsConfirm(removalOf(box, "deviceDetail", "box1")!)).toBe(false);
  });

  it("確認の文は、一緒に消えるものの数を言う", () => {
    expect(confirmText(toolbar)).toBe(
      "toolbar を削除しますか？中の部品 2 個も消えます。ここから出ている遷移 2 本も消えます。（元に戻すで戻せます）",
    );
    expect(confirmText(back)).toBe(
      "back を削除しますか？ここから出ている遷移 1 本も消えます。（元に戻すで戻せます）",
    );
    expect(confirmText(page)).toBe(
      "page を削除しますか？中の部品 9 個も消えます。ここから出ている遷移 2 本も消えます。いちばん上の部品なので、この画面の中身が無くなります。（元に戻すで戻せます）",
    );
    expect(confirmText(removalOf(example, "deviceEdit", "body")!)).toContain(
      "いちばん上の部品なので、このダイアログの中身が無くなります。",
    );
  });

  it("消した後のお知らせは、戻し方を言う。一緒に消えたものがあれば、その数も", () => {
    expect(removedText(leaf)).toBe("model を削除しました（元に戻すで戻せます）");
    expect(removedText(toolbar)).toBe(
      "toolbar と、中の部品 2 個・遷移 2 本を削除しました（元に戻すで戻せます）",
    );
    expect(removedText(back)).toBe("back と、遷移 1 本を削除しました（元に戻すで戻せます）");
  });
});

describe("recheck: 確認の「削除する」を押した時点で決め直す", () => {
  const asked = removalOf(example, "deviceDetail", "toolbar")!;

  it("確認を出したときと同じなら、消してよい（次に選ぶ部品は、その時点の木から）", () => {
    expect(recheck(asked, example, "deviceDetail", "deviceDetail")).toEqual({
      ok: true,
      removal: asked,
    });
    // 兄弟が増えただけ（数は同じ）: 消してよい。次に選ぶのは、今の次の兄弟
    const sibling = edited((d) => void addNode(d, "deviceDetail", "Text", { id: "note" }));
    const now = recheck(asked, sibling, "deviceDetail", "deviceDetail");
    expect(now).toMatchObject({ ok: true, removal: { next: "note" } });
  });

  it("確認の後ろで部品が無くなっていたら、消さずに知らせる", () => {
    const gone = edited((d) => removeNode(d, "deviceDetail", "toolbar"));
    expect(recheck(asked, gone, "deviceDetail", "deviceDetail")).toEqual({
      ok: false,
      text: "toolbar はもうありません（削除していません）",
    });
  });

  it("確認の後ろで別の画面・別のビューへ移っていたら、消さずに知らせる（見えていない画面の部品を消さない）", () => {
    const text = "toolbar のある画面を表示していないので、削除していません";
    // 別の画面（機器一覧にも toolbar がある）を表示している
    expect(recheck(asked, example, "deviceDetail", "devices")).toEqual({ ok: false, text });
    // ほかのビューを表示している
    expect(recheck(asked, example, "deviceDetail", undefined)).toEqual({ ok: false, text });
    // ダイアログの部品
    const body = removalOf(example, "deviceEdit", "body")!;
    expect(recheck(body, example, "deviceEdit", "devices")).toEqual({
      ok: false,
      text: "body のあるダイアログを表示していないので、削除していません",
    });
    // 部品がもう無いときは、そちらを先に言う
    const gone = edited((d) => removeNode(d, "deviceDetail", "toolbar"));
    expect(recheck(asked, gone, "deviceDetail", "devices")).toMatchObject({
      text: "toolbar はもうありません（削除していません）",
    });
  });

  it("確認の後ろで中の部品・遷移の数が変わっていたら、消さずに知らせる", () => {
    const more = edited((d) => void addNode(d, "deviceDetail", "Text", { parent: "toolbar" }));
    const text = "toolbar の中身が変わったので、削除していません。もう一度、削除してください";
    expect(recheck(asked, more, "deviceDetail", "deviceDetail")).toEqual({ ok: false, text });
    const fewer = edited((d) => removeNode(d, "deviceDetail", "back"));
    expect(recheck(asked, fewer, "deviceDetail", "deviceDetail")).toEqual({ ok: false, text });
  });
});
