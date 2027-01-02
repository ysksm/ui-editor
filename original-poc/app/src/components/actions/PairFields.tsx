import { findField, isBlank, type Entity, type Params } from "@ui-editor/poc-model";
import { useRef, type ReactNode } from "react";
import { removeRowThenFocus, thenFocus } from "../form/keep-focus";
import { ValueField } from "../form/ValueField";
import { MenuButton } from "../MenuButton";
import { blankValue, fieldKind, requiredFields, valueFields } from "./action-kinds";
import type { FieldAt } from "./field-at";
import { without } from "./without";

/**
 * エンティティの項目に入れる値（レコードを作る・更新する）: 入っている項目の欄と、「＋ 項目を追加」。
 * `creating` なら、入れないと弾かれる項目を示す。
 */
export function PairFields({
  label,
  keyOf,
  entity,
  values,
  creating = false,
  note,
  at,
  onChange,
}: {
  label: string;
  /** 欄の鍵（`values.<名前>`・`set.<名前>`）。 */
  keyOf: (name: string) => string;
  entity: Entity | undefined;
  values: Params;
  creating?: boolean;
  /** 1 つも無いときに出す文。 */
  note?: ReactNode;
  at: FieldAt;
  onChange: (values: Params) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const nameOf = (id: string) => (entity && findField(entity, id)?.name) ?? id;
  const needed = new Set(creating ? requiredFields(entity).map((f) => f.id) : []);
  const missing = [...needed].filter((id) => !Object.hasOwn(values, id));
  const addable = valueFields(entity).filter(
    (f) => !Object.hasOwn(values, f.id) && (creating || f.id !== entity?.primaryKey),
  );
  const names = Object.keys(values);
  return (
    <div className="pair-fields" role="group" aria-label={label} ref={box}>
      <div className="form-legend">{label}</div>
      {names.length === 0 && note && <p className="muted small">{note}</p>}
      {names.map((name) => (
        <ValueField
          key={name}
          label={nameOf(name)}
          name={`${label} ${nameOf(name)}`}
          hint={`${nameOf(name)}（${name}）`}
          required={needed.has(name)}
          kind={fieldKind(entity && findField(entity, name))}
          value={values[name]}
          message={{
            ...at(keyOf(name)),
            note: needed.has(name) && isBlank(values[name]) ? "必須の項目です" : undefined,
          }}
          onCommit={(value) => onChange({ ...values, [name]: value ?? "" })}
        >
          <button
            className="link row-remove"
            aria-label={`${nameOf(name)}を外す`}
            title="この項目には入れない"
            onClick={(e) => {
              removeRowThenFocus(
                e.currentTarget,
                () => onChange(without(values, name)),
                () => box.current?.querySelector<HTMLElement>(".menu > button"),
                ".row-remove",
              );
            }}
          >
            ×
          </button>
        </ValueField>
      ))}
      {missing.length > 0 && (
        <p className="field-note">必須の項目がまだありません: {missing.map(nameOf).join("・")}</p>
      )}
      {addable.length > 0 && (
        <MenuButton
          float
          label="＋ 項目を追加"
          name={`${label}に項目を追加`}
          items={addable.map((f) => ({
            label: f.name ? `${f.name}（${f.id}）` : f.id,
            note: needed.has(f.id) ? "必須" : undefined,
            onSelect: () =>
              // 足した項目の欄へ移る
              thenFocus(
                () => onChange({ ...values, [f.id]: blankValue(f) }),
                () =>
                  [
                    ...(box.current?.querySelectorAll<HTMLElement>(
                      ":scope > .value-row [data-field]",
                    ) ?? []),
                  ].at(-1),
              ),
          }))}
        />
      )}
    </div>
  );
}
