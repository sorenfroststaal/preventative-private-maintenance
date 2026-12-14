// E2E: Start forsikringssag under a policy (migration 0033) in the real app. Only synthetic data (pnpm seed).
//   DISPLAY=:99 node apps/desktop/e2e/cases.mjs ./local-data/e2e ./local-data/screens
// The claim shows on the policy with a link to the case, and the case under Kommunikation shows what it
// is about.
import { resolve } from "node:path";
import { startApp } from "./lib.mjs";

const archive = resolve(process.argv[2] ?? "./local-data/e2e");
const shots = resolve(process.argv[3] ?? "./local-data/screens");
const { wd, S, click, js, shot, has, waitText, step, sleep, finish, login, type } = await startApp({ archive, shots });

try {
  await wd("POST", S("/window/rect"), { width: 1440, height: 1000 }).catch(() => undefined);
  await sleep(1500);
  if (await has("Fjern låsen og åbn")) await click("//button[normalize-space()='Fjern låsen og åbn']");
  await login("Anna Eksempel");
  step("Login", await waitText("Overblik"));
  await click("//nav//a[contains(., 'Forsikring')]");
  await waitText("Bilforsikring");
  for (let i = 0; i < 20 && !(await js("return !!document.querySelector('.split > .detail')")); i++) {
    await js("[...document.querySelectorAll('table tbody tr')].find((tr) => tr.textContent.includes('Bilforsikring'))?.click()");
    await sleep(400);
  }
  await click("//aside//button[@role='tab' and normalize-space()='Skadesager']");
  for (let i = 0; i < 10 && !(await js("return !!document.getElementById('nc-title')")); i++) {
    await js("[...document.querySelectorAll('aside button')].find((b) => b.textContent.trim() === 'Start forsikringssag')?.click()");
    await sleep(500);
  }
  if (!(await js("return !!document.getElementById('nc-title')")))
    console.log("Knapper:", await js("return [...document.querySelectorAll('aside button')].map((b) => b.textContent.trim()).filter(Boolean).join(' | ')"));
  await type("//input[@id='nc-title']", "Stenslag i forruden");
  await shot("01-start-forsikringssag");
  await click("//form[@aria-label='Ny sag']//button[@type='submit']");
  await sleep(1200);
  step("Skadesagen står på policen med link til sagen", (await waitText("Stenslag i forruden")) && (await js("return !![...document.querySelectorAll('a')].find((a) => a.textContent === 'Sag')")));
  await shot("02-skadesag");
  await click("//a[normalize-space()='Sag']");
  await sleep(1200);
  const text = String(await js("return document.querySelector('.case-links')?.innerText ?? ''"));
  step("Sagen under Kommunikation viser police og skadesag", text.includes("Police: Bilforsikring") && text.includes("Skadesag"), text.replace(/\s+/g, " "));
  await shot("03-sag-i-kommunikation");
} catch (e) {
  step("Uventet fejl", false, e.message);
  await shot("fejl").catch(() => undefined);
}
await finish();
