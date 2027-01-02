import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

export interface MenuItem {
  label: string;
  title?: string;
  "aria-keyshortcuts"?: string;
  onSelect: () => void;
}

/**
 * 押すとメニューが開くボタン（WAI-ARIA の menu button）。
 * 開くと最初の項目へ（↑ で開いたら最後の項目へ）フォーカスが移り、↑ ↓・Home・End で動いて Enter で選ぶ。
 * Esc で閉じてボタンへ戻る。Tab・外を押す・選ぶ、でも閉じる。
 */
export function MenuButton({
  label,
  title,
  items,
}: {
  label: string;
  title?: string;
  items: readonly MenuItem[];
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // 開いているなら、開いたときにフォーカスを移す項目
  const [open, setOpen] = useState<"first" | "last" | null>(null);
  const entries = () => [
    ...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
  ];

  useEffect(() => {
    if (!open) return;
    entries()
      .at(open === "first" ? 0 : -1)
      ?.focus();
    const outside = (e: PointerEvent) => {
      if (!(e.target instanceof Node && root.current?.contains(e.target))) setOpen(null);
    };
    window.addEventListener("pointerdown", outside, true);
    return () => window.removeEventListener("pointerdown", outside, true);
  }, [open]);

  const onMenuKey = (e: KeyboardEvent) => {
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
    else if (e.key === "Escape") {
      setOpen(null);
      button.current?.focus();
    } else return;
    e.preventDefault();
  };

  return (
    <div
      className="menu"
      ref={root}
      // Tab などでメニューの外へ出たら閉じる（窓を離れただけのときは relatedTarget が無い。閉じない）
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(null);
      }}
    >
      <button
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        aria-controls={open ? id : undefined}
        title={title}
        onClick={() => setOpen(open ? null : "first")}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          setOpen(e.key === "ArrowDown" ? "first" : "last");
        }}
      >
        {label} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="menu-list" id={id} role="menu" aria-label={label} onKeyDown={onMenuKey}>
          {items.map((item) => (
            <button
              key={item.label}
              role="menuitem"
              tabIndex={-1}
              title={item.title}
              aria-keyshortcuts={item["aria-keyshortcuts"]}
              onClick={() => {
                // 先にボタンへ戻す（選んだ結果がモーダルを開いても、閉じた後の戻り先がある）
                setOpen(null);
                button.current?.focus();
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
