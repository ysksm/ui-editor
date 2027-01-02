import type { Project } from "@ui-editor/poc-model";
import { currentFrame } from "@ui-editor/poc-runtime";
import { shownApp, useEditor } from "../../state/store";

/**
 * 画面・ダイアログの一覧（FR-FLOW-01）。選ぶと右のパネルで編集する。
 * 動かしているプレビューが見えている間は、それが今いる画面・ダイアログに印を付ける（フロー図のノードの ● と同じ意味）。
 */
export function ContainerList({
  project,
  selected,
}: {
  project: Project;
  selected: string | undefined;
}) {
  const select = useEditor((s) => s.select);
  const here = useEditor((s) => {
    const app = shownApp(s);
    return app ? currentFrame(app)?.container : undefined;
  });
  const entry = project.entry ?? project.screens[0]?.id;
  const item = (id: string, name: string, kind: "screen" | "dialog") => (
    <li key={id}>
      <button
        aria-pressed={selected === id}
        className={`container-item container-${kind}`}
        onClick={() => select({ kind: "container", id })}
      >
        {/* 長い名前・id は 1 行に省略する（全文は title） */}
        <span className="container-name" title={name}>
          {id === entry && (
            <span className="entry-mark" title="最初の画面">
              ▶
            </span>
          )}
          {name}
          {/* 印は CSS で描く点（文字にしない）。ボタンの名前に混ざらないよう読み上げからも外す */}
          {id === here && (
            <span className="here-mark" aria-hidden="true" title="プレビューで今いる場所" />
          )}
        </span>
        <code className="muted" title={id}>
          {id}
        </code>
      </button>
    </li>
  );
  return (
    <nav className="container-list" aria-label="画面とダイアログ">
      <h4>画面（{project.screens.length}）</h4>
      {project.screens.length === 0 ? (
        <p className="muted small">まだありません</p>
      ) : (
        <ul>{project.screens.map((s) => item(s.id, s.name, "screen"))}</ul>
      )}
      <h4>ダイアログ（{project.dialogs.length}）</h4>
      {project.dialogs.length === 0 ? (
        <p className="muted small">まだありません</p>
      ) : (
        <ul>{project.dialogs.map((d) => item(d.id, d.name, "dialog"))}</ul>
      )}
    </nav>
  );
}
