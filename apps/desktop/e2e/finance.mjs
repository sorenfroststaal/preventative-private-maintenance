// E2E for the finance overview, food budget, recurring priority and insured persons (feedback 25.11.2026).
// Plain WebDriver over HTTP, no extra dependencies. Only synthetic data (pnpm seed).
//
//   pnpm build && pnpm seed -- --archive ./local-data/e2e
//   Xvfb :99 & DISPLAY=:99 openbox & DISPLAY=:99 tauri-driver &
//   DISPLAY=:99 node apps/desktop/e2e/finance.mjs ./local-data/e2e ./local-data/screens
//
// The script writes the app's config.json so the archive opens at start, logs in as the
// seed user without PIN and walks through the meal plan and the dashboard.

import { resolve } from "node:path";
import { startApp } from "./lib.mjs";

const archive = resolve(process.argv[2] ?? "./local-data/e2e");
const shots = resolve(process.argv[3] ?? "./local-data/screens");
const { wd, S, find, click, type, js, shot, has, waitText, step, sleep, finish } = await startApp({ archive, shots });

try {
  await wd("POST", S("/window/rect"), { width: 1440, height: 1000 }).catch(() => undefined);
  await sleep(1500);
  if (await has("Fjern låsen og åbn")) await click("//button[normalize-space()='Fjern låsen og åbn']");
  await click("//label[contains(., 'Anna Eksempel')]");
  await click("//button[normalize-space()='Fortsæt']");
  step("Login", await waitText("Overblik"));

  await click("//nav//a[contains(., 'Økonomi')]");
  step("Økonomi åbner på Overblik", await waitText("Indtægter og udgifter"));
  await waitText("Madbudget");
  await sleep(800);
  const flow = await js("const s = document.querySelector('svg[aria-label^=\"Indtægter og udgifter\"]'); return s && s.getAttribute('aria-label')");
  step("Kurve med indtægter og udgifter", /Indtægter: .*Udgifter: /.test(String(flow)), String(flow).slice(0, 120));
  step("Madbudget", await has("Madbudget"));
  await type("//input[@inputmode='decimal' and contains(@class,'short')]", "6000");
  await click("//button[normalize-space()='Gem']");
  step("Madbudget gemt", await waitText("Madbudgettet er gemt"));
  step("Historik pr. kategori", await has("Historik pr. kategori"));
  await shot("okonomi-overblik");
  await js("window.scrollTo(0, document.body.scrollHeight)");
  await sleep(300);
  await shot("okonomi-overblik-historik");

  await click("//button[@role='tab' and normalize-space()='Budget']");
  step("Budget forklaring", await waitText("Sådan virker budgettet"));
  await shot("okonomi-budget");

  await click("//button[@role='tab' and normalize-space()='Faste udgifter']");
  await find("//table//th[normalize-space()='Prioritet']");
  await find("//table[@aria-label='Faste udgifter']//tbody/tr[@tabindex='0']");
  const firstRow = await js("return document.querySelector('table[aria-label=\"Faste udgifter\"] tbody tr[tabindex=\"0\"] td')?.textContent");
  // Wait for a real row (not the loading row) before opening it.
  await click("//table[@aria-label='Faste udgifter']//tbody/tr[@tabindex='0'][1]/td[1]");
  // Existing fixed expenses open in the side panel, not a dialog.
  await find("//aside//select[option[normalize-space()='1 – Kan undværes']]");
  await js("const s = [...document.querySelectorAll('aside select')].find((x) => [...x.options].some((o) => o.text.trim() === '1 – Kan undværes')); const o = [...s.options].find((x) => x.text.trim() === '1 – Kan undværes'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value); s.dispatchEvent(new Event('change', { bubbles: true }));");
  await sleep(200);
  await js("const b = document.querySelector('aside button[type=submit]'); b.scrollIntoView({ block: 'center' }); b.click();");
  step("Prioritet sat", await waitText("Kan undværes"), String(firstRow));
  step("Arkivér-knap på rækken", Boolean(await js("return document.querySelector('button[aria-label^=\"Arkivér \"]')")));
  await shot("faste-udgifter");

  await click("//button[@role='tab' and normalize-space()='Lån']");
  await click("//button[normalize-space()='Nyt lån']");
  await find("//div[@role='dialog']//label[contains(., 'Restgæld')]");
  await type("//div[@role='dialog']//label[starts-with(normalize-space(.), 'Navn')]/following-sibling::input", "Billån");
  await click("//div[@role='dialog']//button[@type='submit']");
  await sleep(800);
  step("Lån oprettet med standardværdier og vist", Boolean(await find("//table//td[contains(., 'Billån')]")));
  await shot("laan");
  await click("//nav//a[contains(., 'Lister')]");
  await sleep(800);
  await click("//button[@role='tab' and normalize-space()='Virksomheder']");
  await sleep(800);
  await click("//table//tbody/tr[1]/td[1]");
  step("Bilag på virksomheder", Boolean(await find("//aside//button[@role='tab' and normalize-space()='Bilag']")));
  await click("//nav//a[contains(., 'Forsikring')]");
  await click("//table//tbody/tr[1]/td[1]");
  // "Oplysninger" is the first tab in every detail panel; coverage is the next one.
  await click("//aside//button[@role='tab' and normalize-space()='Dækning']");
  await find("//div[@role='group' and @aria-label='Dækkede personer']");
  await click("//div[@role='group' and @aria-label='Dækkede personer']//button[1]");
  await sleep(800);
  const av = await js("return [...document.querySelectorAll('table.list tbody tr:first-child .avatar')].map(a => a.textContent)");
  step("Initialer på policens række", av.length > 0, av.join(","));
  await shot("forsikring-personer");

  await click("//nav//a[contains(., 'Dokumenter')]");
  // Kategori, Filtype, Importeret and GDPR are columns with the shared column filter (no dropdowns).
  await find("//table[@aria-label='Dokumenter']//th[@data-col-key='category']");
  const heads = await js("return [...document.querySelectorAll('table[aria-label=Dokumenter] th[data-col-key]')].map((t) => t.dataset.colKey)");
  step("Kolonner i stedet for rullelister", ["category", "filetype", "created", "gdpr", "component"].every((k) => heads.includes(k)) && !(await js("return Boolean(document.querySelector('select[aria-label=Kategori]'))")), String(heads));
} catch (e) {
  step("Uventet fejl", false, e.message);
  await shot("fejl").catch(() => undefined);
} finally {
  await finish();
}
