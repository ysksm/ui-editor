import {
  extractExpressions,
  formatPath,
  type Container,
  type Issue,
  type IssuePath,
  type JsonValue,
  type Node,
  type Project,
} from "@ui-editor/poc-model";
import { evaluate, resolve, scopeFor, startAt, type Scope } from "@ui-editor/poc-runtime";
import { sampleKey, sampleParams, type SampleRecords } from "../../preview/sample-record";
import { fieldLabel, fieldOf, issueNode } from "../../state/issue-node";
import { optionsShape } from "./prop-values";

/**
 * 部品ごとの誤り（純関数。React は使わない）: 検証のエラー・式の誤り・評価できなかった注記を、
 * 「部品の id → 項目 → 文の一覧」にまとめる。画面ビューが 1 回作って、木（⚠）と部品のパネル（欄の下の文）に渡す。
 * 確定した値（プロジェクトに入っている値）だけを見る。打ちかけは見ない。
 *
 * 式は、「今のプロジェクト（サンプルデータ）と見本のレコードで、その画面・ダイアログを開いた直後」のスコープで評価する
 * （「この画面のプレビュー」が始めるときと同じ作り方）。プレビューの今の実行状態（進んだ先・入力中の値）は使わない:
 * プレビューを操作するたびに欄の誤りが変わらないように、プレビューを畳んでいても出せるように。
 */

/** 1 行の文と、その場所（部品から先の path。`formatPath` で項目名になる）。 */
export interface CheckLine {
  rest: IssuePath;
  text: string;
}

/** 1 つの項目についての文。 */
export interface FieldCheck {
  /** 検証のエラー（ストアの検証結果のうち、この項目を指すエラー）。 */
  problems: CheckLine[];
  /** 式の誤り（構文の誤り・使えない書き方・定義されていない名前）。 */
  errors: CheckLine[];
  /** 評価できなかった注記（式は正しいが、今の見本では値を取れなかった）。 */
  notes: CheckLine[];
}

/** 項目（issue-node.ts の `field`）→ その項目の文。 */
export type NodeCheck = ReadonlyMap<string, FieldCheck>;
/** 部品の id → その部品の文。 */
export type NodeChecks = ReadonlyMap<string, NodeCheck>;

type Building = Map<string, Map<string, FieldCheck>>;

function add(out: Building, node: string, kind: keyof FieldCheck, line: CheckLine): void {
  let fields = out.get(node);
  if (!fields) out.set(node, (fields = new Map()));
  const field = fieldOf(line.rest);
  let check = fields.get(field);
  if (!check) fields.set(field, (check = { problems: [], errors: [], notes: [] }));
  check[kind].push(line);
}

// ---- 検証のエラー ----

/** 検証の結果のうち、その画面・ダイアログの部品を指すエラーを、部品と項目ごとにまとめる（警告は欄には出さない）。 */
function addProblems(
  out: Building,
  project: Project,
  container: Container,
  issues: readonly Issue[],
): void {
  for (const issue of issues) {
    if (issue.severity !== "error") continue;
    const at = issueNode(project, issue.path);
    if (at?.container !== container) continue;
    add(out, at.node.id, "problems", { rest: at.rest, text: issue.message });
  }
}

// ---- 式の評価 ----

/**
 * 式の評価の誤りの文が、式の誤り（"error"）か、評価できなかっただけ（"note"）か。
 * 評価の結果（`{ expression, error }`）に種類は無いので、文の形で見分ける: 実行時の例外は `<名前>Error: <文>` の形で返る
 * （`TypeError: …`・`RangeError: …`。式の中で投げた `Error: …` も）。
 * それ以外（「構文エラー: …」「… は定義されていません」「… は参照できません」「式の中で…」「… は使えません」
 * 「式を 1 つだけ書いてください」）と、式を組み立てるときの `SyntaxError: …` は、式そのものの誤り。
 * 制限: 実行時に投げられる SyntaxError（`JSON.parse(record.name)` など）も、同じ形なので式の誤りになる。
 */
export function exprErrorKind(message: string): "error" | "note" {
  return /^[A-Za-z]*Error: /.test(message) && !message.startsWith("SyntaxError: ")
    ? "note"
    : "error";
}

/** 評価できなかった注記の頭（どの見本で開いた直後か）。 */
export function sampleOpening(sample: SampleRecords | undefined, sampleId: string): string {
  if (!sample) return "開いた直後";
  const record =
    sampleId === "" ? undefined : sample.records.find((r) => sampleKey(sample, r) === sampleId);
  if (!record) return "見本のレコードなしで開いた直後";
  const name = String(record[sample.entity.displayField ?? sample.entity.primaryKey] ?? sampleId);
  return `見本のレコード「${name}（${sampleId}）」で開いた直後`;
}

/** JSON の値の中の文字列を、場所（path）と一緒にたどる（検証・プレビューの評価と同じ歩き方）。 */
function strings(
  value: JsonValue | undefined,
  path: IssuePath,
  visit: (text: string, path: IssuePath) => void,
): void {
  if (typeof value === "string") visit(value, path);
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, [...path, i], visit));
  else if (value !== null && typeof value === "object")
    for (const [k, v] of Object.entries(value)) strings(v, [...path, k], visit);
}

/**
 * 画面・ダイアログの部品の式を評価して、式の誤りと評価できなかった注記を足す。プレビュー（NodeView）と同じ読み方をする:
 * `visible`（文字列）・`props` の中の文字列（表の `columns` を除く）・表の列の見出し（外のスコープ）と
 * 値（`rows` を評価した先頭の行を `row`・`index: 0` として。0 件・配列でないときは空の行で評価し、注記は出さない）。
 * `style`・アクション（`events`）の引数は評価しない。`repeat` を持つ部品は、その部品も子孫も評価しない
 * （`repeat` の中は `as` の名前がスコープに要るので、外のスコープで評価すると偽の「… は定義されていません」が出る）。
 * 開いた直後に表示されない部品（自分か親の表示条件が偽。プレビューは描かない = 中の式を評価しない）では、
 * 式そのものの誤りだけを出し、評価できなかった注記は出さない（表示条件で守った式を注記にしない）。
 * 開いた直後のフレームが取れない（開いたときのアクションで戻る画面など）・評価の途中で投げたら、何も足さない。
 *
 * 評価に渡すデータは、プロジェクトのサンプルデータそのもの（写しではない。プレビューと同じ）。配列をその場で書き換える式
 * （`data.Device.sort(…)` など）でプロジェクトが変わらないのは、ストアがプロジェクトを凍らせているから（store.ts の frozen）:
 * 書き換えは TypeError になって、ここでは「評価できません」の注記になる（プレビューでは ⚠）。
 */
function addExpressions(
  out: Building,
  project: Project,
  container: Container,
  params: Readonly<Record<string, unknown>>,
  opening: string,
): void {
  if (!container.root) return;
  const found: Building = new Map();
  /** 式を評価して、誤りと（`notes` のときだけ）注記を足す。評価した値を返す。 */
  const record = (node: Node, rest: IssuePath, text: string, scope: Scope, notes: boolean) => {
    const r = evaluate(text, scope);
    if (r.errors.length === 0) return r.value;
    // 式が 1 つなら、どの式かは欄を見れば分かる。2 つ以上あるときだけ、式を頭に付ける
    const many = extractExpressions(text).length > 1;
    for (const e of r.errors) {
      const said = many ? `{{ ${e.expression} }}: ${e.error}` : e.error;
      if (exprErrorKind(e.error) === "error") add(found, node.id, "errors", { rest, text: said });
      else if (notes)
        add(found, node.id, "notes", { rest, text: `${opening}は評価できません（${said}）` });
    }
    return r.value;
  };
  try {
    const rt = startAt(project, container.id, params);
    const frame = [...rt.history, ...rt.dialogs].find((f) => f.container === container.id);
    if (!frame) return;
    const scope = scopeFor(project, rt, frame);
    // shown: 開いた直後に、プレビューがその部品を描くか（親までの表示条件が全部真か）
    const visit = (node: Node, shown: boolean) => {
      if (node.repeat) return;
      // プレビューは、表示条件が偽の部品を描かない = その部品の props も子孫も評価しない（NodeView と同じ読み方）。
      // そこでは「評価できなかった」注記を出さない。式そのものの誤りは、描かれなくても誤りなので出す
      let here = shown;
      if (node.visible !== undefined) {
        const visible =
          typeof node.visible === "string"
            ? record(node, ["visible"], node.visible, scope, shown)
            : node.visible;
        if (!visible) here = false;
      }
      const props = node.props ?? {};
      const table = node.type === "Table";
      for (const [key, value] of Object.entries(props)) {
        if (table && key === "columns") continue;
        strings(value, ["props", key], (text, rest) => record(node, rest, text, scope, here));
      }
      if (table && Array.isArray(props.columns)) {
        const rows = resolve(props.rows, scope).value;
        const has = Array.isArray(rows) && rows.length > 0;
        const inRow = { ...scope, row: has ? (rows[0] as unknown) : {}, index: 0 };
        props.columns.forEach((col, i) => {
          if (col === null || typeof col !== "object" || Array.isArray(col)) return;
          const at = ["props", "columns", i];
          record(node, [...at, "header"], String(col.header ?? ""), scope, here);
          record(node, [...at, "value"], String(col.value ?? ""), inRow, here && has);
        });
      }
      node.children?.forEach((child) => visit(child, here));
    };
    visit(container.root, true);
  } catch {
    return;
  }
  for (const [node, fields] of found)
    for (const check of fields.values())
      for (const kind of ["errors", "notes"] as const)
        for (const line of check[kind]) add(out, node, kind, line);
}

/**
 * その画面・ダイアログの部品ごとの誤り。
 * `sample`・`sampleId` は「この画面のプレビュー」の見本のレコード（式は、そのレコードで開いた直後のスコープで評価する）。
 */
export function nodeChecks(
  project: Project,
  container: Container,
  issues: readonly Issue[],
  sample: SampleRecords | undefined,
  sampleId: string,
): NodeChecks {
  const out: Building = new Map();
  addProblems(out, project, container, issues);
  addExpressions(
    out,
    project,
    container,
    sampleParams(sample, sampleId),
    sampleOpening(sample, sampleId),
  );
  return out;
}

// ---- 欄の下に出す文 ----

/**
 * 1 つの項目について出すのは、いつも 1 種類: 検証のエラー（あれば全部）→ 式の誤り → 評価できなかった注記。
 * 検証のエラーと式の誤りは強い文（"problem"）、注記は弱い文（"note"）。
 */
function pick(
  check: FieldCheck | undefined,
): { kind: "problem" | "note"; lines: readonly CheckLine[] } | undefined {
  if (check?.problems.length) return { kind: "problem", lines: check.problems };
  if (check?.errors.length) return { kind: "problem", lines: check.errors };
  if (check?.notes.length) return { kind: "note", lines: check.notes };
  return undefined;
}

/** 欄に渡す文（`CommitInput`・`FieldMessage` の `problem`・`note`。複数行は "\n" でつなぐ）。 */
export interface FieldMessageProps<N> {
  problem: string | undefined;
  note: string | N | undefined;
}

/**
 * 欄の下に出す文を 1 種類だけ選ぶ。`other` は、その欄のほかの注記（壊れた保存・式でない表示条件）:
 * 検証のエラー・式の誤り・評価できなかった注記のどれも無いときだけ出す。
 */
export function fieldMessage<N = undefined>(
  check: FieldCheck | undefined,
  other?: N,
): FieldMessageProps<N> {
  const picked = pick(check);
  const text = picked?.lines.map((l) => l.text).join("\n");
  if (picked?.kind === "problem") return { problem: text, note: undefined };
  if (picked?.kind === "note") return { problem: undefined, note: text };
  return { problem: undefined, note: other };
}

/**
 * 項目の文を、部品のパネルのどの欄の下に出すか（欄の鍵は項目と同じ形）。パネルに欄が無い項目は undefined
 * （見出しのすぐ下に、項目名を付けて出す）: `type`・`style`・`repeat`、その種類のパネルに無い `props.<名前>`、
 * その種類が発火しないイベント、行で持っている選択肢の `props.options` そのもの、配列でない `columns` など。
 */
export function slotOf(node: Node, field: string): string | undefined {
  if (fieldLabel(node, field) === undefined) return undefined;
  if (node.type === "Select" && field.startsWith("props.options")) {
    // 行で出しているとき、欄は行ごと（選択肢そのものの欄は無い）。式・壊れた保存の形のときは、全部が「選択肢」の欄
    if (optionsShape(node.props?.options).kind !== "rows") return "props.options";
    return field === "props.options" ? undefined : field;
  }
  return field;
}

/** アクションの中の場所（`events.<名前>` から先）を「2 番目（params.deviceId）」の形にする。番号が無ければ undefined。 */
function actionAt(rest: IssuePath): string | undefined {
  const index = rest[2];
  if (typeof index !== "number") return undefined;
  const inside = formatPath(rest.slice(3));
  return `${index + 1} 番目${inside ? `（${inside}）` : ""}`;
}

/** パネルの欄ごとに振り分けた文。 */
export interface PlacedChecks {
  /** 欄（`slotOf` の鍵）→ その欄の下に出すもの。 */
  slots: ReadonlyMap<string, FieldCheck>;
  /** 欄の無い項目の文（見出しのすぐ下に出す。1 行 = 「項目名: 文」。項目ごとに 1 種類）。 */
  others: { problem: string | undefined; note: string | undefined };
}

const NO_CHECK: NodeCheck = new Map();

/** 部品の文を、パネルの欄ごとに振り分ける。 */
export function placeChecks(node: Node, check: NodeCheck = NO_CHECK): PlacedChecks {
  const slots = new Map<string, FieldCheck>();
  const problems: string[] = [];
  const notes: string[] = [];
  for (const [field, lines] of check) {
    const slot = slotOf(node, field);
    if (slot === undefined) {
      const picked = pick(lines);
      (picked?.kind === "note" ? notes : problems).push(
        ...(picked?.lines ?? []).map((l) => `${formatPath(l.rest) || "(部品)"}: ${l.text}`),
      );
      continue;
    }
    // 式・壊れた保存の形の選択肢は、いくつかの項目（props.options[0].label など）が 1 つの欄に集まる
    const into = slots.get(slot);
    if (!into) slots.set(slot, lines);
    else
      slots.set(slot, {
        problems: [...into.problems, ...lines.problems],
        errors: [...into.errors, ...lines.errors],
        notes: [...into.notes, ...lines.notes],
      });
  }
  return {
    slots,
    others: {
      problem: problems.length > 0 ? problems.join("\n") : undefined,
      note: notes.length > 0 ? notes.join("\n") : undefined,
    },
  };
}

/** イベントの見出し（「<名前> のアクション」）のすぐ下に出す文。1 行 = 「2 番目（params.deviceId）: 文」。 */
export function eventMessage(check: FieldCheck | undefined): string | undefined {
  const picked = pick(check);
  if (picked?.kind !== "problem") return undefined;
  return picked.lines
    .map((l) => {
      const at = actionAt(l.rest);
      return at ? `${at}: ${l.text}` : l.text;
    })
    .join("\n");
}

/**
 * 木の行の印（⚠）の理由。検証のエラーか式の誤りがある項目ごとに「欄の見出し（無ければ項目名）: 文」。
 * 警告と、評価できなかった注記だけの部品は空（印を付けない）。
 */
export function treeReasons(node: Node, check: NodeCheck | undefined): string[] {
  const out: string[] = [];
  for (const [field, lines] of check ?? NO_CHECK) {
    const picked = pick(lines);
    if (picked?.kind !== "problem") continue;
    const slot = slotOf(node, field);
    const label = slot === undefined ? undefined : fieldLabel(node, slot);
    for (const l of picked.lines) {
      const at = field.startsWith("events.") ? actionAt(l.rest) : undefined;
      const name = label === undefined ? formatPath(l.rest) : at ? `${label} ${at}` : label;
      out.push(name ? `${name}: ${l.text}` : l.text);
    }
  }
  return out;
}
