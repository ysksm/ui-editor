import { evaluate, scopeFor, startAt } from "@ui-editor/poc-runtime";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { exprErrorKind, exprResult } from "./result";

describe("exprErrorKind（式の誤りか、評価できなかっただけか）", () => {
  // 本物の評価が返す文で確かめる（パッケージの文の形が変わったら、ここが落ちる）
  const project = loadExample();
  const scope = (params: Record<string, unknown>) => {
    const rt = startAt(project, "deviceDetail", params);
    return scopeFor(project, rt, rt.history[0]!);
  };
  const said = (text: string, params: Record<string, unknown> = {}) =>
    evaluate(text, scope(params)).errors.map((e) => e.error);

  it("式そのものの誤り: 構文・使えない書き方・定義されていない名前", () => {
    const cases: [string, RegExp][] = [
      ["{{ recrd.alarms.length }}", /^recrd は定義されていません$/],
      ["{{ a + b }}", /^a, b は定義されていません$/],
      ["{{ state.selection.Device != }}", /^構文エラー: /],
      ["{{ }}", /^構文エラー: /],
      ["{{ 1), (2 }}", /^式を 1 つだけ書いてください$/],
      ["{{ record.constructor }}", /^constructor は参照できません$/],
      ["{{ record['__proto__'] }}", /^__proto__ は参照できません$/],
      ["{{ x = 1 }}", /^式の中で代入はできません$/],
      ["{{ record.n++ }}", /^式の中で \+\+ \/ -- は使えません$/],
      ["{{ delete record.name }}", /^式の中で delete は使えません$/],
      ["{{ this }}", /^this は使えません$/],
      ["{{ record as any }}", /^TS の型の構文は使えません$/],
      // TS のパーサーは通るが、JS として組み立てられない式
      ["{{ ((a, a) => 1)(1, 2) }}", /^SyntaxError: /],
    ];
    for (const [text, shape] of cases) {
      const errors = said(text);
      expect(errors, text).toHaveLength(1);
      expect(errors[0], text).toMatch(shape);
      expect(exprErrorKind(errors[0]!), text).toBe("error");
    }
  });

  it("評価できなかっただけ: 実行時の例外（<名前>Error: …）", () => {
    const cases: [string, RegExp][] = [
      ["{{ record.name }}", /^TypeError: /],
      ["{{ state.selection.Device.name }}", /^TypeError: /],
      ["{{ new Array(-1) }}", /^RangeError: /],
      ["{{ structuredClone(() => 1) }}", /^DataCloneError: /],
    ];
    for (const [text, shape] of cases) {
      const errors = said(text);
      expect(errors, text).toHaveLength(1);
      expect(errors[0], text).toMatch(shape);
      expect(exprErrorKind(errors[0]!), text).toBe("note");
    }
    // レコードがあれば、同じ式は評価できる
    expect(said("{{ record.name }}", { deviceId: "dev-001" })).toEqual([]);
  });

  it("制限: 実行時に投げられる SyntaxError と、Error でない例外は、式の誤りになる", () => {
    // 式は正しく、今のデータで値を取れなかっただけだが、組み立ての失敗と同じ形で返るので見分けられない
    const parse = said("{{ JSON.parse(record.name) }}", { deviceId: "dev-001" });
    expect(parse[0]).toMatch(/^SyntaxError: /);
    expect(exprErrorKind(parse[0]!)).toBe("error");
    const thrown = said("{{ (() => { throw 'boom' })() }}");
    expect(thrown).toEqual(["boom"]);
    expect(exprErrorKind(thrown[0]!)).toBe("error");
  });

  it("文の形だけで決める", () => {
    expect(exprErrorKind("TypeError: x")).toBe("note");
    expect(exprErrorKind("SyntaxError: x")).toBe("error");
    expect(exprErrorKind("Error: x")).toBe("note");
    // 「Error: 」が頭に無い・名前が英字でない
    expect(exprErrorKind("x は定義されていません")).toBe("error");
    expect(exprErrorKind("構文エラー: TypeError: x")).toBe("error");
    expect(exprErrorKind("TypeError:x")).toBe("error");
  });
});

describe("exprResult: 欄の中身を評価した結果", () => {
  const scope = { record: { name: "A", n: 0 }, state: {} };
  const text = (t: string) => {
    const r = exprResult(t, scope);
    return r && (r.ok ? `${r.shown.text} ${r.shown.type}` : r.text);
  };

  it("全体が 1 つの式なら値そのもの、文の中の式ならつないだ文字列。ふつうの文字だけなら結果は無い", () => {
    expect(text("{{ record.n }}")).toBe("0 数値");
    expect(text("値は {{ record.n }} です")).toBe('"値は 0 です" 文字列');
    expect(text("一覧へ")).toBeUndefined();
    expect(text("")).toBeUndefined();
  });

  it("評価できないときは理由。閉じ忘れ・式の誤りはそのまま、実行時の例外は「今の値では」を付ける", () => {
    expect(text("{{ record.name")).toBe("`{{` が閉じられていません");
    expect(text("{{ recrd }} と {{ recrd }}")).toBe("recrd は定義されていません");
    expect(text("{{ record.x.y }}")).toMatch(/^今の値では評価できません（TypeError: .+）$/);
  });
});
