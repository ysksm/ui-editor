import { isMac, shortcutText, type ShortcutId } from "../../commands/shortcuts";
import { Modal } from "../Modal";

/** ショートカットの一覧（「?」・「探して開く」の「ショートカットの一覧」）。 */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal label="ショートカットの一覧" className="shortcuts" onClose={onClose} closeOnBackdrop>
      <h3>ショートカットの一覧</h3>
      <div className="shortcut-groups">
        {groups().map(({ label, rows }) => (
          <section key={label}>
            <h4>{label}</h4>
            <dl>
              {rows.map(([keys, text]) => (
                <div key={text}>
                  <dt>
                    {keys.map((k, i) => (
                      <span key={k}>
                        {i > 0 && " "}
                        <kbd>{k}</kbd>
                      </span>
                    ))}
                  </dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div className="modal-actions">
        <button onClick={onClose}>閉じる</button>
      </div>
    </Modal>
  );
}

function groups(): { label: string; rows: [keys: string[], text: string][] }[] {
  const save = isMac() ? "⌘S" : "Ctrl+S";
  const both = (...ids: ShortcutId[]) => ids.map(shortcutText);
  return [
    {
      label: "どこでも",
      rows: [
        [[shortcutText("palette")], "探して開く（画面・エンティティ・部品・操作）"],
        [[save], "保存（打ちかけの欄は、確定してから）"],
        [[shortcutText("saveAs")], "名前を付けて保存"],
        [[shortcutText("undo")], "元に戻す（打ちかけの欄では、文字の取り消し）"],
        [[shortcutText("redo")], "やり直す"],
        [[shortcutText("shortcuts")], "この一覧（文字を打つ欄の外で）"],
      ],
    },
    {
      label: "画面ビューの木",
      rows: [
        [["↑", "↓"], "上・下の行の部品を選ぶ（Home・End で、先頭・末尾へ）"],
        [["←", "→"], "Box を畳む・開く（もう一度で、外の Box へ・中の部品へ）"],
        [["Enter"], "部品のパネルの欄へ移る"],
        [both("nodeUp", "nodeDown"), "前へ・後ろへ動かす"],
        [both("nodeOut", "nodeInto"), "Box の外へ出す・前の Box の中へ入れる"],
        [[shortcutText("nodeWrap")], "Box で包む"],
        [[shortcutText("nodeDuplicate")], "複製する"],
        [["Delete", "Backspace"], "部品を消す"],
        [[shortcutText("nodeMenu")], "部品のメニューを出す（右クリックと同じ）"],
      ],
    },
    {
      label: "パネルの欄",
      rows: [
        [["Enter"], "確定する（欄の外へ移っても確定）"],
        [["Esc"], "打ちかけを、元の値へ戻す"],
        [["Ctrl+Space"], "式の欄で、候補を全部出す（↑ ↓ で選び、Enter・Tab で入れる）"],
      ],
    },
    {
      label: "データの表",
      rows: [
        [["↑", "↓", "←", "→"], "ほかのセルへ移る（Home・End で、行の端へ）"],
        [["Enter", "F2"], "セルを直す（そのまま打つと、置き換える）"],
        [["Enter", "Tab"], "確定する（Tab なら、隣のセルへ移る）"],
        [["Esc"], "打ちかけを、元の値へ戻す"],
      ],
    },
    {
      label: "プレビュー・仕切り",
      rows: [
        [
          ["Esc"],
          "画面ビューの「動かす」を「選ぶ」に戻す（ほかのビューでは「部品を選ぶ」を切にする）",
        ],
        [["←", "→"], "左右の列・プレビューの幅を変える（仕切りの上で）"],
        [["↑", "↓"], "下のパネルの高さを変える（仕切りの上で）"],
      ],
    },
  ];
}
