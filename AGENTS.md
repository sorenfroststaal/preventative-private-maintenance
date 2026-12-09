# Instruktioner til kodeagenter

Filen gælder alle AI-kodeagenter (Claude Code, Codex og andre) og menneskelige bidragydere.

## Før du skriver kode

1. Læs `docs/spec/README.md` og alle filerne i `docs/spec/`. Specifikationen er normativ.
2. Læs `docs/spec/07-faser-og-accept.md`, og find den fase, du arbejder på.
3. Læs `docs/STATUS.md` og `docs/AFVIGELSER.md` på din branch, hvis de findes.

## Branches

- Byg på din egen implementeringsbranch (`claude/app`, `codex/app` …), oprettet fra `main`.
- Ændr ikke `docs/spec/`, `AGENTS.md` eller `CLAUDE.md` på en implementeringsbranch. Er specifikationen uklar eller forkert, så vælg den mest konservative fortolkning. Skriv den i `docs/AFVIGELSER.md` med en henvisning til afsnittet, og foreslå rettelsen i din afsluttende rapport.
- Push aldrig direkte til `main`. Kodeagenter merger selv deres egen pull request til `main`, når CI er grøn, og der ikke er konflikter (aftalt med ejeren 09.12.2026).

## Under arbejdet

- Arbejd én fase ad gangen og i den rækkefølge, faserne har. Begynd ikke på næste fase, før alle kriterierne i den nuværende er opfyldt, eller afvigelser er dokumenteret.
- Al forretningslogik hører til i `packages/core`. UI og MCP skriver aldrig SQL selv.
- Skemaet i `docs/spec/schema.sql` kopieres uændret til `packages/core/migrations/0001_init.sql`, `docs/spec/schema-0002.sql` kopieres uændret til `0002_meal_plan.sql`, `docs/spec/schema-0003.sql` kopieres uændret til `0003_item_part_documents.sql`, og `docs/spec/schema-0004.sql` kopieres uændret til `0004_pets.sql`. Senere ændringer kræver en ny migration og en ændring af specifikationen på `main`.
- Brug kun syntetiske data. Læg aldrig rigtige kvitteringer, CPR-numre, kontonumre, helbredsoplysninger eller adgangsoplysninger i repositoryet, i tests eller i logs.
- Tilføj ingen netværkskald, ingen telemetri og ingen analyseværktøjer.
- Nye afhængigheder skal være open source med en licens, der er forenelig med MIT. Undgå tunge rammeværker, som ikke er nævnt i specifikationen.
- Brugerfladens tekster er på dansk. Kode, kommentarer og commits er på engelsk (Conventional Commits).

## Versionsnummer og CHANGELOG (gælder hver pull request)

- Hver pull request, der ændrer appen (filer under `apps/`, `packages/`, `plugins/`, `templates/` eller `package.json`/`pnpm-lock.yaml`), SKAL hæve versionsnummeret efter semver: patch for rettelser, minor for nye funktioner, major kun efter aftale.
- Hæv versionen med `pnpm version:set <version>`. Kommandoen opdaterer alle versionsfiler på én gang (`package.json` i roden og pakkerne, `tauri.conf.json`, `Cargo.toml`, `Cargo.lock` og `SERVER_VERSION` i MCP-serveren). Ret dem ikke i hånden.
- Skriv ændringen i et nyt afsnit øverst i `CHANGELOG.md`: `## <version> – <dd.mm.åååå>`. Brug ikke et afsnit "Ikke udgivet".
- Bliver `main` ændret, mens pull requesten er åben, og har en anden pull request taget samme version, så hæv igen til næste ledige version, når du merger `main` ind.
- CI-jobbet `version-bump` (`scripts/version-bump-check.mjs`) fejler, hvis versionen ikke er højere end på `main`, eller hvis `CHANGELOG.md` mangler afsnittet. Rene ændringer i dokumentation og CI er undtaget.

## Definition af færdig (pr. fase)

- `pnpm lint`, `pnpm test` og `pnpm build` er grønne lokalt og i CI.
- Alle **[T]**-kriterier har tests, der fejler, hvis funktionen fjernes.
- `docs/STATUS.md` er opdateret som beskrevet i specifikationen (07).
- Versionen er hævet, og `CHANGELOG.md` har et afsnit for den (se ovenfor).
- `README.md` på branchen beskriver, hvordan appen startes og testes.

## Kommandoer

```
pnpm install
pnpm dev
pnpm test
pnpm lint
pnpm build
pnpm seed -- --archive ./local-data/demo
pnpm mcp  -- --archive ./local-data/demo
```

`local-data/` er ignoreret af git og bruges til lokale testarkiver.
