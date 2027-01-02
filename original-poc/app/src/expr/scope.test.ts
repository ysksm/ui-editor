import { findContainer, type Node } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { nodeScope, openingScope, rowScope } from "./scope";

const project = loadExample();
const container = (id: string) => findContainer(project, id)!.container;

describe("openingScope: 画面を開いた直後の値", () => {
  it("渡したパラメータのレコードが record に入る。渡さなければ null", () => {
    const detail = container("deviceDetail");
    const scope = openingScope(project, detail, { deviceId: "dev-001" })!;
    expect(scope.record).toMatchObject({ id: "dev-001" });
    expect(scope.params).toEqual({ deviceId: "dev-001" });
    expect(openingScope(project, detail, {})!.record).toBeNull();
  });

  it("ダイアログも、それだけを開いた直後の値が取れる", () => {
    const dialog = project.dialogs[0]!;
    expect(openingScope(project, dialog, {})).toBeDefined();
  });
});

describe("rowScope: 表の 1 行目の値", () => {
  it("行の式を評価して、先頭の行を row に入れる。0 件・配列でないものは空の行", () => {
    const scope = { data: { Device: [{ id: "a" }, { id: "b" }], Empty: [] } };
    expect(rowScope("{{ data.Device }}", scope)).toMatchObject({
      scope: { row: { id: "a" }, index: 0, data: scope.data },
      empty: false,
    });
    for (const rows of ["{{ data.Empty }}", "{{ data.Nothing }}", "文字", undefined])
      expect(rowScope(rows, scope)).toMatchObject({ scope: { row: {} }, empty: true });
    expect(rowScope([{ id: "c" }], scope).scope.row).toEqual({ id: "c" });
  });
});

describe("nodeScope: くり返しの中の値", () => {
  const text = (id: string): Node => ({ id, type: "Text" });
  const root: Node = {
    id: "page",
    type: "Box",
    children: [
      text("outside"),
      {
        id: "list",
        type: "Box",
        repeat: { each: "{{ data.Device }}", as: "device" },
        children: [
          {
            id: "inner",
            type: "Box",
            repeat: { each: "{{ device.alarms }}", as: "alarm" },
            children: [text("leaf")],
          },
        ],
      },
    ],
  };
  const scope = { data: { Device: [{ id: "d1", alarms: [{ id: "a1" }] }] } };

  it("自分と親の repeat を、外側から順に先頭の 1 件でたどる", () => {
    expect(nodeScope(root, "leaf", scope)).toMatchObject({
      scope: { device: { id: "d1" }, alarm: { id: "a1" }, index: 0 },
      names: ["device", "alarm"],
      empty: false,
    });
    expect(nodeScope(root, "list", scope).names).toEqual(["device"]);
    expect(nodeScope(root, "leaf", { data: { Device: [] } })).toMatchObject({
      scope: { device: {}, alarm: {} },
      empty: true,
    });
  });

  it("repeat の外・見つからない部品は、渡したスコープのまま", () => {
    for (const id of ["outside", "page", "nothing"])
      expect(nodeScope(root, id, scope)).toEqual({ scope, empty: false, names: [] });
    expect(nodeScope(undefined, "page", scope).scope).toBe(scope);
  });
});
