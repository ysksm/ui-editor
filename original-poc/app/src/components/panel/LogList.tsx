import { useEditor } from "../../state/store";

/** プレビューの記録（FR-RUN-06）: 実行したアクションとデータの変化。新しいものが上。失敗は赤。 */
export function LogList() {
  const log = useEditor((s) => s.runtime?.log);
  if (!log || log.length === 0)
    return (
      <p className="muted">
        {log
          ? "まだ記録はありません。プレビューを操作すると、実行したアクションとデータの変化がここに出ます"
          : "プレビューはまだ動いていません。「▶ プレビュー」で開いて操作すると、実行したアクションとデータの変化がここに出ます"}
      </p>
    );
  return (
    <ol className="preview-log" aria-label="ログ" reversed>
      {[...log].reverse().map((l) => (
        <li key={l.seq} className={`log-${l.level}`}>
          {l.container && <code className="muted">{l.container}</code>} {l.message}
        </li>
      ))}
    </ol>
  );
}
