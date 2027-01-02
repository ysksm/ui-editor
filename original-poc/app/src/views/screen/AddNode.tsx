import { addNode, type Node } from "@ui-editor/poc-model";
import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { isComposingKey } from "../../components/form/useCommitField";
import { Picker } from "../../components/Picker";
import { usePopup } from "../../components/usePopup";
import { useEditorStore } from "../../state/store";
import { addPlaces, addSections, type AddItem, type AddPlace } from "./add-place";
import { editAndSelect } from "./node-actions";

/** 一覧の幅の下限・上限（px）と、ボタンの下がこれより低ければ、上の方が広いときは上に出す高さ。 */
const SIZE = { min: 360, max: 360, enough: 200 };

/**
 * 「＋ 部品を追加…」: 押すと、足せる部品の一覧（打つと絞れる。Picker.tsx）を浮かせて出す。選ぶと、今の選択から決まる場所
 * （add-place.ts。一覧の見出しと、ボタンの title に出す）に足して、足した部品の行へ移る。
 * Esc・Tab・外を押す、で閉じる。
 */
export function AddNode({
  container,
  root,
  selected,
}: {
  container: string;
  root: Node | undefined;
  selected: string | undefined;
}) {
  const store = useEditorStore();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const places = addPlaces(root, selected);
  const close = (back: boolean) => {
    setOpen(false);
    if (back) button.current?.focus();
  };
  return (
    <>
      <button
        ref={button}
        aria-label="部品を追加"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={places.map((place) => place.label).join("／")}
        onClick={() => setOpen(!open)}
      >
        ＋ 部品を追加…
      </button>
      {open && (
        <NodeTypes
          places={places}
          button={button}
          onClose={close}
          onChoose={({ type, place }) => {
            close(true);
            editAndSelect(store, container, `${type} を追加`, (d) =>
              addNode(d, container, type, { parent: place.parent, index: place.index }),
            );
          }}
        />
      )}
    </>
  );
}

function NodeTypes({
  places,
  button,
  onClose,
  onChoose,
}: {
  places: readonly AddPlace[];
  button: RefObject<HTMLButtonElement | null>;
  onClose: (back: boolean) => void;
  onChoose: (item: AddItem) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const sections = addSections(places, query);
  const popup = usePopup(panel, {
    box: () => button.current?.getBoundingClientRect(),
    size: SIZE,
    owner: button,
    onClose,
  });
  useEffect(() => panel.current?.querySelector("input")?.focus(), []);
  return createPortal(
    <div
      ref={panel}
      className="add-node"
      role="dialog"
      aria-label="部品を追加"
      {...popup}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || isComposingKey(e)) return;
        e.preventDefault();
        onClose(true);
      }}
    >
      <Picker
        label="足す部品"
        placeholder="部品の名前で探す"
        query={query}
        onQuery={setQuery}
        sections={sections}
        onChoose={onChoose}
        onTab={() => onClose(true)}
        row={(item) => (
          <>
            <span className="add-node-type">{item.label}</span>
            <span className="add-node-about muted">{item.about}</span>
          </>
        )}
      />
      <p className="muted small" role="status">
        {sections.length === 0 && "見つかりません"}
      </p>
    </div>,
    document.body,
  );
}
