import {
  ACTION_LABELS,
  findContainer,
  type Action,
  type ActionPlace,
  type ActionType,
  type IssuePath,
  type Project,
} from "@ui-editor/poc-model";
import { useRef, useState, type Ref } from "react";
import { actionFieldName } from "../../state/issue-node";
import { FieldMessage } from "../form/FieldMessage";
import { thenFocus, useFocusHandoff } from "../form/keep-focus";
import { useHeld } from "../form/press-hold";
import { MenuButton } from "../MenuButton";
import { CANCEL_RESULT, dialogResults, kindChoices, newAction } from "./action-kinds";
import { ActionCode } from "./ActionCode";
import { ActionForm } from "./ActionForm";
import { describeAction } from "./describe";
import { problemsUnder, type ActionProblem } from "./field-at";
import { firstRows, trackRows } from "./rows";
import { without } from "./without";

export interface ActionsChange {
  actions: Action[];
  /** 履歴に出す説明。 */
  label: string;
  /** 同じ編集で、一緒に行うこと（アクションが使う state を足すなど）。 */
  also?: ((draft: Project) => void) | undefined;
  /** 強調している行（`own`）の新しい番号。消したら -1、分からなければ（コードで直した）undefined。 */
  own?: number | undefined;
}

const NONE: readonly Action[] = [];

/**
 * アクションの並びの編集（部品のイベント・画面を開いたとき・付随アクション）。
 *
 * 1 行 = 1 つのアクション。行を押すとフォームが開き（1 つの並びで開くのは 1 行）、↑ ↓ で動かし、× で消す。
 * 足すときは、手元にあるもの（表の行・受け取ったレコード）で埋めて、フォームを開く。
 * ダイアログを開くアクションには、閉じた後の続き（onClose）の並びを、段を下げて出す。
 * 並びの全体は「コードで見る」で、保存する形（JSON）のまま見て直せる。
 *
 * 検証のエラーは、閉じている行ではその行の下に、開いている行では欄の下に出す。
 */
export function ActionListEditor({
  project,
  place,
  actions,
  onChange,
  label,
  field,
  problems = [],
  goal,
  own,
  nested = false,
}: {
  project: Project;
  /** アクションを書く場所（使える種類・手元のレコードが決まる）。 */
  place: ActionPlace;
  actions: readonly Action[];
  onChange: (change: ActionsChange) => void;
  /** 読み上げの名前（「押したときのアクション」）。 */
  label: string;
  /** 検証の行から来たときの行き先の印の頭（`events.click`）。行には `[0]`、その欄には `[0].to` を続ける。 */
  field: string;
  /** この並びの検証のエラー（並びから先の場所）。 */
  problems?: readonly ActionProblem[];
  /** 検証の行から来たときの行き先（並びから先の場所）。その行のフォームを開いておく。 */
  goal?: IssuePath | undefined;
  /** 強調する行（フローの遷移のパネルの「この遷移」）。 */
  own?: number | undefined;
  /** 閉じた後の続きの並び（「コードで見る」は、外側の並びにだけ出す）。 */
  nested?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [tracked, setTracked] = useState(() => firstRows(actions));
  const rows = trackRows(tracked, actions);
  if (rows !== tracked) setTracked(rows);
  /** フォームを開いている行の key。 */
  const [open, setOpen] = useState<number | null>(null);
  const [code, setCode] = useState(false);
  const wanted = typeof goal?.[0] === "number" ? goal[0] : undefined;
  const [asked, setAsked] = useState<number | undefined>();
  if (wanted !== asked) {
    setAsked(wanted);
    const key = wanted === undefined ? undefined : rows.keys[wanted];
    if (key !== undefined) {
      setOpen(key);
      setCode(false);
    }
  }

  const rowAt = (i: number) =>
    box.current?.querySelectorAll<HTMLElement>(":scope > ol > li")[Math.min(i, actions.length - 1)];
  const addButton = () =>
    box.current?.querySelector<HTMLElement>(":scope > .action-foot button") ?? null;
  // フォーカスのある行が、外から消えたとき（元に戻す）
  const gone = useFocusHandoff(addButton);

  const step = (i: number, by: -1 | 1, pressed: HTMLElement) => {
    const to = i + by;
    const next = [...actions];
    const [moved, other] = [next[i], next[to]];
    if (!moved || !other) return;
    next[to] = moved;
    next[i] = other;
    // 動いた行の DOM は差し込み直されて、フォーカスを失うことがある
    thenFocus(
      () =>
        onChange({
          actions: next,
          label: "アクションを並べ替え",
          own: own === i ? to : own === to ? i : own,
        }),
      () => pressed,
    );
  };
  const remove = (i: number) =>
    thenFocus(
      () =>
        onChange({
          actions: actions.filter((_, j) => j !== i),
          label: "アクションを削除",
          own: own === i ? -1 : own !== undefined && own > i ? own - 1 : own,
        }),
      // 同じ位置に来た行の × へ（最後の行を消したら、その前の行の ×）。行が無くなったら「＋」へ
      () =>
        (actions.length > 1 &&
          rowAt(i === actions.length - 1 ? i - 1 : i)?.querySelector<HTMLElement>(
            ".action-remove",
          )) ||
        addButton(),
    );
  const add = (type: ActionType) => {
    const made = newAction(project, place, type);
    thenFocus(
      () => {
        setOpen(rows.next);
        onChange({
          actions: [...actions, made.action],
          label: `アクションを追加（${ACTION_LABELS[type]}）`,
          also: made.also,
          own,
        });
      },
      () => {
        const row = [...(box.current?.querySelectorAll(":scope > ol > li") ?? [])].at(-1);
        row?.scrollIntoView?.({ block: "nearest" });
        return (
          row?.querySelector<HTMLElement>(".action-fields [data-field]") ??
          row?.querySelector<HTMLElement>(".action-summary")
        );
      },
    );
  };
  const whole = problems.filter((p) => p.rest.length === 0).map((p) => p.text);

  return (
    <div className="action-list" role="group" aria-label={label} ref={box}>
      <FieldMessage className="event-issues" problem={whole.join("\n") || undefined} />
      {code ? (
        <ActionCode
          label={label}
          actions={actions}
          onChange={(next) => onChange({ actions: next, label: "アクションを変更（コード）" })}
        />
      ) : (
        actions.length > 0 && (
          <ol>
            {actions.map((action, i) => {
              const key = rows.keys[i]!;
              return (
                <ActionRow
                  key={key}
                  rowRef={gone}
                  project={project}
                  place={place}
                  action={action}
                  index={i}
                  last={i === actions.length - 1}
                  open={open === key}
                  own={own === i}
                  field={`${field}[${i}]`}
                  problems={problemsUnder(problems, [i])}
                  goal={goal?.[0] === i ? goal.slice(1) : undefined}
                  onToggle={() => setOpen(open === key ? null : key)}
                  onStep={(by, pressed) => step(i, by, pressed)}
                  onRemove={() => remove(i)}
                  onChange={(next, what, also) =>
                    onChange({
                      actions: actions.map((a, j) => (j === i ? next : a)),
                      label: what,
                      also,
                      own,
                    })
                  }
                />
              );
            })}
          </ol>
        )
      )}
      <div className="action-foot">
        {!code && (
          <MenuButton
            float
            label="＋ アクションを追加"
            name={`${label}を追加`}
            items={kindChoices(project, place).map((k) => ({
              label: k.label,
              group: k.group,
              note: k.unusable ?? k.note,
              disabled: k.unusable !== undefined,
              onSelect: () => add(k.type),
            }))}
          />
        )}
        {!nested && (
          <button
            className="link action-code-toggle"
            aria-pressed={code}
            title="アクションの並びを、保存する形（JSON）のまま見て直す"
            onClick={() => setCode(!code)}
          >
            コードで見る
          </button>
        )}
      </div>
    </div>
  );
}

/** 並びの 1 行: 説明（押すとフォームを開く・閉じる）と ↑ ↓ ×。開いていれば、その下にフォームと、閉じた後の続き。 */
function ActionRow({
  project,
  place,
  action,
  index,
  last,
  open,
  own,
  field,
  problems,
  goal,
  rowRef,
  onToggle,
  onStep,
  onRemove,
  onChange,
}: {
  project: Project;
  place: ActionPlace;
  action: Action;
  index: number;
  last: boolean;
  open: boolean;
  own: boolean;
  field: string;
  /** このアクションの検証のエラー（アクションから先の場所）。 */
  problems: readonly ActionProblem[];
  goal: IssuePath | undefined;
  rowRef: Ref<HTMLLIElement>;
  onToggle: () => void;
  onStep: (by: -1 | 1, pressed: HTMLElement) => void;
  onRemove: () => void;
  onChange: (next: Action, label: string, also?: (draft: Project) => void) => void;
}) {
  const summary = useRef<HTMLButtonElement>(null);
  const formGone = useFocusHandoff(() => summary.current);
  const nth = `${index + 1} 番目`;
  const text = describeAction(
    project,
    action,
    findContainer(project, place.container)?.container.entity,
  );
  // 下の欄の確定で説明の行数が変わると、押しているボタンがずれる。押した場所を離れるまで、前の説明のままにする
  const held = useHeld(() => text);
  const change = (next: Action, also?: (draft: Project) => void) =>
    onChange(next, "アクションを変更", also);
  return (
    <li ref={rowRef} className={own ? "highlight" : undefined}>
      <div className="action-row">
        <button
          ref={summary}
          className="action-summary"
          data-field={field}
          aria-expanded={open}
          title={text}
          onClick={onToggle}
        >
          <span className="action-number">{index + 1}</span>
          <span className="action-text">
            {own && <span className="this-transition">この遷移</span>}
            {held ?? text}
          </span>
        </button>
        <span className="action-buttons">
          {/* 端でも disabled にしない（キーボードで押して端に着いたときに、フォーカスが行き場を失うため） */}
          <button
            className="link"
            data-repeat
            aria-label={`${nth}を上へ`}
            aria-disabled={index === 0}
            onClick={(e) => onStep(-1, e.currentTarget)}
          >
            ↑
          </button>
          <button
            className="link"
            data-repeat
            aria-label={`${nth}を下へ`}
            aria-disabled={last}
            onClick={(e) => onStep(1, e.currentTarget)}
          >
            ↓
          </button>
          <button className="link action-remove" aria-label={`${nth}を削除`} onClick={onRemove}>
            ×
          </button>
        </span>
      </div>
      <FieldMessage
        className="event-issues"
        problem={
          open
            ? undefined
            : problems
                .map(({ rest, text }) => {
                  const where = actionFieldName(rest);
                  return where ? `${where}: ${text}` : text;
                })
                .join("\n") || undefined
        }
      />
      {open && (
        <div className="action-open" ref={formGone}>
          <ActionForm
            project={project}
            place={place}
            action={action}
            label={`${nth}の設定`}
            field={field}
            problems={problems}
            own={own}
            onChange={change}
          />
          {action.type === "openDialog" &&
            dialogResults(project, action.dialog, action.onClose).map((result) => (
              <div className="close-steps" key={result}>
                <h6>
                  「{result}」で閉じたとき
                  {result === CANCEL_RESULT && (
                    <span className="muted small">（戻る・外側を押す・Esc も）</span>
                  )}
                </h6>
                <ActionListEditor
                  nested
                  project={project}
                  place={place}
                  actions={action.onClose?.[result] ?? NONE}
                  label={`「${result}」で閉じたときのアクション`}
                  field={`${field}.onClose.${result}`}
                  problems={problemsUnder(problems, ["onClose", result])}
                  goal={goal?.[0] === "onClose" && goal[1] === result ? goal.slice(2) : undefined}
                  onChange={({ actions, label, also }) => {
                    const { onClose = {}, ...rest } = action;
                    const next =
                      actions.length > 0
                        ? { ...onClose, [result]: actions }
                        : without(onClose, result);
                    onChange(
                      Object.keys(next).length > 0 ? { ...rest, onClose: next } : rest,
                      label,
                      also,
                    );
                  }}
                />
              </div>
            ))}
        </div>
      )}
    </li>
  );
}
