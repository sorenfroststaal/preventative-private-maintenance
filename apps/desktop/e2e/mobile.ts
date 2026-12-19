// E2E for the iPhone web app: real `ppm-mcp serve` against a demo archive, Chromium with an iPhone
// viewport (WebKit is not installed here). Pairs with a code made through core, then walks the tabs.
//   pnpm mobile:build && tsx apps/desktop/e2e/mobile.ts ./local-data/mobile ./local-data/screens-mobile
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { createPairingCode, makeCtx, openArchiveForAi } from "../../../packages/core/src";
import { nodeEnv } from "../../../packages/core/src/node";
import { createDemoArchive } from "../../../packages/core/scripts/seed";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const dir = resolve(process.argv[2] ?? "./local-data/mobile");
const shots = resolve(process.argv[3] ?? "./local-data/screens-mobile");
rmSync(dir, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
const results: [string, boolean, string][] = [];
const step = (n: string, ok: boolean, d = "") => (results.push([n, ok, d]), console.log(`${ok ? "OK  " : "FEJL"} ${n}${d ? ` – ${d}` : ""}`));

const env = nodeEnv();
const info = await createDemoArchive(env, join(dir, "arkiv"));
const port = 47811;
const server = spawn(process.execPath, [require.resolve("tsx/cli"), "packages/mcp-server/src/cli.ts", "serve", "--archive", info.root, "--port", String(port), "--static", "apps/desktop/src-tauri/resources/mobile", "--tls-dir", join(dir, "tls")], { stdio: ["pipe", "pipe", "inherit"] });
const ready = await new Promise<{ addresses: string[]; caFingerprint: string }>((ok, fail) => {
  server.stdout.on("data", (b: Buffer) => {
    const line = b.toString().split("\n").find((l) => l.startsWith("{"));
    if (line) ok(JSON.parse(line));
  });
  server.on("exit", (c) => fail(new Error(`server exit ${c}`)));
});
step("Server klar", true, ready.addresses.join(", "));
const archive = await openArchiveForAi(env, info.root);
const { code } = await createPairingCode(makeCtx(env, archive.db, info.annaUserId, "ui"));

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Playwright is loaded with require
let page: any;
try {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], ignoreHTTPSErrors: true, locale: "da-DK" });
  page = await ctx.newPage();
  page.on("pageerror", (e: Error) => console.log("PAGEERROR", e.message, e.stack?.split("\n").slice(0, 4).join(" | ")));
  await page.goto(`https://127.0.0.1:${port}/`);
  await page.getByText("PPM på iPhone").waitFor();
  step("Parringsskærm med vejledning", await page.getByText("Læg PPM på hjemmeskærmen først").isVisible());
  await page.screenshot({ path: join(shots, "1-parring.png") });
  await page.getByLabel("Parringskode").fill(code);
  await page.getByRole("button", { name: "Parr telefonen" }).click();
  await page.getByRole("heading", { name: "Overblik" }).waitFor();
  await page.waitForTimeout(600);
  step("Parret og overblik vist", await page.getByText("Forfaldne").isVisible());
  await page.screenshot({ path: join(shots, "2-overblik.png") });
  const before = await page.locator(".check").count();
  await page.locator(".check").first().click();
  await page.waitForTimeout(800);
  step("Opgave markeret udført", (await page.locator(".check").count()) < before, `${before} → ${await page.locator(".check").count()}`);
  await page.getByRole("button", { name: "Kalender" }).click();
  await page.getByRole("heading", { name: "Kalender" }).waitFor();
  await page.waitForTimeout(500);
  step("Kalender", (await page.locator(".ev").count()) > 0);
  await page.screenshot({ path: join(shots, "3-kalender.png") });
  await page.getByRole("button", { name: "Mad", exact: true }).click();
  await page.getByText("Indkøbsliste").waitFor();
  await page.waitForTimeout(500);
  const box = page.locator(".shop-item input").first();
  if (await box.count()) {
    const was = await box.isChecked();
    await page.locator(".shop-item span").first().click();
    await page.waitForTimeout(600);
    step("Vare krydset af", (await box.isChecked()) !== was, `${was} → ${await box.isChecked()}`);
  }
  step("Madplan og indkøbsliste", (await page.locator(".shop-item").count()) > 0);
  await page.screenshot({ path: join(shots, "4-mad.png") });
  await page.getByRole("button", { name: "Ting" }).click();
  await page.getByText("Opvaskemaskine").click();
  await page.getByText("Serienummer").waitFor();
  await page.waitForTimeout(800);
  step("Genstand med fakta og foto", await page.locator("img.photo").count() > 0);
  await page.screenshot({ path: join(shots, "5-genstand.png") });
  // Edit the item from the phone.
  await page.getByRole("button", { name: "Ret" }).click();
  await page.getByRole("heading", { name: "Ret genstand" }).waitFor();
  await page.screenshot({ path: join(shots, "6-ret-genstand.png") });
  await page.getByLabel("Serienummer").fill("MOBIL-123");
  await page.getByRole("button", { name: "Gem ændringer" }).click();
  await page.getByText("MOBIL-123").waitFor();
  step("Genstand rettet fra telefonen", (await archive.db.select<{ n: number }>("SELECT count(*) AS n FROM item WHERE serial_number = 'MOBIL-123'"))[0]!.n === 1);
  // Add a picture (camera or photo library on iOS) to the item.
  const photosBefore = await page.locator("img.photo").count();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Tilføj billede" }).click();
  await (await chooser).setFiles({ name: "IMG_0001.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
  await page.getByText("Billedet er gemt på genstanden.").waitFor();
  await page.waitForTimeout(800);
  step("Billede tilføjet fra fotobiblioteket", (await page.locator("img.photo").count()) > photosBefore, `${photosBefore} → ${await page.locator("img.photo").count()}`);
  // Lend it to a new person outside the household.
  await page.getByRole("button", { name: "Lån ud" }).click();
  await page.getByRole("heading", { name: "Lån noget ud" }).waitFor();
  await page.getByLabel("Låner").selectOption("__new");
  await page.getByPlaceholder("Navn, fx Karl (ven)").fill("Karl Ven");
  await page.getByRole("button", { name: "Tilføj", exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(shots, "7-laan-ud.png") });
  await page.getByRole("button", { name: "Registrér udlån" }).click();
  await page.getByText(/Udlånt til/).waitFor();
  step("Udlånt til ny person uden for husstanden", (await archive.db.select<{ household: number }>("SELECT p.household FROM lending l JOIN person p ON p.id = l.borrower_person_id WHERE p.name = 'Karl Ven'"))[0]?.household === 0);
  // Folk → Karl → register a gift.
  await page.getByRole("button", { name: "Folk" }).click();
  await page.getByRole("heading", { name: "Folk" }).waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, "8-folk.png") });
  await page.getByText("Karl Ven").click();
  await page.getByRole("button", { name: "Registrér gave" }).click();
  await page.getByLabel("Gave").fill("Brætspillet Eksempel");
  await page.getByLabel("Anledning").fill("Fødselsdag");
  await page.getByLabel("Pris (kr.)").fill("299,95");
  await page.screenshot({ path: join(shots, "9-ny-gave.png") });
  await page.getByRole("button", { name: "Gem gave" }).click();
  await page.getByText("Gaver givet").waitFor();
  await page.waitForTimeout(400);
  step("Gave registreret", (await archive.db.select<{ amount_minor: number }>("SELECT amount_minor FROM gift WHERE title = 'Brætspillet Eksempel'"))[0]?.amount_minor === 29995);
  await page.screenshot({ path: join(shots, "10-person.png") });
  // Edit the person (outside the household) from the phone.
  await page.getByRole("button", { name: "Ret", exact: true }).click();
  await page.getByRole("heading", { name: "Ret person" }).waitFor();
  await page.getByLabel("Relation").fill("nabo");
  await page.getByLabel("Noter").fill("Str. L");
  await page.screenshot({ path: join(shots, "10b-ret-person.png") });
  await page.getByRole("button", { name: "Gem ændringer" }).click();
  await page.getByText("Str. L").waitFor();
  step("Person rettet fra telefonen", (await archive.db.select<{ relation: string }>("SELECT relation FROM person WHERE name = 'Karl Ven'"))[0]?.relation === "nabo");
  // New item from the Ting tab.
  await page.getByRole("button", { name: "Ting" }).click();
  await page.getByRole("button", { name: "Ny genstand" }).click();
  await page.getByLabel("Navn").fill("Mobil-boremaskine");
  // Take a picture while creating it; it is sent once the item exists.
  const newChooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Tag billede" }).click();
  await (await newChooser).setFiles({ name: "IMG_0002.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
  await page.locator(".pending-photo img").waitFor();
  await page.screenshot({ path: join(shots, "11a-ny-genstand-billede.png") });
  await page.getByRole("button", { name: "Opret genstand med 1 billede" }).click();
  await page.getByRole("heading", { name: "Mobil-boremaskine" }).waitFor();
  await page.locator("img.photo").first().waitFor();
  step("Ny genstand oprettet med billede", (await archive.db.select<{ n: number }>("SELECT count(*) AS n FROM document_link dl JOIN item i ON i.id = dl.target_id WHERE i.name = 'Mobil-boremaskine' AND dl.role = 'photo'"))[0]!.n === 1);
  // Lagerstatus under Ting: − on a row, then the sheet with a note and "Brugt på" (ønske 14.12.2026).
  await page.getByRole("button", { name: "Ting" }).click();
  await page.getByRole("button", { name: "Lagerstatus" }).click();
  await page.getByText("Kulfilter").first().waitFor();
  await page.getByRole("button", { name: "Træk 1 fra Kulfilter" }).click();
  await page.locator(".stock-line", { hasText: "Kulfilter" }).getByText("1 stk.").waitFor();
  await page.getByRole("button", { name: "Tjek Kulfilter af" }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, "11b-lagerstatus.png") });
  await page.locator(".stock-name", { hasText: "Kulfilter" }).click();
  await page.getByLabel("Note til rettelsen").fill("Skiftet i emhætten");
  await page.getByLabel("Brugt på (valgfri)").selectOption({ label: "Emhætte" });
  await page.getByRole("button", { name: "Læg til" }).click();
  await page.getByText("2 stk.").waitFor();
  await page.screenshot({ path: join(shots, "11c-lagervare.png") });
  const moves = await archive.db.select<{ delta: number; note: string | null }>("SELECT m.delta, m.note FROM stock_movement m JOIN item i ON i.id = m.item_id WHERE i.name = 'Kulfilter' ORDER BY m.rowid");
  step("Lagerstatus: træk fra, tjek af og læg til med note", moves.length === 2 && moves[0]!.delta === -1 && moves[1]!.note === "Skiftet i emhætten", JSON.stringify(moves));
  await page.getByRole("button", { name: "Tilbage" }).click();
  await page.getByRole("button", { name: "Ting", exact: true }).first().click();
  // Dagbog from the overview (schemaVersion 34): a private entry about a person, with a picture.
  await page.getByRole("button", { name: "Overblik" }).click();
  await page.getByRole("button", { name: "Skriv i dagbogen" }).click();
  await page.getByLabel("Titel").fill("Første tur på cyklen");
  await page.getByLabel("Tekst").fill("Uden støttehjul hele vejen rundt om søen.");
  const diaryChooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Tag billede" }).click();
  await (await diaryChooser).setFiles({ name: "IMG_0003.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
  await page.locator(".chips .pill").first().click();
  await page.getByText("Privat – kun synlig for mig").click();
  await page.screenshot({ path: join(shots, "12a-dagbog-nyt.png") });
  await page.getByRole("button", { name: "Gem indlæg med 1 billede" }).click();
  await page.getByRole("heading", { name: "Første tur på cyklen" }).waitFor();
  await page.screenshot({ path: join(shots, "12b-dagbog.png") });
  const diary = await archive.db.select<{ private_user_id: string | null; docs: number; links: number }>(
    "SELECT e.private_user_id, (SELECT count(*) FROM document_link d WHERE d.target_type = 'diary_entry' AND d.target_id = e.id) AS docs, (SELECT count(*) FROM diary_link l WHERE l.entry_id = e.id) AS links FROM diary_entry e",
  );
  step("Dagbog: privat indlæg med billede og person", diary.length === 1 && !!diary[0]!.private_user_id && diary[0]!.docs === 1 && diary[0]!.links === 1, JSON.stringify(diary));
  await page.getByRole("button", { name: "Tilbage" }).click();
  // Beredskab (schemaVersion 35–36): plan and numbers, and the copy kept on the phone when offline.
  await page.getByRole("button", { name: "Overblik" }).click();
  await page.getByRole("button", { name: "Beredskab" }).click();
  await page.getByRole("link", { name: "Ring til Alarm (brand, politi, ambulance)" }).waitFor();
  await page.screenshot({ path: join(shots, "13a-beredskab.png") });
  await page.getByRole("button", { name: "Tilbage" }).click();
  await ctx.setOffline(true);
  await page.getByRole("button", { name: "Beredskab" }).click();
  await page.getByText(/Kan ikke nå computeren. Viser kopien/).waitFor();
  step("Beredskab: plan og numre, også uden forbindelse", (await page.locator("[data-scenario]").count()) === 4);
  await page.screenshot({ path: join(shots, "13b-beredskab-offline.png") });
  await ctx.setOffline(false);
  await page.getByRole("button", { name: "Tilbage" }).click();
  // Search from the overview.
  await page.getByRole("button", { name: "Overblik" }).click();
  await page.getByRole("button", { name: "Søg i alt" }).click();
  await page.getByPlaceholder("Søg i alt").fill("kvittering");
  await page.waitForTimeout(900);
  step("Søgning", (await page.locator(".link-row").count()) > 0);
  await page.screenshot({ path: join(shots, "11-soeg.png") });
  // Dark mode.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByRole("button", { name: "Overblik" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(shots, "12-overblik-moerk.png") });
} catch (e) {
  step("Uventet fejl", false, (e as Error).message);
  await page?.screenshot({ path: join(shots, "fejl.png") }).catch(() => undefined);
} finally {
  await browser.close();
  server.stdin.end();
  await archive.close();
}
const failed = results.filter((r) => !r[1]);
console.log(`${results.length - failed.length}/${results.length} trin OK`);
process.exit(failed.length ? 1 : 0);
