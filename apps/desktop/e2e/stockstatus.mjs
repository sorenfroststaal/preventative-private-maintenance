// E2E: Lagerstatus under Bolig og inventar (ønske 14.12.2026) in the real app. Only synthetic data (pnpm seed).
//   DISPLAY=:99 node apps/desktop/e2e/stockstatus.mjs ./local-data/e2e ./local-data/screens
import { resolve } from "node:path";
import { startApp } from "./lib.mjs";

const archive = resolve(process.argv[2] ?? "./local-data/e2e");
const shots = resolve(process.argv[3] ?? "./local-data/screens");
const { wd, S, click, js, shot, has, waitText, step, sleep, finish, login } = await startApp({ archive, shots });

const rowText = (name) => js(`return [...document.querySelectorAll('table tbody tr')].find((tr) => tr.textContent.includes(arguments[0]))?.innerText ?? ''`, name);

try {
  await wd("POST", S("/window/rect"), { width: 1440, height: 1000 }).catch(() => undefined);
  await sleep(1500);
  if (await has("Fjern låsen og åbn")) await click("//button[normalize-space()='Fjern låsen og åbn']");
  await login("Anna Eksempel");
  step("Login", await waitText("Overblik"));
  await click("//nav//a[contains(., 'Bolig og inventar')]");
  await click("//button[@role='tab' and normalize-space()='Lagerstatus']");
  await waitText("Kun forbrugsvarer");
  let before = "";
  for (let i = 0; i < 30 && !(before = String(await rowText("Kulfilter"))); i++) await sleep(250);
  step("Lagerstatus viser forbrugsvarer med rum og antal", before.includes("Køkken") && before.includes("2 stk."), before.replace(/\s+/g, " "));
  const allRows = Number(await js("return document.querySelectorAll('table tbody tr').length"));
  await click("//button[@aria-label='Træk 1 fra Kulfilter']");
  await sleep(900);
  await click("//button[@aria-label='Tjek Kulfilter af']");
  await sleep(900);
  const after = String(await rowText("Kulfilter"));
  step("− og ✓ retter antal og tjekker af", after.includes("1 stk.") && /\d\d\.\d\d\.\d{4}/.test(after), after.replace(/\s+/g, " "));
  await click("//button[normalize-space()='Alle genstande']");
  await sleep(900);
  step("Alle genstande viser flere rækker", Number(await js("return document.querySelectorAll('table tbody tr').length")) > allRows);
  await shot("lagerstatus");
} catch (e) {
  step("Uventet fejl", false, e.message);
  await shot("fejl").catch(() => undefined);
}
await finish();
