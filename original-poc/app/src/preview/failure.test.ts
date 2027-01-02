import { currentFrame, fireEvent, startAt, type RuntimeState } from "@ui-editor/poc-runtime";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { failureText, newFailures } from "./failure";
import { restrictExample } from "./restrict-example.test-util";

const fire = (
  project: ReturnType<typeof loadExample>,
  rt: RuntimeState,
  node: string,
  event: string,
  payload?: unknown,
) => fireEvent(project, rt, { frameId: currentFrame(rt)!.id, node, event, payload });

describe("アクションの失敗を拾う", () => {
  it("参照されていて消せない削除: 増えた行の失敗の文を返す。うまくいった操作では空", () => {
    const project = restrictExample();
    const opened = startAt(project, "deviceDelete", { deviceId: "dev-002" });
    const failed = fire(project, opened, "ok", "click");
    const messages = newFailures(opened, failed);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("削除できません");
    // ダイアログは開いたまま。次の操作（キャンセル）はうまくいく → 前の失敗は数えない
    expect(failed.dialogs).toHaveLength(1);
    const closed = fire(project, failed, "cancel", "click");
    expect(newFailures(failed, closed)).toEqual([]);
    // 参照されていない機器は消せる
    const other = startAt(project, "deviceDelete", { deviceId: "dev-001" });
    expect(newFailures(other, fire(project, other, "ok", "click"))).toEqual([]);
  });

  it("必須の項目が空の保存も失敗として拾う", () => {
    const project = loadExample();
    const opened = startAt(project, "deviceEdit", { deviceId: "dev-001" });
    const emptied = fire(project, opened, "name", "change", { value: "" });
    expect(newFailures(opened, emptied)).toEqual([]);
    const failed = fire(project, emptied, "save", "click");
    expect(newFailures(emptied, failed).join()).toContain("保存できませんでした");
  });

  it("ログが上限に達して行数が増えなくても、番号で拾う", () => {
    const project = restrictExample();
    let rt = startAt(project, "deviceDelete", { deviceId: "dev-002" });
    // 失敗を重ねて、ログを上限（300 行）まで埋める
    for (let i = 0; i < 320; i++) rt = fire(project, rt, "ok", "click");
    const next = fire(project, rt, "ok", "click");
    expect(next.log).toHaveLength(rt.log.length);
    expect(newFailures(rt, next)).toHaveLength(1);
  });
});

describe("帯に出す 1 行", () => {
  it("先頭の失敗。ほかにもあれば件数を添える", () => {
    expect(failureText(["保存できませんでした: 必須の項目です"])).toBe(
      "保存できませんでした: 必須の項目です",
    );
    expect(failureText(["a", "b", "c"])).toBe("a（ほか 2 件）");
    expect(failureText([])).toBe("");
  });
});
