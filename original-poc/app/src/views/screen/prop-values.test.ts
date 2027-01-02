import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import {
  asText,
  BOOL_EFFECT,
  boolAsExpr,
  boolShape,
  brokenBoolKind,
  brokenBoolLabel,
  brokenGap,
  brokenNumber,
  columnsFromEntity,
  exprAsRows,
  GAP_NEGATIVE,
  GAP_PROBLEM,
  isExpr,
  nextOption,
  NUMBER_PROBLEM,
  optionsShape,
  parseGapText,
  parseNumberText,
  plainVisible,
  problemOf,
  rowsAsExpr,
  setOptionText,
  type OptionRow,
} from "./prop-values";

const ROWS = [
  { value: "online", label: "online" },
  { value: "offline", label: "offline" },
];

describe("式と文字", () => {
  it("`{{` を含む文字列だけが式", () => {
    expect(isExpr("{{ draft.status }}")).toBe(true);
    expect(isExpr("状態: {{ record?.status")).toBe(true);
    expect(isExpr("false")).toBe(false);
    expect(isExpr(true)).toBe(false);
    expect(isExpr(undefined)).toBe(false);
  });

  it("欄に出す文字: 文字列はそのまま、ほかは JSON、無ければ空", () => {
    expect(asText("abc")).toBe("abc");
    expect(asText(5)).toBe("5");
    expect(asText(false)).toBe("false");
    expect(asText(["a"])).toBe('["a"]');
    expect(asText(undefined)).toBe("");
  });
});

describe("数値の欄", () => {
  it("NumberInput の値: 数値として読める文字は数値で保存する。式は文字列のまま", () => {
    expect(parseNumberText("5")).toEqual({ ok: true, value: 5 });
    expect(parseNumberText(" 12.5 ")).toEqual({ ok: true, value: 12.5 });
    expect(parseNumberText("-3")).toEqual({ ok: true, value: -3 });
    expect(parseNumberText("{{ draft.max }}")).toEqual({ ok: true, value: "{{ draft.max }}" });
  });

  it("NumberInput の値: 空（空白だけも）は項目を消す。0 にはしない", () => {
    expect(parseNumberText("")).toEqual({ ok: true, value: undefined });
    expect(parseNumberText("   ")).toEqual({ ok: true, value: undefined });
  });

  it("NumberInput の値: 数値として読めない値は、理由を返して確定させない", () => {
    expect(parseNumberText("abc")).toEqual({ ok: false, problem: NUMBER_PROBLEM });
    expect(parseNumberText("5 個")).toEqual({ ok: false, problem: NUMBER_PROBLEM });
    expect(parseNumberText("Infinity")).toEqual({ ok: false, problem: NUMBER_PROBLEM });
    expect(problemOf(parseNumberText)("abc")).toBe(NUMBER_PROBLEM);
    expect(problemOf(parseNumberText)("5")).toBeUndefined();
  });

  it("間隔: 数値は数値で、単位つきの長さは文字列のまま保存する", () => {
    expect(parseGapText("16")).toEqual({ ok: true, value: 16 });
    expect(parseGapText("1rem")).toEqual({ ok: true, value: "1rem" });
    expect(parseGapText(" 0.5em ")).toEqual({ ok: true, value: "0.5em" });
    expect(parseGapText("4%")).toEqual({ ok: true, value: "4%" });
    expect(parseGapText(".5rem")).toEqual({ ok: true, value: ".5rem" });
    for (const unit of ["px", "rem", "em", "%", "vw", "vh", "vmin", "vmax", "ch"])
      expect(parseGapText(`2${unit}`)).toEqual({ ok: true, value: `2${unit}` });
    expect(parseGapText("{{ state.gap }}")).toEqual({ ok: true, value: "{{ state.gap }}" });
    expect(parseGapText("")).toEqual({ ok: true, value: undefined });
    expect(parseGapText("  ")).toEqual({ ok: true, value: undefined });
  });

  it("間隔: 数値でも単位つきの長さでもない値は、理由を返して確定させない", () => {
    for (const text of ["広め", "1 rem", "rem", "1pt", "1rem 2rem", "auto"])
      expect(parseGapText(text)).toEqual({ ok: false, problem: GAP_PROBLEM });
  });

  it("間隔: 数値は 0 以上の、ふつうの書き方だけ（負の間隔は CSS で効かない。16 進・指数の書き方は数値にしない）", () => {
    expect(parseGapText("0")).toEqual({ ok: true, value: 0 });
    expect(parseGapText("16.0")).toEqual({ ok: true, value: 16 });
    expect(parseGapText("16.")).toEqual({ ok: true, value: 16 });
    expect(parseGapText(".5")).toEqual({ ok: true, value: 0.5 });
    for (const text of ["-4", "-0.5", " -4 "])
      expect(parseGapText(text)).toEqual({ ok: false, problem: GAP_NEGATIVE });
    for (const text of ["0x10", "1e3", "+4", "-4px", "Infinity"])
      expect(parseGapText(text)).toEqual({ ok: false, problem: GAP_PROBLEM });
    // NumberInput の値は、負の数もそのまま
    expect(parseNumberText("-4")).toEqual({ ok: true, value: -4 });
  });
});

describe("壊れた保存（数値の欄）", () => {
  it("NumberInput の値: 式でない文字列に注記する。数値として読めるときだけ直せる", () => {
    expect(brokenNumber("5")).toEqual({
      note: "文字列で保存されています。数値ではありません",
      repair: 5,
    });
    expect(brokenNumber("abc")).toEqual({ note: "文字列で保存されています。数値ではありません" });
    expect(brokenNumber(5)).toBeUndefined();
    expect(brokenNumber(0)).toBeUndefined();
    expect(brokenNumber("{{ draft.max }}")).toBeUndefined();
    expect(brokenNumber(undefined)).toBeUndefined();
    // 空の文字列は「値なし」と同じに見えるので、注記しない
    expect(brokenNumber("")).toBeUndefined();
    expect(brokenNumber(null)).toEqual({ note: "数値でない値で保存されています" });
  });

  it("間隔: 式でも単位つきの長さでもない文字列に注記する（単位つきの値は当たらない）", () => {
    expect(brokenGap("5")).toEqual({
      note: "文字列で保存されています。プレビューでは間隔が効きません",
      repair: 5,
    });
    expect(brokenGap("広め")).toEqual({
      note: "文字列で保存されています。プレビューでは間隔が効きません",
    });
    // 「直す」が付くのは、欄が数値として受け付ける書き方だけ（負の数・16 進は、直しても間隔にならない）
    for (const text of ["-4", "0x10", "1e3"])
      expect(brokenGap(text)).toEqual({
        note: "文字列で保存されています。プレビューでは間隔が効きません",
      });
    expect(brokenGap(" 16.0 ")?.repair).toBe(16);
    expect(brokenGap("1rem")).toBeUndefined();
    expect(brokenGap(" 1rem ")).toBeUndefined();
    expect(brokenGap("4%")).toBeUndefined();
    expect(brokenGap(16)).toBeUndefined();
    expect(brokenGap("{{ state.gap }}")).toBeUndefined();
    expect(brokenGap(undefined)).toBeUndefined();
    expect(brokenGap(true)?.note).toContain("数値でない値");
  });
});

describe("真偽の欄", () => {
  it("欄の形は保存値から決まる: 無い・false は「いいえ」、true は「はい」、式は「式で決める」、ほかは壊れた保存", () => {
    expect(boolShape(undefined)).toBe("no");
    expect(boolShape(false)).toBe("no");
    expect(boolShape(true)).toBe("yes");
    expect(boolShape("{{ state.busy }}")).toBe("expr");
    expect(boolShape("false")).toBe("broken");
    expect(boolShape("true")).toBe("broken");
    expect(boolShape(0)).toBe("broken");
    expect(boolShape(null)).toBe("broken");
  });

  it("「式で決める」は、今の効き方を式にする（選んだだけではプレビューを変えない）", () => {
    expect(boolAsExpr(true, BOOL_EFFECT.disabled)).toBe("{{ true }}");
    expect(boolAsExpr(false, BOOL_EFFECT.disabled)).toBe("{{ false }}");
    expect(boolAsExpr(undefined, BOOL_EFFECT.disabled)).toBe("{{ false }}");
    expect(boolAsExpr(true, BOOL_EFFECT.checked)).toBe("{{ true }}");
    expect(boolAsExpr(undefined, BOOL_EFFECT.checked)).toBe("{{ false }}");
  });

  it('文字列の "false" から「式で決める」: 無効はいつも押せないので {{ true }}、チェックは付かないので {{ false }}', () => {
    expect(boolAsExpr("false", BOOL_EFFECT.disabled)).toBe("{{ true }}");
    expect(boolAsExpr("false", BOOL_EFFECT.checked)).toBe("{{ false }}");
    expect(boolAsExpr("true", BOOL_EFFECT.checked)).toBe("{{ false }}");
    // 偽に読まれる値（空の文字列・0）は、無効でも押せる
    expect(boolAsExpr("", BOOL_EFFECT.disabled)).toBe("{{ false }}");
    expect(boolAsExpr(0, BOOL_EFFECT.disabled)).toBe("{{ false }}");
  });

  it("壊れた保存の値の出し方", () => {
    expect(brokenBoolLabel("false")).toBe('文字列 "false"');
    expect(brokenBoolLabel(0)).toBe("0");
    expect(brokenBoolLabel(null)).toBe("null");
    expect(brokenBoolKind("false")).toBe("文字列で保存されています");
    expect(brokenBoolKind(0)).toBe("真偽値でない値で保存されています");
  });
});

describe("選択肢", () => {
  it("欄の形は保存値から決まる: 無い・オブジェクトの配列は行、式は式", () => {
    expect(optionsShape(undefined)).toEqual({ kind: "rows", rows: [] });
    expect(optionsShape("")).toEqual({ kind: "rows", rows: [] });
    expect(optionsShape([])).toEqual({ kind: "rows", rows: [] });
    expect(optionsShape(ROWS)).toEqual({ kind: "rows", rows: ROWS });
    expect(optionsShape("{{ data.Status }}")).toEqual({ kind: "expr", text: "{{ data.Status }}" });
  });

  it("壊れた保存: JSON の配列として読める文字列は直せる。読めない文字列は注記だけ", () => {
    const text = JSON.stringify(ROWS);
    expect(optionsShape(text)).toEqual({
      kind: "broken",
      text,
      note: "文字列で保存されています。プレビューでは選択肢が出ません",
      repair: ROWS,
    });
    expect(optionsShape("online, offline")).toEqual({
      kind: "broken",
      text: "online, offline",
      note: "文字列で保存されています。プレビューでは選択肢が出ません",
    });
    // JSON だが、オブジェクトの配列でない
    expect(optionsShape('["a","b"]')).not.toHaveProperty("repair");
    expect(optionsShape("5")).not.toHaveProperty("repair");
  });

  it("壊れた保存: 要素がオブジェクトでない配列は、行編集にせず、JSON の文字で注記つきの欄に出す", () => {
    const shape = optionsShape(["a", "b"]);
    expect(shape).toEqual({
      kind: "broken",
      text: '["a","b"]',
      note: "値と表示名の形になっていない行があります。プレビューでは正しく出ません。空にして確定すると、行で入れ直せます",
    });
    expect(optionsShape([{ value: "a" }, "b"]).kind).toBe("broken");
    expect(optionsShape([{ value: "a" }, null]).kind).toBe("broken");
    expect(optionsShape([["a"]]).kind).toBe("broken");
    expect(optionsShape(5).kind).toBe("broken");
  });

  it("「式で渡す」: 行の JSON を {{ }} で包む。「行に直す」で元の行に戻る", () => {
    const expr = rowsAsExpr(ROWS)!;
    expect(expr).toBe(
      '{{ [{"value":"online","label":"online"},{"value":"offline","label":"offline"}] }}',
    );
    expect(exprAsRows(expr)).toEqual(ROWS);
    expect(optionsShape(expr)).toEqual({ kind: "expr", text: expr, rows: ROWS });
    expect(rowsAsExpr([])).toBe("{{ [] }}");
    expect(exprAsRows("{{ [] }}")).toEqual([]);
  });

  it("「式で渡す」: 行の JSON に `{{` か `}}` があれば、まとめて式にできない（包むと式が途中で切れる）", () => {
    // 行の表示名が式
    expect(rowsAsExpr([{ value: "a", label: "{{ record?.name }}" }])).toBeUndefined();
    // 行がほかのキーに入れ子のオブジェクトを持つ（JSON の終わりが }} になる）
    expect(rowsAsExpr([{ value: "a", meta: { x: { y: 1 } } }])).toBeUndefined();
    expect(rowsAsExpr([{ value: "a", note: "}} だけ" }])).toBeUndefined();
    // 見るのは値・表示名ではなく JSON の文字の全体
    expect(rowsAsExpr([{ value: "a", label: "b", hint: "{{ x }}" }])).toBeUndefined();
  });

  it("「行に直す」: 全体が 1 つの {{ … }} で、中身が JSON の「オブジェクトの配列」のときだけ", () => {
    expect(exprAsRows('  {{ [{"value":"a"}] }}  ')).toEqual([{ value: "a" }]);
    expect(exprAsRows("{{ data.Status }}")).toBeUndefined();
    expect(exprAsRows('{{ ["a","b"] }}')).toBeUndefined();
    expect(exprAsRows('{{ {"value":"a"} }}')).toBeUndefined();
    expect(exprAsRows('選択肢: {{ [{"value":"a"}] }}')).toBeUndefined();
    expect(exprAsRows('{{ [{"value":"a"}] }} と {{ x }}')).toBeUndefined();
    expect(exprAsRows("{{")).toBeUndefined();
    expect(exprAsRows("{{}}")).toBeUndefined();
  });

  it("行の欄: その行のその項目だけを文字列で書き換える（ほかの行・ほかのキーは触らない）", () => {
    const rows: OptionRow[] = [{ value: "a", label: "A", color: "red" }, { value: 2 }];
    const next = setOptionText(rows, 0, "label", "{{ record?.name }}");
    expect(next).toEqual([{ value: "a", label: "{{ record?.name }}", color: "red" }, { value: 2 }]);
    // 触っていない行は同じ物のまま
    expect(next[1]).toBe(rows[1]);
    expect(setOptionText(rows, 1, "value", "2")).toEqual([rows[0], { value: "2" }]);
  });

  it("行の欄: 表示名を空にしたら label を消す。値は空でも残す", () => {
    const rows = [{ value: "a", label: "A", color: "red" }];
    expect(setOptionText(rows, 0, "label", "")).toEqual([{ value: "a", color: "red" }]);
    expect(setOptionText(rows, 0, "value", "")).toEqual([{ value: "", label: "A", color: "red" }]);
  });

  it("「＋ 選択肢」: 番号は行の数 + 1。同じ値があれば、無い番号まで進める", () => {
    expect(nextOption([])).toEqual({ value: "value1", label: "選択肢 1" });
    expect(nextOption(ROWS)).toEqual({ value: "value3", label: "選択肢 3" });
    expect(nextOption([{ value: "value2" }, { value: "value3" }])).toEqual({
      value: "value4",
      label: "選択肢 4",
    });
  });
});

describe("表・表示条件", () => {
  it("属性から列を作る: 属性ごとに 1 列（見出しは属性の名前、無ければ id）。入れ子の属性は除く", () => {
    const device = loadExample().entities.find((e) => e.id === "Device")!;
    expect(columnsFromEntity(device)).toEqual([
      { header: "id", value: "{{ row.id }}" },
      { header: "名前", value: "{{ row.name }}" },
      { header: "型番", value: "{{ row.model }}" },
      { header: "状態", value: "{{ row.status }}" },
      { header: "IP アドレス", value: "{{ row.ipAddress }}" },
      { header: "ファームウェア", value: "{{ row.firmware }}" },
    ]);
    // 名前が空の属性（ファイルを手で直した）も、id を見出しにする（空の見出しを作らない）
    expect(
      columnsFromEntity({
        ...device,
        fields: [
          { id: "id", type: "string" },
          { id: "memo", name: "", type: "string" },
        ],
      }),
    ).toEqual([
      { header: "id", value: "{{ row.id }}" },
      { header: "memo", value: "{{ row.memo }}" },
    ]);
  });

  it("表示条件: 式でない、空でない文字列だけが「いつも表示」に当たる", () => {
    expect(plainVisible("abc")).toBe(true);
    expect(plainVisible("state.selection.Device != null")).toBe(true);
    expect(plainVisible("true")).toBe(true);
    expect(plainVisible("{{ true }}")).toBe(false);
    expect(plainVisible("")).toBe(false);
    expect(plainVisible(false)).toBe(false);
    expect(plainVisible(true)).toBe(false);
    expect(plainVisible(undefined)).toBe(false);
  });
});
