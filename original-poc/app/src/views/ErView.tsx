import {
  addRelation,
  relationDataLoss,
  setEntityPosition,
  setErPositions,
  type RelationKind,
} from "@ui-editor/poc-model";
import { ReactFlowProvider, type EdgeTypes, type NodeTypes } from "@xyflow/react";
import { useCallback, useMemo, useState } from "react";
import { Diagram, spoken, useArrange } from "../layout/Diagram";
import { DiagramOverview } from "../layout/DiagramOverview";
import { useDiagramView } from "../layout/useDiagramView";
import { useEditor, useEditorStore } from "../state/store";
import { EntityTree } from "./data/EntityTree";
import { EntityNode, type EntityFlowNode } from "./er/EntityNode";
import { EntityPanel } from "./er/EntityPanel";
import { ErEdge, type ErFlowEdge } from "./er/ErEdge";
import { addEntityTo } from "./er/add-entity";
import { erAutoPositions, erGraph } from "./er/graph";
import { IeMarkers } from "./er/markers";
import { RelationDialog } from "./er/RelationDialog";

const nodeTypes: NodeTypes = { entity: EntityNode };
const edgeTypes: EdgeTypes = { er: ErEdge };

/** ER 図（FR-ER-01〜03）。エンティティを選ぶと右のパネルで編集する。 */
export function ErView() {
  return (
    <ReactFlowProvider>
      <ErCanvas />
    </ReactFlowProvider>
  );
}

function ErCanvas() {
  const store = useEditorStore();
  const project = useEditor((s) => s.project);
  const issues = useEditor((s) => s.issues);
  const selection = useEditor((s) => s.selection);
  const edit = useEditor((s) => s.edit);
  const select = useEditor((s) => s.select);
  const requestConfirm = useEditor((s) => s.requestConfirm);
  // 図の幅が変わったら全体を合わせ直し、図の外で選んだものが視界の外なら入れる
  const view = useDiagramView(selection?.kind === "entity" ? selection : undefined);
  const arrange = useArrange(view);
  const [pending, setPending] = useState<{ from: string; to: string } | null>(null);

  const graph = useMemo(() => erGraph(project, issues), [project, issues]);
  const selectedEntity = selection?.kind === "entity" ? selection.id : undefined;
  const selectedField = selection?.kind === "entity" ? selection.field : undefined;

  const nodes = useMemo<EntityFlowNode[]>(
    () =>
      graph.nodes.map((n) => {
        const selected = n.id === selectedEntity;
        return {
          id: n.id,
          type: "entity",
          position: n.position,
          data: { ...n.data, selected },
          selected,
          ...spoken("エンティティ", n.data.entity.name),
        };
      }),
    [graph, selectedEntity],
  );

  const nameOf = useCallback(
    (id: string) => project.entities.find((e) => e.id === id)?.name ?? id,
    [project],
  );
  const edges = useMemo<ErFlowEdge[]>(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        type: "er",
        source: e.source,
        target: e.target,
        data: e.data,
        selected: selectedEntity === e.data.entity && selectedField === e.data.field,
        ...spoken(
          e.data.kind === "nest" ? "入れ子" : "参照",
          `${nameOf(e.source)} → ${nameOf(e.target)}（${e.data.label}）`,
        ),
      })),
    [graph, nameOf, selectedEntity, selectedField],
  );

  const entity = project.entities.find((e) => e.id === selectedEntity);

  const connect = (from: string, to: string, kind: RelationKind) => {
    setPending(null);
    const run = () => {
      let created = { entity: "", field: "" };
      if (edit("関係を追加", (d) => void (created = addRelation(d, from, to, kind))))
        select({ kind: "entity", id: created.entity, field: created.field });
    };
    const loss = relationDataLoss(project, to, kind);
    if (loss > 0)
      requestConfirm(
        `${to} のデータ ${loss} 件は消えます（親の中に移せないため）。続けますか？`,
        "続ける",
        run,
      );
    else run();
  };

  return (
    <div className="er-view">
      <div className="view-toolbar">
        <button className="primary" onClick={() => addEntityTo(store)}>
          ＋ エンティティ
        </button>
        <button
          onClick={() => arrange("ER 図を整列", (d) => setErPositions(d, erAutoPositions(project)))}
          disabled={project.entities.length === 0}
        >
          整列
        </button>
        <span className="legend">
          <span className="legend-nest">― 入れ子（親の中に子を持つ）</span>
          <span className="legend-ref">- - 参照（外部キー）</span>
        </span>
      </div>
      <div className="er-body">
        <EntityTree
          project={project}
          selected={selectedEntity}
          onSelect={(id) => select({ kind: "entity", id })}
        />
        <Diagram<EntityFlowNode, ErFlowEdge>
          className="er-canvas"
          label="ER 図"
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          view={view}
          nameOf={nameOf}
          onMoved={(id, position) =>
            edit("エンティティを移動", (d) => setEntityPosition(d, id, position))
          }
          onPick={(id) => select({ kind: "entity", id })}
          onPickEdge={({ data }) =>
            data && select({ kind: "entity", id: data.entity, field: data.field })
          }
          onClear={() => select(null)}
          onConnect={(from, to) => from !== to && setPending({ from, to })}
        >
          <IeMarkers />
          {project.entities.length === 0 && (
            <p className="canvas-empty muted">「＋ エンティティ」でエンティティを作ってください</p>
          )}
        </Diagram>
        {entity ? (
          <EntityPanel key={entity.id} entity={entity} selectedField={selectedField} />
        ) : (
          <ErOverview />
        )}
      </div>
      {pending && (
        <RelationDialog
          from={pending.from}
          to={pending.to}
          onChoose={(kind) => connect(pending.from, pending.to, kind)}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}

/** 何も選んでいないときの、右のパネル。 */
function ErOverview() {
  const project = useEditor((s) => s.project);
  const issues = useEditor((s) => s.issues);
  const relations = project.entities.flatMap((e) => e.fields).filter((f) => f.entity);
  const nested = relations.filter((f) => f.type === "children").length;
  return (
    <DiagramOverview
      title="ER 図"
      counts={[
        ["エンティティ", project.entities.length],
        ["関係", `${relations.length}（入れ子 ${nested}・参照 ${relations.length - nested}）`],
      ]}
      issues={issues.filter((i) => i.path[0] === "entities")}
    >
      <li>エンティティか線を押す: 名前・属性・関係を、ここで編集する</li>
      <li>右の点から相手へドラッグする（点と相手を続けて押してもよい）: 関係を作る</li>
    </DiagramOverview>
  );
}
