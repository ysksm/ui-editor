import {
  moveNode,
  NODE_EVENTS,
  nodeIdProblem,
  renameNodeId,
  updateNode,
  type BuiltinNodeType,
  type Container,
  type JsonValue,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import { useCallback, useContext, useId, useMemo, useRef, type ReactNode } from "react";
import { ActionListEditor } from "../../components/actions/ActionListEditor";
import { BindingInput } from "../../components/form/BindingInput";
import { CommitInput } from "../../components/form/CommitInput";
import { ExprHelpContext } from "../../components/form/expr-help";
import { fieldControl, useFieldGoal } from "../../components/form/field-goal";
import { FieldMessage } from "../../components/form/FieldMessage";
import {
  emptiedThenFocus,
  enterThenFocus,
  removeRowThenFocus,
  thenFocus,
  useFocusHandoff,
} from "../../components/form/keep-focus";
import { boxOf, useHeld } from "../../components/form/press-hold";
import { fieldLabel, fieldOf } from "../../state/issue-node";
import { sectionOf, type NodeSection } from "../../state/panel-sections";
import { useEditor } from "../../state/store";
import { applyMove, canStep, moveChoices, moveLabel, type MoveKind } from "./move-node";
import { eventMessage, fieldMessage, placeChecks, slotOf, type NodeCheck } from "./node-check";
import { rowHelp } from "./node-help";
import { NodeTransitions } from "./NodeTransitions";
import { changedFrom, defaultOf } from "./prop-defaults";
import { propHint } from "./prop-hints";
import { PropRow } from "./PropRow";
import {
  asText,
  BOOL_EFFECT,
  boolAsExpr,
  boolShape,
  brokenBoolLabel,
  brokenBoolNote,
  brokenGap,
  brokenNumber,
  columnsFromEntity,
  nextOption,
  optionsShape,
  parseGapText,
  parseNumberText,
  plainVisible,
  problemOf,
  rowsAsExpr,
  setOptionText,
  type Broken,
  type OptionRow,
  type Parsed,
} from "./prop-values";
import { Section } from "./Section";
import { useRemoveNode } from "./useRemoveNode";

/** 見た目の種類（保存する値 → 呼び名）。既定のものを先頭に置く。 */
const VARIANTS: Partial<Record<BuiltinNodeType, Readonly<Record<string, string>>>> = {
  Text: { body: "本文", title: "見出し", caption: "注記" },
  Button: { secondary: "控えめ", primary: "強調", danger: "危険" },
};

/** 区分ごとの、項目のある種類（無い種類では、区分ごと出さない。「動作」は、どの種類にもある）。 */
const WITH: Record<"content" | "style", ReadonlySet<string>> = {
  content: new Set<BuiltinNodeType>([
    "Text",
    "Button",
    "TextInput",
    "NumberInput",
    "Select",
    "Checkbox",
    "Table",
  ]),
  style: new Set<BuiltinNodeType>(["Box", "Text", "Button"]),
};

/** 真偽として読む式の、効き方の文（結果の隣に出す）。 */
const EFFECT_TEXT = {
  visible: (v: unknown) => (v ? "表示されます" : "表示されません"),
  disabled: (v: unknown) => (BOOL_EFFECT.disabled(v as JsonValue) ? "押せません" : "押せます"),
  checked: (v: unknown) => (BOOL_EFFECT.checked(v as JsonValue) ? "入" : "切"),
} as const;

type SetProp = (key: string, value: JsonValue | undefined) => void;

/**
 * 欄（項目）の下に出す文を引く（`CommitInput`・`FieldMessage` にそのまま渡せる形）。
 * 出すのは 1 種類: 検証のエラー → 評価できなかった注記 → `other`（その欄のほかの注記 = 壊れた保存など）。
 * `data-field` は、検証の行から来たときの行き先の印（文字の欄には、そのまま付く）。
 */
type MessageAt = (
  slot: string,
  other?: ReactNode,
) => { problem: string | undefined; note: ReactNode; "data-field": string };

/** 式の欄: 空（項目を消す）か式だけを確定できる。 */
const exprOnly = (problem: string) => (text: string) =>
  text === "" || text.includes("{{") ? undefined : problem;

/** 項目の行（見出し・説明・既定と違う値の印と「既定に戻す」）に渡すもの。 */
type RowOf = (key: string, label: string) => Omit<Parameters<typeof PropRow>[0], "children">;

/**
 * 選んだ部品のパネル（FR-UI-01・02）: id・props・visible・イベント。
 * 型のある値（真偽・数値・配列）の欄は、その型で保存する（読み方と欄の形は prop-values.ts）。
 *
 * 項目は「内容」「見た目」「動作」に分けて、区分ごとに畳める（Section.tsx。どの項目をどこに出すかは、
 * state/panel-sections.ts）。既定と違う値の項目には印が付き、「既定に戻す」を押せる（PropRow.tsx・prop-defaults.ts）。
 *
 * 確定した値の誤り（`check` = 検証のエラーと、評価できなかった注記。node-check.ts）は、その項目の欄の下に出す。
 * パネルに欄の無い項目（type・style・repeat など）は、見出しのすぐ下に、項目名を付けて出す。保存は止めない。
 * 検証の一覧の行を押して開いたときは、その問題の欄へフォーカスを移す（アクションなら、その行の ✎ へ）。
 *
 * 式の欄には、使える候補と、打ちかけの式の結果が出る（BindingInput。何を使うかは、画面ビューが ExprHelpContext で渡す）。
 *
 * 見出しの ↑ ↓（兄弟の中での並べ替え）・「移す…」（別の Box へ・包む。move-node.ts）は、部品の id を変えないので、
 * 操作の後も同じパネルのまま（フォーカスも残る）。できない操作は効かなくする。
 * ×（削除。useRemoveNode.ts）の後は、近くの部品のパネルに作り直される（フォーカスの行き先は useRemoveNode が決める）。
 */
export function NodePanel({
  project,
  container,
  node,
  check,
  id,
}: {
  project: Project;
  container: Container;
  node: Node;
  /** この部品の誤り（画面ビューが、画面ごとに 1 回作る）。 */
  check?: NodeCheck | undefined;
  /** 右の仕切りが指す id。 */
  id?: string;
}) {
  const edit = useEditor((s) => s.edit);
  const select = useEditor((s) => s.select);
  const cid = container.id;
  const remove = useRemoveNode(cid);
  const step = canStep(container.root, node.id);
  /**
   * ↑ ↓ で並べ替える。端（と、いちばん上の部品）では、押しても何も起きない
   * （moveNode は端の先へは動かさない。変更が無ければ、履歴も積まれない）。
   * 端のボタンは disabled にしない（aria-disabled で「押せない」と伝え、見た目も薄くする）:
   * disabled にすると、キーボードで押して端に着いたとたんに、フォーカスが行き場を失う（キーが効かなくなる）。
   * もう片方のボタンへ移すと、続けて押した次の 1 回が逆向きに効く（押したままだと、端と端の間を往復する）。
   */
  const stepNode = (by: -1 | 1) => edit("部品を並べ替え", (d) => moveNode(d, cid, node.id, by));
  const props = node.props ?? {};
  const placed = useMemo(() => placeChecks(node, check), [node, check]);
  const at: MessageAt = (slot, other) => ({
    ...fieldMessage(placed.slots.get(slot), other),
    "data-field": slot,
  });
  const panel = useRef<HTMLElement>(null);
  useFieldGoal((goal) =>
    goal[0] === "events"
      ? fieldControl(panel.current, `events.${goal[1]}[${goal[2]}]`)
      : fieldControl(panel.current, slotOf(node, fieldOf(goal))),
  );
  const setProp: SetProp = (key, value) =>
    void edit(
      `${fieldLabel(node, `props.${key}`) ?? (key === "columns" ? "列" : key)}を変更`,
      (d) => updateNode(d, cid, node.id, { props: { [key]: value } }),
    );
  /** 読めた値だけを保存する（読めない値は、欄の validate が先に確定を止めている）。 */
  const setParsed = (key: string, parsed: Parsed) => {
    if (parsed.ok) setProp(key, parsed.value);
  };
  /** 壊れた保存の注記。読み替えられるときは「直す」を付ける（押したら、その欄へフォーカスを戻す）。 */
  const brokenNote = (key: string, label: string, broken: Broken | undefined): ReactNode =>
    broken && (
      <>
        {broken.note}
        {broken.repair !== undefined && (
          <>
            {" "}
            <button
              className="field-fix"
              aria-label={`${label}を直す`}
              onClick={(e) => {
                const input = e.currentTarget.closest(".commit-input")?.querySelector("input");
                thenFocus(
                  () => setProp(key, broken.repair),
                  () => input,
                );
              }}
            >
              直す
            </button>
          </>
        )}
      </>
    );
  const row: RowOf = (key, label) => ({
    label,
    hint: propHint(node.type, key),
    initial: changedFrom(node, key)?.text,
    onReset: () =>
      void edit(`${label}を既定に戻す`, (d) =>
        updateNode(
          d,
          cid,
          node.id,
          key === "visible" ? { visible: undefined } : { props: { [key]: undefined } },
        ),
      ),
  });
  const text = (key: string, label: string) => (
    <PropRow {...row(key, label)}>
      <BindingInput
        aria-label={`${label}（${node.id}）`}
        value={asText(props[key])}
        {...at(`props.${key}`)}
        onCommit={(v) => setProp(key, v === "" ? undefined : v)}
      />
    </PropRow>
  );
  const type = node.type as BuiltinNodeType;
  const events = NODE_EVENTS[type] ?? [];
  const variants = VARIANTS[type];
  /** その区分の欄にある誤りの数（畳んでいる間、見出しに出す）。 */
  const problems = (section: NodeSection) =>
    [...placed.slots]
      .filter(([slot]) => sectionOf(slot) === section)
      .reduce((n, [, check]) => n + check.problems.length, 0);

  return (
    <section ref={panel} className="node-panel" id={id} aria-label="部品の編集">
      <h4>
        <code className="outline-type">{node.type}</code>
        <CommitInput
          aria-label="部品の id"
          className="node-id"
          title={node.id}
          value={node.id}
          // 確定した id の誤り（ほかの部品と重複）。見出しの中に出る文は、この欄の理由だけ
          {...at("id")}
          validate={(v) => nodeIdProblem(container, v, node.id)}
          onCommit={(v) => {
            if (edit("部品の id を変更", (d) => renameNodeId(d, cid, node.id, v)))
              select({ kind: "node", container: cid, node: v });
          }}
        />
        <span className="node-buttons">
          <button
            className="link"
            data-repeat
            aria-label="部品を上へ"
            aria-disabled={step.up ? undefined : true}
            onClick={() => stepNode(-1)}
          >
            ↑
          </button>
          <button
            className="link"
            data-repeat
            aria-label="部品を下へ"
            aria-disabled={step.down ? undefined : true}
            onClick={() => stepNode(1)}
          >
            ↓
          </button>
          {/* 選んだら、すぐ行って「移す…」に戻す（value はいつも ""）。選択肢はいつも同じ 4 つで、できないものは選べない */}
          <select
            className="node-move"
            aria-label="部品を移す"
            title="部品を移す（外へ出す・前後の Box の中へ・Box で包む）"
            value=""
            onChange={(e) => {
              const kind = e.target.value as MoveKind | "";
              if (kind) edit(moveLabel(kind), (d) => applyMove(d, cid, node.id, kind));
            }}
          >
            <option value="">移す…</option>
            {moveChoices(container.root, node.id).map((choice) => (
              <option key={choice.kind} value={choice.kind} disabled={choice.disabled}>
                {choice.label}
              </option>
            ))}
          </select>
          {/* detail が 0 の click は、キーボード（Enter・Space）で押したもの */}
          <button
            className="link"
            aria-label="部品を削除"
            onClick={(e) => remove(node.id, e.detail === 0)}
          >
            ×
          </button>
        </span>
      </h4>
      {/* パネルに欄の無い項目（type・style・repeat など）の誤りと注記。1 行 = 「項目名: 文」。
          見出しの中には入れない（中の文は「部品の id」の欄の理由として読まれる） */}
      <FieldMessage className="node-issues" problem={placed.others.problem} />
      <FieldMessage className="node-issues" note={placed.others.note} />
      {node.placeholder && (
        <p className="small">
          <span className="placeholder-count">仮の部品</span>{" "}
          <button
            onClick={() =>
              edit("本物の部品にする", (d) => updateNode(d, cid, node.id, { placeholder: false }))
            }
          >
            本物の部品にする
          </button>
        </p>
      )}

      {WITH.content.has(type) && (
        <Section id="content" problems={problems("content")}>
          {type === "Text" && text("text", "文言")}
          {type === "Button" && text("label", "文言")}
          {(type === "TextInput" || type === "NumberInput" || type === "Select") && (
            <>
              {text("label", "ラベル")}
              {type === "NumberInput" ? (
                <PropRow {...row("value", "値")}>
                  <BindingInput
                    aria-label={`値（${node.id}）`}
                    value={asText(props.value)}
                    validate={problemOf(parseNumberText)}
                    settle
                    {...at("props.value", brokenNote("value", "値", brokenNumber(props.value)))}
                    onCommit={(v) => setParsed("value", parseNumberText(v))}
                  />
                </PropRow>
              ) : (
                text("value", "値")
              )}
              {text("error", "エラー")}
              {type === "Select" && (
                <OptionsField nodeId={node.id} value={props.options} setProp={setProp} at={at} />
              )}
            </>
          )}
          {type === "Checkbox" && (
            <>
              {text("label", "ラベル")}
              <BoolField
                name="checked"
                label="チェック"
                nodeId={node.id}
                value={props.checked}
                setProp={setProp}
                at={at}
                row={row}
              />
            </>
          )}
          {type === "Table" && (
            <TableContent
              project={project}
              container={container}
              node={node}
              setProp={setProp}
              at={at}
              row={row}
            />
          )}
        </Section>
      )}
      {WITH.style.has(type) && (
        <Section id="style" problems={problems("style")}>
          {type === "Box" && (
            <>
              <PropRow {...row("direction", "並び")}>
                <select
                  data-field="props.direction"
                  aria-label={`並び（${node.id}）`}
                  aria-invalid={at("props.direction").problem ? true : undefined}
                  value={String(props.direction ?? "column")}
                  onChange={(e) => setProp("direction", e.target.value)}
                >
                  <option value="column">縦</option>
                  <option value="row">横</option>
                </select>
              </PropRow>
              <FieldMessage {...at("props.direction")} />
              <PropRow {...row("gap", "間隔")}>
                <CommitInput
                  aria-label={`間隔（${node.id}）`}
                  inputMode="numeric"
                  placeholder={`${defaultOf(node, "gap")?.text}（既定）`}
                  value={asText(props.gap)}
                  validate={problemOf(parseGapText)}
                  settle
                  {...at("props.gap", brokenNote("gap", "間隔", brokenGap(props.gap)))}
                  onCommit={(v) => setParsed("gap", parseGapText(v))}
                />
              </PropRow>
            </>
          )}
          {variants && (
            <>
              <PropRow {...row("variant", "種類")}>
                <VariantSelect
                  variants={variants}
                  value={asText(props.variant)}
                  initial={String(defaultOf(node, "variant")?.value)}
                  label={`見た目の種類（${node.id}）`}
                  invalid={at("props.variant").problem !== undefined}
                  onChange={(v) => setProp("variant", v)}
                />
              </PropRow>
              <FieldMessage {...at("props.variant")} />
            </>
          )}
        </Section>
      )}
      <Section id="behavior" problems={problems("behavior")}>
        {type === "Button" && (
          <>
            <PropRow {...row("requires", "要る選択")}>
              <RequiresSelect
                project={project}
                value={asText(props.requires)}
                label={`要る選択（${node.id}）`}
                invalid={at("props.requires").problem !== undefined}
                onChange={(v) => setProp("requires", v)}
              />
            </PropRow>
            <FieldMessage {...at("props.requires")} />
            <BoolField
              name="disabled"
              label="無効"
              nodeId={node.id}
              value={props.disabled}
              setProp={setProp}
              at={at}
              row={row}
            />
          </>
        )}
        {type === "Table" && (
          <>
            <PropRow {...row("selectable", "選択")}>
              <span className="check-field">
                <input
                  type="checkbox"
                  data-field="props.selectable"
                  aria-label={`行を選べる（${node.id}）`}
                  aria-invalid={at("props.selectable").problem ? true : undefined}
                  checked={props.selectable === true}
                  onChange={(e) => setProp("selectable", e.target.checked || undefined)}
                />
                行を選べる
              </span>
            </PropRow>
            {/* 行の種類が無いと、プレビューの行は選べない（ラジオは出るが、押しても選ばれない） */}
            <FieldMessage
              {...at(
                "props.selectable",
                props.selectable === true && !project.entities.some((e) => e.id === props.entity)
                  ? "行の種類を選ぶと、行を選べるようになります"
                  : undefined,
              )}
            />
          </>
        )}
        <PropRow {...row("visible", "表示条件")}>
          <BindingInput
            aria-label={`表示条件（${node.id}）`}
            effect={EFFECT_TEXT.visible}
            placeholder="常に表示"
            value={
              typeof node.visible === "string"
                ? node.visible
                : node.visible === false
                  ? "false"
                  : ""
            }
            {...at(
              "visible",
              plainVisible(node.visible) ? "式ではないので、いつも表示されます" : undefined,
            )}
            onCommit={(v) =>
              edit("表示条件を変更", (d) =>
                updateNode(d, cid, node.id, { visible: v === "false" ? false : v || undefined }),
              )
            }
          />
        </PropRow>
        <NodeTransitions project={project} container={container} node={node} />
        {events.map((event) => (
          <div key={event} className="node-event">
            <h6>{event} のアクション</h6>
            {/* このイベントのアクションの検証のエラー。1 行 = 「2 番目（params.deviceId）: 文」 */}
            <FieldMessage
              className="event-issues"
              problem={eventMessage(placed.slots.get(`events.${event}`))}
            />
            <ActionListEditor
              project={project}
              label={`${event} のアクション`}
              field={`events.${event}`}
              actions={node.events?.[event] ?? []}
              onChange={(actions) =>
                edit(`${event} のアクションを変更`, (d) =>
                  updateNode(d, cid, node.id, { events: { ...node.events, [event]: actions } }),
                )
              }
            />
          </div>
        ))}
      </Section>
    </section>
  );
}

/**
 * 見た目の種類を選ぶ欄。保存されていない間も、効いている種類（既定）を選んだ形で出す。
 * 既定のものを選んだら、項目を消す（既定に戻す、と同じ）。一覧に無い値（手書き）は、そのまま見せる。
 */
function VariantSelect({
  variants,
  value,
  initial,
  label,
  invalid,
  onChange,
}: {
  variants: Readonly<Record<string, string>>;
  value: string;
  initial: string;
  label: string;
  invalid: boolean;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <select
      data-field="props.variant"
      aria-label={label}
      aria-invalid={invalid ? true : undefined}
      value={value || initial}
      onChange={(e) => onChange(e.target.value === initial ? undefined : e.target.value)}
    >
      {Object.entries(variants).map(([v, name]) => (
        <option key={v} value={v}>
          {name}（{v}）
        </option>
      ))}
      {value !== "" && !Object.hasOwn(variants, value) && <option value={value}>{value}</option>}
    </select>
  );
}

/**
 * ボタンを押すのに要る値を選ぶ欄: 選んでいるレコード（`selection.<エンティティ>`）か、state。
 * 一覧に無い値（state の中のパス・もう無いエンティティ）は、そのまま見せる。
 */
function RequiresSelect({
  project,
  value,
  label,
  invalid,
  onChange,
}: {
  project: Project;
  value: string;
  label: string;
  invalid: boolean;
  onChange: (value: string | undefined) => void;
}) {
  const keys = Object.keys(project.state);
  const known =
    value === "" ||
    keys.includes(value) ||
    project.entities.some((e) => value === `selection.${e.id}`);
  return (
    <select
      data-field="props.requires"
      aria-label={label}
      aria-invalid={invalid ? true : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value || undefined)}
    >
      <option value="">（なし）</option>
      {project.entities.map((e) => (
        <option key={e.id} value={`selection.${e.id}`}>
          {e.name}を選んでいる（selection.{e.id}）
        </option>
      ))}
      {keys.map((key) => (
        <option key={`state.${key}`} value={key}>
          state の {key} に値がある
        </option>
      ))}
      {!known && <option value={value}>{value}</option>}
    </select>
  );
}

/**
 * 真偽の欄（Button の「無効」・Checkbox の「チェック」）: いいえ／はい／式で決める。
 * 式で決めるときだけ、すぐ下に式の欄を出す。真偽値でも式でもない値（壊れた保存）は、その値の選択肢と注記を出す。
 * 確定した値の誤り（`at`）は、式で決めているときは式の欄の下、そうでなければ選ぶ欄の下に出す。
 */
function BoolField({
  name,
  label,
  nodeId,
  value,
  setProp,
  at,
  row,
}: {
  name: "disabled" | "checked";
  label: string;
  nodeId: string;
  value: JsonValue | undefined;
  setProp: SetProp;
  at: MessageAt;
  row: RowOf;
}) {
  const exprId = useId();
  const select = useRef<HTMLSelectElement>(null);
  // 式の欄が消えたら（空にして確定・「式で決める」を元に戻す）、選ぶ欄へ
  const toSelect = () => select.current;
  const handoff = useFocusHandoff(toSelect);
  // 式の欄を空にしたまま下のボタンを押すと、確定で式の行が消える。押した場所を離れるまで、行の場所を空けておく
  const heldRow = useHeld(() => {
    const row = document.getElementById(exprId)?.closest(".row");
    return row ? boxOf(row) : null;
  });
  const shape = boolShape(value);
  const message = at(`props.${name}`, shape === "broken" ? brokenBoolNote(value, name) : undefined);
  const choose = (next: string) => {
    if (next === "no") setProp(name, false);
    else if (next === "yes") setProp(name, true);
    // 今の効き方を式にして保存し（選んだだけではプレビューを変えない）、式の欄へ移る
    else if (next === "expr")
      thenFocus(
        () => setProp(name, boolAsExpr(value, BOOL_EFFECT[name])),
        () => document.getElementById(exprId),
      );
  };
  return (
    <>
      <PropRow {...row(name, label)}>
        <select
          ref={select}
          data-field={shape === "expr" ? undefined : `props.${name}`}
          aria-label={`${label}（${nodeId}）`}
          aria-invalid={shape !== "expr" && message.problem ? true : undefined}
          value={shape}
          onChange={(e) => choose(e.target.value)}
        >
          {shape === "broken" && <option value="broken">{brokenBoolLabel(value)}</option>}
          <option value="no">いいえ</option>
          <option value="yes">はい</option>
          <option value="expr">式で決める</option>
        </select>
      </PropRow>
      <FieldMessage {...(shape === "expr" ? {} : message)} />
      {shape === "expr" ? (
        <label className="row" ref={handoff}>
          <span className="prop-label">{label}の式</span>
          <BindingInput
            id={exprId}
            aria-label={`${label}の式（${nodeId}）`}
            effect={EFFECT_TEXT[name]}
            value={asText(value)}
            {...message}
            validate={exprOnly("式は {{ }} で囲んでください")}
            onCommit={(v) => setProp(name, v === "" ? undefined : v)}
            onKeyDown={enterThenFocus(toSelect)}
          />
        </label>
      ) : (
        heldRow && <div className="field-held" style={heldRow} aria-hidden="true" />
      )}
    </>
  );
}

/**
 * Select の「選択肢」。行（値・表示名）で入れる。行の形は表の列と同じ。
 * 「式で渡す」で、行をまとめて 1 つの式にできる（式のときは式の欄。「行に直す」で戻す）。
 * 配列でも式でもない値（壊れた保存）は、式の欄と同じ欄に注記つきで出す。
 */
function OptionsField({
  nodeId,
  value,
  setProp,
  at,
}: {
  nodeId: string;
  value: JsonValue | undefined;
  setProp: SetProp;
  at: MessageAt;
}) {
  const exprId = useId();
  const firstId = useId();
  const add = useRef<HTMLButtonElement>(null);
  const shape = optionsShape(value);
  const setRows = (rows: OptionRow[]) => setProp("options", rows);
  /** 行の形での入り口: 最初の行（行が無ければ「＋ 選択肢」）。 */
  const firstRow = () => document.getElementById(firstId) ?? add.current;
  /** 行の形に替えたら、最初の行へ移る。 */
  const toRows = (rows: OptionRow[]) => thenFocus(() => setRows(rows), firstRow);
  // 形が外から替わったら（元に戻す・やり直す）、替わった後の形の入り口へ: 式の欄か、最初の行
  const handoff = useFocusHandoff(() => document.getElementById(exprId) ?? firstRow());
  // 式の欄を打ち変えたまま下のボタンを押すと、確定で形が替わる（空にした → 行の形。壊れた値を式にした →「行に直す」が出る）。
  // 押した場所を離れるまで、高さを変えない: 手前の形（式の欄の行と「行に直す」）の場所を控えておく
  const heldExpr = useHeld(() => {
    const row = document.getElementById(exprId)?.closest(".row");
    if (!row) return null;
    const actions = row.nextElementSibling;
    return {
      kind: shape.kind,
      box: boxOf(row, actions?.matches(".field-actions") ? actions : row),
    };
  });

  if (shape.kind !== "rows")
    return (
      <>
        <label className="row" ref={handoff}>
          <span className="prop-label" title={propHint("Select", "options")}>
            選択肢
          </span>
          <BindingInput
            id={exprId}
            aria-label={`選択肢（${nodeId}）`}
            value={shape.text}
            validate={exprOnly("式（{{ }}）を入れてください。行で入れるときは、空にして確定します")}
            {...at(
              "props.options",
              shape.kind === "broken" && (
                <>
                  {shape.note}
                  {shape.repair && (
                    <>
                      {" "}
                      <button
                        className="field-fix"
                        aria-label="選択肢を直す"
                        onClick={() => toRows(shape.repair!)}
                      >
                        直す
                      </button>
                    </>
                  )}
                </>
              ),
            )}
            onCommit={(v) => setProp("options", v === "" ? undefined : v)}
            onKeyDown={emptiedThenFocus(firstRow)}
          />
        </label>
        {shape.kind === "expr" && (heldExpr === null || heldExpr.kind === "expr") && (
          <div className="field-actions" ref={handoff}>
            <button
              disabled={!shape.rows}
              title={
                shape.rows
                  ? undefined
                  : '式の中身が [{ "value": "a" }] の形の JSON のときだけ、行に直せます'
              }
              onClick={() => toRows(shape.rows!)}
            >
              行に直す
            </button>
          </div>
        )}
      </>
    );

  const { rows } = shape;
  const expr = rowsAsExpr(rows);
  return (
    <div
      className="columns-editor"
      role="group"
      aria-label="選択肢"
      ref={handoff}
      // 手前の形と同じ場所を取る（中身は上に詰めて、足りない分は下を空ける）
      style={
        heldExpr
          ? {
              minHeight: heldExpr.box.height,
              marginTop: heldExpr.box.marginTop,
              marginBottom: heldExpr.box.marginBottom,
            }
          : undefined
      }
    >
      {rows.length > 0 && <RowHead names={["選択肢の値", "表示名"]} />}
      {rows.map((row, i) => (
        <div key={i} className="column-row">
          <CommitInput
            id={i === 0 ? firstId : undefined}
            aria-label={`選択肢 ${i + 1} の値`}
            placeholder="値"
            value={asText(row.value)}
            {...at(`props.options[${i}].value`)}
            onCommit={(v) => setRows(setOptionText(rows, i, "value", v))}
          />
          <BindingInput
            aria-label={`選択肢 ${i + 1} の表示名`}
            placeholder="表示名"
            value={asText(row.label)}
            {...at(`props.options[${i}].label`)}
            onCommit={(v) => setRows(setOptionText(rows, i, "label", v))}
          />
          <button
            className="link"
            aria-label={`選択肢 ${i + 1} を削除`}
            onClick={(e) =>
              removeRowThenFocus(
                e.currentTarget,
                () => setRows(rows.filter((_, j) => j !== i)),
                () => add.current,
              )
            }
          >
            ×
          </button>
        </div>
      ))}
      <div className="columns-actions">
        <button ref={add} onClick={() => setRows([...rows, nextOption(rows)])}>
          ＋ 選択肢
        </button>
        <button
          disabled={expr === undefined}
          title={
            expr === undefined
              ? "行の中に式（{{ }}）か }} があるので、まとめて式にはできません"
              : undefined
          }
          onClick={() =>
            thenFocus(
              () => setProp("options", expr),
              () => document.getElementById(exprId),
            )
          }
        >
          式で渡す
        </button>
      </div>
    </div>
  );
}

/** 行で入れる欄（選択肢・列）の、いちばん上に出す見出し。欄ごとの読み上げ名は、欄に付いている。 */
function RowHead({ names }: { names: readonly [string, string] }) {
  return (
    <div className="column-head" aria-hidden="true">
      <span>{names[0]}</span>
      <span>{names[1]}</span>
    </div>
  );
}

/** 表の「内容」: 行・行の種類・列（見出しと値）。 */
function TableContent({
  project,
  container,
  node,
  setProp,
  at,
  row,
}: {
  project: Project;
  container: Container;
  node: Node;
  setProp: SetProp;
  at: MessageAt;
  row: RowOf;
}) {
  const props = node.props ?? {};
  const columns = Array.isArray(props.columns)
    ? (props.columns as { header?: string; value?: string }[])
    : [];
  const setColumns = (next: { header?: string; value?: string }[]) =>
    setProp("columns", next as JsonValue);
  const entity = project.entities.find((e) => e.id === props.entity);
  const help = useContext(ExprHelpContext);
  const inRow = useMemo(
    () => rowHelp(project, container, node, help),
    [project, container, node, help],
  );
  /** 列が無く、行の種類が決まっている間だけ、「＋ 列」の隣に「属性から列を作る」を出す。 */
  const offerEntityColumns = columns.length === 0 && entity !== undefined;
  const add = useRef<HTMLButtonElement | null>(null);
  // 「＋ 列」は、「属性から列を作る」と並ぶときと 1 つだけのときで、置く場所が違う（替わると作り直される）。
  // フォーカスを持ったまま替わったら（列を足したのを元に戻す）、作り直された「＋ 列」へ移す
  const handoff = useFocusHandoff(() => add.current);
  const addRef = useCallback(
    (el: HTMLButtonElement | null) => {
      if (!el) return;
      add.current = el;
      const detach = handoff(el);
      return () => {
        detach?.();
        add.current = null;
      };
    },
    [handoff],
  );
  const addColumns = (next: { header?: string; value?: string }[]) => {
    const change = () => setColumns([...columns, ...next]);
    // 「属性から列を作る」が出ている間に足すと、押したボタンが消える・「＋ 列」が作り直されるので、
    // フォーカスを「＋ 列」に置き直す（それ以外の「＋ 列」は今までどおり。フォーカスは押したボタンに残る）
    if (offerEntityColumns) thenFocus(change, () => add.current);
    else change();
  };
  const addButton = (
    <button ref={addRef} onClick={() => addColumns([{ header: "列", value: "{{ row.id }}" }])}>
      ＋ 列
    </button>
  );
  return (
    <>
      <PropRow {...row("rows", "行")}>
        <BindingInput
          aria-label={`行（${node.id}）`}
          value={asText(props.rows)}
          {...at("props.rows")}
          onCommit={(v) => setProp("rows", v || undefined)}
        />
      </PropRow>
      <PropRow {...row("entity", "行の種類")}>
        <select
          data-field="props.entity"
          aria-label={`行の種類（${node.id}）`}
          aria-invalid={at("props.entity").problem ? true : undefined}
          value={asText(props.entity)}
          onChange={(e) => setProp("entity", e.target.value || undefined)}
        >
          <option value="">（なし）</option>
          {project.entities.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}（{e.id}）
            </option>
          ))}
        </select>
      </PropRow>
      <FieldMessage {...at("props.entity")} />
      <div className="columns-editor" role="group" aria-label="列">
        {columns.length === 0 && (
          <p className="columns-empty">列がありません。「＋ 列」で足すと表に出ます</p>
        )}
        {columns.length > 0 && <RowHead names={["列の見出し", "値"]} />}
        {columns.map((c, i) => (
          <div key={i} className="column-row">
            <CommitInput
              aria-label={`列 ${i + 1} の見出し`}
              value={c.header ?? ""}
              {...at(`props.columns[${i}].header`)}
              onCommit={(v) =>
                setColumns(columns.map((x, j) => (j === i ? { ...x, header: v } : x)))
              }
            />
            {/* 列の値だけは、行（row）の中の式 */}
            <ExprHelpContext.Provider value={inRow}>
              <BindingInput
                aria-label={`列 ${i + 1} の値`}
                value={c.value ?? ""}
                {...at(`props.columns[${i}].value`)}
                onCommit={(v) =>
                  setColumns(columns.map((x, j) => (j === i ? { ...x, value: v } : x)))
                }
              />
            </ExprHelpContext.Provider>
            <button
              className="link"
              aria-label={`列 ${i + 1} を削除`}
              onClick={(e) =>
                removeRowThenFocus(
                  e.currentTarget,
                  () => setColumns(columns.filter((_, j) => j !== i)),
                  () => add.current,
                )
              }
            >
              ×
            </button>
          </div>
        ))}
        {offerEntityColumns ? (
          // 行の種類の属性から、列をまとめて作れる（作った後は、ほかの列と同じに直せる）
          <div className="columns-actions" ref={handoff}>
            {addButton}
            <button onClick={() => addColumns(columnsFromEntity(entity))}>属性から列を作る</button>
          </div>
        ) : (
          addButton
        )}
      </div>
    </>
  );
}
