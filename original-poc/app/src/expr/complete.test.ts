import { describe, expect, it } from "vitest";
import {
  addOptions,
  insertion,
  isComplete,
  matchOptions,
  memberOptions,
  spotAt,
  type ExprOption,
} from "./complete";

/** 「|」をカーソルの位置（2 つなら選んでいる範囲）として読む。 */
function at(marked: string) {
  const from = marked.indexOf("|");
  const to = marked.lastIndexOf("|");
  const text = marked.replaceAll("|", "");
  return { text, spot: spotAt(text, from, to === from ? from : to - 1) };
}
/** その場所に候補を入れた後の中身（「|」がカーソル）。 */
function put(marked: string, expression: string): string {
  const { text, spot } = at(marked);
  if (!spot) return "（補えない）";
  const add = insertion(spot, expression);
  const next = text.slice(0, spot.start) + add.text + text.slice(spot.end);
  const caret = spot.start + add.caret;
  return `${next.slice(0, caret)}|${next.slice(caret)}`;
}

describe("spotAt / insertion: 候補を入れる場所と、入れた後", () => {
  it("式の中: 打ちかけの名前を置き換える。`}}` が無ければ一緒に入れる", () => {
    expect(put("{{ rec|", "record?.name")).toBe("{{ record?.name| }}");
    expect(put("型番: {{ record?.mo| }} です", "record?.model")).toBe(
      "型番: {{ record?.model| }} です",
    );
    expect(put("{{|", "data.Device")).toBe("{{ data.Device| }}");
    expect(put("{{ |}}", "data.Device")).toBe("{{ data.Device|}}");
    // 名前の途中にカーソルがあれば、つながりの終わりまでを置き換える
    expect(put("{{ rec|ord?.name ?? '' }}", "record?.model")).toBe("{{ record?.model| ?? '' }}");
    // 後ろの別の式の }} は、この式のものではない
    expect(put("{{ rec| と {{ params.id }}", "record?.name")).toBe(
      "{{ record?.name| }} と {{ params.id }}",
    );
  });

  it("式の外: カーソルの所に `{{ }}` で包んで入れる。欄の全体が 1 つの式なら、置き換える", () => {
    expect(put("|", "record?.name")).toBe("{{ record?.name| }}");
    expect(put("型番: |", "record?.model")).toBe("型番: {{ record?.model| }}");
    expect(put("型番: |なし|", "record?.model")).toBe("型番: {{ record?.model| }}");
    expect(put("{{ record?.name }}|", "record?.model")).toBe("{{ record?.model| }}");
    expect(put("{{ a }} と {{ b }}|", "c")).toBe("{{ a }} と {{ b }}{{ c| }}");
  });

  it("`{{` を書かずに式の名前から打ち始めたら、その名前を式に直す", () => {
    expect(at("record?.na|").spot).toMatchObject({
      typed: "record?.na",
      inside: false,
      eager: true,
    });
    expect(put("record?.na|", "record?.name")).toBe("{{ record?.name| }}");
    expect(put("型番 record.|", "record?.model")).toBe("型番 {{ record?.model| }}");
    // 名前に見えるだけのふつうの文では、自分からは出さない
    expect(at("record|").spot?.eager).toBe(false);
    expect(at("my.data.x|").spot?.eager).toBe(false);
  });

  it("自分から出すのは、`{{` を開いた直後と、名前の途中だけ", () => {
    expect(at("{{|").spot?.eager).toBe(true);
    expect(at("{{ |").spot?.eager).toBe(true);
    expect(at("{{ re|").spot?.eager).toBe(true);
    expect(at("{{ a && |").spot?.eager).toBe(false);
    expect(at("一覧へ|").spot?.eager).toBe(false);
  });

  it("文字列の中・呼び出しや添字の結果の先・数の途中では、補わない", () => {
    expect(at("{{ a === 'on|").spot).toBeUndefined();
    expect(at("{{ a === 'x' && b|").spot?.typed).toBe("b");
    expect(at("{{ list[0].na|").spot).toBeUndefined();
    expect(at("{{ f().na|").spot).toBeUndefined();
    expect(at("{{ f().|").spot).toBeUndefined();
    expect(at("{{ 1e5|").spot).toBeUndefined();
  });
});

const option = (expression: string, label = ""): ExprOption => ({ expression, label });
const names = (options: readonly ExprOption[]) => options.map((o) => o.expression);

describe("候補の絞り込み", () => {
  const options = [
    option("record?.name", "名前"),
    option("record?.status", "状態"),
    option("record?.alarms ?? []", "アラームの一覧"),
    option("data.Device", "機器の一覧"),
    option("state.selection.Device?.name", "選んでいる機器の名前"),
  ];

  it("前から合うもの → 項目の名前で合うもの・説明で合うもの。`?.` と `.` は同じに扱う", () => {
    expect(names(matchOptions(options, "record.s"))).toEqual(["record?.status"]);
    expect(names(matchOptions(options, "name"))).toEqual([
      "record?.name",
      "state.selection.Device?.name",
    ]);
    expect(names(matchOptions(options, "機器"))).toEqual([
      "data.Device",
      "state.selection.Device?.name",
    ]);
    expect(matchOptions(options, "")).toHaveLength(options.length);
  });

  it("名前の途中の字には当てない（`filter((d) => d.sta` で record.status を出さない）", () => {
    expect(matchOptions(options, "d.sta")).toEqual([]);
  });

  it("打ち終わった名前だけが残ったら、出すものは無い", () => {
    expect(isComplete(matchOptions(options, "record?.status"), "record?.status")).toBe(true);
    expect(isComplete(matchOptions(options, "record?.alarms"), "record?.alarms")).toBe(false);
  });

  it("値の中をたどる: オブジェクトの項目と、配列の件数", () => {
    const values: Record<string, unknown> = {
      "record?.settings": { dhcp: { enabled: true }, "a-b": 1, 名前: 2 },
      "data.Device": [{ id: "a" }],
      "record?.name": "A",
    };
    const member = (typed: string) => names(memberOptions(typed, (e) => values[e]));
    expect(member("record?.settings.dh")).toEqual([
      "record?.settings.dhcp",
      "record?.settings.名前",
    ]);
    expect(member("record?.settings?.")).toEqual([
      "record?.settings?.dhcp",
      "record?.settings?.名前",
    ]);
    expect(member("data.Device.le")).toEqual(["data.Device.length"]);
    expect(member("record?.name.")).toEqual([]);
    expect(member("record")).toEqual([]);
    expect(
      names(addOptions([option("data.Device.length")], [option("data.Device?.length")])),
    ).toEqual(["data.Device.length"]);
  });

  it("候補を足すとき、同じものを指す候補は増やさない（?. と .・?? の有無の違いだけのものも）", () => {
    const known = [option("data.Device.length"), option("record?.alarms ?? []")];
    const more = [option("data.Device?.length"), option("record.alarms"), option("record?.ip")];
    expect(names(addOptions(known, more))).toEqual([...names(known), "record?.ip"]);
  });
});
