// Fails when a pull request changes the app without bumping the version and the CHANGELOG.
//   node scripts/version-bump-check.mjs <base-ref>     e.g. origin/main (run in CI on pull requests)
// "Changes the app" means any file under the paths below. Pure docs, tests-only fixtures and CI changes are exempt.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const APP_PATHS = [
  "apps/",
  "packages/",
  "plugins/",
  "templates/",
  "package.json",
  "pnpm-lock.yaml",
];

const base = process.argv[2];
if (!base) {
  console.error("Brug: node scripts/version-bump-check.mjs <base-ref>");
  process.exit(2);
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const mergeBase = git("merge-base", base, "HEAD").trim();
const changed = git("diff", "--name-only", mergeBase, "HEAD").split("\n").filter(Boolean);
const appChanges = changed.filter((f) =>
  APP_PATHS.some((p) => (p.endsWith("/") ? f.startsWith(p) : f === p)),
);

if (appChanges.length === 0) {
  console.log("Ingen ændringer i appen; versionen behøver ikke hæves.");
  process.exit(0);
}

const versionOf = (pkgJson) => JSON.parse(pkgJson).version;
const before = versionOf(git("show", `${mergeBase}:package.json`));
const after = versionOf(readFileSync("package.json", "utf8"));

const parse = (v) => v.split(".").map(Number);
const greater = (a, b) => {
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

const errors = [];
if (!greater(after, before)) {
  errors.push(
    `Versionen er ${after}, men skal være højere end ${before} på ${base}. Kør: pnpm version:set <ny version> (patch for rettelser, minor for nye funktioner).`,
  );
}
const changelog = readFileSync("CHANGELOG.md", "utf8");
const escaped = after.replace(/\./g, "\\.");
if (!new RegExp(`^## ${escaped}\\b`, "m").test(changelog)) {
  errors.push(`CHANGELOG.md mangler et afsnit "## ${after} – <dato>".`);
}

if (errors.length) {
  console.error(
    `Pull requesten ændrer appen (${appChanges.length} filer, fx ${appChanges.slice(0, 3).join(", ")}):`,
  );
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(
  `Versionen er hævet fra ${before} til ${after}, og CHANGELOG.md har et afsnit for ${after}.`,
);
