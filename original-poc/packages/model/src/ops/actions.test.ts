import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { smallProject } from "../fixture.test-util.js";
import type { Project, Screen } from "../schema.js";
import { checkProject } from "../validate.js";
import {
  pickedEntity,
  recordIdAt,
  setMountActions,
  statePaths,
  transitionParams,
} from "./actions.js";
import { addContainer } from "./containers.js";
import { findTransition } from "../flow.js";
import { retargetTransition } from "./flow.js";

const apply = (p: Project, recipe: (d: Project) => void) => produce(p, recipe);

const row = { container: "devices", node: "table", event: "rowClick" };
const button = { container: "deviceDetail", node: "btn1", event: "click" };

describe("その場所の手元にあるレコード", () => {
  it("表の行のイベントは、その行", () => {
    expect(recordIdAt(smallProject(), row, "Device")).toBe("{{ event.row.id }}");
    expect(recordIdAt(smallProject(), row, "Alarm")).toBeUndefined();
    expect(pickedEntity(smallProject(), row)).toBe("Device");
    // 受け取るパラメータは、選ばれているレコードではない
    expect(pickedEntity(smallProject(), button)).toBeUndefined();
  });

  it("受け取るパラメータ。無ければ、同じ画面の表で選んでいる行", () => {
    expect(recordIdAt(smallProject(), button, "Device")).toBe("{{ params.deviceId }}");
    const p = apply(smallProject(), (d) => {
      const page = d.screens[0]!.root!;
      page.children!.push({ id: "go", type: "Button" });
    });
    const go = { container: "devices", node: "go", event: "click" };
    expect(recordIdAt(p, go, "Device")).toBeUndefined();
    const q = apply(p, (d) => void (d.screens[0]!.root!.children![0]!.props!.selectable = true));
    expect(recordIdAt(q, go, "Device")).toBe("{{ state.selection.Device?.id }}");
    // 要る選択のあるボタンは、受け取るパラメータより、その選択
    const r = apply(q, (d) => {
      d.screens[0]!.params = { deviceId: { type: "ref", entity: "Device" } };
      d.screens[0]!.root!.children![1]!.props = { requires: "selection.Device" };
    });
    expect(recordIdAt(r, go, "Device")).toBe("{{ state.selection.Device?.id }}");
    expect(pickedEntity(r, go)).toBe("Device");
    expect(recordIdAt(r, { ...go, node: undefined, event: "mount" }, "Device")).toBe(
      "{{ params.deviceId }}",
    );
  });
});

describe("遷移先へ渡す値", () => {
  it("もうある値は残し、遷移先に無い名前は外し、足りない ref を埋める", () => {
    const p = smallProject();
    expect(transitionParams(p, row, "deviceDetail")).toEqual({ deviceId: "{{ event.row.id }}" });
    expect(transitionParams(p, row, "deviceDetail", { deviceId: "dev-001", old: 1 })).toEqual({
      deviceId: "dev-001",
    });
    expect(transitionParams(p, button, "devices", { deviceId: "dev-001" })).toBeUndefined();
  });

  it("行は 1 件なので、同じエンティティを受け取るパラメータが 2 つあっても、渡すのは 1 つ", () => {
    const p = apply(smallProject(), (d) => {
      const c = d.screens[1]!;
      c.params = {
        left: { type: "ref", entity: "Device" },
        right: { type: "ref", entity: "Device" },
      };
    });
    expect(transitionParams(p, row, "deviceDetail")).toEqual({ left: "{{ event.row.id }}" });
  });

  it("遷移先を変えると、受け取れない値は外れ、戻すとまた埋まる", () => {
    const key = "devices:table:rowClick:0";
    const p = apply(smallProject(), (d) => {
      addContainer(d, "screen", { id: "home", name: "ホーム" });
      retargetTransition(d, key, "home");
    });
    expect(findTransition(p, key)).toMatchObject({ to: "home", params: undefined });
    expect(checkProject(p).filter((i) => i.severity === "error")).toEqual([]);
    const q = apply(p, (d) => retargetTransition(d, key, "deviceDetail"));
    expect(findTransition(q, key)!.params).toEqual({ deviceId: "{{ event.row.id }}" });
  });
});

describe("画面を開いたときのアクション", () => {
  it("置き換える。空にすると消える。ダイアログには無い", () => {
    const p = apply(smallProject(), (d) =>
      setMountActions(d, "devices", [{ type: "setState", path: "keyword", value: "" }]),
    );
    expect((p.screens[0] as Screen).events).toEqual({
      mount: [{ type: "setState", path: "keyword", value: "" }],
    });
    expect("events" in apply(p, (d) => setMountActions(d, "devices", [])).screens[0]!).toBe(false);
    expect(() => apply(p, (d) => setMountActions(d, "deviceDelete", []))).toThrow("画面だけ");
  });
});

describe("書ける state の場所", () => {
  it("まとまりの中も出す。予約語と、識別子でない名前は出さない", () => {
    const p = apply(smallProject(), (d) => {
      d.state = {
        keyword: "",
        filter: { status: "online", "a-b": 1, range: { from: 1 } },
        tags: ["x"],
        selection: null,
      };
    });
    expect(statePaths(p)).toEqual([
      { path: "keyword", value: "" },
      { path: "filter", value: { status: "online", "a-b": 1, range: { from: 1 } } },
      { path: "filter.status", value: "online" },
      { path: "filter.range", value: { from: 1 } },
      { path: "filter.range.from", value: 1 },
      { path: "tags", value: ["x"] },
    ]);
  });
});
