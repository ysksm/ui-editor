import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { smallProject } from "../fixture.test-util.js";
import type { Project } from "../schema.js";
import { checkProject } from "../validate.js";
import { findNode } from "../walk.js";
import {
  addStateKey,
  deleteStateKey,
  renameStateKey,
  setStateValue,
  stateKeyProblem,
} from "./state.js";

const apply = (p: Project, recipe: (d: Project) => void) => produce(p, recipe);
const errors = (p: Project) =>
  checkProject(p)
    .filter((i) => i.severity === "error")
    .map((i) => i.message);

/** state を使う部品を足した題材（一覧の表の下に、ボタンと入力欄）。 */
const withUses = () =>
  apply(smallProject(), (d) => {
    d.state = { keyword: "", filter: { status: "online" }, last: 0 };
    d.screens[0]!.root!.children!.push(
      {
        id: "clear",
        type: "Button",
        props: { label: "消す", requires: "filter.status" },
        events: {
          click: [
            { type: "setState", path: "filter.status", value: "" },
            { type: "setState", path: "keyword", value: "{{ state.filter.status }}" },
          ],
        },
      },
      {
        id: "filters",
        type: "Text",
        props: { text: "{{ state.filter.status }}・{{ state.filters }}" },
      },
    );
  });

describe("state の編集操作", () => {
  it("名前の決まり: 識別子・予約語・重複", () => {
    const p = smallProject();
    expect(stateKeyProblem(p, "filter")).toBeUndefined();
    expect(stateKeyProblem(p, "1st")).toMatch(/数字以外で始めて/);
    expect(stateKeyProblem(p, "a.b")).toMatch(/英字・数字・_/);
    expect(stateKeyProblem(p, "selection")).toBe(
      '"selection" は使えません（選んでいるレコードに使う名前です）',
    );
    expect(stateKeyProblem(p, "keyword")).toBe('"keyword" は既にあります');
    expect(stateKeyProblem(p, "keyword", "keyword")).toBeUndefined();
  });

  it("足すと、空いている番号の名前と空の文字列。名前と値を渡してもよい", () => {
    const keys: string[] = [];
    const p = apply(smallProject(), (d) => {
      keys.push(addStateKey(d), addStateKey(d), addStateKey(d, { key: "count", value: 3 }));
    });
    expect(keys).toEqual(["value1", "value2", "count"]);
    expect(p.state).toEqual({ keyword: "", value1: "", value2: "", count: 3 });
    expect(() => apply(p, (d) => void addStateKey(d, { key: "count" }))).toThrow(/既にあります/);
  });

  it("初期値を変える。無い名前は変えられない", () => {
    const p = apply(smallProject(), (d) => setStateValue(d, "keyword", { a: [1] }));
    expect(p.state.keyword).toEqual({ a: [1] });
    expect(() => apply(p, (d) => setStateValue(d, "nope", 1))).toThrow(/"nope" がありません/);
  });

  it("名前を変えると、setState の path とボタンの requires も書き換える（式は変えない）。並びはそのまま", () => {
    const p = apply(withUses(), (d) => renameStateKey(d, "filter", "search"));
    expect(Object.keys(p.state)).toEqual(["keyword", "search", "last"]);
    const clear = findNode(p.screens[0]!.root, "clear")!;
    expect(clear.props!.requires).toBe("search.status");
    expect(clear.events!.click).toEqual([
      { type: "setState", path: "search.status", value: "" },
      { type: "setState", path: "keyword", value: "{{ state.filter.status }}" },
    ]);
    expect(findNode(p.screens[0]!.root, "filters")!.props!.text).toContain("state.filter.status");
    expect(errors(p)).toEqual([]);
    // 似た名前（filters）・予約語の selection.<エンティティ> には触らない
    const q = apply(withUses(), (d) => {
      findNode(d.screens[0]!.root, "clear")!.props!.requires = "selection.Device";
      renameStateKey(d, "last", "sel");
    });
    expect(findNode(q.screens[0]!.root, "clear")!.props!.requires).toBe("selection.Device");
    expect(() => apply(p, (d) => renameStateKey(d, "last", "keyword"))).toThrow(/既にあります/);
    expect(() => apply(p, (d) => renameStateKey(d, "nope", "x"))).toThrow(/がありません/);
    expect(apply(p, (d) => renameStateKey(d, "last", "last"))).toBe(p);
  });

  it("予約語の名前（手書きのファイル）から直すときは、選んでいるレコードを指す所に触らない", () => {
    const p = apply(withUses(), (d) => {
      d.state.selection = {};
      findNode(d.screens[0]!.root, "clear")!.props!.requires = "selection.Device";
      renameStateKey(d, "selection", "chosen");
    });
    expect(Object.keys(p.state)).toContain("chosen");
    expect(findNode(p.screens[0]!.root, "clear")!.props!.requires).toBe("selection.Device");
    expect(errors(p)).toEqual([]);
  });

  it("消すと、使っていた所は残って検証で指摘される", () => {
    const p = apply(withUses(), (d) => deleteStateKey(d, "filter"));
    expect(Object.keys(p.state)).toEqual(["keyword", "last"]);
    expect(errors(p)).toEqual([
      '"filter.status" は selection.<エンティティ> か state のパスで指定してください',
      'state に "filter" がありません',
    ]);
    expect(() => apply(p, (d) => deleteStateKey(d, "filter"))).toThrow(/がありません/);
  });
});
