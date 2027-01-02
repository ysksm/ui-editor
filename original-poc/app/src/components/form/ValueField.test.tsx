import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { JsonValue } from "@ui-editor/poc-model";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ValueField, type ValueKind } from "./ValueField";

afterEach(cleanup);

/** 確定した値を持つ親。今の値を返す。 */
function setup(
  kind: ValueKind,
  initial: JsonValue | undefined,
  rest: { empty?: string; problem?: string; required?: boolean } = {},
) {
  let now = initial;
  function Parent() {
    const [value, setValue] = useState(initial);
    now = value;
    return (
      <ValueField
        label="値"
        name="値"
        kind={kind}
        value={value}
        empty={rest.empty}
        required={rest.required}
        message={{ problem: rest.problem, "data-field": "value" }}
        onCommit={setValue}
      >
        <button>×</button>
      </ValueField>
    );
  }
  render(<Parent />);
  return () => now;
}
const field = (name = "値") => screen.getByLabelText<HTMLInputElement>(name);
const type = (value: string, name?: string) => {
  fireEvent.change(field(name), { target: { value } });
  fireEvent.blur(field(name));
};
const choose = (value: string) => fireEvent.change(field(), { target: { value } });
const options = () => [...field().querySelectorAll("option")].map((o) => [o.value, o.textContent]);

describe("ValueField（型のある値を 1 つ入れる欄）", () => {
  it("文字: 打ったまま（数字でも文字列）。式も書ける", () => {
    const value = setup({ type: "string" }, "");
    type("5");
    expect(value()).toBe("5");
    type("{{ state.a }}");
    expect(value()).toBe("{{ state.a }}");
    type("");
    expect(value()).toBe("");
  });

  it("数値: 数値にして保存する。読めない文字は、理由を出して確定しない。式は文字列のまま", () => {
    const value = setup({ type: "number" }, 3);
    type("12.5");
    expect(value()).toBe(12.5);
    type("abc");
    expect(value()).toBe(12.5);
    expect(screen.getByText("数値か、式（{{ }}）を入れてください")).toBeTruthy();
    type("{{ data.Device.length }}");
    expect(value()).toBe("{{ data.Device.length }}");
  });

  it("型の決まっていない値: JSON として読めればその値。数値と紛れる文字列には、引用符を付けて見せる", () => {
    const value = setup({ type: "any" }, "5");
    expect(field().value).toBe('"5"');
    type("5");
    expect(value()).toBe(5);
    type("[1, 2]");
    expect(value()).toEqual([1, 2]);
    type("こんにちは");
    expect(value()).toBe("こんにちは");
  });

  it("型の合わない保存（手書き）は、そのまま見せて注記で知らせる", () => {
    setup({ type: "number" }, "多い");
    expect(field().value).toBe("多い");
    expect(screen.getByText("数値か、式（{{ }}）を入れてください").className).toBe("field-note");
  });

  it("空にできる欄: 空は undefined。必須の印", () => {
    const value = setup({ type: "number" }, 1, { empty: "渡さない", required: true });
    type("");
    expect(value()).toBeUndefined();
    expect(field().placeholder).toBe("渡さない");
    expect(screen.queryByText("数値か、式（{{ }}）を入れてください")).toBeNull();
    expect(screen.getByTitle("必須").textContent).toBe("*");
  });

  it("真偽: いいえ・はい・式で決める。空にできれば、そのぶんも", () => {
    const value = setup({ type: "boolean" }, undefined, { empty: "渡さない" });
    expect(options()).toEqual([
      ["none", "（渡さない）"],
      ["v0", "いいえ（false）"],
      ["v1", "はい（true）"],
      ["expr", "式で決める"],
    ]);
    expect(field().value).toBe("none");
    choose("v1");
    expect(value()).toBe(true);
    choose("expr");
    expect(value()).toBe("{{ true }}");
    expect(document.activeElement).toBe(field("値の式"));
    type("", "値の式");
    expect(value()).toBeUndefined();
    choose("v0");
    expect(value()).toBe(false);
    choose("none");
    expect(value()).toBeUndefined();
  });

  it("列挙: 選べる値に無い値（手書き）も、選ばれている形で見せ、選び直せる", () => {
    const value = setup({ type: "string", choices: ["online", "offline"] }, "broken");
    expect(options()).toEqual([
      ["v0", "online"],
      ["v1", "offline"],
      ["other", "broken"],
      ["expr", "式で決める"],
    ]);
    expect(field().value).toBe("other");
    choose("v1");
    expect(value()).toBe("offline");
    expect(options()).toHaveLength(3);
  });

  it("誤りは、見えている方の欄（選ぶ欄・式の欄）に付く。欄の右に、ボタンを置ける", () => {
    setup({ type: "boolean" }, "{{ nope }}", { problem: "nope は定義されていません" });
    expect(field().getAttribute("aria-invalid")).toBeNull();
    expect(field().dataset.field).toBeUndefined();
    expect(field("値の式").getAttribute("aria-invalid")).toBe("true");
    expect(field("値の式").dataset.field).toBe("value");
    expect(screen.getByRole("button", { name: "×" }).parentElement!.className).toBe("value-row");
  });
});
