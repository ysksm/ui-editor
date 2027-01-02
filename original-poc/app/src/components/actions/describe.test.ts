import type { Action } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import { briefAction, describeAction } from "./describe";

const project = loadExample();
const text = (a: Action, entity?: string) => describeAction(project, a, entity);

describe("describeAction（アクションの 1 行の説明）", () => {
  it("種類の呼び名と、画面・ダイアログの名前・渡す値。無い相手は id のまま", () => {
    expect(text({ type: "navigate", to: "devices" })).toBe("画面遷移 → 機器一覧");
    expect(text({ type: "navigate", to: "gone" })).toBe("画面遷移 → gone");
    expect(
      text({ type: "navigate", to: "deviceDetail", params: { deviceId: "{{ event.row.id }}" } }),
    ).toBe("画面遷移 → 機器詳細（deviceId = {{ event.row.id }}）");
    expect(
      text({
        type: "openDialog",
        dialog: "deviceDelete",
        params: { deviceId: "dev-001" },
        onClose: { ok: [{ type: "back" }], cancel: [] },
      }),
    ).toBe(
      "ダイアログを開く → 削除の確認（deviceId = dev-001）、「ok」「cancel」で閉じたら続きあり",
    );
    expect(text({ type: "closeDialog" })).toBe("ダイアログを閉じる（結果: ok）");
    expect(text({ type: "closeDialog", result: "cancel" })).toBe(
      "ダイアログを閉じる（結果: cancel）",
    );
    expect(text({ type: "back" })).toBe("戻る");
  });

  it("値は、式と文字はそのまま、空の文字とほかの型は、保存する形で", () => {
    const set = (value: Extract<Action, { type: "setState" }>["value"]) =>
      text({ type: "setState", path: "filter.status", value });
    expect(set("online")).toBe("state を変える: filter.status = online");
    expect(set("{{ event.value }}")).toBe("state を変える: filter.status = {{ event.value }}");
    expect(set("")).toBe('state を変える: filter.status = ""');
    expect(set(true)).toBe("state を変える: filter.status = true");
    expect(set({ a: 1 })).toBe('state を変える: filter.status = {"a":1}');
  });

  it("エンティティと項目は名前で。条件は最後に", () => {
    expect(text({ type: "select", entity: "Device", id: null })).toBe(
      "レコードを選ぶ: 機器の選択を外す",
    );
    expect(text({ type: "select", entity: "Device", id: "dev-001" })).toBe(
      "レコードを選ぶ: 機器（dev-001）",
    );
    expect(
      text({ type: "createRecord", entity: "Alarm", values: { level: "info", message: "起動" } }),
    ).toBe("レコードを作る: アラーム（レベル = info、内容 = 起動）");
    expect(
      text({
        type: "updateRecord",
        entity: "Device",
        match: { id: "{{ params.deviceId }}" },
        set: { status: "offline" },
        when: "{{ state.ok }}",
      }),
    ).toBe(
      "レコードを更新する: 機器（id = {{ params.deviceId }}）の 状態 = offline（条件: {{ state.ok }}）",
    );
    expect(text({ type: "updateRecord", entity: "Device", match: {}, set: {} })).toBe(
      "レコードを更新する: 機器",
    );
    expect(text({ type: "deleteRecord", entity: "Gone", match: { id: "1" } })).toBe(
      "レコードを削除する: Gone（id = 1）",
    );
  });

  it("下書きの項目は、その画面のエンティティの項目の名前で", () => {
    const a: Action = { type: "setDraft", field: "status", value: "online" };
    expect(text(a, "Device")).toBe("下書きを変える: 状態 = online");
    expect(text(a)).toBe("下書きを変える: status = online");
    expect(text({ type: "saveDraft" }, "Device")).toBe("下書きを保存する");
  });
});

describe("briefAction（木のイベントの行の、短い説明）", () => {
  const brief = (a: Action) => briefAction(project, a);
  it("行き先の名前（◇ はダイアログ）。渡す値と条件は省く", () => {
    expect(
      brief({
        type: "navigate",
        to: "deviceDetail",
        params: { deviceId: "{{ event.row.id }}" },
        when: "{{ true }}",
      }),
    ).toBe("→ 機器詳細");
    expect(brief({ type: "openDialog", dialog: "deviceEdit" })).toBe("→ ◇ 機器の編集");
    expect(brief({ type: "navigate", to: "gone" })).toBe("→ gone");
  });

  it("ほかは、種類の呼び名と、扱うエンティティの名前", () => {
    expect(brief({ type: "deleteRecord", entity: "Device", match: { id: "dev-001" } })).toBe(
      "レコードを削除する（機器）",
    );
    expect(brief({ type: "closeDialog", result: "cancel" })).toBe("ダイアログを閉じる");
    expect(brief({ type: "setState", path: "a", value: 1 })).toBe("state を変える");
  });
});
