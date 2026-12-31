# Specifikation

Specifikationen er **normativ**. Implementeringer (for eksempel branchene `claude/app` og `codex/app`) skal følge den. Hvis en implementering afviger, skal afvigelsen beskrives i `docs/AFVIGELSER.md` på den pågældende branch. Ændringer af selve specifikationen sker kun via en pull request til `main`.

Nøgleordene **SKAL**, **BØR** og **KAN** bruges som i RFC 2119.

| Fil | Indhold |
| --- | --- |
| [01-teknologi-og-struktur.md](01-teknologi-og-struktur.md) | Teknologistak, mappestruktur, kommandoer og konventioner |
| [02-arkiv-og-lagring.md](02-arkiv-og-lagring.md) | Arkivmappe, database, bilag, backup og gendannelse |
| [03-datamodel.md](03-datamodel.md) | Forklaring af datamodellen. Selve skemaet ligger i [schema.sql](schema.sql) og migrationerne [schema-0002.sql](schema-0002.sql) (madplan) [schema-0003.sql](schema-0003.sql) (bilag på reservedele) [schema-0004.sql](schema-0004.sql) (husdyr) [schema-0005.sql](schema-0005.sql) (prioritet på faste udgifter) [schema-0006.sql](schema-0006.sql) (lån, flere bilag og felter) [schema-0007.sql](schema-0007.sql) (udlån og serienumre) [schema-0008.sql](schema-0008.sql) (faste udgifter pr. person) [schema-0009.sql](schema-0009.sql) (ejer af en genstand) [schema-0010.sql](schema-0010.sql) (flere personer pr. post) [schema-0011.sql](schema-0011.sql) (personer uden for husstanden og gaver) [schema-0012.sql](schema-0012.sql) (komponenter) [schema-0013.sql](schema-0013.sql) (afhændelse af genstande) [schema-0014.sql](schema-0014.sql) (husstande og betalingskanaler) [schema-0015.sql](schema-0015.sql) (fødselsdato på personer) [schema-0016.sql](schema-0016.sql) (kontaktoplysninger på personer) [schema-0018.sql](schema-0018.sql) (selvrisiko, dækningsloft og underpunkter på policer) [schema-0019.sql](schema-0019.sql) (diagnoser under helbred) [schema-0020.sql](schema-0020.sql) (kommunikation og kontakter i flere niveauer) [schema-0021.sql](schema-0021.sql) (pension og testamente) [schema-0022.sql](schema-0022.sql) (BBR-oplysninger på boligen) [schema-0023.sql](schema-0023.sql) (fejl og mangler) [schema-0024.sql](schema-0024.sql) (navngivning af dokumenter) [schema-0025.sql](schema-0025.sql) (personer og husstand på posteringer) [schema-0026.sql](schema-0026.sql) (virksomheder, debitor og kreditor), [schema-0027.sql](schema-0027.sql) (adresse på husstande og husstand som ejer), [schema-0028.sql](schema-0028.sql) (arkivering af arbejdsordrer, udlån, gaver og dokumenter; egne virksomhedstyper), [schema-0029.sql](schema-0029.sql) (privat med udløbsdato på genstande og gaver), [schema-0030.sql](schema-0030.sql) (opbevaring under rum), [schema-0031.sql](schema-0031.sql) (forbrugsvarer og lagerbevægelser), [schema-0032.sql](schema-0032.sql) (lagerstatus), [schema-0033.sql](schema-0033.sql) (sager koblet til det, de handler om), [schema-0034.sql](schema-0034.sql) (dagbog), [schema-0035.sql](schema-0035.sql) (beredskab: kategorier og holdbarhed), [schema-0036.sql](schema-0036.sql) (kriseplan, beredskabstaske, blodtype og skadetelefon) og [schema-0037.sql](schema-0037.sql) (køreplaner ved dødsfald, sygdom og brand), [schema-0038.sql](schema-0038.sql) (skat), [schema-0039.sql](schema-0039.sql) (målere og afskrivning), [schema-0040.sql](schema-0040.sql) (events) og [schema-0041.sql](schema-0041.sql) (abonnementer samt kvalitet og stand) |
| [04-moduler-og-ui.md](04-moduler-og-ui.md) | Skærmbilleder, felter, dashboard, gentagelsesregler, madplan og visuel stil |
| [05-import-og-rapporter.md](05-import-og-rapporter.md) | Import af bilag, bank-CSV, forsikringsrapport og eksport |
| [06-ai-mcp.md](06-ai-mcp.md) | MCP-server, værktøjer, adgangsstyring og kladder |
| [07-faser-og-accept.md](07-faser-og-accept.md) | Faser og acceptkriterier, som kan testes |
| [08-mobil.md](08-mobil.md) | Mobiladgang fra iPhone på det lokale netværk: server, HTTPS med egen CA, parring og mobilappens indhold |

## Fælles konventioner

- **Sprog:** brugerfladen og dokumentationen er på dansk. Kode, identifikatorer, commitbeskeder og kodekommentarer er på engelsk.
- **Datoer:** heldagsdatoer gemmes som `YYYY-MM-DD`. Tidspunkter gemmes som ISO 8601 i UTC (`2026-11-24T18:10:00Z`). I brugerfladen vises datoer som `24.11.2026`, og tidspunkter vises i lokal tid (Europe/Copenhagen).
- **Beløb:** gemmes som heltal i mindste enhed (`*_minor`, øre) med en valutakode (`DKK` som standard). Brug aldrig kommatal til penge. Beløb vises som `1.234,50 kr.`
- **Id'er:** UUID v4 som tekst (`crypto.randomUUID()`).
- **Sletning:** primære poster arkiveres (`archived_at`) i stedet for at blive slettet. Det er kun koblinger, kladder og madplanens underrækker (`recipe_ingredient`, `meal_plan_entry` og `shopping_item`, som ikke har `archived_at`), der slettes fysisk. Sletningen auditeres som for koblinger. Den eneste undtagelse er *Slet helt* for genstande (03, Afhændelse af genstande).
- **Testdata:** kun syntetiske data i `fixtures/`. Brug aldrig rigtige personer, CPR-numre eller kontonumre.
