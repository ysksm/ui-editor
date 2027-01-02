import { BUILTIN_NODE_TYPES, checkProject, formatPath, type Node } from "@ui-editor/poc-model";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import {
  actionFieldName,
  actionFieldOf,
  actionPlace,
  fieldLabel,
  fieldOf,
  issueNode,
  issuePlace,
} from "./issue-node";

describe("fieldOf（部品から先の path を項目に丸める）", () => {
  it("部品の項目はそのまま、その下は項目に丸める", () => {
    expect(fieldOf(["id"])).toBe("id");
    expect(fieldOf(["type"])).toBe("type");
    expect(fieldOf(["visible"])).toBe("visible");
    expect(fieldOf(["style"])).toBe("style");
    expect(fieldOf(["style", "color"])).toBe("style");
    expect(fieldOf(["repeat", "each"])).toBe("repeat");
    expect(fieldOf(["events", "click"])).toBe("events.click");
    expect(fieldOf(["events", "click", 0, "params", "deviceId"])).toBe("events.click");
    expect(fieldOf(["events", "click", 0, "onClose", "ok", 1, "to"])).toBe("events.click");
    expect(fieldOf(["props", "text"])).toBe("props.text");
    // props の下の配列・オブジェクトの中は、その props
    expect(fieldOf(["props", "text", "a", 1])).toBe("props.text");
    expect(fieldOf(["props", "rows", 0, "name"])).toBe("props.rows");
  });

  it("表の列・選択肢の行は、見出しと値（値と表示名）だけを行の欄に当てる", () => {
    expect(fieldOf(["props", "columns", 2, "header"])).toBe("props.columns[2].header");
    expect(fieldOf(["props", "columns", 2, "value"])).toBe("props.columns[2].value");
    expect(fieldOf(["props", "options", 0, "value"])).toBe("props.options[0].value");
    expect(fieldOf(["props", "options", 0, "label"])).toBe("props.options[0].label");
    // 行の欄の値の中（オブジェクトで保存されている）も、その行の欄
    expect(fieldOf(["props", "columns", 2, "value", "x"])).toBe("props.columns[2].value");
    // 行のほかのキー・オブジェクトでない行・配列そのものは、配列の項目
    expect(fieldOf(["props", "columns", 2, "width"])).toBe("props.columns");
    expect(fieldOf(["props", "options", 1])).toBe("props.options");
    expect(fieldOf(["props", "options"])).toBe("props.options");
    // 列の「表示名」・選択肢の「見出し」は無い
    expect(fieldOf(["props", "columns", 0, "label"])).toBe("props.columns");
    expect(fieldOf(["props", "options", 0, "header"])).toBe("props.options");
  });

  it("一覧に無いキー・部品そのもの", () => {
    expect(fieldOf(["placeholder"])).toBe("placeholder");
    expect(fieldOf(["props"])).toBe("props");
    expect(fieldOf(["events"])).toBe("events");
    expect(fieldOf([])).toBe("");
  });
});

describe("issueNode（path から画面・部品・項目を読む）", () => {
  const project = loadExample();

  it("部品をたどる path は、その画面・ダイアログと部品と項目", () => {
    const at = issueNode(project, [
      "dialogs",
      0,
      "root",
      "children",
      3,
      "props",
      "options",
      0,
      "label",
    ])!;
    expect(at.container.id).toBe("deviceEdit");
    expect(at.node.id).toBe("status");
    expect(at.field).toBe("props.options[0].label");
    expect(at.rest).toEqual(["props", "options", 0, "label"]);
    // 入れ子の部品
    const edit = issueNode(project, [
      "screens",
      1,
      "root",
      "children",
      1,
      "children",
      0,
      "events",
      "click",
      0,
      "dialog",
    ])!;
    expect([edit.container.id, edit.node.id, edit.field]).toEqual([
      "devices",
      "edit",
      "events.click",
    ]);
    // 根の部品
    const root = issueNode(project, ["dialogs", 1, "root", "id"])!;
    expect([root.container.id, root.node.id, root.field]).toEqual(["deviceDelete", "body", "id"]);
  });

  it("画面・ダイアログそのもの、開いたときのアクション、無い場所は undefined", () => {
    expect(issueNode(project, ["screens", 2, "entity"])).toBeUndefined();
    expect(issueNode(project, ["screens", 2])).toBeUndefined();
    expect(issueNode(project, ["screens", 0, "events", "mount", 0, "to"])).toBeUndefined();
    expect(issueNode(project, ["entities", 0, "fields", 1, "type"])).toBeUndefined();
    expect(issueNode(project, ["screens", 9, "root", "id"])).toBeUndefined();
    expect(issueNode(project, ["screens", 0, "root", "children", 99, "id"])).toBeUndefined();
  });

  it("検証が出す部品の path は、どれも読める（題材を壊して確かめる）", () => {
    const broken = loadExample();
    const detail = broken.screens[2]!.root!;
    detail.children![2]!.props!.text = "{{ record.status";
    detail.children![5]!.props!.columns = "列";
    detail.children![6]!.children![0]!.events!.click![0] = { type: "openDialog", dialog: "nope" };
    (detail.children![1] as Node).style = { color: "{{" };
    (detail.children![3] as Node).type = "Chart";
    broken.dialogs[0]!.root!.children![3]!.props!.options = [{ value: "a", label: "}}" }];
    const errors = checkProject(broken).filter((i) => i.severity === "error");
    expect(errors.map((i) => formatPath(i.path))).toEqual([
      "screens[2].root.children[1].style.color",
      "screens[2].root.children[2].props.text",
      "screens[2].root.children[3].type",
      "screens[2].root.children[5].props.columns",
      "dialogs[0].root.children[3].props.options[0].label",
      "screens[2].root.children[6].children[0].events.click[0].dialog",
    ]);
    expect(
      errors.map((i) => issueNode(broken, i.path)).map((at) => `${at?.node.id} ${at?.field}`),
    ).toEqual([
      "model style",
      "status props.text",
      "ipAddress type",
      "alarms props.columns",
      "status props.options[0].label",
      "delete events.click",
    ]);
  });
});

describe("fieldLabel（部品のパネルの欄の見出し）", () => {
  const node = (type: string): Pick<Node, "type"> => ({ type });

  it("種類ごとの欄の見出し", () => {
    expect(fieldLabel(node("Text"), "props.text")).toBe("文言");
    expect(fieldLabel(node("Button"), "props.label")).toBe("文言");
    for (const type of ["TextInput", "NumberInput", "Select", "Checkbox"])
      expect(fieldLabel(node(type), "props.label")).toBe("ラベル");
    for (const type of ["TextInput", "NumberInput", "Select"]) {
      expect(fieldLabel(node(type), "props.value")).toBe("値");
      expect(fieldLabel(node(type), "props.error")).toBe("エラー");
    }
    expect(fieldLabel(node("Select"), "props.options")).toBe("選択肢");
    expect(fieldLabel(node("Select"), "props.options[0].value")).toBe("選択肢 1 の値");
    expect(fieldLabel(node("Select"), "props.options[2].label")).toBe("選択肢 3 の表示名");
    expect(fieldLabel(node("Checkbox"), "props.checked")).toBe("チェック");
    expect(fieldLabel(node("Button"), "props.disabled")).toBe("無効");
    expect(fieldLabel(node("Button"), "props.requires")).toBe("要る選択");
    expect(fieldLabel(node("Button"), "props.variant")).toBe("見た目の種類");
    expect(fieldLabel(node("Text"), "props.variant")).toBe("見た目の種類");
    expect(fieldLabel(node("Box"), "props.direction")).toBe("並び");
    expect(fieldLabel(node("Box"), "props.gap")).toBe("間隔");
    expect(fieldLabel(node("Table"), "props.rows")).toBe("行");
    expect(fieldLabel(node("Table"), "props.entity")).toBe("行の種類");
    expect(fieldLabel(node("Table"), "props.selectable")).toBe("選択");
    expect(fieldLabel(node("Table"), "props.columns[0].header")).toBe("列 1 の見出し");
    expect(fieldLabel(node("Table"), "props.columns[3].value")).toBe("列 4 の値");
  });

  it("どの種類にもある欄: 部品の id・表示条件・その種類のイベント", () => {
    for (const type of [...BUILTIN_NODE_TYPES, "Chart"]) {
      expect(fieldLabel(node(type), "id")).toBe("部品の id");
      expect(fieldLabel(node(type), "visible")).toBe("表示条件");
    }
    expect(fieldLabel(node("Button"), "events.click")).toBe("押したときのアクション");
    expect(fieldLabel(node("Table"), "events.rowSelect")).toBe("行を選んだときのアクション");
    // その種類が発火しないイベントは、パネルに欄が無い
    expect(fieldLabel(node("Button"), "events.change")).toBeUndefined();
    expect(fieldLabel(node("Chart"), "events.click")).toBeUndefined();
  });

  it("その種類のパネルに欄が無い項目は undefined（場所の名前は formatPath の末尾のまま）", () => {
    expect(fieldLabel(node("Text"), "type")).toBeUndefined();
    expect(fieldLabel(node("Text"), "style")).toBeUndefined();
    expect(fieldLabel(node("Text"), "repeat")).toBeUndefined();
    expect(fieldLabel(node("Text"), "props.value")).toBeUndefined();
    expect(fieldLabel(node("Text"), "props.toString")).toBeUndefined();
    expect(fieldLabel(node("Box"), "props.text")).toBeUndefined();
    expect(fieldLabel(node("Table"), "props.columns")).toBeUndefined();
    expect(fieldLabel(node("Text"), "props.columns[0].value")).toBeUndefined();
    expect(fieldLabel(node("Table"), "props.options[0].label")).toBeUndefined();
    expect(fieldLabel(node("Chart"), "props.text")).toBeUndefined();
    expect(fieldLabel(node("Text"), "")).toBeUndefined();
  });
});

describe("アクションの中の場所（フォームの欄の鍵と呼び名）", () => {
  it("actionFieldOf: 名前ごとに値を持つ項目は名前まで、ほかは項目に丸める", () => {
    expect(actionFieldOf([])).toBe("");
    expect(actionFieldOf(["to"])).toBe("to");
    expect(actionFieldOf(["params", "deviceId"])).toBe("params.deviceId");
    expect(actionFieldOf(["params"])).toBe("params");
    expect(actionFieldOf(["set", "status", 0])).toBe("set.status");
    expect(actionFieldOf(["value", "a", 1])).toBe("value");
    expect(actionFieldOf(["onClose", "ok", 1, "to"])).toBe("onClose");
  });

  it("actionPlace: 何番目の、どの欄か。閉じた後の続きは、その中の場所まで。知らない項目は名前のまま", () => {
    expect(actionPlace([])).toBe("");
    expect(actionPlace([0])).toBe("1 番目");
    expect(actionPlace([1, "params", "deviceId"])).toBe("2 番目（渡す値 deviceId）");
    expect(actionPlace([0, "when"])).toBe("1 番目（条件）");
    expect(actionPlace([2, "onClose", "ok", 0, "set", "status"])).toBe(
      "3 番目（「ok」で閉じたとき 1 番目（変える項目 status））",
    );
    expect(actionFieldName(["onClose", "ok"])).toBe("「ok」で閉じたとき");
    expect(actionFieldName(["extra"])).toBe("extra");
  });
});

describe("issuePlace（検証の結果の行に出す場所）", () => {
  const project = loadExample();

  it("部品をたどる問題は「画面の名前 › 部品の id › 欄の見出し」。添字のパスは title", () => {
    expect(issuePlace(project, ["screens", 2, "root", "children", 2, "props", "text"])).toEqual({
      text: "機器詳細 › status › 文言",
      title: "screens[2].root.children[2].props.text",
    });
    expect(
      issuePlace(project, ["dialogs", 0, "root", "children", 3, "props", "options", 0, "label"]),
    ).toEqual({
      text: "機器の編集 › status › 選択肢 1 の表示名",
      title: "dialogs[0].root.children[3].props.options[0].label",
    });
    // 行き先がフローの遷移でも、場所は名前で出す
    expect(
      issuePlace(project, ["screens", 0, "root", "children", 3, "events", "click", 0]),
    ).toEqual({
      text: "ダッシュボード › toDevices › 押したときのアクション 1 番目",
      title: "screens[0].root.children[3].events.click[0]",
    });
    // アクションの中は、フォームの欄の名前で
    expect(
      issuePlace(project, [
        ...["screens", 0, "root", "children", 3, "events", "click", 0],
        ...["params", "deviceId"],
      ]).text,
    ).toBe("ダッシュボード › toDevices › 押したときのアクション 1 番目（渡す値 deviceId）");
    expect(
      issuePlace(project, ["screens", 1, "root", "children", 2, "props", "columns", 1, "value"])
        .text,
    ).toBe("機器一覧 › table › 列 2 の値");
  });

  it("画面を開いたときのアクションは「画面の名前 › 画面を開いたときのアクション n 番目（欄）」", () => {
    expect(issuePlace(project, ["screens", 0, "events", "mount", 1, "to"])).toEqual({
      text: "ダッシュボード › 画面を開いたときのアクション 2 番目（遷移先）",
      title: "screens[0].events.mount[1].to",
    });
    // 無い画面は、添字のパスのまま
    expect(issuePlace(project, ["screens", 9, "events", "mount", 0])).toEqual({
      text: "screens[9].events.mount[0]",
    });
  });

  it("欄の無い項目は formatPath の末尾のまま", () => {
    expect(issuePlace(project, ["screens", 2, "root", "children", 1, "style", "color"]).text).toBe(
      "機器詳細 › model › style.color",
    );
    expect(issuePlace(project, ["screens", 2, "root", "children", 1, "type"]).text).toBe(
      "機器詳細 › model › type",
    );
    expect(issuePlace(project, ["dialogs", 1, "root"]).text).toBe("削除の確認 › body");
  });

  it("部品をたどらない問題（エンティティ・データ・画面そのもの）は、添字のパスのまま（title なし）", () => {
    expect(issuePlace(project, ["entities", 0, "fields", 1, "type"])).toEqual({
      text: "entities[0].fields[1].type",
    });
    expect(issuePlace(project, ["screens", 2, "entity"])).toEqual({ text: "screens[2].entity" });
    expect(issuePlace(project, ["data", "Device", 0, "name"])).toEqual({
      text: "data.Device[0].name",
    });
    expect(issuePlace(project, [])).toEqual({ text: "(root)" });
  });
});
