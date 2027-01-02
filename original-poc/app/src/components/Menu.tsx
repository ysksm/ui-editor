import { Fragment, useEffect, useId, useRef, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { shortcutAria, shortcutText, type ShortcutId } from "../commands/shortcuts";
import { usePopup } from "./usePopup";

export interface MenuItem {
  label: string;
  /** 組の見出し（同じ組の項目は、続けて並べる）。 */
  group?: string;
  /** 前に区切りの線を引く。 */
  divided?: boolean;
  /** 項目の下に出す 1 行の説明（選べない項目では、その理由）。 */
  note?: string | undefined;
  /** 選べない項目。フォーカスは止まる（理由を読めるように）が、押しても何も起きない。 */
  disabled?: boolean;
  /** 選べない理由を短く。右端の、キーの書き方が出る所に出す（`note` と違って、項目の高さが変わらない）。 */
  reason?: string | undefined;
  title?: string;
  "aria-keyshortcuts"?: string;
  /** 同じことをするキー操作。右端に書き方を出す（押したときに動かすのは、メニューではない）。 */
  shortcut?: ShortcutId | undefined;
  onSelect: () => void;
}

/** 浮かせるメニューの幅の下限・上限（px）。 */
const SIZE = { min: 270, max: 320 };

/** 続けて並んでいる同じ組の項目を、1 つにまとめる。 */
function grouped(items: readonly MenuItem[]): { name: string | undefined; items: MenuItem[] }[] {
  const out: { name: string | undefined; items: MenuItem[] }[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (last && last.name === item.group) last.items.push(item);
    else out.push({ name: item.group, items: [item] });
  }
  return out;
}

/**
 * 開いているメニューの一覧（WAI-ARIA の menu）。ボタンから（MenuButton.tsx）も、右クリックから（NodeMenu.tsx）も、これを出す。
 * 開くと最初の項目（`start="last"` なら最後の項目）へフォーカスが移り、↑ ↓・Home・End で動いて Enter で選ぶ。
 * Esc・Tab・外を押す・選ぶ、で閉じる。
 *
 * `float`（相手の場所）を渡すと、body の直下に浮かせて、そのすぐ下に出す（スクロールするパネルの端で切れない）。
 */
export function Menu({
  id,
  name,
  items,
  start = "first",
  float,
  owner,
  onClose,
}: {
  id?: string;
  /** 読み上げの名前。 */
  name: string;
  items: readonly MenuItem[];
  start?: "first" | "last";
  float?: (() => DOMRect | undefined) | undefined;
  /** メニューを開いたもの（ここを押しても、外を押したことにしない。開いたボタンが、自分で閉じる）。 */
  owner?: RefObject<HTMLElement | null>;
  /** 閉じる。`back` は、フォーカスを、開いた所へ戻すか。 */
  onClose: (back: boolean) => void;
}) {
  const own = useId();
  const list = useRef<HTMLDivElement>(null);
  const entries = () => [
    ...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
  ];
  const floating = float !== undefined;
  const popup = usePopup(list, { box: float, size: SIZE, owner, onClose });
  useEffect(() => {
    entries()
      .at(start === "first" ? 0 : -1)
      ?.focus();
  }, [start]);

  const onKeyDown = (e: KeyboardEvent) => {
    const all = entries();
    const i = all.indexOf(document.activeElement as HTMLElement);
    const to =
      e.key === "ArrowDown"
        ? (i + 1) % all.length
        : e.key === "ArrowUp"
          ? (i - 1 + all.length) % all.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? all.length - 1
              : undefined;
    if (to !== undefined) all[to]?.focus();
    else if (e.key === "Escape") onClose(true);
    else {
      // 浮かせた一覧からの Tab は、開いた所から進める（一覧は DOM の終わりにあるので、任せるとページの外へ出る）
      if (e.key === "Tab" && floating) onClose(true);
      return;
    }
    e.preventDefault();
  };

  const entry = (item: MenuItem) => (
    <button
      key={item.label}
      role="menuitem"
      className={item.divided ? "divided" : undefined}
      tabIndex={-1}
      title={item.title}
      aria-disabled={item.disabled ? true : undefined}
      aria-keyshortcuts={
        item["aria-keyshortcuts"] ?? (item.shortcut && shortcutAria(item.shortcut))
      }
      onClick={() => {
        if (item.disabled) return;
        // 先に閉じて、開いた所へ戻す（選んだ結果がモーダルを開いても、閉じた後の戻り先がある）
        onClose(true);
        item.onSelect();
      }}
    >
      {item.reason || item.shortcut ? (
        <span className="menu-line">
          <span className="menu-label">{item.label}</span>
          {item.reason ? (
            <span className="menu-reason">{item.reason}</span>
          ) : (
            // 読み上げには、aria-keyshortcuts で伝わる
            <kbd aria-hidden="true">{shortcutText(item.shortcut!)}</kbd>
          )}
        </span>
      ) : (
        item.label
      )}
      {item.note && <span className="menu-note">{item.note}</span>}
    </button>
  );
  const menu = (
    <div
      className={floating ? "menu-list float" : "menu-list"}
      ref={list}
      id={id ?? own}
      role="menu"
      aria-label={name}
      onKeyDown={onKeyDown}
      {...popup}
      // キーで開いたときに、後から来るブラウザのメニュー（キーを離したとき）や、メニューの上の右クリックを重ねない
      onContextMenu={(e) => e.preventDefault()}
    >
      {grouped(items).map((group, i) =>
        group.name === undefined ? (
          <Fragment key={i}>{group.items.map(entry)}</Fragment>
        ) : (
          <div key={i} role="group" aria-labelledby={`${id ?? own}-${i}`}>
            <div className="menu-group" id={`${id ?? own}-${i}`}>
              {group.name}
            </div>
            {group.items.map(entry)}
          </div>
        ),
      )}
    </div>
  );
  return floating ? createPortal(menu, document.body) : menu;
}
