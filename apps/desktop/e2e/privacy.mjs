// E2E: "Privat" with an end date on an item (migration 0029) in the real app. Only synthetic data (pnpm seed).
//   DISPLAY=:99 node apps/desktop/e2e/privacy.mjs ./local-data/e2e ./local-data/screens
// Anna marks the dishwasher private until a date in the future; Bo (PIN 1234) does not see it in the
// list or the search; Anna still does.
import { resolve } from "node:path";
import { startApp } from "./lib.mjs";

const archive = resolve(process.argv[2] ?? "./local-data/e2e");
const shots = resolve(process.argv[3] ?? "./local-data/screens");
const { wd, S, click, find, js, shot, has, waitText, step, sleep, finish, login, type } = await startApp({ archive, shots });

const ITEM = "Opvaskemaskine";
const until = `${new Date().getFullYear() + 1}-12-24`;

async function openItems() {
  await click("//nav//a[contains(., 'Bolig og inventar')]");
  await waitText("Genstande");
  if (await has("Liste")) await click("//button[normalize-space()='Liste']").catch(() => undefined);
  await sleep(600);
}
const listText = () => js("return document.querySelector('table')?.innerText ?? ''");

try {
  await wd("POST", S("/window/rect"), { width: 1440, height: 1000 }).catch(() => undefined);
  await sleep(1500);
  if (await has("Fjern låsen og åbn")) await click("//button[normalize-space()='Fjern låsen og åbn']");
  await login("Anna Eksempel");
  step("Anna logger på", await waitText("Overblik"));
  await openItems();
  await click(`//table//td[.//span[normalize-space()='${ITEM}']]`);
  await waitText("Kun synlig for mig");
  await click("//label[contains(., 'Kun synlig for mig')]/input[@type='checkbox']");
  step("Fluebenet viser datoen", await waitText("Privat til og med"));
  // Date inputs take the value through the DOM (WebKit and WebView2 type dates differently).
  await js(
    `const i = [...document.querySelectorAll('input[type=date]')].find((x) => x.closest('div')?.querySelector('label')?.textContent?.includes('Privat til og med'));
     const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, arguments[0]); i.dispatchEvent(new Event('input', { bubbles: true }));`,
    until,
  );
  await shot("01-privat-flueben");
  await click("//form[@aria-label='Formular' or contains(@class,'entity-form')]//button[@type='submit' and normalize-space()='Gem']");
  await sleep(900);
  const lock = await js(`return !![...document.querySelectorAll('table td')].find((td) => td.textContent.includes('${ITEM}'))?.querySelector('[aria-label^="Privat til og med"]')`);
  step("Anna ser genstanden med en lås", lock === true);
  await shot("02-anna-ser-laas");

  await click("//button[normalize-space()='Skift bruger']");
  await find("//form[@aria-label='Log på']", 15000);
  await click("//ul[@aria-label='Andre brugere']//button[contains(., 'Bo Eksempel')]");
  await type("//input[@aria-label='PIN-kode']", "1234");
  step("Bo logger på", await waitText("Overblik", 15000));
  await openItems();
  const boList = String(await listText());
  step("Bo ser ikke genstanden i listen", boList.length > 0 && !boList.includes(ITEM), boList.split("\n").slice(0, 4).join(" / "));
  await shot("03-bo-liste");
  await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))");
  await type("//input[@aria-label='Søg i hele arkivet']", "Opvask");
  await sleep(1200);
  const hits = String(await js("return document.querySelector('[role=dialog]')?.innerText ?? ''"));
  step("Bo finder den ikke i søgningen", !hits.includes(ITEM), hits.split("\n").filter((l) => l.includes(ITEM)).join(" / "));
} catch (e) {
  step("Uventet fejl", false, e.message);
  await shot("fejl").catch(() => undefined);
}
await finish();
