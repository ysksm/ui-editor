import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useEditor } from "../state/store";

/** 本体（ビューの切り替え・ビュー・プレビュー区画）。お知らせの帯の場所の高さが変わると、動くのはここ。 */
const BODY = ".body";
/** エディタのモーダル（Modal.tsx）。ビューが出すもの（関係の種類）は、本体の中に描かれる。 */
const MODAL = ".modal-backdrop";

/**
 * お知らせ（本体のすぐ下に 1 件。下のパネル・ステータスバーの上）。
 *
 * 帯は本体の下端を詰めて出る。本体の上端は動かないので、見出し・道具・欄の多くはその場に残るが、下端に合わせて
 * 並ぶもの（いちばん下まで送った中身・図の左下のボタン・枠の中央に出るダイアログ）は、帯が出る・消える・高さが替わると動く。
 * 本体をポインタで操作している間は、帯が場所を取る高さを変えない（本体の高さを変えない）:
 * 押した操作でお知らせが出る・消えると（部品の削除の知らせが出る。プロジェクトが変わって、相手のあるお知らせ
 * = store.ts の about が消える）、そこで本体が動き、押して離すまでの間に相手が入れ替わって押した操作が効かず、
 * 同じ位置でもう一度押すと別のものに当たる。
 * - 消えたとき・短い文に替わったとき: 場所は空けたまま（文だけが消える・帯は低くしない）。
 * - 出たとき・長い文に替わったとき: 場所は増やさず、増えたぶんは本体の下端に重ねて出す。
 * 場所の高さをお知らせに合わせ直すのは、ポインタが本体を出たとき・キーを押したとき（usePointerWork）。
 * 重ねて出した帯は本体の外の要素なので、ポインタが帯に入ったときにも合わせ直す（帯の × は、そのまま押せる）。
 */
export function NoticeBar() {
  const notice = useEditor((s) => s.notice);
  const setNotice = useEditor((s) => s.setNotice);
  const working = usePointerWork();
  // 本体をポインタで操作している間の、帯が場所を取る高さ（null = 決めていない: お知らせの高さのまま）。
  // 0 も意味を持つ: 何も出ていなかった所に出たお知らせは、場所を取らない（全部を本体に重ねる）
  const [held, setHeld] = useState<number | null>(null);
  const [bar, height] = useHeight<HTMLDivElement>([notice, held]);
  // お知らせが替わった描画の中で決める。描いた後（effect）で決めると、本体が動いた形が 1 回はさまる
  const [shown, setShown] = useState(notice);
  if (notice !== shown) {
    setShown(notice);
    // 今まで取っていた高さ（決めてあればそれ。無ければ、出ていたお知らせの高さ。何も出ていなければ 0）
    setHeld(working ? (held ?? (shown ? height : 0)) : null);
  } else if (held !== null && !working) setHeld(null);

  if (!notice)
    return held ? (
      <div className="notice-held" style={{ height: held }} aria-hidden="true" />
    ) : null;
  // 帯は、いつも置き場所（notice-slot）の中に描く。高さを決めている間だけ別の形にすると、
  // 決める・合わせ直すたびに帯が作り直されて、同じお知らせが読み上げ直される
  return (
    <div
      className={held === null ? "notice-slot" : "notice-slot notice-slot-held"}
      style={held === null ? undefined : { height: held }}
    >
      <div
        ref={bar}
        className={`notice notice-${notice.kind}`}
        role={notice.kind === "error" ? "alert" : "status"}
        style={held ? { minHeight: held } : undefined}
      >
        <span className="notice-text">{notice.text}</span>
        <button className="link" onClick={() => setNotice(null)} aria-label="閉じる">
          ×
        </button>
      </div>
    </div>
  );
}

/** 修飾キー。これだけの押下は、キーボードの操作に数えない（Shift や Cmd を押しながらのクリックの手前で、本体を動かさない）。 */
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta"]);

/**
 * 本体をポインタで操作している最中か: 最後の入力が本体でのポインタの押下で、
 * その後、ポインタが本体を出ていない（ヘッダー・お知らせ・検証の結果・モーダル・窓の外へ出ていない）。
 * キーを押したら終わり（キーボードの操作では、本体が動いても、押す場所はずれない）。
 *
 * モーダルの中は、本体の中に描かれるものも、本体の操作に数えない: 押したボタンはモーダルごと消えるので、
 * 同じ位置をもう一度押す相手が無い。数えると、モーダルを閉じて出たお知らせが、本体の下端に重なったままになる。
 */
function usePointerWork(): boolean {
  const [working, setWorking] = useState(false);
  useEffect(() => {
    const inBody = (target: EventTarget | null) =>
      target instanceof Element && target.closest(BODY) !== null && target.closest(MODAL) === null;
    const onPress = (e: Event) => setWorking(inBody(e.target));
    const onOver = (e: Event) => {
      if (!inBody(e.target)) setWorking(false);
    };
    const end = () => setWorking(false);
    const onKey = (e: KeyboardEvent) => {
      if (!MODIFIERS.has(e.key)) end();
    };
    // capture で受ける: 押下に続くフォーカスの移動（打ちかけの確定）より先に知るため
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("mouseover", onOver, true);
    window.addEventListener("keydown", onKey, true);
    // 窓の外へ出たとき（mouseover は来ない）
    document.documentElement.addEventListener("mouseleave", end);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("mouseover", onOver, true);
      window.removeEventListener("keydown", onKey, true);
      document.documentElement.removeEventListener("mouseleave", end);
    };
  }, []);
  return working;
}

/**
 * 要素の高さ（px。小数も）を測って追う。`remeasure` が変わるたびに測り直す（中身が替わる・要素が出入りする）。
 * レイアウトの無い環境（単体テスト）では 0 のまま。
 */
function useHeight<T extends HTMLElement>(
  remeasure: readonly unknown[],
): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setHeight(el.getBoundingClientRect().height);
    measure();
    // 窓の幅が変わって折り返しが変わったときも追う
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, remeasure);
  return [ref, height];
}
