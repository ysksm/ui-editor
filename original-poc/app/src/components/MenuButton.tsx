import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { followScroll, placeNear } from "./float";

export interface MenuItem {
  label: string;
  /** 組の見出し（同じ組の項目は、続けて並べる）。 */
  group?: string;
  /** 項目の下に出す 1 行の説明（選べない項目では、その理由）。 */
  note?: string | undefined;
  /** 選べない項目。フォーカスは止まる（理由を読めるように）が、押しても何も起きない。 */
  disabled?: boolean;
  title?: string;
  "aria-keyshortcuts"?: string;
  onSelect: () => void;
}

/** 浮かせるメニューの幅の下限・上限（px）。 */
const FLOAT = { min: 250, max: 320 };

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
 * 押すとメニューが開くボタン（WAI-ARIA の menu button）。
 * 開くと最初の項目へ（↑ で開いたら最後の項目へ）フォーカスが移り、↑ ↓・Home・End で動いて Enter で選ぶ。
 * Esc で閉じてボタンへ戻る。Tab・外を押す・選ぶ、でも閉じる。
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
  const list = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // 開いているなら、開いたときにフォーカスを移す項目
  const [open, setOpen] = useState<"first" | "last" | null>(null);
  const entries = () => [
    ...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
  ];
  /** メニューの中か（浮かせた一覧は、DOM ではボタンの外にある）。 */
  const inside = (at: EventTarget | null) =>
    at instanceof Node &&
    (root.current?.contains(at) === true || list.current?.contains(at) === true);

  // 置き場所は、フォーカスを移す前に決める（先に移すと、ブラウザが画面の外の項目を見せようとして送る）
  useLayoutEffect(() => {
    if (!open || !float) return;
    const place = () => {
      if (list.current && button.current)
        placeNear(list.current, button.current.getBoundingClientRect(), FLOAT);
    };
    place();
    return followScroll(place);
  }, [open, float]);
  useEffect(() => {
    if (!open) return;
    entries()
      .at(open === "first" ? 0 : -1)
      ?.focus();
    const outside = (e: PointerEvent) => {
      if (!inside(e.target)) setOpen(null);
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
    } else {
      // 浮かせた一覧からの Tab は、ボタンの所から進める（一覧は DOM の終わりにあるので、任せるとページの外へ出る）
      if (e.key === "Tab" && float) {
        setOpen(null);
        button.current?.focus();
      }
      return;
    }
    e.preventDefault();
  };

  const entry = (item: MenuItem) => (
    <button
      key={item.label}
      role="menuitem"
      tabIndex={-1}
      title={item.title}
      aria-disabled={item.disabled ? true : undefined}
      aria-keyshortcuts={item["aria-keyshortcuts"]}
      onClick={() => {
        if (item.disabled) return;
        // 先にボタンへ戻す（選んだ結果がモーダルを開いても、閉じた後の戻り先がある）
        setOpen(null);
        button.current?.focus();
        item.onSelect();
      }}
    >
      {item.label}
      {item.note && <span className="menu-note">{item.note}</span>}
    </button>
  );
  const menu = open && (
    <div
      className={float ? "menu-list float" : "menu-list"}
      ref={list}
      id={id}
      role="menu"
      aria-label={name ?? label}
      onKeyDown={onMenuKey}
    >
      {grouped(items).map((group, i) =>
        group.name === undefined ? (
          <Fragment key={i}>{group.items.map(entry)}</Fragment>
        ) : (
          <div key={i} role="group" aria-labelledby={`${id}-${i}`}>
            <div className="menu-group" id={`${id}-${i}`}>
              {group.name}
            </div>
            {group.items.map(entry)}
          </div>
        ),
      )}
    </div>
  );

  return (
    <div
      className="menu"
      ref={root}
      // Tab などでメニューの外へ出たら閉じる（窓を離れただけのときは relatedTarget が無い。閉じない）
      onBlur={(e) => {
        if (e.relatedTarget && !inside(e.relatedTarget)) setOpen(null);
      }}
    >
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
      {menu && (float ? createPortal(menu, document.body) : menu)}
    </div>
  );
}
