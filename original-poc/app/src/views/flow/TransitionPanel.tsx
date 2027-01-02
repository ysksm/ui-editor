import {
  containers,
  deleteTransition,
  findContainer,
  listAt,
  retargetTransition,
  setTransitionActions,
  setTransitionParams,
  setTrigger,
  triggerKind,
  updateNodeProps,
  walkNodes,
  type IssuePath,
  type Node,
  type Project,
  type Transition,
  type TriggerSpec,
} from "@ui-editor/poc-model";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionListEditor } from "../../components/actions/ActionListEditor";
import { problemsUnder } from "../../components/actions/field-at";
import { ParamFields } from "../../components/actions/ParamFields";
import { CommitInput } from "../../components/form/CommitInput";
import { ExprHelpContext } from "../../components/form/expr-help";
import { closestField, fieldControl, useFieldGoal } from "../../components/form/field-goal";
import { FieldMessage } from "../../components/form/FieldMessage";
import { useEditor, type Place } from "../../state/store";
import { containerHelp, eventHelp, nodeHelp } from "../screen/node-help";
import { useOpening } from "../screen/opening";
import { focusOutline, swallowEnterRepeat } from "../screen/outline-focus";
import { triggerLabel } from "./graph";

const TRIGGERS: { kind: TriggerSpec["kind"]; label: string; note: string }[] = [
  { kind: "button", label: "ボタン（T1）", note: "ボタンを押すと遷移する" },
  {
    kind: "rowClick",
    label: "行クリック（T2）",
    note: "表の行を押すと、その行の値を渡して遷移する",
  },
  {
    kind: "selectButton",
    label: "選択＋ボタン（T3）",
    note: "表で行を選んでからボタン。未選択ならボタンは押せない",
  },
  {
    kind: "mount",
    label: "画面を開いたとき（T5）",
    note: "画面を開いたら遷移する（when で条件を付けられる）",
  },
];
const NEW = "";

/** トリガーを直す場所: 部品か、画面の設定の「画面を開いたとき」。 */
function triggerPlace({ from, node }: Transition): Place {
  return node
    ? { view: "screen", selection: { kind: "node", container: from, node } }
    : {
        view: "screen",
        selection: { kind: "container", id: from },
        goal: ["events", "mount"],
      };
}

/** 遷移から先の path の、このパネルの上の欄（`to`・`params.<名前>`）。付随アクションの中の欄なら undefined。 */
function fieldAt(rest: IssuePath): string | undefined {
  const [head, name] = rest;
  if (head === "to" || head === "dialog") return "to";
  return head === "params" && name !== undefined ? `params.${name}` : undefined;
}

/**
 * 選んだ遷移のパネル（FR-FLOW-04）: 遷移先・トリガー・渡す値・付随アクション。
 * この遷移（と付随アクション）についての検証のエラーは、その欄の下に出す
 * （検証の一覧の行から開いたら、フォーカスもそこへ移す）。
 * 式の欄には、遷移元の画面を「表示するデータ」で開いた直後の値で、候補と結果を出す（画面ビューと同じ）。
 */
export function TransitionPanel({
  project,
  transition: t,
}: {
  project: Project;
  transition: Transition;
}) {
  const edit = useEditor((s) => s.edit);
  const select = useEditor((s) => s.select);
  const goTo = useEditor((s) => s.goTo);
  const targets = containers(project);
  const name = (id: string) => targets.find((c) => c.container.id === id)?.container.name ?? id;
  const target = findContainer(project, t.to);
  const from = findContainer(project, t.from)!;
  const node = t.node ? findNodeIn(from.container.root, t.node) : undefined;
  const { opening } = useOpening(project, from.container);
  const help = useMemo(
    () =>
      node
        ? eventHelp(
            project,
            from.container,
            node,
            t.event,
            nodeHelp(project, from.container, node, opening),
          )
        : containerHelp(project, from.container, opening),
    [project, from, node, t.event, opening],
  );
  const actions = listAt(project, t);
  const reselect = (key: string | undefined) => select(key ? { kind: "transition", key } : null);
  const issues = useEditor((s) => s.issues);
  const row = Number(t.path.at(-1));
  /** 同じトリガーのアクション列の誤り（列から先の場所）。この遷移の、上の欄で直すものは除く。 */
  const all = problemsUnder(
    issues.flatMap((i) => (i.severity === "error" ? { rest: i.path, text: i.message } : [])),
    t.path.slice(0, -1),
  );
  const aboveOf = (rest: IssuePath) => (rest[0] === row ? fieldAt(rest.slice(1)) : undefined);
  /** 上の欄（遷移先・渡す値）の誤りと、行き先の印。 */
  const at = (field: string) => ({
    problem:
      all
        .filter((p) => aboveOf(p.rest) === field)
        .map((p) => p.text)
        .join("\n") || undefined,
    "data-field": field,
  });
  const panel = useRef<HTMLElement>(null);
  const goal = useEditor((s) => s.fieldGoal);
  useFieldGoal((goal) => {
    if (goal.length === 0) return undefined;
    const above = fieldAt(goal);
    if (above) return fieldControl(panel.current, above);
    return closestField(panel.current, ["action", row, ...goal]);
  });

  return (
    <aside ref={panel} className="inspector" aria-label="遷移の編集">
      <h3 data-place tabIndex={-1}>
        <span className={`kind-badge ${t.kind === "openDialog" ? "kind-dialog" : "kind-screen"}`}>
          {t.kind === "openDialog" ? "呼び出し" : "遷移"}
        </span>{" "}
        {name(t.from)} → {name(t.to)}
      </h3>

      <label className="row">
        <span>遷移先</span>
        <select
          data-field="to"
          aria-label="遷移先"
          aria-invalid={at("to").problem ? true : undefined}
          value={t.to}
          onChange={(e) =>
            edit("遷移先を変更", (d) => retargetTransition(d, t.key, e.target.value))
          }
        >
          {targets.map((c) => (
            <option key={c.container.id} value={c.container.id}>
              {c.kind === "screen" ? "画面" : "ダイアログ"}: {c.container.name}
            </option>
          ))}
        </select>
      </label>
      <FieldMessage problem={at("to").problem} />

      <h4>トリガー</h4>
      <p className="trigger-now">
        {triggerLabel(t)}
        {t.placeholder && <span className="placeholder-count">仮の部品</span>}
        <button
          className="link"
          title={
            t.node
              ? "画面ビューで、この部品を選んで開く"
              : "画面ビューで、この画面の「画面を開いたときのアクション」を開く"
          }
          onClick={() => {
            flushSync(() => goTo(triggerPlace(t)));
            // ビューが替わってこのパネルは消えるので、フォーカスは開いた画面の木へ移す
            if (t.node) focusOutline();
            swallowEnterRepeat();
          }}
        >
          画面ビューで開く
        </button>
      </p>
      {node?.type === "Button" && (
        <label className="row">
          <span>文言</span>
          <CommitInput
            aria-label="ボタンの文言"
            value={typeof node.props?.label === "string" ? node.props.label : ""}
            onCommit={(v) =>
              edit("ボタンの文言を変更", (d) =>
                updateNodeProps(d, t.from, node.id, { label: v || undefined }),
              )
            }
          />
        </label>
      )}
      {t.onClose ? (
        <p className="muted small">
          ダイアログ「{name(t.onClose.dialog)}」を閉じた結果（{t.onClose.result}
          ）で動く遷移です。トリガーは、そのダイアログを開くアクションの「閉じたとき」で決まります。
        </p>
      ) : (
        <TriggerForm
          project={project}
          transition={t}
          onApply={(spec) => {
            let key = "";
            if (edit("トリガーを変更", (d) => void (key = setTrigger(d, t.key, spec))))
              reselect(key);
          }}
        />
      )}

      <h4>渡す値</h4>
      <ExprHelpContext.Provider value={help}>
        <ParamFields
          project={project}
          to={t.to}
          params={t.params}
          at={at}
          onChange={(params) =>
            void edit("渡す値を変更", (d) => setTransitionParams(d, t.key, params))
          }
        />
      </ExprHelpContext.Provider>
      {target && !Object.keys(target.container.params ?? {}).length && !t.params && (
        <p className="muted small">遷移先「{target.container.name}」にパラメータはありません。</p>
      )}

      <h4>付随アクション</h4>
      <p className="muted small">
        同じトリガーで、遷移の前後に順に実行するアクション（例: 削除してから一覧へ）。
      </p>
      <ExprHelpContext.Provider value={help}>
        <ActionListEditor
          project={project}
          place={{ container: t.from, node: t.node, event: t.event }}
          label="付随アクション"
          field="action"
          actions={actions}
          own={row}
          problems={all.filter((p) => aboveOf(p.rest) === undefined)}
          goal={goal && goal.length > 0 && !fieldAt(goal) ? [row, ...goal] : undefined}
          onChange={({ actions: next, label, also, own }) => {
            let key: string | undefined;
            const done = edit(label, (d) => {
              also?.(d);
              key = setTransitionActions(d, t.key, next, own);
            });
            if (done) reselect(key);
          }}
        />
      </ExprHelpContext.Provider>

      <hr />
      <button
        className="danger"
        onClick={() => {
          if (edit("遷移を削除", (d) => deleteTransition(d, t.key))) select(null);
        }}
      >
        遷移を削除
      </button>
    </aside>
  );
}

function findNodeIn(root: Node | undefined, id: string): Node | undefined {
  let found: Node | undefined;
  if (root) walkNodes(root, [], (n) => (found ??= n.id === id ? n : undefined));
  return found;
}

function nodesOf(root: Node | undefined, type: string): Node[] {
  const out: Node[] = [];
  if (root) walkNodes(root, [], (n) => n.type === type && out.push(n));
  return out;
}

const nodeLabel = (n: Node) => {
  const text = n.props?.label ?? n.props?.text;
  return `${typeof text === "string" ? `${text}（${n.id}）` : n.id}${n.placeholder ? "・仮" : ""}`;
};

/** トリガーの種類と部品を選んで変える。 */
function TriggerForm({
  project,
  transition: t,
  onApply,
}: {
  project: Project;
  transition: Transition;
  onApply: (spec: TriggerSpec) => void;
}) {
  const from = findContainer(project, t.from);
  const current = triggerKind(project, t);
  const [kind, setKind] = useState<TriggerSpec["kind"]>(current);
  const buttons = nodesOf(from?.container.root, "Button");
  const tables = nodesOf(from?.container.root, "Table");
  const targetEntity = findContainer(project, t.to)?.container.entity;
  const defaultEntity = targetEntity ?? from?.container.entity ?? project.entities[0]?.id ?? "";
  const [button, setButton] = useState(t.nodeType === "Button" ? (t.node ?? NEW) : NEW);
  const [table, setTable] = useState(tables[0]?.id ?? NEW);
  const [entity, setEntity] = useState(defaultEntity);
  const kinds = TRIGGERS.filter((k) => k.kind !== "mount" || from?.kind === "screen");
  const needsEntity = (kind === "rowClick" && table === NEW) || kind === "selectButton";

  const spec = (): TriggerSpec => {
    switch (kind) {
      case "button":
        return { kind, node: button || undefined };
      case "rowClick":
        return { kind, node: table || undefined, entity: entity || undefined };
      case "selectButton":
        return { kind, node: button || undefined, table: table || undefined, entity };
      case "mount":
        return { kind };
    }
  };

  return (
    <div className="trigger-form">
      <div role="radiogroup" aria-label="トリガーの種類" className="trigger-kinds">
        {kinds.map((k) => (
          <label key={k.kind} className="inline" title={k.note}>
            <input
              type="radio"
              name="trigger-kind"
              checked={kind === k.kind}
              onChange={() => setKind(k.kind)}
            />
            {k.label}
          </label>
        ))}
      </div>
      {(kind === "rowClick" || kind === "selectButton") && (
        <label className="row">
          <span>表</span>
          <select
            aria-label="トリガーの表"
            value={table}
            onChange={(e) => setTable(e.target.value)}
          >
            {tables.map((n) => (
              <option key={n.id} value={n.id}>
                {nodeLabel(n)}
              </option>
            ))}
            <option value={NEW}>（新しい仮の表）</option>
          </select>
        </label>
      )}
      {needsEntity && (
        <label className="row">
          <span>{kind === "selectButton" ? "選ぶもの" : "表の中身"}</span>
          <select
            aria-label="トリガーのエンティティ"
            value={entity}
            onChange={(e) => setEntity(e.target.value)}
          >
            {project.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}（{e.id}）
              </option>
            ))}
          </select>
        </label>
      )}
      {(kind === "button" || kind === "selectButton") && (
        <label className="row">
          <span>ボタン</span>
          <select
            aria-label="トリガーのボタン"
            value={button}
            onChange={(e) => setButton(e.target.value)}
          >
            {buttons.map((n) => (
              <option key={n.id} value={n.id}>
                {nodeLabel(n)}
              </option>
            ))}
            <option value={NEW}>（新しい仮のボタン）</option>
          </select>
        </label>
      )}
      <button onClick={() => onApply(spec())} disabled={needsEntity && !entity}>
        トリガーを変更
      </button>
    </div>
  );
}
