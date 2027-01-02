import { describe, expect, it } from "vitest";
import { normalize, searchScore, searchTerms } from "./search";

const score = (query: string, ...texts: string[]) =>
  searchScore(
    searchTerms(query),
    texts.map((text) => ({ text, weight: 1 })),
  );

describe("打った語で引く", () => {
  it("大文字と小文字・全角と半角・ひらがなとカタカナの違いを無くす", () => {
    expect(normalize("ＤｅｖｉｃｅＦｏｒｍ")).toBe("deviceform");
    expect(normalize("ｱﾗｰﾑ")).toBe(normalize("あらーむ"));
    expect(score("だっしゅぼーど", "ダッシュボード")).toBe(100);
  });

  it("空白（全角も）で区切った語は、すべて含むものだけ。語ごとに、どの文字に合ってもよい", () => {
    expect(searchTerms(" 機器　 back ")).toEqual(["機器", "back"]);
    expect(score("機器 back", "機器詳細", "back")).toBeGreaterThan(0);
    expect(score("機器 back", "機器詳細")).toBeUndefined();
    expect(score("", "機器詳細")).toBe(0);
  });

  it("同じ > 先頭 > 単語の先頭 > 途中 > 飛び飛び、の順に良い", () => {
    const scores = ["detail", "details", "deviceDetail", "xdetailx", "dxextxaxixl"].map((text) =>
      score("detail", text)!,
    );
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(new Set(scores).size).toBe(5);
    expect(score("detail", "device")).toBeUndefined();
  });

  it("飛び飛びで合うのは、2 文字以上の英数字の語だけ（かなや漢字では、関係の無いものまで出るので）", () => {
    expect(score("dd", "deviceDetail")).toBeGreaterThan(0);
    expect(score("機細", "機器詳細")).toBeUndefined();
  });

  it("重みの軽い文字に合っても、重い文字に合ったものより下", () => {
    const terms = searchTerms("機器");
    const byName = searchScore(terms, [{ text: "機器詳細", weight: 1 }])!;
    const byPlace = searchScore(terms, [
      { text: "back", weight: 1 },
      { text: "機器詳細", weight: 0.5 },
    ])!;
    expect(byName).toBeGreaterThan(byPlace);
  });
});
