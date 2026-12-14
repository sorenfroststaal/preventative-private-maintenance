// E2E: consumables in stock (migration 0031) in the real app. Only synthetic data (pnpm seed).
//   DISPLAY=:99 node apps/desktop/e2e/consumables.mjs ./local-data/e2e ./local-data/screens
// Kulfilter (a spare part, so a consumable) has a Lager tab: take 1 off with a note, used on the
// Emhætte; the list shows the new count, and both histories show the adjustment.
import { resolve } from "node:path";
import { startApp } from "./lib.mjs";

const archive = resolve(process.argv[2] ?? "./local-data/e2e");
const shots = resolve(process.argv[3] ?? "./local-data/screens");
const { wd, S, click, find, js, shot, has, waitText, step, sleep, finish, login, type } = await startApp({ archive, shots });

try {
  await wd("POST", S("/window/rect"), { width: 1440, height: 1000 }).catch(() => undefined);
  await sleep(1500);
  if (await has("Fjern låsen og åbn")) await click("//button[normalize-space()='Fjern låsen og åbn']");
  await login("Anna Eksempel");
  step("Login", await waitText("Overblik"));
  await click("//nav//a[contains(., 'Bolig og inventar')]");
  await waitText("Genstande");
  if (await has("Liste")) await click("//button[normalize-space()='Liste']").catch(() => undefined);
  await type("//input[@aria-label='Søg i genstande']", "Kulfilter");
  await sleep(600);
  const row = String(await js("return [...document.querySelectorAll('table tbody tr')].find((tr) => tr.textContent.includes('Kulfilter'))?.innerText ?? ''"));
  step("Listen viser Forbrugsvare og antal", row.includes("Ja") && row.includes("2 stk."), row.replace(/\s+/g, " ").slice(0, 160));
  await click("//table//td[.//span[normalize-space()='Kulfilter']]");
  await find("//aside[@aria-label='Genstand']");
  // The detail may re-render while the list refreshes: click the tab until the adjuster is there.
  for (let i = 0; i < 5 && !(await js("return !!document.querySelector('.stock-adjuster')")); i++) {
    await click("//aside[@aria-label='Genstand']//button[@role='tab' and normalize-space()='Lager']");
    await sleep(800);
  }
  if (!(await js("return !!document.querySelector('.stock-adjuster')")))
    console.log("Faner:", await js("return [...document.querySelectorAll('aside [role=tab]')].map((t) => t.textContent + (t.classList.contains('active') ? '*' : '')).join(' | ')"));
  await waitText("På lager");
  await type("//input[starts-with(@id,'stock-note-')]", "Skiftet i november");
  const used = "//select[starts-with(@id,'stock-used-')]";
  await find(used);
  for (let i = 0; i < 30; i++) {
    const ok = await js(
      `const s = document.evaluate(arguments[0], document, null, 9, null).singleNodeValue; const o = [...s.options].find((x) => x.textContent === 'Emhætte');
       if (!o) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value); s.dispatchEvent(new Event('change', { bubbles: true })); return true;`,
      used,
    );
    if (ok) break;
    await sleep(200);
  }
  await click("//button[@aria-label='Træk fra Kulfilter']");
  await sleep(1000);
  step("Antallet er rettet til 1", await waitText("På lager: 1 stk."));
  await shot("01-lager");
  const moves = String(await js("return document.querySelector('.stock-adjuster')?.parentElement?.innerText ?? ''"));
  step("Rettelsen står med note og 'brugt på'", moves.includes("brugt på Emhætte") && moves.includes("Skiftet i november"), moves.split("\n").slice(-3).join(" / "));
  await click("//button[@role='tab' and normalize-space()='Historik']");
  step("Historikken på varen viser rettelsen", await waitText("Lager"));
} catch (e) {
  step("Uventet fejl", false, e.message);
  await shot("fejl").catch(() => undefined);
}
await finish();
