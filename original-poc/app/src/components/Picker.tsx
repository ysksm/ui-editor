import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { isComposingKey } from "./form/useCommitField";

export interface PickerSection<T> {
  /** 組の見出し（"" なら出さない）。 */
  label: string;
  items: readonly T[];
}

/**
 * 打つ欄と、その下の候補の一覧（WAI-ARIA の combobox と listbox）。「探して開く」（palette/Palette.tsx）と
 * 「＋ 部品を追加…」（views/screen/AddNode.tsx）で使う。何を並べるか（`query` での絞り込み）は、使う側が決める。
 *
 * 打つ欄にフォーカスを置いたまま、↑ ↓ で候補を選び（端はつながる）、Enter かクリックで決める。
 */
export function Picker<T>({
  label,
  placeholder,
  query,
  onQuery,
  sections,
  row,
  onChoose,
  onTab,
}: {
  /** 打つ欄の、読み上げの名前。 */
  label: string;
  placeholder: string;
  query: string;
  onQuery: (query: string) => void;
  sections: readonly PickerSection<T>[];
  /** 候補 1 行の中身。 */
  row: (item: T) => ReactNode;
  onChoose: (item: T) => void;
  /** Tab を押した（渡さなければ、移る先が無いので、打つ欄に残る）。 */
  onTab?: () => void;
}) {
  const [active, setActive] = useState(0);
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const items = sections.flatMap((s) => s.items);

  useEffect(() => {
    list.current
      ?.querySelector('[role="option"][aria-selected="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [active, query]);

  const onKeyDown = (e: KeyboardEvent) => {
    // 変換中の Enter・↑ ↓ は変換のもの
    if (isComposingKey(e)) return;
    if (e.key === "Tab") {
      if (onTab) onTab();
      else e.preventDefault();
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const item = items[active];
      if (item !== undefined && !e.repeat) onChoose(item);
      return;
    }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || items.length === 0) return;
    e.preventDefault();
    setActive((active + step + items.length) % items.length);
  };

  let n = 0;
  return (
    <>
      <input
        className="picker-input"
        role="combobox"
        aria-label={label}
        aria-expanded="true"
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={items.length > 0 ? `${id}-${active}` : undefined}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => {
          onQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <div
        className="picker-list"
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
              <div className="picker-group" id={`${id}-g${i}`} role="presentation">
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
                  className="picker-row"
                  // 押しても、打つ欄からフォーカスを外さない
                  onMouseDown={(e) => e.preventDefault()}
                  // 一覧が動いて行がポインタの下に来ただけでは選ばない（ポインタを動かしたときだけ）
                  onPointerMove={() => at !== active && setActive(at)}
                  onClick={() => onChoose(item)}
                >
                  {row(item)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}
