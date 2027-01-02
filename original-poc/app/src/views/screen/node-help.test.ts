import { findContainer, findNode, type Node, type Project } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../../example";
import { openingScope } from "../../expr/scope";
import { nodeHelp, rowHelp } from "./node-help";

const container = (project: Project, id: string) => findContainer(project, id)!.container;
const names = (options: readonly { expression: string }[]) => options.map((o) => o.expression);

/** 一覧の画面の表（題材の機器一覧）。 */
function deviceTable(change: (table: Node) => void = () => {}) {
  const project = structuredClone(loadExample());
  const list = container(project, "devices");
  const table = findNode(list.root, "table")!;
  change(table);
  const help = nodeHelp(project, list, table, {
    scope: openingScope(project, list, {}),
    where: "開いた直後の値",
  });
  return { project, list, table, help, row: rowHelp(project, list, table, help) };
}

describe("nodeHelp / rowHelp: 部品の欄で使える候補と、評価に使う値", () => {
  it("部品の欄: その画面の候補と、真偽の欄に足す条件の形。値は画面を開いた直後のもの", () => {
    const { help } = deviceTable();
    expect(names(help.options)).toContain("data.Device");
    expect(names(help.options).some((e) => e.startsWith("row."))).toBe(false);
    expect(names(help.conditions)).toContain("state.selection.Device != null");
    expect(help.where).toBe("開いた直後の値");
    expect(help.scope!.data).toBeDefined();
  });

  it("表の列の欄: 行の属性を先頭に足し、1 行目の値で評価する", () => {
    const { row, project } = deviceTable();
    expect(names(row.options).slice(0, 2)).toEqual(["row.id", "row.name"]);
    expect(names(row.options)).toEqual(expect.arrayContaining(["index", "data.Device"]));
    expect(row.scope!.row).toEqual((project.data.Device as unknown[])[0]);
    expect(row.where).toBe("表の 1 行目の値");
  });

  it("「行の種類」の無い表でも、1 行目の値が持つ項目を候補にする。行が無ければ空の行", () => {
    const { row } = deviceTable((table) => {
      table.props = { rows: "{{ data.Device.map((d) => ({ 名前: d.name, 型番: d.model })) }}" };
    });
    expect(names(row.options).slice(0, 3)).toEqual(["row.名前", "row.型番", "index"]);
    const none = deviceTable((table) => {
      table.props = {};
    }).row;
    expect(none.scope!.row).toEqual({});
    expect(none.where).toBe("行が無いので、空の行の値");
  });

  it("くり返しの中の部品: その 1 件の名前を先頭に足し、1 件目の値で評価する", () => {
    const project = structuredClone(loadExample());
    const list = container(project, "devices");
    const leaf: Node = { id: "leaf", type: "Text" };
    list.root!.children!.push({
      id: "cards",
      type: "Box",
      repeat: { each: "{{ data.Device }}", as: "device" },
      children: [leaf],
    });
    const opening = { scope: openingScope(project, list, {}), where: "開いた直後の値" };
    const help = nodeHelp(project, list, leaf, opening);
    expect(names(help.options).slice(0, 2)).toEqual(["device", "index"]);
    expect(help.scope!.device).toEqual((project.data.Device as unknown[])[0]);
    expect(help.where).toBe("くり返しの 1 件目の値");
  });

  it("評価に使う値が取れない画面でも、候補は出せる", () => {
    const { project, list, table } = deviceTable();
    const help = nodeHelp(project, list, table, { scope: undefined, where: "" });
    expect(help.scope).toBeUndefined();
    expect(names(rowHelp(project, list, table, help).options)).toContain("row.name");
  });
});
