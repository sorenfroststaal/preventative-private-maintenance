// One version for the whole app, kept in sync in every place it is written.
//   node scripts/version.mjs            prints the version and fails if the places disagree (part of pnpm lint)
//   node scripts/version.mjs 0.2.1      sets the version everywhere (run before every installer delivered)
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const json = (p) => ({
  path: p,
  read: (s) => JSON.parse(s).version,
  write: (s, v) => s.replace(/("version":\s*")[^"]+(")/, `$1${v}$2`),
});
const places = [
  json("package.json"),
  json("apps/desktop/package.json"),
  json("packages/core/package.json"),
  json("packages/mcp-server/package.json"),
  json("apps/desktop/src-tauri/tauri.conf.json"),
  {
    path: "apps/desktop/src-tauri/Cargo.toml",
    read: (s) => /^\[package\][\s\S]*?^version = "([^"]+)"/m.exec(s)?.[1],
    write: (s, v) => s.replace(/(^\[package\][\s\S]*?^version = ")[^"]+(")/m, `$1${v}$2`),
  },
  {
    path: "apps/desktop/src-tauri/Cargo.lock",
    read: (s) => /name = "ppm-desktop"\nversion = "([^"]+)"/.exec(s)?.[1],
    write: (s, v) => s.replace(/(name = "ppm-desktop"\nversion = ")[^"]+(")/, `$1${v}$2`),
  },
  {
    path: "packages/mcp-server/src/server.ts",
    read: (s) => /SERVER_VERSION = "([^"]+)"/.exec(s)?.[1],
    write: (s, v) => s.replace(/(SERVER_VERSION = ")[^"]+(")/, `$1${v}$2`),
  },
];

const next = process.argv[2];
if (next) {
  if (!/^\d+\.\d+\.\d+$/.test(next)) {
    console.error(`Ugyldig version: ${next} (brug fx 0.2.1)`);
    process.exit(1);
  }
  for (const p of places) {
    const file = join(root, p.path);
    const s = readFileSync(file, "utf8");
    const out = p.write(s, next);
    if (p.read(out) !== next) {
      console.error(`Kunne ikke sætte versionen i ${p.path}`);
      process.exit(1);
    }
    writeFileSync(file, out);
  }
  console.log(`Version ${next} er sat i ${places.length} filer`);
} else {
  const found = places.map((p) => [p.path, p.read(readFileSync(join(root, p.path), "utf8"))]);
  const versions = new Set(found.map(([, v]) => v));
  if (versions.size !== 1) {
    console.error("Versionen er ikke den samme alle steder:\n" + found.map(([p, v]) => `  ${p}: ${v}`).join("\n") + "\nKør: node scripts/version.mjs <version>");
    process.exit(1);
  }
  console.log(found[0][1]);
}
