import { findContainer, findNode, type Project } from "@ui-editor/poc-model";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  contentAt,
  coversView,
  innerScroller,
  markOf,
  moveTabOrigin,
  NODE_ATTR,
  nodeAt,
  nodesById,
  relativeBox,
  wheelPixels,
  type Box,
  type Mark,
} from "./marks";
import { NodeHoverContext, useHoveredNode } from "./node-hover";

interface MarkView extends Mark {
  kind: "selected" | "hover";
  /** 種類と id（CSS の `::before` + `attr()` で出す。DOM の文字にはしない）。"" なら出さない。 */
  label: string;
}

interface Measured {
  marks: MarkView[];
  /** フレームの中身（.pv-frame-body）の位置。「部品を選ぶ」の面をここに合わせる。 */
  body: Box | null;
}

const EMPTY: Measured = { marks: [], body: null };

const child = (parent: Element | null | undefined, className: string) =>
  [...(parent?.children ?? [])].find((c) => c.classList.contains(className));

interface Props {
  project: Project;
  /** このフレームが表示している画面・ダイアログの id（ラベルに部品の種類を出すために使う）。 */
  container: string;
  /** 枠を出す部品の id（このフレームの画面で選んでいる部品。無ければ undefined）。 */
  selected: string | undefined;
  /** 「部品を選ぶ」が入か。入の間は、中身を押すとアクションの代わりに onPick が呼ばれる。 */
  picking: boolean;
  onPick: (node: string) => void;
  /** 部品を右クリックした（キーボードのメニューのキーでも）。渡さなければ、ブラウザのメニューのまま。 */
  onMenu?: ((node: string, box: DOMRect) => void) | undefined;
}

/** フレームに重ねる層（NodeLayer）。枠も面も要らない間は置かない。 */
export function NodeMarks(props: Props) {
  const lit = useHoveredNode((at) =>
    at?.from === "tree" && at.container === props.container ? at.node : undefined,
  );
  if (props.selected === undefined && !props.picking && lit === undefined) return null;
  return <NodeLayer {...props} lit={lit} />;
}

/**
 * プレビューのフレームに重ねる層: 木で選んだ部品の「選択の枠」・木の行にポインタを載せた部品の薄い枠と、
 * 部品を選ぶ間（画面ビューの中央の「選ぶ」・区画の「部品を選ぶ」）の透明な面。
 *
 * 送る箱（`.preview-scroll`・`.preview-dialog`）の中に、フレーム（`.pv-frame`）の兄弟として置く。
 * 層は箱の中身の左上に貼り付いて中身と一緒に動くので、
 * 枠の位置（部品の矩形 − 層の矩形）はスクロールしても変わらない。測り直すのは、描画のたびと、
 * 箱・フレームの大きさ・フレームの中の DOM が変わったとき。
 *
 * 層は読み上げにもフォーカスにも関わらない（aria-hidden・tabIndex なし）。帯（z-index 2）より下にあるので、
 * 帯にかぶらず、帯の中のボタンは「部品を選ぶ」の間も押せる。
 *
 * 面は中身を覆うので、面が無いときにブラウザがしていたことを 2 つ、代わりにする:
 * 中身の中の送れる箱（横に長い表）をホイールで送ることと、部品の無い所を押したときに、そこを Tab の出発点にすること
 * （部品を選んだときは、フォーカスは木の行へ移る = onPick の側）。
 * キーボードで中のボタンを押したとき（面を通らない click・メニューのキー）も、入の間はアクションの代わりにその部品を選ぶ。
 * 入の間も、Tab での移動・欄への入力・箱のキーボードでの送りは今までどおり。
 */
function NodeLayer({
  project,
  container,
  selected,
  picking,
  onPick,
  onMenu,
  lit,
}: Props & {
  /** 木の行にポインタが載っている部品。 */
  lit: string | undefined;
}) {
  /** 枠のラベル（木の行と同じ「種類 id」）。 */
  const label = (id: string) => {
    const node = findNode(findContainer(project, container)?.container.root, id);
    return node ? `${node.type} ${id}` : id;
  };
  const ref = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<Measured>(EMPTY);
  // 「部品を選ぶ」の間にポインタが載っている部品（どれが選ばれるかを薄い色の枠で見せる。木の行も光らせる）
  const [hover, setHover] = useState<Element | null>(null);
  /** 面の上のポインタの位置（面の外なら null）。 */
  const pointer = useRef<{ clientX: number; clientY: number } | null>(null);
  const [frame, setFrame] = useState<Element | null>(null);

  const measure = () => {
    const layer = ref.current;
    const frameEl = child(layer?.parentElement, "pv-frame") ?? null;
    const body = child(frameEl, "pv-frame-body");
    setFrame((prev) => (prev === frameEl ? prev : frameEl));
    let next = EMPTY;
    if (layer && frameEl && body) {
      const origin = layer.getBoundingClientRect();
      const frameBox = relativeBox(frameEl.getBoundingClientRect(), origin);
      const bodyBox = relativeBox(body.getBoundingClientRect(), origin);
      const mark = (el: Element, kind: MarkView["kind"], text: string): MarkView => ({
        ...markOf(relativeBox(el.getBoundingClientRect(), origin), frameBox, bodyBox),
        kind,
        label: text,
      });
      const marks: MarkView[] = [];
      if (selected !== undefined)
        // repeat で同じ部品が並ぶときは全部に枠を出す。ラベルは先頭だけ
        nodesById(body, selected).forEach((el, i) =>
          marks.push(mark(el, "selected", i === 0 ? label(selected) : "")),
        );
      // ポインタが載っている部品。選んでいる部品の上では出さない（選択の枠がもう出ている）
      const hovered = picking && hover && body.contains(hover) ? hover : null;
      const hoveredId = hovered?.getAttribute(NODE_ATTR) ?? "";
      if (hovered && hoveredId !== selected) marks.push(mark(hovered, "hover", label(hoveredId)));
      if (lit !== undefined && lit !== selected)
        nodesById(body, lit).forEach((el, i) =>
          marks.push(mark(el, "hover", i === 0 ? label(lit) : "")),
        );
      next = { marks, body: bodyBox };
    }
    setView((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  };
  const measureRef = useRef(measure);
  measureRef.current = measure;

  // 描画のたびに測り直す（部品の位置は、編集・プレビューの操作のたびに変わりうる）。同じ結果なら何も起こさない
  useLayoutEffect(() => measureRef.current());

  // 描画を伴わない変化（箱・フレームの大きさ、フレームの中の DOM）でも測り直す。jsdom に無いものは、あるときだけ使う
  useEffect(() => {
    const box = ref.current?.parentElement;
    const body = child(frame, "pv-frame-body");
    if (!box || !frame || !body) return;
    const again = () => measureRef.current();
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(again);
    for (const el of [box, frame, body]) resize?.observe(el);
    const mutation =
      typeof MutationObserver === "undefined" ? undefined : new MutationObserver(again);
    mutation?.observe(body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    });
    return () => {
      resize?.disconnect();
      mutation?.disconnect();
    };
  }, [frame]);

  useEffect(() => {
    if (!picking) setHover(null);
  }, [picking]);

  // 選んだ部品が見えていなければ、箱を送って見せる（木・パンくず・「探して開く」で選んだとき）。
  // ここを押して選んだときは動かさない（押した所が逃げる）。jsdom には scrollIntoView が無いので ?.
  const picked = useRef<string | undefined>(undefined);
  useEffect(() => {
    const byPress = picked.current === selected;
    picked.current = undefined;
    const box = ref.current?.parentElement;
    const body = child(child(box, "pv-frame"), "pv-frame-body");
    if (byPress || selected === undefined || !box || !body) return;
    const el = nodesById(body, selected)[0];
    if (el && !coversView(el.getBoundingClientRect(), box.getBoundingClientRect()))
      el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [container, selected]);

  /** ポインタの位置に重なっている要素（手前から）と、フレームの中身。無効のボタンも拾える。 */
  const under = (e: { clientX: number; clientY: number }) => {
    const body = child(frame, "pv-frame-body");
    if (!body || typeof document.elementsFromPoint !== "function") return undefined;
    return { stack: document.elementsFromPoint(e.clientX, e.clientY), body };
  };
  /** ポインタが載っている部品（いちばん内側）を覚え直す。 */
  const track = () => {
    const hit = pointer.current && under(pointer.current);
    const el = (hit && nodeAt(hit.stack, hit.body)) ?? null;
    if (el !== hover) setHover(el);
  };
  const underRef = useRef(under);
  underRef.current = under;
  const trackRef = useRef(track);
  trackRef.current = track;

  // ポインタを動かさずに中身を送ると、下の部品が替わる（枠が、押して選ばれる部品とずれないように）
  const box = frame?.parentElement ?? null;
  useEffect(() => {
    if (!picking || !box) return;
    const onScroll = () => trackRef.current();
    box.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => box.removeEventListener("scroll", onScroll, { capture: true });
  }, [picking, box]);

  // 中央でポインタが載っている部品を、木の行にも知らせる
  const nodeHover = useContext(NodeHoverContext);
  const hoveredNode = (picking && hover?.getAttribute(NODE_ATTR)) || undefined;
  useEffect(() => {
    if (!nodeHover || hoveredNode === undefined) return;
    nodeHover.setState({ at: { container, node: hoveredNode, from: "canvas" } });
    return () => nodeHover.setState({ at: null });
  }, [nodeHover, container, hoveredNode]);

  // 面の上のホイール: 中身の中に送れる箱があれば、代わりに送る（無ければ何もしない = 外の箱が送られる）。
  // 既定の動きを止めるので、React の onWheel（passive）ではなく自分で付ける
  const surfaceShown = picking && view.body !== null;
  useEffect(() => {
    const el = surface.current;
    if (!surfaceShown || !el) return;
    const onWheel = (e: WheelEvent) => {
      const hit = e.ctrlKey ? undefined : underRef.current(e);
      const from = hit && contentAt(hit.stack, hit.body);
      if (!hit || !from) return;
      const { dx, dy } = wheelPixels(e, hit.body.clientHeight);
      const inner = innerScroller(from, hit.body, dx, dy);
      if (!inner) return;
      if (inner.axis === "x") inner.box.scrollLeft += dx;
      else inner.box.scrollTop += dy;
      e.preventDefault();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [surfaceShown]);

  // ポインタのクリックは面が受ける。キーボード（Enter・Space）で中のボタンなどを押したときの click は面を通らないので、
  // フレームの中身で先に（capture）受けて、同じように「アクションの代わりに選ぶ」にする。
  // React はルートでイベントを受けるので、ここで伝播を止めれば部品の onClick は呼ばれない
  const pick = (id: string) => {
    picked.current = id;
    onPick(id);
  };
  /** 部品のメニューを開く（選ぶのは onMenu の側）。押した所が逃げないように、枠を見せるために送らない。 */
  const menu = (id: string, box: DOMRect) => {
    picked.current = id;
    onMenu?.(id, box);
  };
  const keys = useRef({ pick, menu: onMenu && menu });
  keys.current = { pick, menu: onMenu && menu };
  const bodyEl = child(frame, "pv-frame-body") ?? null;
  useEffect(() => {
    if (!picking || !bodyEl) return;
    const part = (e: Event) =>
      e.target instanceof Element ? nodeAt([e.target], bodyEl) : undefined;
    const onClick = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      const id = part(e)?.getAttribute(NODE_ATTR);
      if (id) keys.current.pick(id);
    };
    const onContextMenu = (e: Event) => {
      const el = part(e);
      const id = el?.getAttribute(NODE_ATTR);
      if (!el || !id || !keys.current.menu) return;
      e.preventDefault();
      keys.current.menu(id, el.getBoundingClientRect());
    };
    bodyEl.addEventListener("click", onClick, true);
    bodyEl.addEventListener("contextmenu", onContextMenu, true);
    return () => {
      bodyEl.removeEventListener("click", onClick, true);
      bodyEl.removeEventListener("contextmenu", onContextMenu, true);
    };
  }, [picking, bodyEl]);

  return (
    <div className="pv-marks" aria-hidden="true" ref={ref}>
      {picking && view.body && (
        // 透明な面。押してもフレームの中の部品には届かない（アクションは走らない）。フォーカスは受けない
        <div
          className="pv-pick"
          ref={surface}
          style={place(view.body)}
          onMouseMove={(e) => {
            pointer.current = { clientX: e.clientX, clientY: e.clientY };
            track();
          }}
          onMouseLeave={() => {
            pointer.current = null;
            setHover(null);
          }}
          onContextMenu={(e) => {
            const hit = onMenu && under(e);
            const id = hit && nodeAt(hit.stack, hit.body)?.getAttribute(NODE_ATTR);
            if (!id) return;
            e.preventDefault();
            menu(id, new DOMRect(e.clientX, e.clientY));
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const hit = under(e);
            const from = hit && contentAt(hit.stack, hit.body);
            if (!hit || !from) return;
            const id = nodeAt(hit.stack, hit.body)?.getAttribute(NODE_ATTR);
            if (id) pick(id);
            else moveTabOrigin(from, hit.body);
          }}
        />
      )}
      {view.marks.map((m, i) => (
        <div
          key={i}
          className={`pv-mark pv-mark-${m.kind} pv-mark-label-${m.labelAt}`}
          data-label={m.label || undefined}
          style={{ ...place(m), "--label-max": `${m.labelMax}px` } as CSSProperties}
        />
      ))}
    </div>
  );
}

function place(box: Box): CSSProperties {
  return { left: box.x, top: box.y, width: box.w, height: box.h };
}
