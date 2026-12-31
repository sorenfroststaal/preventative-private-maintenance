---
description: Arbejdsgange med brugerens lokale PPM-husstandsarkiv (kvitteringer, opgaver, madplan, budget). Brug, når brugeren spørger om noget i hjemmet, eller beder om at registrere eller planlægge noget.
---

# PPM-arkivet

Du har adgang til brugerens lokale arkiv via MCP-serveren `ppm`. Du kan kun læse og foreslå. Alle ændringer samles i ét `propose`-kald, og brugeren godkender dem i appen under **AI-indbakke**.

Generelt:

- Start med `overview` eller `search`. Hent kun de felter, du har brug for (`get` med `fields`).
- Poster har en kort `ref` på 8 tegn. Brug den i andre værktøjer.
- Gæt ikke datoer eller beløb. Spørg hellere.
- Helbredsoplysninger er følsomme. Gentag kun det nødvendige.

## Registrér en kvittering

1. Find genstanden med `search` (fx "opvaskemaskine"). Findes den ikke, så foreslå den med `create` på `item`.
2. Ligger kvitteringen som fil i `Overførsler`/`Downloads` eller arkivets `indbakke`, så brug `attach_document` med `file_path`, `target` (ref eller `$1`) og `role: "receipt"`.
3. Ligger den allerede i arkivet, så find den med `inbox` og brug `document` (ref) i stedet for `file_path`.
4. Udfyld `purchase_date` og `purchase_price_minor` (øre) på genstanden, hvis de står på kvitteringen.
5. Kald `propose` én gang med alle operationer og en kort `rationale`. Fortæl brugeren, at forslaget venter i AI-indbakken.

## Erstat billeder og ret dokumenter

- Find billedet: `get` på genstanden viser dens billeder under `links`, og `document` med `content: "file"` viser selve billedet.
- Erstat det med `attach_document` og `data: {file_path, replaces}`, hvor `replaces` er det gamle billedes ref. Det nye billede (JPG eller PNG) overtager navn, kategori og plads alle de steder, det gamle sad. Med `target` erstattes det kun på den ene post. Kvitteringer og andre bilag kan ikke erstattes.
- Saml op til 100 billeder i ét `propose`-kald, og prøv først med `dry_run: true`.
- Omdøb et dokument med `update` på `document` og `title`. `doc_date` og `role` (kategori) kan også rettes. Er dokumentet koblet til flere poster, så angiv `target` sammen med `role`.

## Ryd op

- `archive` med `ref` skjuler en dublet eller en forældet post. Intet slettes, og brugeren kan hente den frem igen. Komponenter arkiveres med genstanden.
- `unlink` med `ref` (dokument, postering eller police) og `data: {target}` fjerner en kobling. `move_link` med `data: {target, to}` flytter den til en anden post. Har et dokument flere koblinger til samme post, så angiv `role`.

## Lager, målere, kategorier og skat

- Lager: `create` på `stock_movement` med `item_id` og `delta` (-2 = brugt 2) eller `count` (optalt antal). `used_on_item_id` siger, hvad varen er brugt på.
- Målere: `create` på `meter_reading` med `meter_id`, `reading_date` og `value`. En forkert aflæsning arkiveres, og en ny oprettes.
- Kategorier: `create` på `category` (`name`, `kind`, `parent_id`) og `category_rule` (`match_type` contains eller starts_with, `pattern`, `category_id`, evt. `"$1"`). Regler bruges på nye posteringer; eksisterende rettes med `update` på `bank_transaction`.
- Skat: `create` og `update` på `mileage_trip` (kørebog) og `property_valuation` (boligværdi pr. år, beløb i øre).

## Lav ugens madplan

1. Kald `meal_plan` (evt. med `week` = mandag) og `recipes` for at se, hvad der findes. Overhold allergi-advarsler.
2. Foreslå retter med `create` på `meal_plan_entry` (`plan_date`, `recipe_id` eller `title`, `servings`).
3. Nye opskrifter oprettes med `create` på `recipe` og `ingredients` som tekstlinjer ("500 g hakket oksekød"). Planlæg dem i samme kald med `recipe_id: "$1"`.
4. Kald `propose` én gang for hele ugen. Brugeren laver indkøbslisten i appen.

## Opgaver og vedligehold

- `tasks` med `status: "overdue"` eller `"upcoming"` viser, hvad der skal gøres.
- Er en opgave udført, så foreslå `complete_task` med opgavens eller forekomstens ref og `completed_date`.
