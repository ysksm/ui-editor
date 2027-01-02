import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useLayoutEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadExample } from "../../example";
import { createEditorStore, EditorContext, useEditor } from "../../state/store";
import { BindingInput } from "./BindingInput";
import { CommitInput } from "./CommitInput";
import { FieldMessage } from "./FieldMessage";

afterEach(cleanup);

/** 確定した値を持つ親（ストアの代わり）。 */
function Field({
  initial = "編集",
  validate,
  onCommit,
}: {
  initial?: string;
  validate?: (value: string) => string | undefined;
  onCommit?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <CommitInput
      aria-label="文言"
      value={value}
      validate={validate}
      onCommit={(v) => {
        onCommit?.(v);
        setValue(v);
      }}
    />
  );
}

const input = () => screen.getByLabelText("文言") as HTMLInputElement;
const type = (value: string) => {
  input().focus();
  fireEvent.change(input(), { target: { value } });
};
const onlyLetters = (v: string) => (/^[a-z]+$/.test(v) ? undefined : "英字にしてください");

describe("CommitInput", () => {
  it("Enter で確定してフォーカスを外す（確定は 1 回だけ）。フォーカスを外しても確定する", () => {
    const onCommit = vi.fn();
    render(<Field onCommit={onCommit} />);
    type("編集する");
    expect(input().getAttribute("data-draft")).toBe("dirty");
    expect(onCommit).not.toHaveBeenCalled();
    // 続きの keypress は止める（確定が開いた確認の「やめる」を、同じ Enter が押さないように）
    expect(fireEvent.keyDown(input(), { key: "Enter" })).toBe(false);
    expect(onCommit.mock.calls).toEqual([["編集する"]]);
    expect(document.activeElement).not.toBe(input());
    expect(input().getAttribute("data-draft")).toBe("clean");

    type("直す");
    fireEvent.blur(input());
    expect(onCommit.mock.calls).toEqual([["編集する"], ["直す"]]);
    // 変えていなければ確定しない
    fireEvent.blur(input());
    expect(onCommit).toHaveBeenCalledTimes(2);
  });

  it("Escape は打ちかけを捨てる", () => {
    const onCommit = vi.fn();
    render(<Field onCommit={onCommit} />);
    type("編集する");
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(input().value).toBe("編集");
    expect(input().getAttribute("data-draft")).toBe("clean");
    fireEvent.blur(input());
    expect(onCommit).not.toHaveBeenCalled();
  });

  // 変換を確定する Enter・取り消す Escape は IME のもの。isComposing が立つブラウザと、
  // keyCode 229 だけが届くブラウザ（Safari の確定の Enter）の両方を別々に確かめる
  it.each([
    ["isComposing", { isComposing: true }],
    ["keyCode 229", { keyCode: 229 }],
  ])("変換中の Enter / Escape（%s）では、確定も取り消しもしない", (_, composing) => {
    const onCommit = vi.fn();
    render(<Field onCommit={onCommit} />);
    type("編集機器を");
    fireEvent.keyDown(input(), { key: "Enter", ...composing });
    expect(onCommit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe("編集機器を");
    fireEvent.keyDown(input(), { key: "Escape", ...composing });
    expect(input().value).toBe("編集機器を");
    // 変換が終わった後の Enter は確定する
    fireEvent.keyDown(input(), { key: "Enter", keyCode: 13 });
    expect(onCommit.mock.calls).toEqual([["編集機器を"]]);
  });

  it("validate で弾いた値は欄に残して理由を出す。Enter ではフォーカスも残る", () => {
    const onCommit = vi.fn();
    render(<Field initial="edit" validate={onlyLetters} onCommit={onCommit} />);
    type("1button");
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(onCommit).not.toHaveBeenCalled();
    expect(input().value).toBe("1button");
    expect(screen.getByText("英字にしてください")).toBeTruthy();
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(input().getAttribute("data-draft")).toBe("dirty");
    expect(document.activeElement).toBe(input());

    // そのままフォーカスを外しても、誤った値は確定しない（欄には残る）
    fireEvent.blur(input());
    expect(onCommit).not.toHaveBeenCalled();
    expect(input().value).toBe("1button");
    expect(screen.getByText("英字にしてください")).toBeTruthy();

    // 打ち直して直ったら理由が消え、確定できる
    fireEvent.change(input(), { target: { value: "button" } });
    expect(screen.queryByText("英字にしてください")).toBeNull();
    expect(input().getAttribute("aria-invalid")).toBeNull();
    fireEvent.blur(input());
    expect(onCommit.mock.calls).toEqual([["button"]]);
  });

  it("弾かれた値は Escape で元の値に戻る", () => {
    render(<Field initial="edit" validate={onlyLetters} />);
    type("1button");
    fireEvent.blur(input());
    expect(screen.getByText("英字にしてください")).toBeTruthy();
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(input().value).toBe("edit");
    expect(screen.queryByText("英字にしてください")).toBeNull();
    expect(input().getAttribute("data-draft")).toBe("clean");
  });

  it("保存されている値が外から変わったら、打ちかけと理由を捨てる", () => {
    const view = render(
      <CommitInput aria-label="文言" value="edit" validate={onlyLetters} onCommit={() => {}} />,
    );
    type("1button");
    fireEvent.blur(input());
    expect(screen.getByText("英字にしてください")).toBeTruthy();
    view.rerender(
      <CommitInput aria-label="文言" value="save" validate={onlyLetters} onCommit={() => {}} />,
    );
    expect(input().value).toBe("save");
    expect(screen.queryByText("英字にしてください")).toBeNull();
  });

  // 元に戻す・やり直すの直後に次のキーが届いても、欄が打ちかけに見えないこと。
  // 後から合わせ直す作りだと、古い値のまま 1 回画面に出る（その間の Cmd+Z がブラウザに回り、Tab や保存で古い値が確定し直される）
  it("保存されている値が外から変わったら、最初に画面へ出る時点で新しい値・確定済みになっている", () => {
    const onCommit = vi.fn();
    // 画面に出た（コミットされた）欄の状態を、出るたびに記録する
    const shown: string[] = [];
    function Watched({ value }: { value: string }) {
      useLayoutEffect(() => {
        shown.push(`${input().value} / ${input().getAttribute("data-draft")}`);
      });
      return <CommitInput aria-label="文言" value={value} onCommit={onCommit} />;
    }
    const view = render(<Watched value="編集ABCD" />);
    input().focus();
    // 元に戻す（フォーカスは欄に残ったまま、保存されている値だけが変わる）
    view.rerender(<Watched value="編集ABC" />);
    expect(shown).toEqual(["編集ABCD / clean", "編集ABC / clean"]);
    // 続けてフォーカスを外しても、戻す前の値を確定し直さない
    fireEvent.blur(input());
    expect(onCommit).not.toHaveBeenCalled();

    // 弾かれて残っていた値と理由も、同じ時点で消える
    shown.length = 0;
    cleanup();
    function WatchedId({ value }: { value: string }) {
      useLayoutEffect(() => {
        shown.push(
          `${input().value} / ${input().getAttribute("data-draft")} / ${screen.queryByText("英字にしてください") ? "理由あり" : "理由なし"}`,
        );
      });
      return (
        <CommitInput aria-label="文言" value={value} validate={onlyLetters} onCommit={onCommit} />
      );
    }
    const second = render(<WatchedId value="edit" />);
    type("1button");
    fireEvent.blur(input());
    expect(input().value).toBe("1button");
    expect(screen.getByText("英字にしてください")).toBeTruthy();
    shown.length = 0;
    second.rerender(<WatchedId value="save" />);
    expect(shown).toEqual(["save / clean / 理由なし"]);
  });

  it("settle: 確定の後、欄を保存値の表示に合わせる（書き方だけが違う文字を確定しても、打った文字と打ちかけの印を残さない）", () => {
    const onCommit = vi.fn();
    function Host() {
      const [value, setValue] = useState("2rem");
      return (
        <CommitInput
          aria-label="文言"
          value={value}
          settle
          onCommit={(v) => {
            onCommit(v);
            setValue(v.trim());
          }}
        />
      );
    }
    render(<Host />);
    type("2rem ");
    expect(input().getAttribute("data-draft")).toBe("dirty");
    fireEvent.keyDown(input(), { key: "Enter" });
    // 確定には打った文字のまま渡す（型へ直すのは呼ぶ側。ここでは保存値は変わらない）
    expect(onCommit.mock.calls).toEqual([["2rem "]]);
    expect(input().value).toBe("2rem");
    expect(input().getAttribute("data-draft")).toBe("clean");
    // フォーカスを外したときも同じ
    type(" 2rem");
    fireEvent.blur(input());
    expect(input().value).toBe("2rem");
    expect(input().getAttribute("data-draft")).toBe("clean");
    // 値が変わる確定は今までどおり
    type(" 3rem ");
    fireEvent.blur(input());
    expect(onCommit.mock.calls.at(-1)).toEqual([" 3rem "]);
    expect(input().value).toBe("3rem");
    expect(input().getAttribute("data-draft")).toBe("clean");
    // 弾かれた値は、打った文字のまま残す
    cleanup();
    render(
      <CommitInput aria-label="文言" value="a" settle validate={onlyLetters} onCommit={onCommit} />,
    );
    type("1");
    fireEvent.blur(input());
    expect(input().value).toBe("1");
    expect(screen.getByText("英字にしてください")).toBeTruthy();
  });

  it("settle が無い欄は今までどおり（保存値が変わらない確定では、打った文字が残る）", () => {
    const onCommit = vi.fn();
    render(<CommitInput aria-label="文言" value="2rem" onCommit={onCommit} />);
    type("2rem ");
    fireEvent.blur(input());
    expect(onCommit.mock.calls).toEqual([["2rem "]]);
    expect(input().value).toBe("2rem ");
    expect(input().getAttribute("data-draft")).toBe("dirty");
  });

  it("rows を渡すと複数行の欄: Enter は改行（確定しない）、⌘/Ctrl+Enter・フォーカスを外すと確定、Escape で戻す", () => {
    const commit = vi.fn();
    render(<CommitInput aria-label="文言" rows={5} value="a" onCommit={commit} />);
    const area = () => screen.getByLabelText<HTMLTextAreaElement>("文言");
    expect(area().tagName).toBe("TEXTAREA");
    expect(area().rows).toBe(5);
    expect(area().getAttribute("data-draft")).toBe("clean");
    area().focus();
    fireEvent.change(area(), { target: { value: "a\nb" } });
    expect(area().getAttribute("data-draft")).toBe("dirty");
    // 既定の動き（改行）を止めない
    expect(fireEvent.keyDown(area(), { key: "Enter" })).toBe(true);
    expect(commit).not.toHaveBeenCalled();
    fireEvent.keyDown(area(), { key: "Enter", metaKey: true });
    expect(commit.mock.calls).toEqual([["a\nb"]]);
    area().focus();
    fireEvent.change(area(), { target: { value: "c" } });
    fireEvent.keyDown(area(), { key: "Escape" });
    expect(area().value).toBe("a");
    fireEvent.change(area(), { target: { value: "d" } });
    fireEvent.keyDown(area(), { key: "Enter", ctrlKey: true });
    expect(commit.mock.calls.at(-1)).toEqual(["d"]);
  });

  it("渡した onKeyDown も呼ぶ", () => {
    const onKeyDown = vi.fn();
    render(<CommitInput aria-label="文言" value="a" onCommit={() => {}} onKeyDown={onKeyDown} />);
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });
});

describe("欄の下に出す文（problem・note）", () => {
  const field = (props: { problem?: string; note?: string }) => (
    <CommitInput
      aria-label="文言"
      value="edit"
      validate={onlyLetters}
      onCommit={() => {}}
      {...props}
    />
  );

  it("note は弱い文（span.field-note）。欄は aria-invalid にならない", () => {
    render(field({ note: "式ではないので、いつも表示されます" }));
    const note = screen.getByText("式ではないので、いつも表示されます");
    expect(note.className).toBe("field-note");
    expect(note.parentElement).toBe(input().parentElement);
    expect(input().getAttribute("aria-invalid")).toBeNull();
  });

  it("problem は強い文（span.field-error）で、出ている間は欄が aria-invalid。note より先", () => {
    render(field({ problem: "`{{` が閉じられていません", note: "注記" }));
    expect(screen.getByText("`{{` が閉じられていません").className).toBe("field-error");
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByText("注記")).toBeNull();
  });

  it("打ちかけが弾かれた理由が出ている間は、それだけを出す（直ったら problem に戻る）", () => {
    render(field({ problem: "確定した値の誤り", note: "注記" }));
    type("1button");
    fireEvent.blur(input());
    expect(screen.getByText("英字にしてください")).toBeTruthy();
    expect(screen.queryByText("確定した値の誤り")).toBeNull();
    expect(screen.queryByText("注記")).toBeNull();
    expect(document.querySelectorAll(".field-error, .field-note")).toHaveLength(1);
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(screen.queryByText("英字にしてください")).toBeNull();
    expect(screen.getByText("確定した値の誤り")).toBeTruthy();
    expect(input().getAttribute("aria-invalid")).toBe("true");
  });

  it("note にはボタンを置ける", () => {
    const fix = vi.fn();
    render(
      <CommitInput
        aria-label="値"
        value="5"
        onCommit={() => {}}
        note={
          <>
            文字列で保存されています <button onClick={fix}>直す</button>
          </>
        }
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "直す" }));
    expect(fix).toHaveBeenCalledTimes(1);
  });

  it("BindingInput は validate・problem・note を通す（title は保存値の全文のまま）", () => {
    const onCommit = vi.fn();
    render(
      <BindingInput
        aria-label="無効の式"
        value="{{ false }}"
        validate={(v) => (v === "" || v.includes("{{") ? undefined : "式は {{ }} で囲んでください")}
        note="注記"
        onCommit={onCommit}
      />,
    );
    const el = screen.getByLabelText("無効の式") as HTMLInputElement;
    expect(el.title).toBe("{{ false }}");
    expect(screen.getByText("注記").className).toBe("field-note");
    fireEvent.change(el, { target: { value: "state.busy" } });
    fireEvent.blur(el);
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByText("式は {{ }} で囲んでください")).toBeTruthy();
    expect(screen.queryByText("注記")).toBeNull();
    expect(el.value).toBe("state.busy");
  });

  it("FieldMessage（select・チェックボックスの欄用）: problem は p.field-error、note は p.field-note、どちらか 1 つ", () => {
    const view = render(<FieldMessage note="行の種類を選ぶと、行を選べるようになります" />);
    const note = screen.getByText("行の種類を選ぶと、行を選べるようになります");
    expect(note.tagName).toBe("P");
    expect(note.className).toBe("field-note");
    view.rerender(<FieldMessage problem="誤り" note="注記" />);
    expect(screen.getByText("誤り").tagName).toBe("P");
    expect(screen.getByText("誤り").className).toBe("field-error");
    expect(screen.queryByText("注記")).toBeNull();
    view.rerender(<FieldMessage />);
    expect(view.container.innerHTML).toBe("");
  });
});

describe("弾かれた下書きを持ったまま欄が消えるとき", () => {
  const NAME = loadExample().name;
  /**
   * 欄を出したり消したりする親。`show`（部品の選び直し・ビューの切り替えの代わり）が偽か、
   * プロジェクトの名前が変わったら（削除・新規・開くの代わり。プロジェクトの変更と同じ描画で消える）、欄を外す。
   */
  function Host({ show }: { show: boolean }) {
    const name = useEditor((s) => s.project.name);
    // プロジェクトが変わったら描き直す（パネルと同じ）
    useEditor((s) => s.project);
    return show && name === NAME ? (
      <CommitInput aria-label="部品の id" value="edit" validate={onlyLetters} onCommit={() => {}} />
    ) : (
      <p>別の部品</p>
    );
  }
  const setup = (strict = false) => {
    const store = createEditorStore({ project: loadExample() });
    const wrap = (show: boolean) => {
      const tree = (
        <EditorContext.Provider value={store}>
          <Host show={show} />
        </EditorContext.Provider>
      );
      return strict ? <StrictMode>{tree}</StrictMode> : tree;
    };
    const view = render(wrap(true));
    /** お知らせが変わった回数（出た・消えた）。 */
    const notices: unknown[] = [];
    store.subscribe((s, prev) => void (s.notice !== prev.notice && notices.push(s.notice)));
    return { store, notices, hide: () => view.rerender(wrap(false)) };
  };
  const el = () => screen.getByLabelText("部品の id") as HTMLInputElement;
  const reject = () => {
    el().focus();
    fireEvent.change(el(), { target: { value: "1button" } });
    fireEvent.blur(el());
    expect(screen.getByText("英字にしてください")).toBeTruthy();
  };
  const NOTICE = {
    kind: "error",
    text: "部品の id: 英字にしてください（変更していません）",
    about: "project",
  };

  it("プロジェクトが変わらずに欄だけが消えたら、お知らせに欄の名前と理由を出す（次の編集で消える印つき）", () => {
    const { store, notices, hide } = setup();
    reject();
    expect(store.getState().notice).toBeNull();
    hide();
    expect(store.getState().notice).toEqual(NOTICE);
    expect(notices).toHaveLength(1);
    // 次の編集で消える
    act(() => void store.getState().edit("説明を変更", (d) => void (d.description = "x")));
    expect(store.getState().notice).toBeNull();
  });

  it("フォーカスが外れただけで欄が残る間は、お知らせを出さない（理由は欄の下で読める）", () => {
    const { store } = setup();
    reject();
    expect(store.getState().notice).toBeNull();
  });

  it("理由が出ていない欄（確定済み・打ちかけを Escape で戻した・直した）が消えても、お知らせは出さない", () => {
    const a = setup();
    a.hide();
    expect(a.store.getState().notice).toBeNull();
    cleanup();

    const b = setup();
    reject();
    fireEvent.keyDown(el(), { key: "Escape" });
    b.hide();
    expect(b.store.getState().notice).toBeNull();
    cleanup();

    const c = setup();
    reject();
    fireEvent.change(el(), { target: { value: "button" } });
    c.hide();
    expect(c.store.getState().notice).toBeNull();
  });

  it("プロジェクトの変更で欄が消えたとき（新規・開く）は出さず、その操作のお知らせを残す", () => {
    const { store, notices } = setup();
    reject();
    // 「新規」と同じ順: プロジェクトを入れ替えて、すぐお知らせを出す。その描画で欄が消える
    act(() => {
      store.getState().replaceProject({ ...loadExample(), name: "無題のプロジェクト" }, null);
      store.getState().setNotice({ kind: "info", text: "新しいプロジェクトを作りました" });
    });
    expect(screen.queryByLabelText("部品の id")).toBeNull();
    expect(store.getState().notice).toEqual({
      kind: "info",
      text: "新しいプロジェクトを作りました",
    });
    expect(notices).toHaveLength(1);
  });

  it("プロジェクトの編集で欄が消えたとき（部品の削除・元に戻す）も、お知らせを出さない", () => {
    const { store, notices } = setup();
    reject();
    act(() => void store.getState().edit("名前を変更", (d) => void (d.name = "別の名前")));
    expect(screen.queryByLabelText("部品の id")).toBeNull();
    expect(store.getState().notice).toBeNull();
    expect(notices).toHaveLength(0);
  });

  it("理由を出したまま別の編集があっても（欄は残る）、その後に欄だけが消えたらお知らせを出す", () => {
    const { store, hide } = setup();
    reject();
    act(() => void store.getState().edit("説明を変更", (d) => void (d.description = "x")));
    expect(screen.getByText("英字にしてください")).toBeTruthy();
    hide();
    expect(store.getState().notice).toEqual(NOTICE);
  });

  it("StrictMode（開発時の mount → cleanup → mount）でも、出すのは欄が本当に消えたときの 1 回だけ", () => {
    const { store, notices, hide } = setup(true);
    reject();
    expect(notices).toHaveLength(0);
    hide();
    expect(store.getState().notice).toEqual(NOTICE);
    expect(notices).toHaveLength(1);
  });

  it("欄に名前（aria-label）が無ければ、理由だけを出す", () => {
    const store = createEditorStore({ project: loadExample() });
    const view = render(
      <EditorContext.Provider value={store}>
        <CommitInput placeholder="id" value="edit" validate={onlyLetters} onCommit={() => {}} />
      </EditorContext.Provider>,
    );
    const input = screen.getByPlaceholderText("id");
    fireEvent.change(input, { target: { value: "1button" } });
    fireEvent.blur(input);
    view.unmount();
    expect(store.getState().notice?.text).toBe("英字にしてください（変更していません）");
  });

  it("ストアが無い（Provider なし）ときは何もしない", () => {
    const view = render(
      <CommitInput
        aria-label="部品の id"
        value="edit"
        validate={onlyLetters}
        onCommit={() => {}}
      />,
    );
    reject();
    expect(() => view.unmount()).not.toThrow();
  });
});
