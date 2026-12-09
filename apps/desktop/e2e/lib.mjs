// Shared WebDriver helpers for the E2E scripts against the real app (tauri-driver).
// Linux: tauri-driver + WebKitWebDriver in Xvfb. Windows: tauri-driver + msedgedriver (WebView2).
// Plain WebDriver over HTTP, no extra dependencies. Only synthetic data (pnpm seed).
//
//   PPM_APP=<path to ppm-desktop>   default: the release build for this platform
//   PPM_WEBDRIVER=<url>             default: http://127.0.0.1:4444
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";

/** Where the desktop app reads config.json (same rule as the app and ppm-mcp). */
export function appConfigDir() {
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "ppm");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "ppm");
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "ppm");
}

export const appPath = () => resolve(process.env.PPM_APP ?? `apps/desktop/src-tauri/target/release/ppm-desktop${process.platform === "win32" ? ".exe" : ""}`);
export const ELEM = "element-6066-11e4-a52e-4f466cb85b84";

/**
 * Points the app at `archive`, starts it through WebDriver and returns the helpers.
 * Call `finish()` at the end: it closes the app, prints the summary and exits (1 on any failed step).
 */
export async function startApp({ archive, shots }) {
  const base = process.env.PPM_WEBDRIVER ?? "http://127.0.0.1:4444";
  mkdirSync(shots, { recursive: true });
  const configDir = appConfigDir();
  mkdirSync(configDir, { recursive: true });
  writeFileSync(join(configDir, "config.json"), JSON.stringify({ archivePath: archive }));

  async function wd(method, path, body) {
    const r = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json();
    if (j.value && j.value.error) throw new Error(`${method} ${path}: ${j.value.error} ${j.value.message}`);
    return j.value;
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const results = [];
  function step(name, ok, detail = "") {
    results.push({ name, ok, detail });
    console.log(`${ok ? "OK  " : "FEJL"} ${name}${detail ? ` – ${detail}` : ""}`);
  }
  const sid = await openSession(wd, sleep);
  const S = (p) => `/session/${sid}${p}`;
  async function find(xpath, timeout = 8000) {
    const end = Date.now() + timeout;
    for (;;) {
      try {
        const e = await wd("POST", S("/element"), { using: "xpath", value: xpath });
        const id = e[ELEM] ?? Object.values(e)[0];
        if (!id) throw new Error("tom reference");
        return id;
      } catch (err) {
        if (Date.now() > end) throw new Error(`Ikke fundet: ${xpath} (${err.message})`);
        await sleep(200);
      }
    }
  }
  // Tables briefly show a loading row that is then replaced, and WebKit sometimes reports
  // an element in a scrolled panel as not interactable: retry, then click through the DOM.
  async function click(xpath) {
    for (let attempt = 0; ; attempt++) {
      const id = await find(xpath);
      try {
        return await wd("POST", S(`/element/${id}/click`), {});
      } catch (err) {
        const msg = String(err.message);
        if (attempt >= 5 || !/stale element|not interactable/.test(msg)) throw err;
        if (/not interactable/.test(msg) && attempt >= 2) {
          return wd("POST", S("/execute/sync"), {
            script: "arguments[0].scrollIntoView({ block: 'center' }); arguments[0].click();",
            args: [{ "element-6066-11e4-a52e-4f735466cecf": id }],
          });
        }
        await sleep(300);
      }
    }
  }
  const type = async (xpath, text) => wd("POST", S(`/element/${await find(xpath)}/value`), { text });
  const js = (script, ...args) => wd("POST", S("/execute/sync"), { script, args });
  const bodyText = async () => js("return document.body.innerText");
  async function shot(name) {
    const png = await wd("GET", S("/screenshot"));
    writeFileSync(join(shots, `${name}.png`), Buffer.from(png, "base64"));
  }
  const has = async (text) => (await bodyText()).includes(text);
  async function waitText(text, timeout = 8000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await has(text)) return true;
      await sleep(200);
    }
    return false;
  }
  /**
   * Signs in on the Windows-like sign-in screen: the other accounts are listed in the corner, and an
   * account without PIN signs in with "Log på". (A PIN account would sign in when its last digit is typed.)
   */
  async function login(name) {
    await find("//form[@aria-label='Log på']", 15000);
    const shown = await js("return document.querySelector('.login-main h1')?.textContent ?? ''");
    if (shown !== name) await click(`//ul[@aria-label='Andre brugere']//button[contains(., '${name}')]`);
    await click("//button[normalize-space()='Log på']");
  }
  async function finish() {
    await wd("DELETE", S("")).catch(() => undefined);
    const failed = results.filter((r) => !r.ok);
    console.log(`${results.length - failed.length}/${results.length} trin OK`);
    process.exit(failed.length ? 1 : 0);
  }
  return { wd, S, find, click, type, js, bodyText, shot, has, waitText, step, sleep, results, configDir, login, finish };
}

// The text the app shows while it opens the archive (App.tsx, step "loading").
const LOADING_TEXT = "Indlæser…";

/**
 * Starts the app through WebDriver and waits until it has rendered its first real screen.
 * On the Windows runner, WebView2 now and then fails to start ("unable to connect to renderer")
 * or the window stays blank/loading, usually because the previous script's app or its WebView2
 * processes have not exited yet. That is the test infrastructure, not the app: kill leftovers and
 * try again, at most three times. Failures after the first screen are never retried.
 */
async function openSession(wd, sleep, attempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    killLeftoverApp();
    let sid;
    try {
      const session = await wd("POST", "/session", { capabilities: { alwaysMatch: { "tauri:options": { application: appPath() } } } });
      sid = session.sessionId;
      const screen = await waitForFirstScreen(wd, sid, sleep);
      if (screen.ok) return sid;
      lastError = new Error(`appen viste ikke sin første skærm inden for tiden (sidste tekst: ${JSON.stringify(screen.text)})`);
    } catch (err) {
      lastError = err;
    }
    if (sid) await wd("DELETE", `/session/${sid}`).catch(() => undefined);
    if (attempt < attempts) {
      console.log(`Start af appen mislykkedes (forsøg ${attempt}/${attempts}): ${lastError.message.split("\n")[0]} – prøver igen`);
      await sleep(3000);
    }
  }
  throw lastError;
}

/** ok once the page has visible text other than the loading text; on timeout, the last text seen. */
async function waitForFirstScreen(wd, sid, sleep, timeout = 45_000) {
  const end = Date.now() + timeout;
  let text = "";
  while (Date.now() < end) {
    text = await wd("POST", `/session/${sid}/execute/sync`, {
      script: "return document.readyState === 'complete' && document.body ? document.body.innerText.trim() : ''",
      args: [],
    }).catch(() => "");
    if (text && text !== LOADING_TEXT) {
      // Let the screen settle (the archive lock check and the user list load right after).
      await sleep(500);
      return { ok: true, text };
    }
    await sleep(250);
  }
  return { ok: false, text };
}

/**
 * Windows CI only: end an app (and its WebView2 children) left over from the previous script.
 * Never locally, where the same image name may be the person's own running PPM.
 */
function killLeftoverApp() {
  if (process.platform !== "win32" || !process.env.CI) return;
  spawnSync("taskkill", ["/F", "/T", "/IM", basename(appPath())], { stdio: "ignore" });
}
