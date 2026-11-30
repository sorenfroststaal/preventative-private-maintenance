// E2E: real mouse input in the item tree and list – drag an item onto a room and onto another item, and
// Shift-click a range – through WebDriver pointer and key actions (not synthetic DOM events), so the test
// uses the same input path as a person. Only synthetic data (pnpm seed).
//   DISPLAY=:99 node apps/desktop/e2e/treedrag.mjs ./local-data/e2e ./local-data/screens
import { resolve } from "node:path";
import { startApp } from "./lib.mjs";

const archive = resolve(process.argv[2] ?? "./local-data/e2e");
const shots = resolve(process.argv[3] ?? "./local-data/screens");
const { wd, S, find, click, js, shot, has, waitText, step, sleep, finish } = await startApp({ archive, shots });

const mouse = (actions) => wd("POST", S("/actions"), { actions: [{ type: "pointer", id: "mouse", parameters: { pointerType: "mouse" }, actions }] });
// WebKitWebDriver does not take an element as origin: move to viewport coordinates of the element's left part.
async function pos(xpath, dx, scroll = true) {
  const r = await js(`const e = document.evaluate(arguments[0], document, null, 9, null).singleNodeValue; if (arguments[2]) e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return [Math.round(b.left + Math.min(arguments[1], b.width / 2)), Math.round(b.top + b.height / 2)];`, xpath, dx, scroll);
  return r;
}
const at = ([x, y]) => ({ type: "pointerMove", origin: "viewport", x, y, duration: 80 });
async function drag(fromXpath, toXpath) {
  await find(fromXpath);
  await find(toXpath);
  // Scroll the target into view first, then measure both without scrolling again.
  await pos(toXpath, 120);
  const from = await pos(fromXpath, 160, false);
  const to = await pos(toXpath, 120, false);
  await mouse([
    at(from),
    { type: "pointerDown", button: 0 },
    { type: "pause", duration: 80 },
    { type: "pointerMove", origin: "pointer", x: 12, y: 14, duration: 120 },
    { type: "pointerMove", origin: "pointer", x: 10, y: 30, duration: 120 },
    at(to),
    { type: "pause", duration: 150 },
    { type: "pointerUp", button: 0 },
  ]);
  await wd("DELETE", S("/actions")).catch(() => undefined);
}
async function shiftClick(xpath) {
  await find(xpath);
  const p = await pos(xpath, 30);
  await wd("POST", S("/actions"), {
    actions: [
      { type: "key", id: "kbd", actions: [{ type: "keyDown", value: "" }, { type: "pause" }, { type: "pause" }, { type: "pause" }, { type: "keyUp", value: "" }] },
      { type: "pointer", id: "mouse", parameters: { pointerType: "mouse" }, actions: [{ type: "pause" }, at(p), { type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }, { type: "pause" }] },
    ],
  });
  await wd("DELETE", S("/actions")).catch(() => undefined);
}
const itemRow = (name) => `//div[contains(@class,'tree-row')][.//span[contains(@class,'text') and normalize-space()='${name}']]`;
const groupRow = (name) => `//div[contains(@class,'tree-row')][.//span[contains(@class,'tree-group') and starts-with(normalize-space(),'${name}')]]`;
const setGrouping = (v) => js(`const s = [...document.querySelectorAll('select')].find((x) => x.closest('label')?.textContent?.includes('Gruppér')); s.value = '${v}'; s.dispatchEvent(new Event('change', { bubbles: true }));`);

try {
  await wd("POST", S("/window/rect"), { width: 1440, height: 1000 }).catch(() => undefined);
  await sleep(1500);
  if (await has("Fjern låsen og åbn")) await click("//button[normalize-space()='Fjern låsen og åbn']");
  await click("//label[contains(., 'Anna Eksempel')]");
  await click("//button[normalize-space()='Fortsæt']");
  step("Login", await waitText("Overblik"));
  await click("//nav//a[contains(., 'Bolig og inventar')]");
  await waitText("Genstande");

  // Shift-click in the list: open one item, Shift-click another → a range.
  await click("//button[normalize-space()='Liste']");
  await sleep(500);
  const names = String(await js("return [...document.querySelectorAll('table.list tbody tr td:nth-child(2)')].slice(0, 4).map((t) => t.innerText.split('\\n')[0].trim()).join('|')")).split("|");
  await click(`//table[contains(@class,'list')]//tr[.//td[2][starts-with(normalize-space(), '${names[0]}')]]/td[2]`);
  await sleep(400);
  await shiftClick(`//table[contains(@class,'list')]//tr[.//td[2][starts-with(normalize-space(), '${names[2]}')]]/td[2]`);
  step("Shift-klik i listen vælger et interval", await waitText("3 valgt", 3000), names.slice(0, 3).join(", "));
  await shot("shift-liste");
  if (await has("Ryd valg")) await click("//button[normalize-space()='Ryd valg']");

  // Drag in the tree, grouped by location.
  await click("//button[normalize-space()='Træ']");
  await sleep(500);
  await setGrouping("location");
  await sleep(500);
  await click("//button[normalize-space()='Fold alt ud']");
  await sleep(500);
  await drag(itemRow("Fjernbetjening"), groupRow("Køkken"));
  step("Træk en genstand til et rum", await waitText("Fjernbetjening er flyttet til Køkken", 4000), String(await js("return document.querySelector('.tree-moved, [role=status]')?.innerText ?? ''")));
  await shot("traek-rum");
  await drag(itemRow("Fjernbetjening"), itemRow("Emhætte"));
  step("Træk en genstand ind under en anden", await waitText("Fjernbetjening er flyttet til del af Emhætte", 4000));
  await shot("traek-komponent");

  // Shift-click in the tree.
  await setGrouping("category");
  await sleep(500);
  await click("//button[normalize-space()='Fold alt ud']");
  await sleep(400);
  const treeNames = String(await js("return [...document.querySelectorAll('[role=tree] .tree-item .text')].slice(0, 3).map((t) => t.textContent).join('|')")).split("|");
  await click(`${itemRow(treeNames[0])}//button[contains(@class,'tree-item')]`);
  await sleep(400);
  await shiftClick(`${itemRow(treeNames[2])}//button[contains(@class,'tree-item')]`);
  step("Shift-klik i træet vælger et interval", await waitText("3 valgt", 3000), treeNames.join(", "));
  await shot("shift-trae");
  // The view is remembered per computer: leave the list view for the scripts after this one.
  if (await has("Ryd valg")) await click("//button[normalize-space()='Ryd valg']");
  await click("//button[normalize-space()='Liste']");
} catch (e) {
  step("Uventet fejl", false, String(e?.message ?? e));
  await shot("treedrag-fejl").catch(() => undefined);
}
await finish();
