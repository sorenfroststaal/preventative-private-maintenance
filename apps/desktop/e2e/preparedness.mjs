// E2E: Beredskab (ønske 18.12.2026) in the real app. Only synthetic data (pnpm seed).
//   DISPLAY=:99 node apps/desktop/e2e/preparedness.mjs ./local-data/e2e ./local-data/screens
import { resolve } from "node:path";
import { startApp } from "./lib.mjs";

const archive = resolve(process.argv[2] ?? "./local-data/e2e");
const shots = resolve(process.argv[3] ?? "./local-data/screens");
const { wd, S, click, js, shot, has, waitText, step, sleep, finish, login } = await startApp({ archive, shots });

const rowText = (key) => js(`return document.querySelector('tr[data-category="' + arguments[0] + '"]')?.innerText ?? ''`, key);

try {
  await wd("POST", S("/window/rect"), { width: 1440, height: 1000 }).catch(() => undefined);
  await sleep(1500);
  if (await has("Fjern låsen og åbn")) await click("//button[normalize-space()='Fjern låsen og åbn']");
  await login("Anna Eksempel");
  step("Login", await waitText("Overblik"));
  step("Overblik har et Beredskab-panel", await waitText("Mangler til 3 døgn"));
  await click("//nav//a[contains(., 'Beredskab')]");
  await waitText("Antal døgn");
  let water = "";
  for (let i = 0; i < 30 && !(water = String(await rowText("water"))).includes("Nødvand"); i++) await sleep(250);
  step("Drikkevand viser liter af behovet og varen", /20 af \d+ l/.test(water) && water.includes("Nødvand i dunke"), water.replace(/\s+/g, " "));
  await click("//input[@type='checkbox' and ancestor::label[contains(., 'oplad powerbanks')]]");
  await sleep(900);
  step("Påmindelsen om powerbanks slås til", Boolean(await js("return [...document.querySelectorAll('label')].find((l) => l.textContent.includes('oplad powerbanks'))?.querySelector('input')?.checked")));
  await shot("beredskab");
  await click("//button[@role='tab' and normalize-space()='Kriseplan']");
  step("Kriseplan viser fire scenarier", await waitText("Net-, mobil- og betalingssvigt"));
  await click("//button[normalize-space()='Lav nødmappe (PDF)']");
  step("Nødmappen gemmes som PDF", await waitText("Nødmappen er gemt"));
  await shot("kriseplan");
  await click("//nav//a[contains(., 'Bolig og inventar')]");
  await click("//button[@role='tab' and normalize-space()='Lagerstatus']");
  await click("//button[normalize-space()='Beredskab']");
  let row = "";
  for (let i = 0; i < 30 && !(row = String(await js("return document.querySelector('table tbody')?.innerText ?? ''"))).includes("Nødvand"); i++) await sleep(250);
  step("Lagerstatus filtrerer på beredskab med holdbarhed", row.includes("Nødvand i dunke") && row.includes("30.09.2027") && !row.includes("Kulfilter"), row.replace(/\s+/g, " "));
} catch (e) {
  step("Uventet fejl", false, e.message);
  await shot("fejl").catch(() => undefined);
}
await finish();
