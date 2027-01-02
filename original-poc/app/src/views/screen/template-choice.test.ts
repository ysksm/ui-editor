import { describe, expect, it } from "vitest";
import { shownTemplateChoice, showTemplateChoice } from "./template-choice";

describe("テンプレートの選択（描かれている画面ごと）", () => {
  it("置いている間だけ読める。片づけると無くなる", () => {
    expect(shownTemplateChoice("devices")).toBeUndefined();
    const hide = showTemplateChoice("devices", { kind: "list", entity: "Device" });
    expect(shownTemplateChoice("devices")).toEqual({ kind: "list", entity: "Device" });
    // ほかの画面のものは読めない
    expect(shownTemplateChoice("deviceDetail")).toBeUndefined();
    hide();
    expect(shownTemplateChoice("devices")).toBeUndefined();
  });

  it("選び直すと（片づけてから置き直す）、新しいものが読める", () => {
    let hide = showTemplateChoice("devices", { kind: "list", entity: "Device" });
    hide();
    hide = showTemplateChoice("devices", { kind: "detail", entity: "Alarm" });
    expect(shownTemplateChoice("devices")).toEqual({ kind: "detail", entity: "Alarm" });
    hide();
  });

  it("同じ画面を後から描いた実体が置いたものは、前の実体の片づけで消えない", () => {
    const hideOld = showTemplateChoice("devices", { kind: "list", entity: "Device" });
    const hideNew = showTemplateChoice("devices", { kind: "detail", entity: "Device" });
    hideOld();
    expect(shownTemplateChoice("devices")).toEqual({ kind: "detail", entity: "Device" });
    hideNew();
    expect(shownTemplateChoice("devices")).toBeUndefined();
  });
});
