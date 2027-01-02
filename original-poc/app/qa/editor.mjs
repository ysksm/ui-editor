/**
 * エディタの操作の QA: 単体テスト（jsdom）では確かめられない、ブラウザの動きが要るもの。
 * - ダイアログ（`<dialog>` のモーダル）: 中へフォーカスが移る・Tab で後ろへ出ない・後ろを押せない・Esc で元の所へ戻る
 * - 「探して開く」: どこからでも ⌘K / Ctrl+K で開き、名前で引いて、開いた場所へフォーカスが移る。図の外のものは見える所へ
 * - 使われている所: 下のパネルに並び、行でその場所を開く
 *
 *   pnpm --filter "./original-poc/**" build
 *   pnpm --filter @ui-editor/poc-app qa:editor
 */
/* global document -- ブラウザの中で動かす所（evaluate）で使う */
import { writeFileSync } from "node:fs";
import { checklist, ensurePreview, openEditor, OUT_DIR } from "./lib.mjs";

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
      const list = d.querySelector(".palette-list").getBoundingClientRect();
      return row.top >= list.top - 1 && row.bottom <= list.bottom + 1;
    });
  }
  qa.check("↓ で送っても、選んでいる行がいつも見える", seen && (await focused()) === "探すもの");
  await p.keyboard.press("Escape");
  qa.check("Esc で閉じて、開く前の所へ戻る", (await focused()) === "データ");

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
      /table/.test(await p.locator(".outline-row[aria-pressed=true]").innerText()),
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
