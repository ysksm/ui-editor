import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import {
  paletteIndex,
  searchItems,
  startSections,
  type PaletteItem,
  type PaletteKind,
} from "../../commands/items";
import { shortcutText } from "../../commands/shortcuts";
import { useEditorStore } from "../../state/store";
import { Modal } from "../Modal";
import { Picker } from "../Picker";

const KIND_LABELS: Record<PaletteKind, string> = {
  screen: "画面",
  dialog: "ダイアログ",
  entity: "ER",
  data: "データ",
  command: "操作",
  node: "部品",
  field: "属性",
  usage: "参照",
};
/** 1 度に出す行の上限（打つほど減るので、続きは打って絞ってもらう）。 */
const LIMIT = 60;

/**
 * 「探して開く」（⌘K / Ctrl+K・ヘッダーの「探す」）。画面・ダイアログ・エンティティ・部品・操作を、名前や id で引いて開く。
 * 打つ欄にフォーカスを置いたまま、↑ ↓ で候補を選び、Enter で開く（Picker.tsx）。
 * 選んだら、先に閉じてから動かす（フォーカスが元の場所へ戻ってから、開いた場所へ移る。操作が別のダイアログを開いても重ならない）。
 */
export function Palette({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  // 開いている間、後ろは変わらないので、引く相手は 1 回だけ作る
  const [index] = useState(() => paletteIndex(store));
  const [recent] = useState(() => store.getState().recentItems);
  const [query, setQuery] = useState("");

  const typed = query.trim() !== "";
  const { sections, rest } = useMemo(() => {
    if (!typed) return { sections: startSections(index, recent), rest: 0 };
    const found = searchItems(index, query);
    return {
      sections: found.length > 0 ? [{ label: "", items: found.slice(0, LIMIT) }] : [],
      rest: Math.max(0, found.length - LIMIT),
    };
  }, [index, recent, query, typed]);
  const shown = sections.reduce((n, s) => n + s.items.length, 0);

  const choose = (item: PaletteItem) => {
    store.getState().rememberItem(item.id);
    flushSync(onClose);
    item.run();
  };
  return (
    <Modal label="探して開く" className="palette" onClose={onClose} closeOnBackdrop>
      <Picker
        label="探すもの"
        placeholder="画面・エンティティ・部品・操作を、名前か id で探す"
        query={query}
        onQuery={setQuery}
        sections={sections}
        onChoose={choose}
        row={(item) => (
          <>
            <span className={`kind-badge palette-kind kind-${item.kind}`}>
              {KIND_LABELS[item.kind]}
            </span>
            <span className="palette-label">{item.label}</span>
            {item.sub && <span className="palette-sub muted">{item.sub}</span>}
            <span className="palette-where muted">
              {item.shortcut ? <kbd>{shortcutText(item.shortcut)}</kbd> : item.where}
            </span>
          </>
        )}
      />
      <p className="palette-note muted small" role="status">
        {shown === 0
          ? "見つかりません"
          : rest > 0
            ? `ほかに ${rest} 件。続けて打つと絞れます`
            : typed
              ? `${shown} 件`
              : "打つと、属性・ほかの画面の部品・使われている所も引けます"}
      </p>
    </Modal>
  );
}
