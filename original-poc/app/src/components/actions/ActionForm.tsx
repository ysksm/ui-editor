import {
  addStateKey,
  findContainer,
  findField,
  hasBinding,
  IDENTIFIER_PATTERN,
  statePaths,
  type Action,
  type ActionPlace,
  type ActionType,
  type Entity,
  type JsonValue,
  type Project,
} from "@ui-editor/poc-model";
import { useRef, type ReactNode } from "react";
import { useEditor } from "../../state/store";
import { BindingInput } from "../form/BindingInput";
import { CommitInput } from "../form/CommitInput";
import { FieldMessage } from "../form/FieldMessage";
import { useFocusHandoff } from "../form/keep-focus";
import { ValueField, type ValueKind } from "../form/ValueField";
import { exprOnly, valueType } from "../form/value-text";
import {
  blankValue,
  changeEntity,
  changeKind,
  changeTarget,
  DEFAULT_RESULT,
  fieldKind,
  followers,
  kindChoices,
  kindNote,
  parentEntity,
  stateKind,
  valueFields,
} from "./action-kinds";
import { fieldsOf, type ActionProblem, type FieldAt } from "./field-at";
import { PairFields } from "./PairFields";
import { ParamFields } from "./ParamFields";
import { without } from "./without";

/** 直したアクションと、同じ編集で一緒に行うこと（入れる先の state を足すなど）。 */
export type ChangeAction = (next: Action, also?: (draft: Project) => void) => void;

const WHEN_EFFECT = (v: unknown) => (v ? "実行されます" : "飛ばします");

/** 入れる先が替わっても残す値: 式と、新しい欄で選べる・打てる値。 */
const fits = (value: JsonValue, { type, choices }: ValueKind) =>
  (typeof value === "string" && hasBinding(value)) ||
  (choices ? choices.includes(value) : type === "any" || valueType(value) === type);

/** 見出しと、選ぶ欄の行。今の値が選択肢に無ければ（消した・手書き）、それと分かる形で出す。 */
function SelectRow({
  label,
  value,
  options,
  at,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string; disabled?: boolean }[];
  at: Partial<ReturnType<FieldAt>>;
  onChange: (value: string) => void;
}) {
  return (
    <>
      <label className="row">
        <span className="prop-label">{label}</span>
        <select
          aria-label={label}
          data-field={at["data-field"]}
          aria-invalid={at.problem ? true : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {!options.some((o) => o.value === value) && (
            <option value={value}>{value ? `${value}（ありません）` : "（選んでください）"}</option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <FieldMessage problem={at.problem} />
    </>
  );
}

/**
 * 1 つのアクションのフォーム: 種類と、種類ごとの欄と、条件。選んだ・確定したその場で `onChange` を呼ぶ。
 * ダイアログを閉じた後の続き（onClose）は、並びの方（ActionListEditor）が、この下に出す。
 *
 * 種類を替えても、替える前の中身を覚えておく（間の種類を通っただけで、元の種類の中身が消えないように）。
 */
export function ActionForm({
  project,
  place,
  action,
  label,
  field,
  problems,
  own = false,
  onChange,
}: {
  project: Project;
  place: ActionPlace;
  action: Action;
  /** 読み上げの名前（「1 番目の設定」）。 */
  label: string;
  /** 検証の行から来たときの行き先の印の頭（`events.click[0]`）。 */
  field: string;
  /** このアクションの検証のエラー（アクションから先の場所）。 */
  problems: readonly ActionProblem[];
  /** フローの遷移のパネルの「この遷移」: 種類・遷移先・渡す値は、パネルの上の欄で決める。 */
  own?: boolean;
  onChange: ChangeAction;
}) {
  const at = fieldsOf(field, problems);
  const kindSelect = useRef<HTMLSelectElement>(null);
  const kept = useRef(new Map<ActionType, Action>());
  // 種類が外から替わって（元に戻す）、中の欄が入れ替わったとき
  const gone = useFocusHandoff(() => kindSelect.current);
  /** アクションそのものの誤り（欄の無いもの）。 */
  const whole = problems.filter(
    ({ rest }) =>
      rest.length === 0 ||
      (rest.length === 1 && ["params", "values", "match", "set"].includes(String(rest[0]))),
  );
  return (
    <div className="action-form" role="group" aria-label={label}>
      <FieldMessage problem={whole.map((p) => p.text).join("\n") || undefined} />
      {own ? (
        <p className="muted small">遷移先と渡す値は、このパネルの上の欄で決めます。</p>
      ) : (
        <label className="row">
          <span className="prop-label">種類</span>
          <select
            ref={kindSelect}
            aria-label="種類"
            title={kindNote(action.type)}
            value={action.type}
            onChange={(e) => {
              const type = e.target.value as ActionType;
              kept.current.set(action.type, action);
              const before = kept.current.get(type);
              if (before) return onChange(withWhen(before, action.when));
              const made = changeKind(project, place, action, type);
              onChange(made.action, made.also);
            }}
          >
            {kindChoices(project, place).map((k) => (
              <option
                key={k.type}
                value={k.type}
                disabled={k.unusable !== undefined && k.type !== action.type}
              >
                {k.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {!own && (
        <div className="action-fields" key={action.type} ref={gone}>
          <KindFields project={project} place={place} action={action} at={at} onChange={onChange} />
        </div>
      )}
      <label className="row">
        <span className="prop-label">条件</span>
        <BindingInput
          aria-label="条件"
          effect={WHEN_EFFECT}
          placeholder="いつも実行する"
          value={action.when ?? ""}
          {...at("when")}
          validate={exprOnly("条件は、式（{{ }}）で書いてください。空なら、いつも実行します")}
          onCommit={(when) => onChange(withWhen(action, when || undefined))}
        />
      </label>
    </div>
  );
}

/** 条件を入れ替える（無ければ、項目ごと消す）。 */
function withWhen(action: Action, when: string | undefined): Action {
  return when === undefined ? (without(action, "when") as Action) : { ...action, when };
}

/** 種類ごとの欄。 */
function KindFields({
  project,
  place,
  action,
  at,
  onChange,
}: {
  project: Project;
  place: ActionPlace;
  action: Action;
  at: FieldAt;
  onChange: ChangeAction;
}): ReactNode {
  const here = findContainer(project, place.container)?.container;
  const entityOf = (id: string | undefined) => project.entities.find((e) => e.id === id);
  const entityRow = (a: Action & { entity: string }) => (
    <SelectRow
      label="エンティティ"
      value={a.entity}
      options={project.entities.map((e) => ({ value: e.id, label: e.name }))}
      at={at("entity")}
      onChange={(id) => onChange(changeEntity(project, place, a, id))}
    />
  );
  switch (action.type) {
    case "navigate":
      return (
        <>
          <SelectRow
            label="遷移先"
            value={action.to}
            options={project.screens.map((s) => ({ value: s.id, label: s.name }))}
            at={at("to")}
            onChange={(to) => onChange(changeTarget(project, place, action, to))}
          />
          <ParamFields
            project={project}
            to={action.to}
            params={action.params}
            at={at}
            onChange={(params) => onChange(withParams(action, params))}
          />
        </>
      );
    case "openDialog":
      return (
        <>
          <SelectRow
            label="ダイアログ"
            value={action.dialog}
            options={project.dialogs.map((d) => ({ value: d.id, label: d.name }))}
            at={at("dialog")}
            onChange={(to) => onChange(changeTarget(project, place, action, to))}
          />
          <ParamFields
            project={project}
            to={action.dialog}
            params={action.params}
            at={at}
            onChange={(params) => onChange(withParams(action, params))}
          />
        </>
      );
    case "closeDialog": {
      const result = action.result ?? DEFAULT_RESULT;
      const after = followers(project, place.container, result);
      return (
        <label className="row">
          <span className="prop-label">結果</span>
          <CommitInput
            aria-label="結果"
            value={action.result ?? ""}
            placeholder={DEFAULT_RESULT}
            {...at("result")}
            validate={(v) =>
              v === "" || IDENTIFIER_PATTERN.test(v)
                ? undefined
                : "英字・数字・_ で、数字以外で始めてください"
            }
            note={
              after.length > 0
                ? `「${result}」で閉じた続きは、${after.map((n) => `「${n}」`).join("・")}にあります`
                : `「${result}」で閉じた続きは、まだありません（開く側の「ダイアログを開く」で決めます）`
            }
            onCommit={(v) => {
              onChange(v === "" ? without(action, "result") : { ...action, result: v });
            }}
          />
        </label>
      );
    }
    case "back":
      return (
        <p className="muted small">
          1 つ前の画面へ戻ります。ダイアログの中なら、ダイアログを閉じます（結果は cancel）。
        </p>
      );
    case "setState":
      return <StateFields {...{ project, place, action, at, onChange }} />;
    case "select": {
      const e = entityOf(action.entity);
      return (
        <>
          {entityRow(action)}
          <label className="row">
            <span className="prop-label">レコード</span>
            <BindingInput
              aria-label="選ぶレコード"
              placeholder="選択を外す"
              value={action.id ?? ""}
              {...at("id")}
              note={
                action.id === null
                  ? "空なので、選択を外します"
                  : `${e?.name ?? action.entity}の ${e?.primaryKey ?? "id"} を入れます`
              }
              onCommit={(id) => onChange({ ...action, id: id === "" ? null : id })}
            />
          </label>
        </>
      );
    }
    case "createRecord": {
      const e = entityOf(action.entity);
      const parent = entityOf(parentEntity(project, action.entity));
      return (
        <>
          {entityRow(action)}
          {(parent !== undefined || action.parent !== undefined) && (
            <label className="row">
              <span className="prop-label">{parent ? `親の${parent.name}` : "親"}</span>
              <BindingInput
                aria-label="親のレコード"
                placeholder={parent && `${parent.name}の ${parent.primaryKey}`}
                value={action.parent ?? ""}
                {...at("parent")}
                onCommit={(v) => {
                  onChange(v === "" ? without(action, "parent") : { ...action, parent: v });
                }}
              />
            </label>
          )}
          <PairFields
            label="入れる値"
            keyOf={(name) => `values.${name}`}
            entity={e}
            values={action.values}
            creating
            at={at}
            onChange={(values) => onChange({ ...action, values })}
          />
        </>
      );
    }
    case "updateRecord":
      return (
        <>
          {entityRow(action)}
          <MatchFields entity={entityOf(action.entity)} {...{ action, at, onChange }} />
          <PairFields
            label="変える項目"
            keyOf={(name) => `set.${name}`}
            entity={entityOf(action.entity)}
            values={action.set}
            note="まだありません。足した項目に、値を入れます。"
            at={at}
            onChange={(set) => onChange({ ...action, set })}
          />
        </>
      );
    case "deleteRecord":
      return (
        <>
          {entityRow(action)}
          <MatchFields entity={entityOf(action.entity)} {...{ action, at, onChange }} />
        </>
      );
    case "setDraft": {
      const e = entityOf(here?.entity);
      const kind = fieldKind(e && findField(e, action.field));
      return (
        <>
          <SelectRow
            label="項目"
            value={action.field}
            options={valueFields(e).map((f) => ({ value: f.id, label: f.name ?? f.id }))}
            at={at("field")}
            onChange={(id) => {
              const field = e && findField(e, id);
              const value = fits(action.value, fieldKind(field)) ? action.value : blankValue(field);
              onChange({ ...action, field: id, value });
            }}
          />
          <ValueField
            label="値"
            name="値"
            kind={kind}
            value={action.value}
            message={at("value")}
            onCommit={(value) => onChange({ ...action, value: value ?? "" })}
          />
        </>
      );
    }
    case "saveDraft":
      return (
        <p className="muted small">
          入力中の値を確かめて、レコードに保存します。誤りがあれば欄に出して、後のアクションは実行しません。
        </p>
      );
  }
}

function withParams<A extends Action & { type: "navigate" | "openDialog" }>(
  action: A,
  params: A["params"],
): A {
  return params ? { ...action, params } : (without(action, "params") as A);
}

/** state を変える: 入れる先（無ければ、ここで足せる）と、初期値の型に合わせた値。 */
function StateFields({
  project,
  place,
  action,
  at,
  onChange,
}: {
  project: Project;
  place: ActionPlace;
  action: Action & { type: "setState" };
  at: FieldAt;
  onChange: ChangeAction;
}) {
  const goTo = useEditor((s) => s.goTo);
  const key = action.path.split(".")[0]!;
  const retarget = (p: Pick<Project, "state">, path: string) => {
    const next = { ...project, state: p.state };
    const initial = statePaths(next).find((s) => s.path === path)?.value ?? "";
    return {
      ...action,
      path,
      value: fits(action.value, stateKind(next, path)) ? action.value : initial,
    };
  };
  return (
    <>
      <SelectRow
        label="state"
        value={action.path}
        options={statePaths(project).map(({ path }) => ({ value: path, label: path }))}
        at={at("path")}
        onChange={(path) => onChange(retarget(project, path))}
      />
      <div className="field-actions">
        <button
          className="link"
          title="state を 1 つ足して、ここの入れる先にする"
          onClick={() => {
            const added = { ...project, state: { ...project.state } };
            const path = addStateKey(added);
            onChange(retarget(added, path), (d) => void addStateKey(d, { key: path }));
          }}
        >
          ＋ 新しい state
        </button>
        {Object.hasOwn(project.state, key) && (
          <button
            className="link"
            title={`画面の設定で、${key} の名前・型・初期値を変える`}
            onClick={() =>
              goTo({
                view: "screen",
                selection: { kind: "container", id: place.container },
                goal: ["state", key],
              })
            }
          >
            名前と初期値…
          </button>
        )}
      </div>
      <ValueField
        label="値"
        name="値"
        kind={stateKind(project, action.path)}
        value={action.value}
        message={at("value")}
        onCommit={(value) => onChange({ ...action, value: value ?? "" })}
      />
    </>
  );
}

/** 更新・削除の対象: 主キーの値（手書きで、ほかの項目の条件もあれば、それも）。 */
function MatchFields<A extends Action & { type: "updateRecord" | "deleteRecord" }>({
  entity,
  action,
  at,
  onChange,
}: {
  entity: Entity | undefined;
  action: A;
  at: FieldAt;
  onChange: ChangeAction;
}) {
  const key = entity?.primaryKey ?? "id";
  const names = [...new Set([key, ...Object.keys(action.match)])];
  return (
    <>
      {names.map((name) => {
        const field = entity && findField(entity, name);
        const value = action.match[name];
        const title = name === key ? "対象" : `対象の${field?.name ?? name}`;
        return (
          <ValueField
            key={name}
            label={title}
            name={title}
            hint={`${field?.name ?? name}（${name}）が、この値のレコード`}
            kind={name === key ? { type: "string" } : fieldKind(field)}
            value={value}
            empty={name === key ? undefined : "条件にしない"}
            placeholder={name === key ? `${entity?.name ?? ""}の ${key}` : undefined}
            message={{
              ...at(`match.${name}`),
              note:
                name === key && (value === undefined || value === "")
                  ? "どのレコードか、まだ決まっていません"
                  : undefined,
            }}
            onCommit={(v) => {
              onChange({
                ...action,
                match:
                  v === undefined ? without(action.match, name) : { ...action.match, [name]: v },
              });
            }}
          />
        );
      })}
    </>
  );
}
