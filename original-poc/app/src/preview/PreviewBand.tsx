/**
 * プレビューの枠の上に出す 1 行の知らせ（帯）: サンプルデータが変わった・アクションが失敗した・別の画面を表示中。
 * 道具（区画ではツールバー、画面ビューの中央では「選ぶ｜動かす」の行）と装置の枠の間に、入れ物（.preview-bands）ごと置く。
 * フレーム（.pv-frame）と送る箱の外に置く（中身と一緒に流れない。書き出したアプリには無いものだと分かる）。
 * 帯そのものはフォーカスを受けない。文は 1 行に収め、入らない分は省略する（全文は title）。
 *
 * 区画の中にも出るので、ボタンの名前に「戻る」「最初から」「編集」「ログ」「ダイアログ」「閉じる」を入れない
 * （QA とテストは、区画の中のボタンをそれらで引く・数える）。
 */
export function PreviewBand({
  tone,
  text,
  title,
  action,
  onDismiss,
}: {
  /** info: 知らせ / warn: 確かめてほしいこと / failure: アクションの失敗。 */
  tone: "info" | "warn" | "failure";
  text: string;
  /** 文の title（省略されたときに読める全文・補足）。無ければ text。 */
  title?: string | undefined;
  action?: { label: string; title: string; onClick: () => void } | undefined;
  /** 右端の ×（渡したときだけ出す）。 */
  onDismiss?: (() => void) | undefined;
}) {
  return (
    <div className={`preview-band preview-band-${tone}`}>
      {/* 読み上げるのは文だけ（ボタンの名前は入れない）。失敗はすぐ伝える */}
      <span
        className="preview-band-text"
        role={tone === "failure" ? "alert" : "status"}
        title={title ?? text}
      >
        {text}
      </span>
      {action && (
        <button onClick={action.onClick} title={action.title}>
          {action.label}
        </button>
      )}
      {onDismiss && (
        <button
          className="link close"
          onClick={onDismiss}
          aria-label="この知らせを消す"
          title="この知らせを消す（次の操作がうまくいったときにも消える）"
        >
          ×
        </button>
      )}
    </div>
  );
}
