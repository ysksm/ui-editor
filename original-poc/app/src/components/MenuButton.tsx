import { useId, useRef, useState } from "react";
import { Menu, type MenuItem } from "./Menu";

export type { MenuItem } from "./Menu";

/**
 * 押すとメニュー（Menu.tsx）が開くボタン（WAI-ARIA の menu button）。↓ で開くと最初の項目へ、↑ で開くと最後の項目へ移る。
 * もう一度押す・Esc・Tab・外を押す・選ぶ、で閉じる。
 *
 * 「選んだら、すぐ何かを足す」操作には、select でなくこれを使う: select は、閉じたままの矢印キーで値が変わる
 * 環境があり（Windows・Linux の Chrome など）、キーで通っただけで足してしまう。
 *
 * `float` は、スクロールするパネルの中に置くとき: 一覧を body の直下に浮かせて、パネルの端で切れないようにする。
 */
export function MenuButton({
  label,
  name,
  title,
  items,
  float = false,
}: {
  label: string;
  /** 読み上げの名前（見える文字だけでは、何のメニューか分からないとき）。 */
  name?: string;
  title?: string;
  items: readonly MenuItem[];
  float?: boolean;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // 開いているなら、開いたときにフォーカスを移す項目
  const [open, setOpen] = useState<"first" | "last" | null>(null);
  return (
    <div className="menu" ref={root}>
      <button
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        aria-controls={open ? id : undefined}
        aria-label={name}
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
        <Menu
          id={id}
          name={name ?? label}
          items={items}
          start={open}
          float={float ? () => button.current?.getBoundingClientRect() : undefined}
          owner={root}
          onClose={(back) => {
            setOpen(null);
            if (back) button.current?.focus();
          }}
        />
      )}
    </div>
  );
}
