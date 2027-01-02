import {
  addContainer,
  addField,
  checkProject,
  createEmptyProject,
  deleteField,
  formatIssue,
  formatPath,
  renameContainerId,
  renameEntityId,
  renameField,
  updateEntity,
  updateField,
} from "@ui-editor/poc-model";
import { currentFrame, fireEvent, start, startAt, type RuntimeState } from "@ui-editor/poc-runtime";
import { describe, expect, it } from "vitest";
import { loadExample } from "../example";
import { applyEdit, EMPTY_HISTORY, redo, undo } from "./history";
import {
  baseAfterOperation,
  firstScreen,
  followProject,
  followState,
  previewStale,
  promotionErrors,
  sameData,
  type PreviewLink,
} from "./preview-sync";

const edited = (
  project: ReturnType<typeof loadExample>,
  recipe: Parameters<typeof applyEdit>[3],
  history = EMPTY_HISTORY,
) => applyEdit(project, history, "編集", recipe)!;
/** 機器の型番を 1 つ書き換えた新しいデータ（データビューの編集と同じく、data を丸ごと差し替える）。 */
const withModel = (
  project: ReturnType<typeof loadExample>,
  id: string,
  model: string,
  history = EMPTY_HISTORY,
) =>
  edited(
    project,
    (d) => {
      d.data = {
        ...project.data,
        Device: project.data.Device!.map((r) => (r.id === id ? { ...r, model } : r)),
      };
    },
    history,
  );
const begin = (project: ReturnType<typeof loadExample>): PreviewLink => ({
  runtime: start(project),
  base: project.data,
  untouched: true,
});
/** 区画で一覧へ進み、機器を 1 つ選んで名前を直して保存する（区画のデータが変わる）。 */
function changedInPane(project: ReturnType<typeof loadExample>, link: PreviewLink): PreviewLink {
  let rt = link.runtime!;
  const fire = (node: string, event: string, payload?: unknown) => {
    rt = fireEvent(project, rt, { frameId: currentFrame(rt)!.id, node, event, payload });
  };
  fire("toDevices", "click");
  fire("table", "rowSelect", { row: project.data.Device![2] });
  fire("edit", "click");
  fire("name", "change", { value: "区画で直した名前" });
  fire("save", "click");
  expect(rt.data).not.toBe(link.base);
  return { ...link, runtime: rt, untouched: false };
}
/** 区画の一覧で、もう 1 つ機器を選んで名前を直して保存する（changedInPane の続き）。 */
function renamedAgain(project: ReturnType<typeof loadExample>, runtime: RuntimeState) {
  let rt = runtime;
  const fire = (node: string, event: string, payload?: unknown) => {
    rt = fireEvent(project, rt, { frameId: currentFrame(rt)!.id, node, event, payload });
  };
  fire("table", "rowSelect", { row: project.data.Device![1] });
  fire("edit", "click");
  fire("name", "change", { value: "区画でもう一度直した名前" });
  fire("save", "click");
  expect(rt.data.Device![1]!.name).toBe("区画でもう一度直した名前");
  return rt;
}

describe("区画の実行状態をプロジェクトに追いかけさせる", () => {
  it("区画がデータを変えていなければ、サンプルデータの変更をそのまま取り込む（画面・選択はそのまま）", () => {
    const project = loadExample();
    let link = begin(project);
    const rt = fireEvent(project, link.runtime!, {
      frameId: currentFrame(link.runtime!)!.id,
      node: "toDevices",
      event: "click",
    });
    link = { ...link, runtime: { ...rt, selection: { Device: "dev-003" } }, untouched: false };
    const next = withModel(project, "dev-001", "CS-9000X").project;
    const after = followProject(link, next, project.data);
    expect(after.runtime!.data).toBe(next.data);
    expect(after.base).toBe(next.data);
    expect(after.runtime!.selection).toEqual({ Device: "dev-003" });
    expect(after.runtime!.history).toBe(link.runtime!.history);
    expect(previewStale(next, after.runtime!, after.base)).toBe(false);
  });

  it("データに触れない編集では、何も変えない（同じ物を返す）", () => {
    const project = loadExample();
    const link = begin(project);
    const next = edited(project, (d) => void (d.screens[1]!.name = "機器の一覧")).project;
    expect(next.data).toBe(project.data);
    expect(followProject(link, next, project.data)).toBe(link);
  });

  it("区画もデータを変えていたら、差し替えない（古いことは previewStale で分かる）", () => {
    const project = loadExample();
    const link = changedInPane(project, begin(project));
    const next = withModel(project, "dev-002", "CS-9000Y").project;
    const after = followProject(link, next, project.data);
    expect(after).toBe(link);
    expect(previewStale(next, after.runtime!, after.base)).toBe(true);
  });

  it("昇格（区画のデータをサンプルデータにする）では base を取り直さない。昇格を元に戻しても、区画の変更は残る", () => {
    const project = loadExample();
    const link = changedInPane(project, begin(project));
    const promoted = edited(project, (d) => void (d.data = link.runtime!.data));
    expect(promoted.project.data).toBe(link.runtime!.data);
    let after = followProject(link, promoted.project, project.data);
    // 実行状態も base もそのまま。置き換えられたほうのサンプルデータだけ覚える（昇格を元に戻したことを見分ける）
    expect(after).toEqual({ ...link, prior: project.data });
    expect(after.runtime).toBe(link.runtime);
    expect(after.base).toBe(project.data);
    expect(after.prior).toBe(project.data);
    expect(previewStale(promoted.project, after.runtime!, after.base)).toBe(false);
    // サンプルデータを変えない編集（文言など）では、何も変えない
    const relabeled = edited(
      promoted.project,
      (d) => void (d.screens[0]!.name = "ホーム"),
      promoted.history,
    );
    expect(followProject(after, relabeled.project, promoted.project.data)).toBe(after);

    // 昇格の後に区画で 1 回操作してから（データは変えない）、昇格を元に戻す
    const rt = fireEvent(promoted.project, after.runtime!, {
      frameId: currentFrame(after.runtime!)!.id,
      node: "toDashboard",
      event: "click",
    });
    // データを変えない操作では、base を取り直さない（取り直すと、下の「元に戻す」で区画の変更が黙って消える）
    expect(baseAfterOperation(after, rt, promoted.project.data)).toBe(project.data);
    after = { ...after, runtime: rt };
    const undone = undo(promoted.project, promoted.history)!.project;
    const back = followProject(after, undone, promoted.project.data);
    // 区画のデータ（直した名前）は消えない
    expect(back.runtime!.data).toBe(link.runtime!.data);
    expect(back.runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    // 元に戻したサンプルデータは、区画が始めたときと同じ中身（参照は別）→ 古くなってはいない
    expect(undone.data).not.toBe(project.data);
    expect(back.base).toBe(undone.data);
    expect(previewStale(undone, back.runtime!, back.base)).toBe(false);
  });

  it("昇格の後にサンプルデータを直すと、区画も付いていく（区画の変更はサンプルデータに入っている）。昇格の前まで元に戻すと、区画の変更は残る", () => {
    const project = loadExample();
    const link = changedInPane(project, begin(project));
    const promoted = edited(project, (d) => void (d.data = link.runtime!.data));
    let now = followProject(link, promoted.project, project.data);
    const fixed = withModel(promoted.project, "dev-002", "CS-9000Y", promoted.history);
    now = followProject(now, fixed.project, promoted.project.data);
    expect(now.runtime!.data).toBe(fixed.project.data);
    expect(now.runtime!.data.Device![1]!.model).toBe("CS-9000Y");
    expect(now.runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    // 画面・選択はそのまま。base は昇格の前の中身のまま（下で、昇格の前まで戻ったことが分かるように）
    expect(now.runtime!.history).toBe(link.runtime!.history);
    expect(now.base).toBe(project.data);
    expect(previewStale(fixed.project, now.runtime!, now.base)).toBe(false);

    // 型番の直しを元に戻す → 区画も付いていく（区画で直した名前は、サンプルデータにあるので残る）
    const first = undo(fixed.project, fixed.history)!;
    now = followProject(now, first.project, fixed.project.data);
    expect(now.runtime!.data).toBe(first.project.data);
    expect(now.runtime!.data.Device![1]!.model).toBe("CS-9000");
    expect(now.runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    // 昇格も元に戻す → サンプルデータは元の中身に戻るが、区画の変更は消えない（古いとも扱わない）
    const second = undo(first.project, first.history)!;
    const kept = followProject(now, second.project, first.project.data);
    expect(second.project.data.Device![2]!.name).toBe("エッジルーター 1F");
    expect(kept.runtime!.data).toBe(now.runtime!.data);
    expect(kept.runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    expect(kept.base).toBe(second.project.data);
    expect(previewStale(second.project, kept.runtime!, kept.base)).toBe(false);
  });

  it("サンプルデータが変わった後に（確かめて）昇格し、それを元に戻すと、区画の変更は消えず、古いと知らせる。昇格の後の変更には付いていく", () => {
    const project = loadExample();
    const link = changedInPane(project, begin(project));
    // データビューで直す → 区画は自分の変更を持っているので付いていかない（古い）
    const fixed = withModel(project, "dev-002", "ZZ-1");
    let now = followProject(link, fixed.project, project.data);
    expect(previewStale(fixed.project, now.runtime!, now.base)).toBe(true);
    // 確かめてから昇格する（データビューの直しは無くなる）
    const promoted = edited(fixed.project, (d) => void (d.data = now.runtime!.data), fixed.history);
    now = followProject(now, promoted.project, fixed.project.data);
    expect(now.runtime!.data).toBe(promoted.project.data);
    expect(now.base).toBe(project.data);
    expect(previewStale(promoted.project, now.runtime!, now.base)).toBe(false);

    // 昇格の後にデータビューで直す → 付いていく。元に戻すと、区画も戻る
    const later = withModel(promoted.project, "dev-001", "CS-9000X", promoted.history);
    const followed = followProject(now, later.project, promoted.project.data);
    expect(followed.runtime!.data).toBe(later.project.data);
    const back = undo(later.project, later.history)!;
    now = followProject(followed, back.project, later.project.data);
    expect(now.runtime!.data).toBe(back.project.data);
    expect(now.runtime!.data.Device![2]!.name).toBe("区画で直した名前");

    // 昇格そのものを元に戻す → サンプルデータは ZZ-1 の版に戻る。区画は付いていかない（変更を黙って消さない）
    const undone = undo(back.project, back.history)!;
    expect(undone.project.data.Device![1]!.model).toBe("ZZ-1");
    expect(undone.project.data.Device![2]!.name).toBe("エッジルーター 1F");
    const kept = followProject(now, undone.project, back.project.data);
    expect(kept.runtime!.data.Device![2]!.name).toBe("区画で直した名前");
    expect(kept.runtime!.data.Device![1]!.model).toBe("CS-9000");
    // サンプルデータは、区画が読んだものと違う → 帯で知らせる（次の昇格は確かめる）
    expect(previewStale(undone.project, kept.runtime!, kept.base)).toBe(true);

    // やり直す（昇格）→ また同じ物になり、その後の変更に付いていく
    const again = redo(undone.project, undone.history)!;
    const rejoined = followProject(kept, again.project, undone.project.data);
    expect(rejoined.runtime!.data).toBe(again.project.data);
    expect(previewStale(again.project, rejoined.runtime!, rejoined.base)).toBe(false);
    const more = redo(again.project, again.history)!;
    const last = followProject(rejoined, more.project, again.project.data);
    expect(last.runtime!.data).toBe(more.project.data);
    expect(last.runtime!.data.Device![0]!.model).toBe("CS-9000X");
  });

  it("昇格の後に区画でもう一度データを変えても、古いとは扱わない（区画の変更は、昇格したサンプルデータからのものになる）", () => {
    const project = loadExample();
    const link = changedInPane(project, begin(project));
    const promoted = edited(project, (d) => void (d.data = link.runtime!.data)).project;
    const kept = followProject(link, promoted, project.data);
    const again = renamedAgain(promoted, kept.runtime!);
    const base = baseAfterOperation(kept, again, promoted.data);
    expect(base).toBe(promoted.data);
    expect(previewStale(promoted, again, base)).toBe(false);
    // 取り直さなければ、サンプルデータは変わっていないのに「変わった」と扱ってしまう
    expect(previewStale(promoted, again, kept.base)).toBe(true);
    // 区画が自分だけの変更を持ったので、その後のサンプルデータの変更には付いていかない（帯で知らせる）
    const next = withModel(promoted, "dev-001", "CS-9000X").project;
    const after = followProject({ ...kept, runtime: again, base }, next, promoted.data);
    expect(after.runtime!.data).toBe(again.data);
    expect(previewStale(next, after.runtime!, after.base)).toBe(true);
  });

  it("区画の操作の後の base: サンプルデータそのものを持っていた区画がデータを変えたときだけ、サンプルデータに取り直す", () => {
    const project = loadExample();
    const link = begin(project);
    const moved = fireEvent(project, link.runtime!, {
      frameId: currentFrame(link.runtime!)!.id,
      node: "toDevices",
      event: "click",
    });
    // データを変えていない
    expect(baseAfterOperation(link, moved, project.data)).toBe(project.data);
    // 自分の変更を持っている区画（サンプルデータそのものではない）は、そのまま
    const changed = changedInPane(project, link);
    const next = withModel(project, "dev-001", "CS-9000X").project;
    const again = renamedAgain(next, changed.runtime!);
    expect(baseAfterOperation(changed, again, next.data)).toBe(project.data);
    // 実行状態が無い
    expect(baseAfterOperation({ runtime: null, base: null }, moved, project.data)).toBeNull();
  });

  it("元に戻す・やり直すで、中身が区画のデータと同じになったら、同じ物として扱う（参照だけを合わせる）", () => {
    const project = loadExample();
    const link = changedInPane(project, begin(project));
    // 中身は区画のデータと同じで、参照だけが違う（やり直すは値を複製する）
    const copy = edited(
      project,
      (d) => void (d.data = structuredClone(link.runtime!.data)),
    ).project;
    const after = followProject(link, copy, project.data);
    expect(after.runtime!.data).toBe(copy.data);
    expect(after.base).toBe(project.data);
    expect(previewStale(copy, after.runtime!, after.base)).toBe(false);
  });

  it("最初の画面が無くて始められなかった区画は、画面ができたら自動で始める", () => {
    const empty = createEmptyProject();
    const link = begin(empty);
    expect(currentFrame(link.runtime!)).toBeUndefined();
    const next = edited(empty, (d) => void addContainer(d, "screen")).project;
    const after = followProject(link, next, empty.data);
    expect(currentFrame(after.runtime!)?.container).toBe(next.screens[0]!.id);
    expect(after.untouched).toBe(true);
    // 続けて id を変えても、何も操作していなければ始め直して付いていく
    const renamed = edited(next, (d) => renameContainerId(d, next.screens[0]!.id, "home")).project;
    const followed = followProject(after, renamed, next.data);
    expect(currentFrame(followed.runtime!)?.container).toBe("home");
    // ダイアログだけを足しても始めない（最初の画面はまだ無い）
    const dialogOnly = edited(empty, (d) => void addContainer(d, "dialog")).project;
    expect(followProject(link, dialogOnly, empty.data)).toBe(link);
  });

  it("操作した後の区画・「ここからプレビュー」で始めた区画は、画面が無くなっても勝手に始め直さない", () => {
    const project = loadExample();
    // ダイアログから始めて閉じた（フレームが 1 つも無い）状態でも、編集で最初の画面へ飛ばない
    const closed: PreviewLink = {
      runtime: { ...startAt(project, "deviceDelete", { deviceId: "dev-001" }), dialogs: [] },
      base: project.data,
      untouched: false,
    };
    const next = edited(project, (d) => void (d.screens[1]!.name = "機器の一覧")).project;
    expect(followProject(closed, next, project.data)).toBe(closed);
    // 操作した後に、見ている画面の id を変えた
    const moved: PreviewLink = { ...begin(project), untouched: false };
    const renamed = edited(project, (d) => renameContainerId(d, "dashboard", "home")).project;
    expect(currentFrame(followProject(moved, renamed, project.data).runtime!)?.container).toBe(
      "dashboard",
    );
    // 何も操作していなければ、始め直す
    expect(
      currentFrame(followProject(begin(project), renamed, project.data).runtime!)?.container,
    ).toBe("home");
  });

  it("実行状態が無ければ何もしない", () => {
    const link: PreviewLink = { runtime: null, base: null, untouched: false };
    const project = loadExample();
    expect(followProject(link, project, project.data)).toBe(link);
  });
});

describe("動いているアプリの state を、定義に追いかけさせる", () => {
  const rt = (state: RuntimeState["state"]) => ({ ...start(loadExample()), state });

  it("足した名前は初期値で入れ、消した名前は外す。初期値を変えた名前は、動かして変えていなければ新しい初期値にする", () => {
    const before = { a: 1, b: "x", gone: true };
    const next = { a: 2, b: "y", added: [] };
    expect(followState(rt({ a: 1, b: "打った", gone: false }), before, next).state).toEqual({
      a: 2,
      b: "打った",
      added: [],
    });
  });

  it("定義が変わらなければ・結果が同じなら、同じ物を返す（描き直さない）", () => {
    const state = { a: [1] };
    const now = rt({ a: [1] });
    expect(followState(now, state, state)).toBe(now);
    expect(followState(now, state, { a: [1] })).toBe(now);
  });

  it("初期値は写しで渡す（凍ったプロジェクトの値を、動いているアプリに持たせない）", () => {
    const next = { list: [{ a: 1 }] };
    const got = followState(rt({}), {}, next).state.list;
    expect(got).toEqual(next.list);
    expect(got).not.toBe(next.list);
  });
});

describe("最初の画面", () => {
  it("entry、無ければ先頭の画面。画面が無ければ undefined", () => {
    const project = loadExample();
    expect(firstScreen(project)).toBe("dashboard");
    expect(firstScreen({ ...project, entry: undefined })).toBe("dashboard");
    expect(firstScreen({ ...project, entry: "devices" })).toBe("devices");
    expect(firstScreen({ ...project, entry: "missing" })).toBeUndefined();
    expect(firstScreen(createEmptyProject())).toBeUndefined();
  });
});

describe("昇格で増える検証エラー（区画のデータが今のエンティティの定義に合うか）", () => {
  const texts = (project: ReturnType<typeof loadExample>, data: RuntimeState["data"]) =>
    promotionErrors(project, data).map(formatIssue);

  it("定義を変えていなければ、区画で変えたデータはそのまま昇格できる（空）", () => {
    const project = loadExample();
    const pane = changedInPane(project, begin(project)).runtime!;
    expect(promotionErrors(project, pane.data)).toEqual([]);
    expect(promotionErrors(project, project.data)).toEqual([]);
    // データだけが変わった（データビューの編集。区画に帯が出る場合）も同じ
    const next = withModel(project, "dev-001", "CS-9000X").project;
    expect(previewStale(next, pane, project.data)).toBe(true);
    expect(promotionErrors(next, pane.data)).toEqual([]);
  });

  it("区画が読んだ後に属性の id を変えると、区画のデータは古い属性名のまま: 昇格で増えるエラーを返す", () => {
    const project = loadExample();
    const pane = changedInPane(project, begin(project)).runtime!;
    const next = edited(project, (d) => renameField(d, "Device", "model", "modelName")).project;
    // サンプルデータは新しい名前に移っていて、検証エラーは無い
    expect(next.data.Device![0]).toMatchObject({ modelName: "CS-9000" });
    expect(next.data.Device![0]).not.toHaveProperty("model");
    expect(previewStale(next, pane, project.data)).toBe(true);
    expect(texts(next, pane.data)).toEqual(
      [0, 1, 2, 3, 4].map(
        (i) => `エラー data.Device[${i}].model: Device にフィールド "model" はありません`,
      ),
    );
    // 元に戻せば、区画のデータはまた合う
    expect(promotionErrors(project, pane.data)).toEqual([]);
  });

  it("エンティティの id の変更・属性の削除でも同じ", () => {
    const project = loadExample();
    const pane = changedInPane(project, begin(project)).runtime!;
    const renamed = edited(project, (d) => renameEntityId(d, "Device", "Machine")).project;
    expect(Object.keys(renamed.data)).toEqual(["Machine"]);
    expect(texts(renamed, pane.data)).toEqual([
      'エラー data.Device: エンティティ "Device" がありません',
    ]);
    const removed = edited(project, (d) => deleteField(d, "Device", "firmware")).project;
    expect(texts(removed, pane.data)).toEqual(
      [0, 1, 2, 3, 4].map(
        (i) => `エラー data.Device[${i}].firmware: Device にフィールド "firmware" はありません`,
      ),
    );
  });

  it("サンプルデータの参照が変わらない定義の変更（区画に帯が出ない）でも見つける", () => {
    // 属性を足す → 区画で機器を作る（足した属性が、空の値で入る）→ その属性の id を変える。
    // サンプルデータのレコードにはその属性の値が無いので、id を変えても project.data は書き換わらない
    const project = edited(
      loadExample(),
      (d) => void addField(d, "Device", { id: "note" }),
    ).project;
    let rt = startAt(project, "deviceEdit");
    const fire = (node: string, event: string, payload?: unknown) => {
      rt = fireEvent(project, rt, { frameId: currentFrame(rt)!.id, node, event, payload });
    };
    fire("name", "change", { value: "区画で作った機器" });
    fire("save", "click");
    expect(rt.data.Device).toHaveLength(6);
    expect(rt.data.Device![5]).toMatchObject({ name: "区画で作った機器", note: "" });
    expect(promotionErrors(project, rt.data)).toEqual([]);

    const next = edited(project, (d) => renameField(d, "Device", "note", "memo")).project;
    expect(next.data).toBe(project.data);
    expect(previewStale(next, rt, project.data)).toBe(false);
    expect(texts(next, rt.data)).toEqual([
      'エラー data.Device[5].note: Device にフィールド "note" はありません',
    ]);
  });

  it("データに関わらない定義の変更（名前・並び）では、昇格を止めない", () => {
    const project = loadExample();
    const pane = changedInPane(project, begin(project)).runtime!;
    const next = edited(project, (d) => {
      updateEntity(d, "Device", { name: "装置" });
      updateField(d, "Device", "model", { name: "モデル" });
    }).project;
    expect(next.entities).not.toBe(project.entities);
    expect(promotionErrors(next, pane.data)).toEqual([]);
  });

  it("今のサンプルデータにもある種類のエラーは、その件数までは数えない（レコードの位置がずれても同じ）", () => {
    // 区画でデータを変えた後に、必須の属性を足す: サンプルデータの 5 件とも、その値が無い（区画のデータも同じ 5 件）
    const before = loadExample();
    const pane = changedInPane(before, begin(before)).runtime!;
    const project = edited(
      before,
      (d) => void addField(d, "Device", { id: "serial", required: true }),
    ).project;
    expect(project.data).toBe(before.data);
    expect(promotionErrors(project, pane.data)).toEqual([]);
    // 区画で先頭の機器を消すと、残りのエラーの場所（添字）はずれるが、増えてはいない
    const fewer = { ...pane.data, Device: pane.data.Device!.slice(1) };
    expect(promotionErrors(project, fewer)).toEqual([]);
    // サンプルデータの側で値を入れて直した後は、区画のデータ（値が無いまま）を入れるとエラーが戻る
    const fixed = edited(project, (d) => {
      d.data = {
        ...project.data,
        Device: project.data.Device!.map((r, i) => ({ ...r, serial: `SN-${i}` })),
      };
    }).project;
    expect(texts(fixed, pane.data)).toHaveLength(5);
    expect(texts(fixed, pane.data)[0]).toBe("エラー data.Device[0].serial: 必須の項目です");
    // 同じ種類のエラーでも、今より増えるぶんは返す（区画で作った 6 件目にも値が無い）
    const more = {
      ...pane.data,
      Device: [...pane.data.Device!, { id: "dev-006", name: "6 件目" }],
    };
    expect(texts(project, more)).toEqual(["エラー data.Device[5].serial: 必須の項目です"]);
  });

  it("警告（書式が合わない値など）が増えるだけなら、昇格を止めない", () => {
    const project = loadExample();
    const pane = changedInPane(project, begin(project)).runtime!;
    const odd = {
      ...pane.data,
      Device: pane.data.Device!.map((r, i) => (i === 0 ? { ...r, ipAddress: "not-an-ip" } : r)),
    };
    const issues = checkProject({ ...project, data: odd });
    expect(issues.map((i) => `${i.severity} ${formatPath(i.path)}`)).toEqual([
      "warning data.Device[0].ipAddress",
    ]);
    expect(promotionErrors(project, odd)).toEqual([]);
  });

  it("昇格でほかのエラーが減っても、新しい種類のエラーは見逃さない（全体の件数では比べない）", () => {
    // サンプルデータには「必須の項目です」が 5 件。区画は 1 件まで消していて（1 件）、属性 model の id が変わった（+1 件）
    const before = loadExample();
    const pane = changedInPane(before, begin(before)).runtime!;
    const project = edited(before, (d) => {
      addField(d, "Device", { id: "serial", required: true });
      renameField(d, "Device", "model", "modelName");
    }).project;
    const one = { ...pane.data, Device: pane.data.Device!.slice(4) };
    expect(texts(project, one)).toEqual([
      'エラー data.Device[0].model: Device にフィールド "model" はありません',
    ]);
    // 主キーの重複（文の中に相手の位置が入る）も、位置がずれただけなら同じ種類として扱う
    const dup = edited(before, (d) => {
      d.data = { ...before.data, Device: [...before.data.Device!, { ...before.data.Device![4]! }] };
    }).project;
    const dupErrors = checkProject(dup).filter((i) => i.severity === "error");
    // 機器と、その入れ子（設定 1・メトリクス 3・アラーム 2）の主キーが重複する
    expect(dupErrors).toHaveLength(7);
    expect(formatIssue(dupErrors[0]!)).toBe(
      'エラー data.Device[5].id: 主キー "dev-005" が重複しています（data.Device[4].id と同じ）',
    );
    expect(promotionErrors(dup, { ...dup.data, Device: dup.data.Device!.slice(1) })).toEqual([]);
  });
});

describe("sameData", () => {
  it("JSON の値として同じ中身かを比べる", () => {
    const data = loadExample().data;
    expect(sameData(data, structuredClone(data))).toBe(true);
    expect(sameData(data, { ...data, Device: data.Device!.slice(1) })).toBe(false);
    expect(sameData({ a: 1, b: [1, { c: null }] }, { b: [1, { c: null }], a: 1 })).toBe(true);
    expect(sameData({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(sameData([1, 2], { 0: 1, 1: 2 })).toBe(false);
    expect(sameData(null, {})).toBe(false);
    expect(sameData("1", 1)).toBe(false);
  });
});
