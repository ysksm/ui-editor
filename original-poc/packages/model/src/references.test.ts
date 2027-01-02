import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractTransitions } from "./flow.js";
import { loadProject } from "./io.js";
import type { OpenDialogAction } from "./schema.js";
import { describeReferences, findReferences } from "./references.js";

const r = loadProject(
  readFileSync(new URL("../../../examples/device-monitor.poc.json", import.meta.url), "utf8"),
);
if (!r.success) throw new Error("題材");
const project = r.project;

describe("findReferences", () => {
  it("エンティティを参照している ER・画面・パラメータ・部品・アクション・式・データ", () => {
    const msgs = findReferences(project, { entity: "Device" }).map((x) => x.message);
    expect(msgs).toEqual(
      expect.arrayContaining([
        "画面「機器一覧」の扱うエンティティ",
        "画面「機器詳細」のパラメータ deviceId",
        "画面「機器一覧」の表 table",
        "画面「機器一覧」のボタン edit の requires",
        "画面「機器一覧」の部品 table: {{ data.Device }}",
        "ダイアログ「削除の確認」のアクション deleteRecord",
        "機器のデータ 5 件",
      ]),
    );
    const alarm = findReferences(project, { entity: "Alarm" }).map((x) => x.message);
    expect(alarm).toEqual(
      expect.arrayContaining([
        "機器.alarms（入れ子）",
        "画面「ダッシュボード」の部品 alarms: {{ data.Alarm.filter((a) => !a.acknowledged) }}",
        "アラームのデータ 10 件",
      ]),
    );
  });

  it("属性を参照している式・アクション・下書き・データ", () => {
    const refs = findReferences(project, { entity: "Device", field: "name" });
    const msgs = refs.map((x) => x.message);
    expect(msgs).toEqual(
      expect.arrayContaining([
        "機器の表示用フィールド",
        "画面「機器一覧」の部品 table: {{ row.name }}",
        "画面「機器詳細」の部品 title: {{ record?.name }}",
        "ダイアログ「機器の編集」の部品 name: {{ draft.name }}",
        "ダイアログ「機器の編集」のアクション setDraft の name",
        "データ 5 件の name の値",
      ]),
    );
    expect(refs.filter((x) => x.expression).length).toBeGreaterThan(0);
    expect(describeReferences(refs, 2)).toMatch(/^・.+\n・.+\nほか \d+ 件$/);
  });

  it("画面・ダイアログを指している所: 来ている遷移と、最初の画面の指定", () => {
    const at = (p: typeof project, container: string) =>
      findReferences(p, { container }).map((x) => x.message);
    expect(at(project, "devices")).toEqual([
      "画面「ダッシュボード」の部品 toDevices の click（画面遷移）",
      "画面「機器詳細」の部品 back の click（画面遷移）",
      "ダイアログ「削除の確認」の部品 ok の click（画面遷移）",
    ]);
    // path は遷移のアクションを指す
    expect(findReferences(project, { container: "devices" })[1]?.path).toEqual(
      extractTransitions(project).find((t) => t.from === "deviceDetail" && t.to === "devices")
        ?.path,
    );
    expect(at({ ...project, entry: "devices" }, "devices")[0]).toBe("最初の画面");

    // ダイアログを閉じた後の続き・画面を開いたとき
    const more = structuredClone(project);
    const open = extractTransitions(more).find((t) => t.to === "deviceDelete")!;
    const action = open.path.reduce<unknown>((o, k) => (o as never)[k], more) as OpenDialogAction;
    action.onClose = { ok: [{ type: "navigate", to: "dashboard" }] };
    more.screens[1]!.events = { mount: [{ type: "navigate", to: "dashboard" }] };
    expect(at(more, "dashboard")).toEqual(
      expect.arrayContaining([
        "画面「機器一覧」を開いたとき（画面遷移）",
        "画面「機器詳細」の部品 delete の click（ダイアログ「削除の確認」を閉じた後の画面遷移）",
      ]),
    );
    expect(at(more, "deviceDelete")).toEqual([
      "画面「機器詳細」の部品 delete の click（ダイアログを開く）",
    ]);
    expect(findReferences(project, { container: "nope" })).toEqual([]);
  });

  it("参照が無ければ空", () => {
    expect(
      findReferences(project, { entity: "Metric", field: "trafficMbps" }).map((x) => x.message),
    ).toEqual(["データ 15 件の trafficMbps の値"]);
    expect(findReferences(project, { entity: "Nope" })).toEqual([]);
  });
});
