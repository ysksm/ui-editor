import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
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
import { isComposingKey } from "../form/useCommitField";
import { Modal } from "../Modal";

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
 * 打つ欄（combobox）にフォーカスを置いたまま、↑ ↓ で候補（listbox）を選び、Enter で開く。
 * 選んだら、先に閉じてから動かす（フォーカスが元の場所へ戻ってから、開いた場所へ移る。操作が別のダイアログを開いても重ならない）。
 */
export function Palette({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  // 開いている間、後ろは変わらないので、引く相手は 1 回だけ作る
  const [index] = useState(() => paletteIndex(store));
  const [recent] = useState(() => store.getState().recentItems);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const id = useId();
  const list = useRef<HTMLDivElement>(null);

  const typed = query.trim() !== "";
  const { sections, rest } = useMemo(() => {
    if (!typed) return { sections: startSections(index, recent), rest: 0 };
    const found = searchItems(index, query);
    return {
      sections: found.length > 0 ? [{ label: "", items: found.slice(0, LIMIT) }] : [],
      rest: Math.max(0, found.length - LIMIT),
    };
  }, [index, recent, query, typed]);
  const rows = sections.flatMap((s) => s.items);

  useEffect(() => {
    list.current
      ?.querySelector('[role="option"][aria-selected="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [active, query]);

  const choose = (item: PaletteItem | undefined) => {
    if (!item) return;
    store.getState().rememberItem(item.id);
    flushSync(onClose);
    item.run();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // 変換中の Enter・↑ ↓ は変換のもの。Tab で移る先は無いので、打つ欄に残る（続けて打てるように）
    if (isComposingKey(e)) return;
    if (e.key === "Tab") e.preventDefault();
    if (e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) choose(rows[active]);
      return;
    }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || rows.length === 0) return;
    e.preventDefault();
    setActive((active + step + rows.length) % rows.length);
  };

  let n = 0;
  return (
    <Modal label="探して開く" className="palette" onClose={onClose} closeOnBackdrop>
      <input
        className="palette-input"
        role="combobox"
        aria-label="探すもの"
        aria-expanded="true"
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={rows.length > 0 ? `${id}-${active}` : undefined}
        placeholder="画面・エンティティ・部品・操作を、名前か id で探す"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <div
        className="palette-list"
        id={`${id}-list`}
        role="listbox"
        aria-label="候補"
        tabIndex={-1}
        ref={list}
      >
        {sections.map((section, i) => (
          <div
            key={section.label}
            role={section.label ? "group" : undefined}
            aria-labelledby={section.label ? `${id}-g${i}` : undefined}
          >
            {section.label && (
              <div className="palette-group" id={`${id}-g${i}`} role="presentation">
                {section.label}
              </div>
            )}
            {section.items.map((item) => {
              const at = n++;
              return (
                <div
                  key={at}
                  id={`${id}-${at}`}
                  role="option"
                  aria-selected={at === active}
                  className="palette-row"
                  // 押しても、打つ欄からフォーカスを外さない
                  onMouseDown={(e) => e.preventDefault()}
                  // 一覧が動いて行がポインタの下に来ただけでは選ばない（ポインタを動かしたときだけ）
                  onPointerMove={() => at !== active && setActive(at)}
                  onClick={() => choose(item)}
                >
                  <span className={`kind-badge palette-kind kind-${item.kind}`}>
                    {KIND_LABELS[item.kind]}
                  </span>
                  <span className="palette-label">{item.label}</span>
                  {item.sub && <span className="palette-sub muted">{item.sub}</span>}
                  <span className="palette-where muted">
                    {item.shortcut ? <kbd>{shortcutText(item.shortcut)}</kbd> : item.where}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="palette-note muted small" role="status">
        {rows.length === 0
          ? "見つかりません"
          : rest > 0
            ? `ほかに ${rest} 件。続けて打つと絞れます`
            : typed
              ? `${rows.length} 件`
              : "打つと、属性・ほかの画面の部品・使われている所も引けます"}
      </p>
    </Modal>
  );
}
