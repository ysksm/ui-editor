/**
 * エディタの操作の QA: 単体テスト（jsdom）では確かめられない、ブラウザの動きが要るもの。
 * - ダイアログ（`<dialog>` のモーダル）: 中へフォーカスが移る・Tab で後ろへ出ない・後ろを押せない・Esc で元の所へ戻る
 * - 「探して開く」: どこからでも ⌘K / Ctrl+K で開き、名前で引いて、開いた場所へフォーカスが移る。図の外のものは見える所へ
 * - 使われている所: 下のパネルに並び、行でその場所を開く
 * - 画面ビューの中央: 「選ぶ」では押した部品を選び、「動かす」ではアプリが動く。左右の列の幅は仕切りで変わる
 * - 画面ビューの木: Box を畳む・開く、行と中央の部品が互いに光る、右クリックのメニューとキーで組み替える（ブラウザの戻る・ブックマークは起きない）
 * - 部品を足す・動かす: 「＋ 部品を追加…」の一覧を打って絞る、木の行を引いて動かす（Esc で取りやめる）
 * - データの表: 矢印で移り、Enter で直し、Esc で取り消す（フォーカスと選ばれている文字）・足した行をそのまま埋める
 * - 画面ビューの右の列: 打ったままでも区分の見出しを 1 回で押せる・検証の行から畳んだ区分の中の欄が見える・アプリの state
 *
 *   pnpm --filter "./original-poc/**" build
 *   pnpm --filter @ui-editor/poc-app qa:editor
 */
/* global document -- ブラウザの中で動かす所（evaluate）で使う */
import { writeFileSync } from "node:fs";
import { addPart, checklist, ensurePreview, openEditor, OUT_DIR } from "./lib.mjs";

const stop = await ensurePreview();
const { browser, page: p, errors } = await openEditor();
const qa = checklist();
const started = Date.now();

const MOD = process.platform === "darwin" ? "Meta" : "Control";
const nav = p.getByRole("navigation", { name: "ビュー" });
const view = (name) => nav.getByRole("button", { name });
const palette = p.getByRole("dialog", { name: "探して開く" });
const box = palette.getByRole("combobox", { name: "探すもの" });
const dialogs = () => p.locator("dialog[open]").count();
/** フォーカスのあるもの（名前か、中の文）。 */
const focused = () =>
  p.evaluate(() => {
    const at = document.activeElement;
    return (at.getAttribute("aria-label") ?? at.textContent ?? "").trim();
  });
/** 「探して開く」で引いて、先頭を開く。 */
const goTo = async (text) => {
  await p.keyboard.press(`${MOD}+k`);
  await box.fill(text);
  await p.keyboard.press("Enter");
  await p.waitForTimeout(300);
};
/** 図のノードの全体が、図の見えている範囲に入っているか。 */
const nodeShown = (id) =>
  p.evaluate((id) => {
    const n = document.querySelector(`.react-flow__node[data-id="${id}"]`).getBoundingClientRect();
    const f = document.querySelector(".react-flow").getBoundingClientRect();
    return (
      n.left >= f.left - 1 &&
      n.right <= f.right + 1 &&
      n.top >= f.top - 1 &&
      n.bottom <= f.bottom + 1
    );
  }, id);

try {
  // ダイアログ（木の Delete が出す確認で見る）
  await goTo("機器詳細 toolbar");
  qa.check(
    "「探して開く」で部品を開くと、木のその行にフォーカスが移る",
    /toolbar/.test(await focused()),
  );
  await p.keyboard.press("Delete");
  qa.check("確認を出すと、「やめる」にフォーカスが移る", (await focused()) === "やめる");
  const inside = [];
  for (let i = 0; i < 4; i++) {
    await p.keyboard.press("Tab");
    inside.push(
      await p.evaluate(
        () =>
          document.activeElement === document.body || !!document.activeElement.closest("dialog"),
      ),
    );
  }
  qa.check("Tab を続けて押しても、ダイアログの後ろへ出ない", inside.every(Boolean));
  const er = await view("ER").boundingBox();
  await p.mouse.click(er.x + er.width / 2, er.y + er.height / 2);
  qa.check(
    "後ろのボタンは押せない",
    (await dialogs()) === 1 && (await view("画面").getAttribute("aria-pressed")) === "true",
  );
  await p.keyboard.press("Escape");
  qa.check(
    "Esc で閉じて、木の行へ戻る",
    (await dialogs()) === 0 && /toolbar/.test(await focused()),
  );
  await p.screenshot({ path: `${OUT_DIR}editor-crumbs.png` });
  qa.check(
    "見出しに、部品までの道のりが出る",
    (await p.getByRole("navigation", { name: "選んでいる部品の場所" }).innerText())
      .split(/\s+/)
      .join(" › ") === "page › toolbar",
  );

  // 「探して開く」
  await view("データ").focus();
  await p.keyboard.press(`${MOD}+k`);
  qa.check("⌘K / Ctrl+K で開き、打つ欄にフォーカスがある", (await focused()) === "探すもの");
  await box.fill("機器");
  await p.screenshot({ path: `${OUT_DIR}editor-find.png` });
  let seen = true;
  for (let i = 0; i < 30; i++) {
    await p.keyboard.press("ArrowDown");
    seen &&= await palette.evaluate((d) => {
      const row = d.querySelector('[aria-selected="true"]').getBoundingClientRect();
      const list = d.querySelector(".picker-list").getBoundingClientRect();
      return row.top >= list.top - 1 && row.bottom <= list.bottom + 1;
    });
  }
  qa.check("↓ で送っても、選んでいる行がいつも見える", seen && (await focused()) === "探すもの");
  await p.keyboard.press("Escape");
  qa.check("Esc で閉じて、開く前の所へ戻る", (await focused()) === "データ");

  // 図（つなぐ・選んでも動かない・線とラベルの重なり・ダブルクリック）
  const node = (id) => p.locator(`.react-flow__node[data-id="${id}"]`);
  const aside = p.locator("aside.inspector");
  const showing = () => aside.getAttribute("aria-label");
  await view("ER").click();
  await p.waitForTimeout(300);
  await node("Alarm").locator(".react-flow__handle-right").click();
  const asked = await p.locator(".connect-hint").innerText();
  await p.keyboard.press("Escape");
  const stopped = await p.locator(".connect-hint").count();
  await node("Alarm").locator(".react-flow__handle-right").click();
  await node("Metric").click();
  const kind = p.getByText("Alarm → Metric の関係の種類を選んでください");
  qa.check(
    "点と相手のノードを続けて押しても、関係を作れる（Esc でやめられる）",
    /^アラーム からつなぐ先を押してください/.test(asked) &&
      stopped === 0 &&
      (await kind.count()) === 1,
  );
  await p.keyboard.press("Escape");
  const wide = p.viewportSize();
  await p.setViewportSize({ width: 1000, height: 700 });
  await p.waitForTimeout(500);
  const overview = await showing();
  const place = async () => JSON.stringify(await node("Device").boundingBox());
  const underPanel = () =>
    p.evaluate(() => {
      const edge = document.querySelector(".react-flow").getBoundingClientRect().right;
      const nodes = [...document.querySelectorAll(".react-flow__node")];
      return nodes.filter((n) => n.getBoundingClientRect().right > edge).length;
    });
  const still = await place();
  await node("Device").locator("strong").click();
  await p.waitForTimeout(150);
  const pressed = [await showing(), (await place()) === still, (await underPanel()) > 0];
  await p.waitForTimeout(900);
  qa.check(
    "狭い窓で選んで、右のパネルが広がっても、図はすぐには動かず、少し後で全体が入る",
    overview === "ER 図の要約" &&
      pressed.join() === "エンティティの編集,true,true" &&
      (await underPanel()) === 0,
  );
  await p.setViewportSize(wide);
  await view("フロー").click();
  await p.waitForTimeout(300);
  const covered = await p.evaluate(() => {
    const box = (e) => [e, e.getBoundingClientRect()];
    const labels = [...document.querySelectorAll(".flow-edge-label")].map(box);
    const nodes = [...document.querySelectorAll(".react-flow__node")].map(box);
    return labels.flatMap(([a, x]) =>
      [...labels, ...nodes]
        .filter(
          ([b, y]) =>
            a !== b && x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom,
        )
        .map(([b]) => `${a.textContent} と ${b.textContent}`),
    );
  });
  qa.check(
    "フロー図のラベルが、ノードにもほかのラベルにも重ならない",
    covered.length === 0,
    covered,
  );
  await p.screenshot({ path: `${OUT_DIR}editor-flow.png` });
  await node("devices").locator("strong").dblclick();
  await p.waitForTimeout(300);
  qa.check(
    "画面をダブルクリックすると、その中身が画面ビューで開く",
    (await view("画面").getAttribute("aria-pressed")) === "true" &&
      /機器一覧/.test(await p.locator(".screen-list [aria-pressed=true]").innerText()),
  );

  // 図の外のもの
  await view("ER").click();
  await p.waitForTimeout(300);
  const pane = await p.locator(".react-flow__pane").boundingBox();
  await p.mouse.move(pane.x + 20, pane.y + 20);
  await p.mouse.down();
  await p.mouse.move(pane.x - 700, pane.y - 500, { steps: 8 });
  await p.mouse.up();
  const hidden = !(await nodeShown("Device"));
  await goTo("機器 ER 図");
  qa.check("図の外のエンティティを開くと、図が動いて見える", hidden && (await nodeShown("Device")));
  await goTo("機器 型番");
  qa.check("属性を開くと、その行の欄へフォーカスが移る", (await focused()) === "属性 model の id");
  await p.keyboard.type("modelName");
  await p.keyboard.press("Enter");
  qa.check(
    "id を Enter で確定して出た確認は、答えるまで残る",
    (await dialogs()) === 1 && (await focused()) === "やめる",
  );
  await p.keyboard.press("Enter");
  qa.check("確認の「やめる」を Enter で押すと閉じる", (await dialogs()) === 0);

  // 使われている所
  const button = p
    .getByRole("complementary", { name: "エンティティの編集" })
    .getByRole("button", { name: "使われている所" });
  await button.focus();
  await p.keyboard.press("Enter");
  const used = p.getByRole("tabpanel", { name: "使われている所" });
  qa.check(
    "エンティティを使っている所が、下のパネルに並ぶ",
    /エンティティ「機器」を使っている所: 13 件/.test(await used.innerText()),
  );
  await p.screenshot({ path: `${OUT_DIR}editor-references.png` });
  await used
    .getByRole("button", { name: /機器一覧.*の部品 table/ })
    .first()
    .click();
  qa.check(
    "行を押すと、その部品が画面ビューで開く",
    (await view("画面").getAttribute("aria-pressed")) === "true" &&
      /table/.test(await p.locator(".outline-row[aria-selected=true]").innerText()),
  );

  // 画面ビューの中央（選ぶ｜動かす）
  const canvas = p.getByRole("region", { name: "この画面のプレビュー" });
  const tool = (name) => canvas.getByRole("button", { name, exact: true });
  const title = () => canvas.locator(".pv-frame-name").first().innerText();
  const status = p.getByRole("contentinfo", { name: "ステータスバー" });
  /** 中央の部品を、本物のポインタで押す（「選ぶ」の間は、上に透明な面がある）。 */
  const press = async (id) => {
    const at = await canvas.locator(`[data-node="${id}"]`).first().boundingBox();
    await p.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  };
  await press("toDashboard");
  qa.check(
    "「選ぶ」の間に中央の部品を押すと、画面は移らずに、木のその行が選ばれてフォーカスが移る",
    (await title()) === "機器一覧" && /^Button\s*toDashboard/.test(await focused()),
    await focused(),
  );
  await p.getByRole("button", { name: "▶ プレビュー" }).click();
  await press("toDashboard");
  qa.check(
    "「動かす」にして同じ部品を押すと、アプリが動く。ステータスバーが、動かしていることを知らせる",
    (await title()) === "ダッシュボード" && /動かしています/.test(await status.innerText()),
  );
  await p.screenshot({ path: `${OUT_DIR}editor-run.png` });
  await p.keyboard.press("Escape");
  await tool("編集中の画面に戻る").click();
  qa.check(
    "Esc で「選ぶ」に戻り、「編集中の画面に戻る」で、編集していた画面が出る",
    (await title()) === "機器一覧" && (await focused()) === "選ぶ",
    await focused(),
  );
  const divider = p.getByRole("separator", { name: "右の列の幅" });
  const width = () => p.locator("#screen-inspector").evaluate((e) => e.offsetWidth);
  const before = await width();
  await divider.focus();
  await p.keyboard.press("ArrowLeft");
  qa.check("仕切りの ← で、右の列が 16px 広がる", (await width()) === before + 16);
  await divider.dblclick();
  qa.check("仕切りをダブルクリックすると、既定の幅に戻る", (await width()) === before);

  // 木（畳む・互いに光る・右クリックのメニュー・組み替えのキー）
  const outline = p.getByRole("region", { name: "中身" });
  const row = (id) => outline.locator(`[data-row="${id}"] > .outline-row`);
  const rows = () => outline.locator(".outline-id").allTextContents();
  await row("edit").click();
  await p.keyboard.press("ArrowLeft");
  await p.keyboard.press("ArrowLeft");
  const folded = await rows();
  await canvas.locator('[data-node="edit"]').hover({ force: true });
  qa.check(
    "← で外の Box へ移り、もう一度で畳む。中央の部品にポインタを載せると、その部品を持つ行が光る",
    folded.join() === "page,title,toolbar,table" &&
      (await outline.locator(".outline-row.lit .outline-id").allTextContents()).join() ===
        "toolbar",
  );
  await row("table").click({ button: "right" });
  const menu = p.getByRole("menu", { name: "table の操作" });
  const size = p.viewportSize();
  const list = await menu.boundingBox();
  await p.screenshot({ path: `${OUT_DIR}editor-menu.png` });
  await menu.getByRole("menuitem", { name: "複製" }).click();
  qa.check(
    "木の行の右クリックで、窓の中にメニューが出る。「複製」で写しができて、写しの行へフォーカスが移る",
    list.y >= 0 &&
      list.y + list.height <= size.height &&
      (await rows()).join() === "page,title,toolbar,table,table2" &&
      /table2/.test(await focused()),
    await focused(),
  );
  await p.keyboard.press("Alt+ArrowUp");
  await p.keyboard.press("Alt+ArrowRight");
  const into = await rows();
  await p.keyboard.press("Alt+ArrowLeft");
  qa.check(
    "⌥↑ で前へ、⌥→ で前の Box（畳んであれば開く）の中へ、⌥← で外へ。フォーカスは動かした行に残り、ページは移らない",
    into.join() === "page,title,toolbar,edit,toDashboard,table2,table" &&
      (await rows()).join() === "page,title,toolbar,edit,toDashboard,table2,table" &&
      /table2/.test(await focused()) &&
      (await row("table2").getAttribute("aria-level")) === "2",
    into.join(),
  );
  for (let i = 0; i < 4; i++) await p.keyboard.press(`${MOD}+z`);

  // 「＋ 部品を追加…」の一覧（打って絞る。2 つ目の場所 = 選んでいる Box の後ろ）
  await row("toolbar").click();
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("Enter");
  await p.keyboard.type("ぼたん");
  const picker = p.getByRole("dialog", { name: "部品を追加" });
  const offered = await picker.locator(".picker-group, .add-node-type").allTextContents();
  await p.screenshot({ path: `${OUT_DIR}editor-add-part.png` });
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  qa.check(
    "「＋ 部品を追加…」は、打つと絞れて、入る場所ごとに並ぶ。Enter で足すと、足した部品の行へ移る",
    offered.join() ===
      "toolbar の中の末尾に入れる,Button（ボタン）,toolbar の後ろに置く,Button（ボタン）" &&
      (await rows()).join() === "page,title,toolbar,edit,toDashboard,button1,table" &&
      /button1/.test(await focused()),
    await focused(),
  );

  // 行を引いて動かす
  const toRow = async (id, part) => {
    const at = await row(id).boundingBox();
    await p.mouse.move(at.x + 60, at.y + at.height * part, { steps: 5 });
  };
  await toRow("button1", 0.5);
  await p.mouse.down();
  await toRow("toolbar", 0.5);
  const overBox = await p.locator(".row-ghost").innerText();
  await p.screenshot({ path: `${OUT_DIR}editor-drag.png` });
  await toRow("title", 0.2);
  const overTitle = await p.locator(".row-ghost").innerText();
  await p.mouse.up();
  qa.check(
    "木の行を引くと、入る場所を言いながら付いてくる。放すとそこへ移り、その行にフォーカスがある",
    /toolbar の中の末尾へ/.test(overBox) &&
      /page の中の先頭へ/.test(overTitle) &&
      (await rows()).join() === "page,button1,title,toolbar,edit,toDashboard,table" &&
      /button1/.test(await focused()),
    await focused(),
  );
  await toRow("table", 0.5);
  await p.mouse.down();
  await toRow("toolbar", 0.5);
  await p.keyboard.press("Escape");
  await p.mouse.up();
  qa.check(
    "引いている間の Esc で、取りやめる（放しても、動かず、選び直さない）",
    (await p.locator(".row-ghost").count()) === 0 &&
      (await rows()).join() === "page,button1,title,toolbar,edit,toDashboard,table" &&
      (await outline.locator(".outline-row.selected .outline-id").innerText()) === "button1",
  );
  for (let i = 0; i < 2; i++) await p.keyboard.press(`${MOD}+z`);

  // 右の列の区分（内容・見た目・動作）と、アプリの state
  const openScreen = (name) =>
    p.getByRole("navigation", { name: "画面とダイアログ" }).getByRole("button", { name }).click();
  const inspector = p.locator("#screen-inspector");
  const section = (name) => inspector.locator(".section-head", { hasText: name });
  const expanded = (name) => section(name).getAttribute("aria-expanded");
  await openScreen(/機器詳細/);
  await outline.getByText("model", { exact: true }).click();
  await p.getByLabel("文言（model）").fill("{{ recrd.model }}");
  const fold = await section("動作").boundingBox();
  await p.mouse.move(fold.x + 40, fold.y + fold.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(60);
  await p.mouse.up();
  qa.check(
    "欄に打ったまま、下の区分の見出しを 1 回押すと、確定して畳まれる",
    (await expanded("動作")) === "false" && /エラー 1/.test(await status.innerText()),
  );
  await section("内容").click();
  await openScreen(/機器一覧/);
  await status.getByRole("button", { name: /エラー 1/ }).click();
  await p
    .getByRole("tabpanel", { name: "問題" })
    .getByRole("button", { name: /recrd は定義されていません/ })
    .click();
  await p.waitForTimeout(200);
  const inView = await p.evaluate(() => {
    const at = document.activeElement.getBoundingClientRect();
    const box = document.querySelector("#screen-inspector").getBoundingClientRect();
    return at.top >= box.top && at.bottom <= box.bottom;
  });
  qa.check(
    "検証の行を押すと、畳んだ区分が開いて、見える所に出たその欄へフォーカスが移る",
    (await expanded("内容")) === "true" && (await focused()) === "文言（model）" && inView,
  );
  await openScreen(/ダッシュボード/);
  await inspector.getByRole("button", { name: "＋ state" }).click();
  await p.keyboard.type("keyword");
  await p.keyboard.press("Enter");
  await p.getByLabel("state keyword の初期値").fill("コア");
  await p.keyboard.press("Enter");
  await outline.getByText("title", { exact: true }).click();
  await p.getByLabel("文言（title）").fill("検索: {{ state.keyword }}");
  await p.keyboard.press("Enter");
  qa.check(
    "足した state を式で使うと、初期値が中央の画面に出る",
    (await canvas.getByText("検索: コア").count()) === 1,
  );
  await p.screenshot({ path: `${OUT_DIR}editor-sections.png` });
  await section("動作").click();

  // アクションをフォームで組み、そのまま動かす（ボタンを押すと、上で足した state が変わる）
  await outline.getByText("page", { exact: true }).click();
  const added = await addPart(p, "Button");
  const add = inspector.getByRole("button", { name: "押したときのアクションを追加" });
  await add.focus();
  await p.keyboard.press("ArrowDown");
  for (let i = 0; i < 20 && !/^state を変える/.test(await focused()); i++)
    await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  qa.check(
    "「＋ アクションを追加」からキーボードで種類を選ぶと、フォームが開いて、最初の欄へ移る",
    (await focused()) === "state" &&
      (await inspector.getByLabel("種類").last().inputValue()) === "setState",
    await focused(),
  );
  await inspector.getByLabel("値", { exact: true }).fill("スイッチ");
  await p.keyboard.press("Enter");
  await tool("動かす").click();
  await press(added);
  qa.check(
    "フォームで決めたアクションが、そのまま動く（押すと state が変わり、式の表示が替わる）",
    (await canvas.getByText("検索: スイッチ").count()) === 1,
  );
  await p.screenshot({ path: `${OUT_DIR}editor-actions.png` });
  await p.keyboard.press("Escape");
  await tool("最初の状態に戻す").click();

  // お知らせは本体の下に出る（上に出すと、部品のパネルの × に重なって、続けて押せない）
  await openScreen(/機器詳細/);
  await outline.getByText("model", { exact: true }).click();
  const cross = await p.getByRole("button", { name: "部品を削除" }).boundingBox();
  for (let i = 0; i < 2; i++) {
    await p.mouse.click(cross.x + cross.width / 2, cross.y + cross.height / 2);
    await p.waitForTimeout(100);
  }
  qa.check(
    "部品のパネルの × を、同じ位置で続けて押して消せる（お知らせに隠れない）",
    (await p.locator(".notice").isVisible()) &&
      (await outline.getByText(/^(model|status)$/).count()) === 0 &&
      (await outline.getByText("ipAddress", { exact: true }).count()) === 1,
  );

  // データの表（キーだけで移る・直す・取り消す、行を足して埋める）
  await view("データ").click();
  const cell = (label) => p.getByLabel(label, { exact: true });
  /** フォーカスのあるセルと、その中で選ばれている文字。 */
  const editing = () =>
    p.evaluate(() => {
      const at = document.activeElement;
      const text = at.value?.slice(at.selectionStart ?? 0, at.selectionEnd ?? 0);
      return `${at.getAttribute("aria-label")}: ${text}`;
    });
  await p.getByRole("button", { name: "＋ 機器を追加" }).focus();
  for (const key of ["Tab", "ArrowDown", "ArrowRight"]) await p.keyboard.press(key);
  const moved = await editing();
  await p.keyboard.type("AB-1");
  await p.keyboard.press("Enter");
  const entered = await editing();
  for (const key of ["F2", "ArrowLeft", "x", "Escape"]) await p.keyboard.press(key);
  const canceled = await editing();
  await p.keyboard.press("F2");
  await p.keyboard.type("0");
  await p.keyboard.press("ArrowDown");
  qa.check(
    "データの表を、矢印で移り、打って置き換え、Enter で確定し、F2 で続きを打ち、Esc で取り消せる",
    moved === "dev-002 の 型番: CS-9000" &&
      entered === "dev-002 の 型番: AB-1" &&
      canceled === entered &&
      (await cell("dev-002 の 型番").inputValue()) === "AB-10" &&
      (await editing()) === "dev-003 の 型番: ER-450",
    [moved, entered, canceled, await editing()].join(" / "),
  );
  await p.locator(".entity-tree").getByRole("button", { name: "アラーム" }).click();
  await p.getByRole("button", { name: "＋ アラームを追加" }).click();
  const made = await focused();
  await p.screenshot({ path: `${OUT_DIR}editor-data.png` });
  const empty = await p.locator("tr.highlight .cell-error").count();
  await cell("alm-011 の レベル").selectOption("warn");
  await p.keyboard.press("ArrowRight");
  await p.keyboard.type("QA で足した行");
  await p.keyboard.press("Tab");
  qa.check(
    "行を足すと、その最初のセルへ移る。必須の空のセルだけに印が付き、キーだけで埋められる",
    made.startsWith("alm-011 の レベル") &&
      empty === 2 &&
      (await p.locator("tr.highlight .cell-error").count()) === 0 &&
      (await cell("alm-011 の 内容").inputValue()) === "QA で足した行",
    `${made} / ${empty}`,
  );

  // ヘッダーは、幅 960px（1920px の画面の半分）でも 1 段
  await p.setViewportSize({ width: 960, height: 800 });
  const height = await p.locator(".header").evaluate((h) => h.getBoundingClientRect().height);
  qa.check("幅 960px でも、ヘッダーは 1 段", height < 50, `${height}px`);
  qa.check("ページのエラーが無い", errors.length === 0, errors.join("\n"));
} catch (e) {
  qa.check("例外なく最後まで動く", false, e.stack ?? e);
  await p.screenshot({ path: `${OUT_DIR}editor-error.png` }).catch(() => {});
} finally {
  const seconds = Math.round((Date.now() - started) / 1000);
  writeFileSync(
    `${OUT_DIR}editor.json`,
    `${JSON.stringify({ seconds, items: qa.items }, null, 2)}\n`,
  );
  console.log(
    `\n${qa.items.length - qa.failed.length}/${qa.items.length} OK（自動操作 ${seconds} 秒）`,
  );
  await browser.close();
  stop();
}
process.exit(qa.failed.length === 0 ? 0 : 1);
