import { createEmptyProject, renameEntityId, updateNode, type Project } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import {
  applyEdit,
  EMPTY_HISTORY,
  entryText,
  entryValue,
  HISTORY_LIMIT,
  redo,
  undo,
  type Recipe,
} from "./history";

const placeOf = (project: Project, recipe: Recipe) =>
  applyEdit(project, EMPTY_HISTORY, "編集", recipe)!.history.past[0]!.place;

describe("applyEdit（履歴に積むか）", () => {
  const example = loadExample();
  const detail = (d: Project) => d.screens.find((s) => s.id === "deviceDetail")!;

  it("同じ中身への書き直しは、編集に数えない（項目の順が違っても同じ）", () => {
    const same: Recipe = (d) => {
      detail(d).params = JSON.parse(JSON.stringify(detail(d).params));
      d.data.Device![0] = Object.fromEntries(Object.entries(d.data.Device![0]!).reverse());
    };
    expect(applyEdit(example, EMPTY_HISTORY, "編集", same)).toBeUndefined();
  });

  it("中身が 1 つでも違えば、積む（値・項目の増減・配列とオブジェクト）", () => {
    const edits: Recipe[] = [
      (d) => void (d.data.Device![0] = { ...d.data.Device![0], name: "x" }),
      (d) => void (detail(d).params = {}),
      (d) => void (d.state = { a: undefined as never }),
      (d) => void (d.data.Device = []),
      (d) => void d.data.Device!.pop(),
    ];
    for (const e of edits)
      expect(applyEdit(example, EMPTY_HISTORY, "編集", e)?.history.past).toHaveLength(1);
  });
});

describe("履歴に残す、変えた所の名前", () => {
  const example = loadExample();
  const detail = (d: Project) => d.screens.find((s) => s.id === "deviceDetail")!;

  it("部品の項目・部品そのもの", () => {
    expect(
      placeOf(example, (d) => updateNode(d, "deviceDetail", "model", { props: { text: "x" } })),
    ).toBe("機器詳細 › model");
    // 消した・並べ替えたときは、親の部品（後ろから詰めた別の部品の名前にしない）
    expect(placeOf(example, (d) => void detail(d).root!.children!.splice(1, 1))).toBe(
      "機器詳細 › page",
    );
  });

  it("画面そのもの・エンティティ・レコード", () => {
    expect(placeOf(example, (d) => void (detail(d).name = "詳しく"))).toBe("詳しく");
    expect(placeOf(example, (d) => void (d.entities[0]!.fields[1]!.name = "題"))).toBe("機器");
    expect(placeOf(example, (d) => void (d.data.Device![0]!.name = "x"))).toBe("機器");
  });

  it("1 か所に決められない編集と、プロジェクトの名前には付けない", () => {
    expect(placeOf(example, (d) => renameEntityId(d, "Device", "Machine"))).toBeUndefined();
    expect(placeOf(example, (d) => void (d.name = "x"))).toBeUndefined();
    expect(placeOf(example, (d) => void d.screens.pop())).toBeUndefined();
  });

  it("説明の文: 何を（どこの）", () => {
    expect(entryText({ label: "文言を変更", place: "機器詳細 › model" })).toBe(
      "文言を変更（機器詳細 › model）",
    );
    expect(entryText({ label: "ER 図を整列" })).toBe("ER 図を整列");
  });
});

describe("履歴に出す、変えた後の値", () => {
  const valueOf = (recipe: Recipe) =>
    entryValue(applyEdit(loadExample(), EMPTY_HISTORY, "編集", recipe)!.history.past[0]!);

  it("1 つの値だけを変えた編集（空にしたことも分かる）", () => {
    const setText = (text: string): Recipe => {
      return (d) => updateNode(d, "deviceDetail", "model", { props: { text } });
    };
    expect(valueOf(setText("型番"))).toBe("型番");
    expect(valueOf(setText(""))).toBe("（空）");
    expect(valueOf((d) => void (d.entities[0]!.fields[1]!.required = false))).toBe("false");
  });

  it("まとまりを変えた・消した編集には無い", () => {
    expect(valueOf((d) => void d.screens.pop())).toBeUndefined();
    expect(valueOf((d) => void d.screens.reverse())).toBeUndefined();
    expect(valueOf((d) => void (d.data.Device = []))).toBeUndefined();
  });
});

describe("履歴の上限", () => {
  const rename = (i: number): Recipe => {
    return (d) => void (d.name = `${i}`);
  };

  it("上限までしか残さず、捨てたことを覚える。元に戻しても・やり直しても、その後に編集しても忘れない", () => {
    let now = { project: createEmptyProject(), history: EMPTY_HISTORY };
    for (let i = 0; i < HISTORY_LIMIT; i++)
      now = applyEdit(now.project, now.history, "名前", rename(i))!;
    expect(now.history.past).toHaveLength(HISTORY_LIMIT);
    expect(now.history.trimmed).toBe(false);
    now = applyEdit(now.project, now.history, "名前", rename(-1))!;
    expect(now.history.past).toHaveLength(HISTORY_LIMIT);
    expect(now.history.trimmed).toBe(true);
    now = undo(now.project, now.history)!;
    now = undo(now.project, now.history)!;
    now = redo(now.project, now.history)!;
    now = applyEdit(now.project, now.history, "名前", rename(-2))!;
    expect(now.history.past).toHaveLength(HISTORY_LIMIT);
    expect(now.history.trimmed).toBe(true);
  });

  it("いつ変えたかを残す", () => {
    const r = applyEdit(createEmptyProject(), EMPTY_HISTORY, "名前", rename(1), 1234)!;
    expect(r.history.past[0]).toMatchObject({ label: "名前", at: 1234 });
  });
});
