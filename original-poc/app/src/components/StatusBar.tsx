import { findContainer, findTransition } from "@ui-editor/poc-model";
import { currentFrame } from "@ui-editor/poc-runtime";
import { entryText } from "../state/history";
import {
  shownApp,
  useEditor,
  useScreenPlace,
  type AutosaveResult,
  type HistoryStep,
} from "../state/store";
import { PANEL_ID, PANEL_TOGGLE_ID, togglePanelFrom } from "./panel/panel-focus";

/**
 * 下端のステータスバー（1 行）。左に全体の状態（検証の件数・ファイル・保存・直前に元に戻したもの）、
 * 右に今のこと（選んでいるもの・プレビューで動いている画面）を出す。操作はヘッダーに置く。
 * プレビューのモードが、そのビューのふだんと違う間は、帯の色を変えて、抜け方を書く。
 */
export function StatusBar() {
  const mode = useEditor((s) =>
    s.view === "screen"
      ? s.running
        ? "running"
        : null
      : s.picking && s.previewOpen
        ? "picking"
        : null,
  );
  return (
    <footer className={mode ? `status-bar ${mode}` : "status-bar"} aria-label="ステータスバー">
      {/* 件数のボタンは左端（欄に打ったまま押した確定で、ほかの文の長さが変わっても、押しているボタンが動かないように） */}
      <IssueCount />
      <FileState />
      <LastStep />
      <SelectionState />
      <PreviewState />
      {mode === "picking" && (
        <span className="status-mode" title="プレビューの中を押すと、その部品を画面ビューで選ぶ">
          部品を選ぶ: 入（Esc で切）
        </span>
      )}
      {mode === "running" && (
        <span className="status-mode" title="中央を押すと、アプリが動く（部品は選ばれない）">
          動かしています（Esc で「選ぶ」に戻る）
        </span>
      )}
    </footer>
  );
}

const clock = (at: number) =>
  new Date(at).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });

/** ファイル名と、保存していない変更があるか（ブラウザへの自動保存の時刻も）。 */
function FileState() {
  const file = useEditor((s) => s.file);
  const dirty = useEditor((s) => s.dirty);
  const autosave = useEditor((s) => s.autosave);
  return (
    <>
      {/* 省略されるのはファイル名だけ（全文は title） */}
      <span
        className="file-name"
        title={
          file
            ? file.handle
              ? `${file.name}（上書き保存できます）`
              : file.name
            : "まだファイルに保存していないプロジェクトです"
        }
      >
        {file?.name ?? "（ファイルなし）"}
      </span>
      <span className="save-state" title={saveTitle(dirty, autosave)}>
        {dirty ? (
          <>
            <span className="dirty" aria-hidden="true">
              ●
            </span>{" "}
            未保存の変更あり
          </>
        ) : (
          "変更なし"
        )}
        {dirty && autosave && (
          <span className={autosave.ok ? "autosave" : "autosave failed"}>
            {autosave.ok ? `自動保存 ${clock(autosave.at)}` : "自動保存できません"}
          </span>
        )}
      </span>
    </>
  );
}

function saveTitle(dirty: boolean, autosave: AutosaveResult | null): string {
  if (!dirty) return "ファイルに保存していない変更はありません";
  const head = "ファイルに保存していない変更があります。";
  if (!autosave) return head;
  return autosave.ok
    ? `${head}ブラウザには ${clock(autosave.at)} に自動で保存したので、閉じても次に開いたときに続きから始められます`
    : `${head}このブラウザでは自動保存に書けないので、閉じると消えます。「保存」でファイルに保存してください`;
}

/** 検証の件数（押すと、下のパネルの「問題」を開く・閉じる）。 */
function IssueCount() {
  const issues = useEditor((s) => s.issues);
  const open = useEditor((s) => s.panelTab === "issues");
  const togglePanel = useEditor((s) => s.togglePanel);
  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.length - errors;
  return (
    <button
      id={PANEL_TOGGLE_ID}
      className={`issues-badge ${errors ? "has-errors" : warnings ? "has-warnings" : ""}`}
      aria-label={`検証: エラー ${errors} 件・警告 ${warnings} 件`}
      aria-expanded={open}
      aria-controls={open ? PANEL_ID : undefined}
      title="検証の結果を、下のパネルに開く・閉じる"
      onClick={(e) => togglePanelFrom(e, () => togglePanel("issues"))}
    >
      エラー {errors}・警告 {warnings}
    </button>
  );
}

/** 直前に元に戻した・やり直したもの（次に編集すると消える）。読み上げのため、置き場所はいつも残す。 */
function LastStep() {
  const step = useEditor((s) => s.lastStep);
  const text = step ? stepText(step) : "";
  return (
    <span className="last-step" aria-live="polite" title={text || undefined}>
      {text}
    </span>
  );
}

function stepText(step: HistoryStep): string {
  const undone = step.dir === "undo";
  if (step.count > 1)
    return undone ? `${step.count} 手前の時点に戻しました` : `${step.count} 手先までやり直しました`;
  return `${undone ? "元に戻しました" : "やり直しました"}: ${entryText(step)}`;
}

/** 今のビューで選んでいるもの。 */
function SelectionState() {
  const project = useEditor((s) => s.project);
  const view = useEditor((s) => s.view);
  const selection = useEditor((s) => s.selection);
  const place = useScreenPlace();
  const name = (id: string) => findContainer(project, id)?.container.name ?? id;
  const text = (): string | undefined => {
    if (view === "screen")
      return place && [name(place.container), ...(place.node ? [place.node] : [])].join(" › ");
    if (view === "flow" && selection?.kind === "container") return name(selection.id);
    if (view === "flow" && selection?.kind === "transition") {
      const t = findTransition(project, selection.key);
      return t && `${name(t.from)} → ${name(t.to)}`;
    }
    if (view === "er" && selection?.kind === "entity") {
      const entity = project.entities.find((e) => e.id === selection.id);
      const field = entity?.fields.find((f) => f.id === selection.field);
      return entity && [entity.name, ...(field ? [field.name] : [])].join(" › ");
    }
    if (view === "data" && selection?.kind === "data") {
      const entity = project.entities.find((e) => e.id === selection.entity);
      return entity && [entity.name, ...(selection.id ? [selection.id] : [])].join(" › ");
    }
    return undefined;
  };
  const shown = text();
  return (
    <span className="status-selection" title={shown && `選んでいるもの: ${shown}`}>
      {shown && (
        <>
          <span className="muted">選択</span> {shown}
        </>
      )}
    </span>
  );
}

/** プレビューで、いま動いている画面・ダイアログ（動かしたアプリが見えていない間は出さない）。 */
function PreviewState() {
  const project = useEditor((s) => s.project);
  const shown = useEditor((s) => {
    const app = shownApp(s);
    return app ? currentFrame(app)?.container : undefined;
  });
  if (shown === undefined) return null;
  const name = findContainer(project, shown)?.container.name ?? shown;
  return (
    <span className="status-preview" title={`プレビューで動いている画面: ${name}`}>
      <span aria-hidden="true">▶</span> {name}
    </span>
  );
}
