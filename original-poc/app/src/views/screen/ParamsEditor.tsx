import {
  addParam,
  deleteParam,
  describeReferences,
  findReferences,
  PARAM_TYPES,
  paramNameProblem,
  renameParam,
  updateParam,
  type Container,
  type Issue,
  type ParamDef,
  type ParamType,
  type Project,
} from "@ui-editor/poc-model";
import { useRef } from "react";
import { confirmExpressions } from "../../components/confirm-rename";
import { CommitInput } from "../../components/form/CommitInput";
import { removeRowThenFocus, thenFocus } from "../../components/form/keep-focus";
import { recordParam } from "../../preview/sample-record";
import { useEditor } from "../../state/store";
import { swallowEnterRepeat } from "./outline-focus";
import { UsesButton } from "./UsesButton";

const TYPE_LABELS: Record<ParamType, string> = {
  string: "文字列",
  number: "数値",
  boolean: "真偽",
  ref: "参照",
};

/**
 * 画面・ダイアログが受け取るパラメータの定義（画面の設定の中）。値は、ここへ来る遷移が渡す（フローの遷移のパネル）。
 *
 * 名前を変えると、渡している値と path の `:名前` も書き換わる。消すと、渡している値も一緒に消える。
 * 式の中の `params.名前` は書き換わらないので、あれば先に示して確かめる。
 */
export function ParamsEditor({
  project,
  container,
  kindLabel,
  problems,
}: {
  project: Project;
  container: Container;
  /** 「画面」か「ダイアログ」。 */
  kindLabel: string;
  /** この画面のパラメータの、検証のエラー（パラメータの名前 → 文）。 */
  problems: ReadonlyMap<string, readonly Issue[]>;
}) {
  const edit = useEditor((s) => s.edit);
  const requestConfirm = useEditor((s) => s.requestConfirm);
  const list = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const cid = container.id;
  const params = Object.entries(container.params ?? {});
  const record = recordParam(container);
  const update = (label: string, name: string, patch: Partial<ParamDef>) =>
    void edit(label, (d) => updateParam(d, cid, name, patch));

  const rename = (name: string, to: string) =>
    confirmExpressions(
      project,
      { container: cid, param: name },
      requestConfirm,
      `パラメータの名前を ${to} に変える`,
      () => void edit("パラメータの名前を変更", (d) => renameParam(d, cid, name, to)),
      "path と、遷移が渡している値",
    );

  const remove = (name: string, pressed: HTMLElement) => {
    const run = () =>
      removeRowThenFocus(
        pressed,
        () => void edit("パラメータを削除", (d) => deleteParam(d, cid, name)),
        () => add.current,
        ".def-remove",
      );
    const refs = findReferences(project, { container: cid, param: name });
    if (refs.length === 0) return run();
    requestConfirm(
      `パラメータ ${name} を削除しますか？\n次の参照に影響します（遷移が渡している値は一緒に消え、path と式は残るので検証で指摘されます）:\n${describeReferences(refs)}`,
      "削除する",
      () => {
        run();
        swallowEnterRepeat();
      },
    );
  };

  return (
    <div className="defs" role="group" aria-label="受け取るパラメータ" ref={list}>
      {params.length === 0 && (
        <p className="muted small">
          ありません。足すと、この{kindLabel}へ来る遷移から値を渡せます（中では{" "}
          <code>{"{{ params.名前 }}"}</code>）。
        </p>
      )}
      {/* 行の key は番号: 名前を変えても、行（欄とフォーカス）を作り直さない */}
      {params.map(([name, def], i) => {
        const entities = project.entities;
        const unknown = def.entity !== undefined && !entities.some((e) => e.id === def.entity);
        return (
          <div className="def" key={i}>
            <div className="def-main">
              <CommitInput
                aria-label={`パラメータ ${name} の名前`}
                data-field={`params.${name}`}
                className="def-name"
                value={name}
                settle
                validate={(v) => paramNameProblem(container, v, name)}
                onCommit={(v) => rename(name, v)}
              />
              <select
                aria-label={`パラメータ ${name} の型`}
                value={def.type}
                onChange={(e) =>
                  update("パラメータの型を変更", name, { type: e.target.value as ParamType })
                }
              >
                {PARAM_TYPES.map((t) => (
                  // 参照は、参照するエンティティがあるときだけ選べる
                  <option key={t} value={t} disabled={t === "ref" && entities.length === 0}>
                    {TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
              <button
                className="link def-remove"
                aria-label={`パラメータ ${name} を削除`}
                onClick={(e) => remove(name, e.currentTarget)}
              >
                ×
              </button>
            </div>
            <div className="def-detail">
              {def.type === "ref" && (
                <select
                  aria-label={`パラメータ ${name} の参照先`}
                  data-field={`params.${name}.entity`}
                  aria-invalid={problems.has(name) ? true : undefined}
                  value={def.entity ?? ""}
                  onChange={(e) =>
                    update("パラメータの参照先を変更", name, { entity: e.target.value })
                  }
                >
                  {def.entity === undefined && <option value="">（参照先）</option>}
                  {entities.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}（{e.id}）
                    </option>
                  ))}
                  {unknown && <option value={def.entity}>{def.entity}</option>}
                </select>
              )}
              <label className="inline" title="渡さない遷移があると、検証で指摘します">
                <input
                  type="checkbox"
                  aria-label={`パラメータ ${name} は必須`}
                  checked={def.required === true}
                  onChange={(e) =>
                    update("パラメータの必須を変更", name, { required: e.target.checked })
                  }
                />
                必須
              </label>
              <UsesButton
                project={project}
                target={{ container: cid, param: name }}
                name={`パラメータ ${name}`}
              />
            </div>
            {problems.get(name)?.map((issue) => (
              <p key={issue.message} className="field-error">
                {issue.message}
              </p>
            ))}
            {record === name && (
              <p className="muted small">
                この{kindLabel}のレコード（<code>record</code>）は、これで決まります。
              </p>
            )}
          </div>
        );
      })}
      <button
        ref={add}
        onClick={() =>
          // 足した行の名前の欄へ移り、中身を選ぶ（そのまま名前を打てる）
          thenFocus(
            () => void edit("パラメータを追加", (d) => void addParam(d, cid)),
            () =>
              [...(list.current?.querySelectorAll<HTMLElement>(".def-name input") ?? [])].at(-1),
          )
        }
      >
        ＋ パラメータ
      </button>
    </div>
  );
}
