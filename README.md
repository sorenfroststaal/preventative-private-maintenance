# Preventative Private Maintenance

Et open source-desktopprogram, der samler hjemmets dokumentation, tilbagevendende vedligeholdelse og praktiske ansvar i et lokalt arkiv. Arkivet kan også bruges sammen med AI.

Programmet henvender sig til privatpersoner og familier i Danmark.

**Status (version 0.26.0): Fase 1–4 er bygget (skabeloner med officielle kilder, 4.5, venter på kontrol af kilderne), og telefonen kan bruges på det lokale netværk. Siden er der kommet kommunikation og sager, dagbog, opbevaring, forbrugsvarer med lagerstatus og private poster med udløbsdato. Se [docs/STATUS.md](docs/STATUS.md) og [CHANGELOG.md](CHANGELOG.md).**

## Vision

Kvitteringer, garantier, servicehistorik, forsikringspolicer, budget og lægetjek ligger i dag spredt i skuffer, mails og portaler. Programmet samler det hele i ét lokalt arkiv på egen computer:

- **Hvad ejer vi?** Inventar med kvittering, garanti, placering, fotos og manual.
- **Hvad er gjort?** Historik over reparationer, service og skader, opbygget som arbejdsordrer.
- **Hvad skal gøres?** Tilbagevendende opgaver som at rense brønd, rense tagrender, syn, dækskifte og screeninger.
- **Hvad koster det?** Familiebudget, faste udgifter og import af kontoudtog.
- **Hvordan er vi dækket?** Forsikringspolicer koblet til det, de dækker.

Med den indbyggede MCP-server kan Claude (Desktop eller Code), Codex/ChatGPT desktop eller en lokal AI-model søge i arkivet og læse bilag. Til eget brug kræver det ingen godkendelse hos Anthropic eller OpenAI. Serveren er bygget til at bruge få tokens. For eksempel: *"Hvornår blev brønden sidst renset?"*, *"Er opvaskemaskinen stadig dækket af reklamationsretten?"* eller *"Registrér denne kvittering"*. AI'en kan kun foreslå ændringer. Brugeren godkender dem i appen.

## Moduler

| Modul | Indhold |
| --- | --- |
| Bolig og inventar | Genstande med fotos, kvittering, garanti og reklamationsret (opgaven afsluttes af sig selv, når fristen er udløbet), flere ejere, komponenter (tilbehør, forbrugsstoffer, reservedele på lager eller brugt), trævisning efter placering, ejer eller kategori med træk og slip og multiselect, rum med opbevaring i flere niveauer (skab, reol, hylde, kasse, bøtte …), bygningsdele, husdyr, udlån, gaver og et arkiv over ting, der er givet væk, solgt eller smidt ud |
| Forbrugsvarer og lager | Forbrugsvarer med enhed (stk., m, kg …), rettelser op og ned med note og "brugt på" i historikken, og lagerstatus med optælling og "skal købes" på pc og telefon |
| Vedligehold og arbejdsordrer | Gentagne opgaver, reparationer, skader, håndværkere, tilbud, fakturaer, fotos før og efter og brugte reservedele |
| Bil | Servicebog, reparationer, km-stand, syn, dækskifte, afgifter og vejhjælp |
| Økonomi og budget | Budget pr. kategori og måned, faste udgifter med betalingskanal (Betalingsservice, MobilePay, kort …), sortering og filtre, lån med renter før og efter rentefradrag, posteringer pr. periode, kategoriforslag og CSV-import fra flere banker |
| Madplan | Ugeplan, opskrifter, indkøbsliste, allergi-advarsler ud fra Helbred, pris mod budget og import fra Open Planner |
| Forsikring | Policer, præmier, fornyelse, selvrisiko, dækning (boliger, genstande, biler, personer og husdyr) og skadesager. *Start forsikringssag* opretter skadesagen og en sag under Kommunikation |
| Kommunikation og dagbog | Sager med kommune, skole, forsikring, butik, læge og andre instanser med kontakter, frister og log. Sager kobles til det, de handler om, og vises dér. Dagbog med private eller fælles indlæg, billeder og koblinger til personer, ting og sager |
| Helbred | Lægebesøg, screeninger, vaccinationer, medicin, allergier og målinger pr. familiemedlem |
| Abonnementer | Streaming, lydbøger, cloud, backup og andre digitale abonnementer med pris pr. måned og år, koblet til posteringer og budget |
| Events | Invitationer (bryllup, konfirmation, begravelse …) med svar og svarfrist, billetter til koncerter, kampe og andet, og hvad I har været til |
| Gaver og gavekort | Gavekort med kode, beløb, restbeløb, udløb, billeder og placering, og gaver givet og fået med oversigt pr. person |
| Personer og husstande | Interne og eksterne husstande, personer uden for husstanden (låner, gaver) |
| Kalender og tidslinje | Frister, opgaver, udlån og gaver i kalender og tidslinje |
| Telefonen | Webapp på iPhone over det lokale netværk: overblik, opgaver, madplan, indkøbsliste, genstande med fotos, lagerstatus, dagbog, udlån, gaver og personer |
| Egne områder | Brugerdefinerede opgaver, noter og dokumenter |

Eksemplerne beskriver den ønskede funktionalitet. De er ikke en liste over gældende pligter eller frister. Programmet er ikke et bogføringssystem og erstatter ikke journalen hos lægen.

## Centrale principper

- **Lokalt:** én arkivmappe med en SQLite-database og bilag. Der er ingen konto, ingen sky og ingen telemetri. Telefonen taler kun med computeren på det lokale netværk og kun, når mobiladgang er slået til.
- **Ens egne data:** fuld backup og eksport i dokumenterede formater (CSV, JSON, ICS og zip).
- **AI på brugerens præmisser:** AI-adgang slås til og fra pr. modul (helbred er slået fra som standard). Alt bliver logget, og ændringer sker kun som godkendte kladder.
- **Flere brugere:** flere personer i husstanden kan bruge samme computer, og data kan knyttes til hvert familiemedlem. Genstande, gaver, sager, dagbogsindlæg og helbred kan gøres private for én bruger, genstande og gaver med en udløbsdato (fx en julegave til og med 24.12).

Første version krypterer ikke arkivet. Brug diskkryptering (BitLocker), og placér ikke arkivet i en mappe, der synkroniseres til skyen, hvis du vil undgå, at data forlader maskinen. Se [arkitekturen](docs/ARKITEKTUR.md).

## Teknologi

Tauri med React/TypeScript, SQLite og en MCP-server i Node/TypeScript. Windows er det første styresystem, der understøttes.

Læs [projektbeskrivelsen](docs/PROJEKTBESKRIVELSE.md), [arkitekturen](docs/ARKITEKTUR.md) og [udviklingsplanen](docs/ROADMAP.md). Den normative [specifikation](docs/spec/README.md) beskriver datamodel, skærmbilleder, MCP-værktøjer og acceptkriterier. Kodeagenter og bidragydere følger [AGENTS.md](AGENTS.md).

## Kom i gang (udvikling)

Krav: Node 20+, pnpm 10, Rust (stable). På Windows kræves WebView2 (følger med Windows 10/11). På Linux kræves WebKitGTK 4.1 og GTK 3 (se CI-filen).

```
pnpm install
pnpm dev                                    # start desktop-appen
pnpm test                                   # alle TypeScript-tests
pnpm lint                                   # ESLint, typecheck, kontrol af migrationer
pnpm build                                  # release-build og installer (NSIS på Windows)
pnpm build:mcp && pnpm --filter @ppm/desktop tauri build --bundles app,dmg   # .dmg på macOS
pnpm seed -- --archive ./local-data/demo    # demoarkiv med syntetiske data
```

Rust-tests køres med `cargo test` i `apps/desktop/src-tauri`.

E2E mod den rigtige app (Linux, release-build) bruger `tauri-driver` og `WebKitWebDriver` i Xvfb. `run-all.mjs` laver et frisk demoarkiv til hvert script (`apps/desktop/e2e/*.mjs`) og samler resultatet:

```
cargo install tauri-driver --locked          # og apt: webkit2gtk-driver xvfb openbox
pnpm build
Xvfb :99 & DISPLAY=:99 openbox & DISPLAY=:99 tauri-driver &
DISPLAY=:99 node apps/desktop/e2e/run-all.mjs --out ./local-data/e2e-ci          # alle scripts
DISPLAY=:99 node apps/desktop/e2e/run-all.mjs --only treedrag,finance            # udvalgte
```

Scripts skriver appens `config.json`, så arkivet åbnes ved start, og gemmer skærmbilleder. `treedrag.mjs` bruger ægte WebDriver-mushandlinger (træk og Shift-klik). Til et demoarkiv vælger du "Åbn eksisterende arkiv" og peger på `local-data/demo`. Brugerne er "Anna Eksempel" (uden PIN) og "Bo Eksempel" (PIN 1234).

| Mappe | Indhold |
| --- | --- |
| `packages/core` | Al forretningslogik: arkiv, migrationer, lås, entiteter, opgaver, dokumenter og backup |
| `apps/desktop` | Tauri-app: React-UI (`src`), telefonens webapp (`mobile`), E2E (`e2e`) og afgrænsede Rust-kommandoer (`src-tauri`) |
| `packages/mcp-server` | MCP-server over stdio, telefonens server på det lokale netværk (`src/mobile`), byggescript til selvstændig binær og `.mcpb` |
| `scripts` | Generering og kontrol af migrationer, fælles versionsnummer |
| `plugins/ppm`, `.claude-plugin` | Claude Code-plugin og marketplace |

## Mac

CI bygger en `.dmg` til Apple Silicon (`ppm-macos-arm64-dmg`) og en til Intel-Mac (`ppm-macos-x64-dmg`), hver med `ppm-mcp` til arkitekturen. Kræver macOS 11 eller nyere.

Appen er ikke signeret med et Apple-certifikat, så macOS advarer første gang:

1. Åbn `.dmg`-filen, og træk **PPM** over i **Programmer**.
2. Højreklik på PPM i Programmer, og vælg **Åbn** og derefter **Åbn** igen. På macOS 15 (Sequoia) og nyere: prøv at åbne appen, gå til *Systemindstillinger › Anonymitet og sikkerhed*, og klik **Åbn alligevel**.
3. Siger macOS, at appen "er beskadiget", eller vil AI-forbindelsen ikke starte, så fjern karantænemærket i Terminal og åbn appen igen:

   ```
   xattr -cr /Applications/PPM.app
   ```

`ppm-mcp` ligger i `/Applications/PPM.app/Contents/Resources/resources/mcp/ppm-mcp`. *Installér i Claude Desktop* bruger den sti. Vil du have den i `PATH`: `sudo ln -s /Applications/PPM.app/Contents/Resources/resources/mcp/ppm-mcp /usr/local/bin/ppm-mcp`.

## Telefonen (iPhone)

Under *Indstillinger › Mobil* slås mobiladgang til. Computeren starter en HTTPS-server på det lokale netværk med sit eget certifikat (et lokalt CA, der kun gælder private adresser). Telefonen installerer certifikatet én gang via en QR-kode og parres med en kode; derefter huskes den. Mobiladgang starter kun af sig selv på et netværk, du har godkendt (din router). Telefonens app er en webapp, der kan lægges på hjemmeskærmen. Se `docs/spec/08-mobil.md` og afvigelse A11 i `docs/AFVIGELSER.md`.

## Versioner

Hver installer, der leveres, får et nyt versionsnummer: `pnpm version:set 0.2.3` sætter det i alle filer, og `pnpm lint` fejler, hvis de er uenige. Se [CHANGELOG.md](CHANGELOG.md).

## AI-forbindelse (MCP)

Installeren lægger den selvstændige `ppm-mcp` i installationsmappen og i din `PATH`. Uden `--archive` læser den arkivstien fra appens `config.json`. Opsætningen står også i appen under Indstillinger → AI-adgang.

- **Claude Desktop:** knappen *Installér i Claude Desktop* i appen, eller `ppm.mcpb` fra CI-artefaktet.
- **Claude Code:** plugin og marketplace ligger i dette repo:

  ```
  /plugin marketplace add sorenfroststaal/preventative-private-maintenance
  /plugin install ppm@ppm
  ```

  I nyere versioner af Claude Code kan det gøres i ét trin: `/plugin install ppm --marketplace sorenfroststaal/preventative-private-maintenance`.
- **Codex / ChatGPT desktop:** `codex mcp add ppm -- ppm-mcp` (ikke afprøvet, se docs/STATUS.md).

Under udvikling: `pnpm mcp -- --archive ./local-data/demo` starter serveren med `tsx`, og `pnpm build:mcp` bygger den selvstændige binær og `ppm.mcpb` i `packages/mcp-server/dist/`.

## Open source

Projektet udgives under [MIT-licensen](LICENSE). Personlige databaser, dokumenter, mailarkiver og adgangsoplysninger må aldrig lægges i repositoryet.

Forslag og bidrag er velkomne. Se [CONTRIBUTING.md](CONTRIBUTING.md). Projektnavnet er et arbejdsnavn.
