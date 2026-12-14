// E2E: Dagbog under Kommunikation (migration 0034) in the real app. Only synthetic data (pnpm seed).
//   DISPLAY=:99 node apps/desktop/e2e/diary.mjs ./local-data/e2e ./local-data/screens
// Anna writes a private entry and a shared one about a person; Bo (PIN 1234) sees only the shared one.
import { resolve } from "node:path";
import { startApp } from "./lib.mjs";

const archive = resolve(process.argv[2] ?? "./local-data/e2e");
const shots = resolve(process.argv[3] ?? "./local-data/screens");
const { wd, S, click, find, js, shot, has, waitText, step, sleep, finish, login, type } = await startApp({ archive, shots });

async function write(title, priv) {
  await click("//button[normalize-space()='Nyt indlæg']");
  await type("//input[@id='dg-title']", title);
  await type("//textarea[@id='dg-body']", "Skrevet i E2E-testen.");
  if (priv) await click("//form[@aria-label='Dagbogsindlæg']//input[@type='checkbox']");
  await click("//form[@aria-label='Dagbogsindlæg']//button[@type='submit']");
  await sleep(900);
  // After the first save the dialog stays open for pictures; close it.
  if (await has("Billeder og bilag")) await click("//div[@role='dialog']//button[normalize-space()='Luk']");
  await sleep(500);
}

try {
  await wd("POST", S("/window/rect"), { width: 1440, height: 1000 }).catch(() => undefined);
  await sleep(1500);
  if (await has("Fjern låsen og åbn")) await click("//button[normalize-space()='Fjern låsen og åbn']");
  await login("Anna Eksempel");
  step("Login", await waitText("Overblik"));
  await click("//nav//a[contains(., 'Kommunikation')]");
  await click("//button[normalize-space()='Dagbog']");
  await find("//button[normalize-space()='Nyt indlæg']");
  await write("Fælles: juletræ hentet", false);
  await write("Privat: gaveidéer", true);
  const anna = String(await js("return document.querySelector('.diary-entries')?.innerText ?? ''"));
  step("Anna ser begge indlæg", anna.includes("Fælles: juletræ hentet") && anna.includes("Privat: gaveidéer"), anna.replace(/\s+/g, " ").slice(0, 160));
  await shot("01-dagbog-anna");
  await click("//button[normalize-space()='Skift bruger']");
  await find("//form[@aria-label='Log på']", 15000);
  await click("//ul[@aria-label='Andre brugere']//button[contains(., 'Bo Eksempel')]");
  await type("//input[@aria-label='PIN-kode']", "1234");
  step("Bo logger på", await waitText("Overblik", 15000));
  await click("//nav//a[contains(., 'Kommunikation')]");
  await click("//button[normalize-space()='Dagbog']");
  await sleep(1000);
  const bo = String(await js("return document.querySelector('.diary-entries')?.innerText ?? ''"));
  step("Bo ser kun det fælles indlæg", bo.includes("Fælles: juletræ hentet") && !bo.includes("Privat: gaveidéer"), bo.replace(/\s+/g, " ").slice(0, 160));
  await shot("02-dagbog-bo");
} catch (e) {
  step("Uventet fejl", false, e.message);
  await shot("fejl").catch(() => undefined);
}
await finish();
