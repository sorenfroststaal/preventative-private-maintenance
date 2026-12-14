// E2E: storage in rooms (migration 0030) in the real app. Only synthetic data (pnpm seed).
//   DISPLAY=:99 node apps/desktop/e2e/storage.mjs ./local-data/e2e ./local-data/screens
// Under Boliger og rum, "+ Opbevaring" in Køkken creates a cupboard; an item placed in it shows the room
// under Placering and the cupboard under Opbevaring.
import { resolve } from "node:path";
import { startApp } from "./lib.mjs";

const archive = resolve(process.argv[2] ?? "./local-data/e2e");
const shots = resolve(process.argv[3] ?? "./local-data/screens");
const { wd, S, click, find, js, shot, has, waitText, step, sleep, finish, login, type } = await startApp({ archive, shots });

const setSelect = (xpath, pick) =>
  js(
    `const s = document.evaluate(arguments[0], document, null, 9, null).singleNodeValue;
     const o = [...s.options].find((x) => x.textContent === arguments[1]);
     if (!o) return [...s.options].map((x) => x.textContent).join(' | ');
     Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value);
     s.dispatchEvent(new Event('change', { bubbles: true }));
     return 'ok';`,
    xpath,
    pick,
  );

try {
  await wd("POST", S("/window/rect"), { width: 1440, height: 1000 }).catch(() => undefined);
  await sleep(1500);
  if (await has("Fjern låsen og åbn")) await click("//button[normalize-space()='Fjern låsen og åbn']");
  await login("Anna Eksempel");
  step("Login", await waitText("Overblik"));
  await click("//nav//a[contains(., 'Bolig og inventar')]");
  await click("//button[@role='tab' and normalize-space()='Boliger og rum'] | //a[normalize-space()='Boliger og rum'] | //button[normalize-space()='Boliger og rum']");
  await waitText("Rum, områder og opbevaring");
  await click("//button[@aria-label='Tilføj opbevaring i Køkken']");
  await find("//div[@role='dialog']");
  const kindSel = "//div[@role='dialog']//label[starts-with(normalize-space(.), 'Opbevaringstype')]/following-sibling::select";
  await find(kindSel);
  // The list of storage types loads after the dialog opens.
  let r = "";
  for (let i = 0; i < 40 && (r = String(await setSelect(kindSel, "Skuffe"))) !== "ok"; i++) await sleep(250);
  await type("//div[@role='dialog']//label[starts-with(normalize-space(.), 'Navn')]/following-sibling::input", "Bestikskuffe");
  await shot("01-ny-opbevaring");
  await click("//div[@role='dialog']//button[@type='submit']");
  await sleep(1000);
  const tree = String(await js("return document.querySelector('[aria-label=\"Rum og opbevaring\"]')?.innerText ?? ''"));
  step("Opbevaringen står under rummet", r === "ok" && tree.includes("Bestikskuffe") && tree.includes("Skuffe"), `${r} / ${tree.split("\n").slice(0, 8).join(" / ")}`);
  await shot("02-traeet");

  // Place an item in the drawer and see Placering and Opbevaring in the list.
  await click("//button[@role='tab' and normalize-space()='Genstande'] | //button[normalize-space()='Genstande']");
  await waitText("Genstande");
  if (await has("Liste")) await click("//button[normalize-space()='Liste']").catch(() => undefined);
  await click("//table//td[contains(., 'Opvaskemaskine')]");
  const placeSel = "//aside[@aria-label='Genstand']//label[normalize-space()='Placering']/following-sibling::select";
  await find(placeSel);
  for (let i = 0; i < 30 && (await setSelect(placeSel, "Køkken › Bestikskuffe")) !== "ok"; i++) await sleep(200);
  await click("//aside[@aria-label='Genstand']//form//button[@type='submit' and normalize-space()='Gem']");
  await sleep(1200);
  const row = String(await js("return [...document.querySelectorAll('table tbody tr')].find((tr) => tr.textContent.includes('Opvaskemaskine'))?.innerText ?? ''"));
  step("Listen viser rum og opbevaring", row.includes("Køkken") && row.includes("Bestikskuffe"), row.replace(/\s+/g, " ").slice(0, 160));
  await shot("03-listen");
} catch (e) {
  step("Uventet fejl", false, e.message);
  await shot("fejl").catch(() => undefined);
}
await finish();
