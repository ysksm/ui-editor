import type { Node } from "@ui-editor/poc-model";

/** 部品の祖先（いちばん上から、その部品まで）。無ければ空。 */
export function nodeTrail(root: Node | undefined, id: string): Node[] {
  if (!root) return [];
  if (root.id === id) return [root];
  for (const child of root.children ?? []) {
    const rest = nodeTrail(child, id);
    if (rest.length > 0) return [root, ...rest];
  }
  return [];
}

/**
 * 選んでいる部品までの道のり（「› page › toolbar › back」）。途中を押すと、その部品（親の Box）を選ぶ。
 * 画面ビューの見出しの、画面の名前の後ろに出す。1 行に収め、入りきらなければ先頭のほう（いちばん上の Box）から縮める。
 */
export function Crumbs({
  trail,
  onSelect,
}: {
  trail: readonly Node[];
  onSelect: (id: string) => void;
}) {
  if (trail.length === 0) return null;
  return (
    <nav className="crumbs" aria-label="選んでいる部品の場所">
      <ol>
        {trail.map((node, i) => (
          <li key={i}>
            {i < trail.length - 1 ? (
              <button
                className="link"
                title={`${node.id} を選ぶ`}
                onClick={() => onSelect(node.id)}
              >
                {node.id}
              </button>
            ) : (
              <span aria-current="true" title={node.id}>
                {node.id}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
