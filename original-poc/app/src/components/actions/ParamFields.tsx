import {
  findContainer,
  type JsonValue,
  type ParamDef,
  type Params,
  type Project,
} from "@ui-editor/poc-model";
import { useRef } from "react";
import { useFocusHandoff } from "../form/keep-focus";
import { ValueField, type ValueKind } from "../form/ValueField";
import type { FieldAt } from "./field-at";
import { without } from "./without";

const TYPE_NAMES = { string: "文字列", number: "数値", boolean: "真偽", ref: "参照" } as const;

const kindOf = (def: ParamDef | undefined): ValueKind =>
  def ? { type: def.type === "ref" ? "string" : def.type } : { type: "any" };

/**
 * 遷移先・開くダイアログへ渡す値: 相手が受け取るパラメータごとの欄。空にすると渡さない。
 * 相手に無い名前の値（手書き・相手の定義を変えた）も、直せるように出す。
 */
export function ParamFields({
  project,
  to,
  params = {},
  at,
  onChange,
}: {
  project: Project;
  /** 相手の画面・ダイアログの id。 */
  to: string;
  params: Params | undefined;
  at: FieldAt;
  onChange: (params: Params | undefined) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // 相手に無い名前の値を空にすると、その行ごと消える
  const gone = useFocusHandoff(() => box.current?.querySelector<HTMLElement>("input, select"));
  const defs = findContainer(project, to)?.container.params ?? {};
  const names = [...new Set([...Object.keys(defs), ...Object.keys(params)])];
  if (names.length === 0) return null;
  const set = (name: string, value: JsonValue | undefined) => {
    const next = value === undefined ? without(params, name) : { ...params, [name]: value };
    onChange(Object.keys(next).length > 0 ? next : undefined);
  };
  return (
    <div className="params-form" ref={box}>
      {names.map((name) => {
        const def = defs[name];
        const entity = project.entities.find((e) => e.id === def?.entity);
        const missing = def?.required && params[name] === undefined;
        return (
          <div key={name} ref={gone}>
            <ValueField
              label={name}
              name={`渡す値 ${name}`}
              hint={def && `${name}（${TYPE_NAMES[def.type]}${entity ? `: ${entity.name}` : ""}）`}
              required={def?.required}
              kind={kindOf(def)}
              value={params[name]}
              empty="渡さない"
              placeholder={entity && `渡さない（${entity.name}の id を入れる）`}
              message={{
                ...at(`params.${name}`),
                note: missing ? "必須です（まだ渡していません）" : undefined,
              }}
              onCommit={(value) => set(name, value)}
            />
          </div>
        );
      })}
    </div>
  );
}
