# 03 Datamodel

[schema.sql](schema.sql) er det normative skema for `schemaVersion 1`, [schema-0002.sql](schema-0002.sql) bringer det til `schemaVersion 2` (madplan), [schema-0003.sql](schema-0003.sql) bringer det til `schemaVersion 3` (bilag og fotos på reservedele, `document_link.target_type = 'item_part'`), [schema-0004.sql](schema-0004.sql) bringer det til `schemaVersion 4` (husdyr: tabellen `pet`, som bilag og forsikringsdækning kan pege på), [schema-0005.sql](schema-0005.sql) bringer det til `schemaVersion 5` (`recurring_expense.priority` 1–5: 5 = obligatorisk, 1 = kan undværes), og [schema-0006.sql](schema-0006.sql) bringer det til `schemaVersion 6` (tabellen `loan`; bilag på kontakter, konti og lån; dokumentrollerne garantibevis, kontrakt og certifikat; posteringer kan kobles til lån; købsdato og købspris på bil; faste udgifter med bolig, bil, slutdato og variabelt beløb), og [schema-0007.sql](schema-0007.sql) bringer det til `schemaVersion 7` (tabellen `lending` til udlån; mærke, model og serienummer på bygningsdele og serienummer på reservedele), og [schema-0008.sql](schema-0008.sql) bringer det til `schemaVersion 8` (en fast udgift kan høre til en person), og [schema-0009.sql](schema-0009.sql) bringer det til `schemaVersion 9` (en genstand kan have en ejer i husstanden), og [schema-0010.sql](schema-0010.sql) bringer det til `schemaVersion 10` (flere personer pr. fast udgift og genstand i `person_link`; enkeltkolonnerne fra 0008 og 0009 bruges ikke længere), og [schema-0011.sql](schema-0011.sql) bringer det til `schemaVersion 11` (`person.household`: personer uden for husstanden; tabellen `gift` til gaver givet og fået), og [schema-0012.sql](schema-0012.sql) bringer det til `schemaVersion 12` (komponenter: genstande under genstande som indbygget del, tilbehør, forbrugsstof eller reservedel, med antal og lagerstatus; `item_part` flyttes til `item`). Dokumentet her forklarer regler, som skemaet ikke selv kan håndhæve.

## Polymorfe koblinger

Kolonnerne `target_type` og `target_id` peger på en vilkårlig post. Core SKAL kontrollere, at målet findes, inden der skrives. Tilladte typer står i `CHECK` for hver tabel. Når en post arkiveres, bevares dens koblinger.

## Fælles regler for skrivning (core)

Hver skrivning gennem `repo/*` SKAL i samme transaktion:

1. validere input med entitetens Zod-skema
2. sætte tidsstempler (se nedenfor)
3. skrive en række i `audit_log` med `via` og `diff_json` (kun ændrede felter)
4. opdatere `search_index` for posten, hvis typen er søgbar (slet den gamle række og indsæt en ny)
5. køre afledte regler (se nedenfor).

Kravene gælder for alle handlinger: oprettelse, ændring, arkivering, gendannelse og sletning af koblingsrækker.

### Hvilke tabeller reglerne gælder for

| Regel | Gælder for | Gælder ikke for |
| --- | --- | --- |
| Audit | Alle tabeller i skemaet, inklusive koblingstabeller (`document_link`, `policy_coverage`, `transaction_link`, `entity_tag`), `setting` (entity_id = nøglen) og afgørelser på `ai_draft` (status ændres i appen) | `schema_migrations`, `search_index`, `audit_log`, `ai_access_log` og MCP-serverens oprettelse af `ai_draft` (den logges i `ai_access_log`) |
| `created_at` | Sættes ved oprettelse på de tabeller, som har kolonnen i schema.sql | Der tilføjes ingen kolonner |
| `updated_at` | Sættes ved hver ændring på de tabeller, som har kolonnen (`item`, `work_order`, `task`, `recipe`) | Andre tabeller |
| Søgeindeks | Kun de typer, som står i tabellen "Søgeindeks" nedenfor | Alle andre typer |

- Ved koblingstabeller er `audit_log.entity_id` primærnøglens værdier sat sammen med `:` i kolonnernes rækkefølge.
- `diff_json` har formen `{felt: [før, efter]}`. Ved oprettelse er `før` `null`. Ved sletning er `efter` `null`.
- **`pin_hash` må aldrig stå i `audit_log`.** Ændres den, skrives `{"pin_hash": ["[skjult]", "[skjult]"]}`. Er den tom, skrives `null`.
- Arkiverede poster fjernes fra `search_index`, og de indsættes igen ved gendannelse.
- Søgning matcher hvert ord som præfiks (`"ord"*`). Brugerens input må aldrig sendes direkte som FTS5-syntaks.

## Søgeindeks

| entity_type | title | body |
| --- | --- | --- |
| item | name | brand, model, serial_number, category, placering, notes, tags |
| work_order | title | description, kontaktnavn, events.note |
| task | title | description |
| vehicle | name | registration, make, model, notes |
| policy | title | insurer_name, policy_number, notes |
| document | title eller filename | extracted_text |
| contact | name | notes, email, phone |
| bank_transaction | text | note, kategorinavn |
| health_* | name, vaccine eller reason | notes, result |
| recipe | name | description, ingrediensnavne, instructions, tags |

`module` sættes, så søgningen kan filtreres pr. modul og respektere AI-adgangen.

## Afledte regler (automatiske opgaver)

Disse felter opretter eller opdaterer én opgave med `source='system'` og et entydigt `system_ref`:

| Felt | system_ref | Opgavetitel | Modul |
| --- | --- | --- | --- |
| `item.complaint_until` | `item.complaint_until:<id>` | "Reklamationsret udløber: <navn>" | home |
| `item.warranty_until` | `item.warranty_until:<id>` | "Garanti udløber: <navn>" | home |
| `policy.renewal_date` | `policy.renewal:<id>` | "Forsikring fornyes: <titel>" | insurance |
| `recurring_expense.binding_until` | `recurring_expense.binding:<id>` | "Binding udløber: <navn>" | finance |
| `health_screening.next_due_date` | `health_screening.next:<id>` | "<navn> (<person>)" | health |
| `health_vaccination.next_due_date` | `health_vaccination.next:<id>` | "<vaccine> (<person>)" | health |
| `health_medication.prescription_renewal_date` | `health_medication.renewal:<id>` | "Forny recept: <navn> (<person>)" | health |

Den åbne forekomst har feltets dato som `due_date`. Bliver feltet tomt, eller arkiveres posten, arkiveres opgaven. Opgaverne har ingen gentagelse. Når brugeren opdaterer datoen på posten, opdateres opgaven.

## Reklamationsret

Når `purchase_date` udfyldes, og `complaint_until` er tom, SKAL UI foreslå (men ikke gemme uden visning) `purchase_date + 24 måneder`. Teksten ved feltet: *"Forslag ud fra 2 års reklamationsret ved forbrugerkøb. Kontrollér dine egne vilkår."*

Når `complaint_until` eller `warranty_until` er passeret, afsluttes den automatiske opgaves åbne forekomst af sig selv: `status = 'skipped'`, `completed_date` = udløbsdatoen og `note = 'Udløbet'`, auditeret med `via = 'system'`. Det sker, når appen åbnes, og jævnligt mens den kører. Lister og komponentoversigter viser "Reklamationsret udløbet" og "Garanti udløbet".

## Personer og brugere

- `app_user` er den, der logger ind i appen. `person` er et familiemedlem. En bruger er normalt koblet til sin egen person.
- Er `person.health_private_user_id` sat, vises personens helbredsdata kun for den bruger, både i UI og i MCP. Brugerfladen SKAL forklare, at det ikke er en sikkerhedsgrænse, fordi arkivet ikke er krypteret.

## Indstillinger (`setting`)

| key | værdi |
| --- | --- |
| `ai.modules` | `{"home":true,"maintenance":true,"vehicle":true,"finance":true,"insurance":true,"health":false,"documents":true,"food":true}` |
| `ai.as_user_id` | id på den bruger, MCP agerer som (styrer synligheden af helbredsdata) |
| `backup.last_at` | ISO-tidspunkt |
| `dashboard.horizon_days` | `30` |
| `import.inbox_enabled` | `true` |

## Moduler pr. entitetstype

Moduler bruges i `search_index.module`, til AI-adgang (06) og til filtrering. Madplanens tabeller hører til modulet `food`:

| Modul | Typer |
| --- | --- |
| `food` | recipe, recipe_ingredient, meal_plan_entry, shopping_list, shopping_item |

Øvrige typer er beskrevet i [06](06-ai-mcp.md).

## Madplan (schemaVersion 2)

- En opskrifts ingredienser gemmes som rækker i `recipe_ingredient`, ordnet efter `position`. Ved hver gemning erstattes hele listen i samme transaktion (sletning og indsættelse af koblingsrækker auditeres som for andre koblinger).
- `meal_plan_entry` har enten en opskrift eller en fri titel. `servings` overstyrer opskriftens antal portioner for den dag.
- Foto af en opskrift er et `document`, som `recipe.photo_document_id` peger på. `document_link` kan ikke pege på `recipe`, så et dokument, som en opskrift bruger som foto, tæller som koblet (fx i importkøen under Dokumenter).
- `shopping_item.source = 'plan'` betyder, at varen er genereret fra madplanen. Den genereres igen, når madplanen ændres (se 04).

## Værdilister bag rullelister

- Fritekstkolonner, som vælges fra en rulleliste (`item.category` og `building_part.kind`), har en redigerbar værdiliste i `setting` under `lists.item_category` og `lists.building_part_kind` (JSON-array af tekster). Listen vises altid sammen med de værdier, der allerede er i brug, uden forskel på store og små bogstaver.
- Omdøbes en værdi, opdateres alle poster, der bruger den, og hver ændring auditeres. En værdi, der er i brug, kan ikke slettes fra listen.
- Standardværdier: genstandskategorier *Hvidevarer, Elektronik, Møbler, Køkken, Værktøj, Have, Belysning, Sport og fritid, Andet*. Bygningsdelstyper *Tag, Facade, Vinduer og døre, Varme, Ventilation, VVS, El, Kloak og afløb, Have og udearealer, Andet*.

## Husdyr (schemaVersion 4)

- `pet` hører til modulet `home` (også for AI-adgang og søgeindeks: titel `name`, brødtekst race, chipnummer, dyrlægens navn og noter).
- Et husdyr kan have bilag og fotos (`document_link.target_type = 'pet'`) og være dækket af en police (`policy_coverage.target_type = 'pet'`, typisk `policy.kind = 'pet'`).
- Dyrlæge er en `contact`, og ejer er en `person`. Vaccinationer og dyrlægebesøg registreres foreløbig som opgaver og bilag (en egen helbredsjournal for dyr er uden for v1).

## Personer uden for husstanden og gaver (schemaVersion 11)

- `person.household = 0` er familie, venner, naboer o.l. De kan låne ting (`lending.borrower_person_id`) og have gaver (`gift.person_id`), men må ikke knyttes som ejere eller personer på faste udgifter (`person_link`), dækkes af forsikringer, være husdyrs ejer eller have helbredsdata. Core håndhæver reglen for `person_link` og viser kun husstanden i helbred.
- `gift.direction` er `given` (personen er modtager) eller `received` (personen er giver). En gave har én person. Gaver kan slettes fysisk med audit.

## Komponenter (schemaVersion 12)

- `item.parent_item_id` gør en genstand til en komponent af en anden med `component_role` (`part`, `accessory`, `consumable`, `spare_part`). Core afviser kredsløb og en arkiveret overordnet genstand.
- Reservedele og forbrugsstoffer har `quantity` og `stock_status` (`in_stock`, `used`, `to_buy`). Bruges en del af lageret i en reparation, deles rækken: den brugte del får `stock_status = 'used'`, `used_work_order_id` og `used_date`, resten står på lager.
- En komponent kan have egen placering og egne ejere; uden egne ejere hører den til genstandens ejere.
- `item_part` bruges ikke længere; dens rækker er flyttet til `item` med samme id, og bilag peger på `item`.

## Afhændelse af genstande (schemaVersion 13)

- Arkiveres en genstand, vælger brugeren en årsag i `disposal_kind`: *Givet væk*, *Givet til* en person (`disposal_person_id`, også personer uden for husstanden), *Solgt* (`disposal_price_minor` og eventuelt køber i `disposal_person_id`), *Smidt ud* eller *Andet*. `disposal_date` er datoen (standard i dag), og `disposal_note` er fri tekst. Arkivering uden årsag er stadig muligt.
- Komponenter arkiveres med genstanden og får samme årsag og dato, men ingen pris.
- *Givet til* kan samtidig registreres som en gave (`gift.direction = 'given'`, `gift.item_id` = genstanden).
- Afhændede genstande står i arkivet (*Bolig og inventar › Arkiv*), hvor de kan søges frem efter navn, årsag og person og gendannes. Gendannelse rydder årsagen og gendanner de komponenter, der blev arkiveret med genstanden.
- *Slet helt* er den eneste fysiske sletning af en primær post (undtagelse fra sletteregeln i README) og kræver en ekstra bekræftelse. I samme transaktion slettes genstandens koblinger (`document_link`, `person_link`, `policy_coverage`, `transaction_link`, `entity_tag`) og søgeindeks. `lending.item_id` og `gift.item_id` sættes til `NULL`, og genstandens navn gemmes i deres titel. Arbejdsordrer og opgaver beholdes uden mål; opgaverne arkiveres. Komponenter slettes med, hvis brugeren vælger det, og bliver ellers selvstændige genstande. Selve dokumenterne bliver i arkivet. Hver sletning auditeres med `action = 'delete'` og hele rækken som `før`.

## Husstande og betalingskanaler (schemaVersion 14)

- `household` er en navngiven husstand. `kind = 'internal'` er brugerens egne husstande (fx hjemmet og sommerhuset), `kind = 'external'` er andres (fx bedsteforældre, naboer). Husstande oprettes og rettes under *Lister › Husstande* og direkte fra personens husstandsvalg ("+ Ny husstand…").
- En person kan høre til én husstand (`person.household_id`). Core holder `person.household` i overensstemmelse med husstandens art (1 for intern, 0 for ekstern), også når husstandens art ændres, så reglerne for personer uden for husstanden (schemaVersion 11) gælder uændret. En person uden husstand beholder sin `household`-værdi.
- `payment_channel` er en måde at betale på: *Betalingsservice (PBS)*, *MobilePay*, *PayPal*, *Betalingskort*, *Bankoverførsel*, *Faktura*, *Kontant* eller *Andet*, med et navn (fx "MobilePay – Annas telefon") og eventuelt den konto, der trækkes fra (`account_id`). Kanalerne vises under *Økonomi › Konti* ved deres konto.
- En fast udgift kan pege på en kanal (`recurring_expense.payment_channel_id`). *Faste udgifter* viser kolonnen *Betaling* (kanal og konto) og kan filtreres på den.

## Fødselsdato på personer (schemaVersion 15)

- `person.birth_date` er personens fødselsdato (ÅÅÅÅ-MM-DD) og er valgfri. `person.birth_year` beholdes til personer, hvor kun året kendes.
- Er `birth_date` udfyldt, holder core `birth_year` lig med årstallet i `birth_date`, også når datoen rettes. Rydder man datoen, beholdes året.
- Personens fødselsdato (eller fødselsår, hvis datoen mangler) vises under *Lister › Personer* og *Indstillinger › Personer i husstanden*, med alderen.

## Kontaktoplysninger og billeder på personer (schemaVersion 16)

- `person.phone`, `person.email` og `person.address` er valgfri fri tekst og redigeres i personformularen.
- En persons billede er et billede (JPG eller PNG), der er knyttet til personen som bilag med rollen *Foto* (`document_link.role = 'photo'`). Det første vises som personens billede i detaljen og som miniature i *Lister › Personer*.
- *Vælg billede* / *Skift billede* importerer billedet og erstatter personens tidligere fotolinks. *Fjern billede* fjerner kun linket; selve dokumentet bevares under *Dokumenter*.

## Selvrisiko og dækningsloft på policer (schemaVersion 18)

- `policy.deductible_minor` er selvrisiko pr. skade. `policy.annual_deductible_minor` er en samlet selvrisiko pr. periode, som opbruges af flere skader eller behandlinger (fx en tandforsikring med 1.000 kr. om året). `policy.claim_cap_minor` er højeste dækning pr. skade og `policy.period_cap_minor` højeste samlede dækning pr. periode. Alle er valgfri.
- Perioden løber et år fra `policy.period_reset_md` (MM-DD; NULL = 1. januar). Findes dagen ikke i året (29. februar), bruges månedens sidste dag.
- `policy_section` er et underpunkt på policen med sin egen selvrisiko: `deductible_minor` NULL = policens selvrisiko pr. skade, 0 = gratis. `annual_deductible = 0` betyder, at underpunktet hverken bruger af eller venter på den samlede selvrisiko. `claim_cap_minor` NULL = policens loft pr. skade.
- `claim.amount_minor` er skadens eller behandlingens beløb før selvrisiko, og `claim.section_id` er underpunktet (kun policens egne underpunkter vælges).
- Core beregner for hver skadesag i rækkefølge efter `incident_date` inden for dens periode: (1) selvrisiko pr. skade, (2) det resterende bruger først af den samlede selvrisiko, (3) resten dækkes, begrænset af loftet pr. skade og det, der er tilbage af loftet for perioden. En registreret udbetaling (`payout_minor`) bruges i stedet for det beregnede i trin 3 og tæller mod loftet. Afviste sager og sager uden beløb bruger ikke af selvrisikoen; en udbetaling på en sag uden beløb tæller mod loftet.
- `policy.renewal_date` er valgfri (F57).
## Diagnoser under helbred (schemaVersion 19)

- `health_diagnosis` er en diagnose for en person i husstanden: `name` (påkrævet), `code` (fx ICD-10, valgfri), `diagnosed_date`, `contact_id` (lægen eller klinikken, der stillede diagnosen), `notes` og `end_date`. `end_date IS NULL` betyder, at diagnosen er aktiv; ellers er den ophørt eller afkræftet på datoen.
- Modulet er `health`, og `person.health_private_user_id` gælder som for de øvrige helbredstabeller, både i UI og i MCP. Diagnoser søges på navn, kode, behandler og noter.
- Rækker slettes ikke; en diagnose, der ikke længere gælder, får `end_date`. Diagnoser opretter ingen automatiske opgaver.
- MCP-værktøjet `health` returnerer personens diagnoser (`diagnoses`), aktive først. AI kan foreslå `health_diagnosis` med `propose`.
- Diagnoser kan endnu ikke få bilag, fordi `document_link.target_type` ikke tillader typen. Det kræver en senere migration, der genopbygger `document_link`.
## BBR-oplysninger på boligen (schemaVersion 22)

- [schema-0022.sql](schema-0022.sql) giver `property` ejendommens BBR-stamdata (`bfe_number`, `cadastral_number`, `municipality`, `plot_area_m2`, `bbr_date`) og tilføjer tabellen `property_building` med bygningerne på ejendommen (hus, garage, carport, udhus …).
- Oplysningerne tastes ind af brugeren fra BBR-meddelelsen. Appen henter intet fra BBR eller Datafordeleren, fordi den ikke laver netværkskald.
- De kodede felter (`use_code`, `wall_material`, `roof_material`, `heating_installation`, `heating_medium`, `supplementary_heating`, `water_supply`, `drainage`) gemmes som de nøgler, Zod-skemaet kender (core `domain/bbr.ts`), ikke som BBR's talkoder. Skemaet har ingen CHECK på dem, så listerne kan udvides uden en ny migration.
- Arealer er hele m² og kan ikke være negative. Årstal er hele tal mellem 1000 og 2200.
- En bygning arkiveres i stedet for at blive slettet. Arkiverede bygninger tælles ikke med i summerne.
## Fejl og mangler (schemaVersion 23)

- `defect` er en fejl eller mangel på en genstand eller komponent (`item_id`, påkrævet): `title` (påkrævet), `description`, `severity` (`cosmetic` Kosmetisk, `minor` Mindre (standard), `major` Væsentlig, `critical` Kritisk), `status` (`open` Åben (standard), `in_progress` Under udbedring, `resolved` Udbedret, `accepted` Accepteret), `found_date` (påkrævet) og `resolved_date`.
- `resolved` og `accepted` lukker fejlen. Lukkes en fejl uden `resolved_date`, sætter core datoen til i dag (dog ikke før `found_date`); genåbnes den, ryddes datoen. `resolved_date` og `complaint_date` må ikke ligge før `found_date`.
- `work_order_id` peger på den arbejdsordre, der udbedrer fejlen. *Opret arbejdsordre* (`createWorkOrderForDefect`) opretter en reparation på fejlens genstand med titlen "Udbedring: <titel>" og fejlens beskrivelse, kobler den og sætter en åben fejl til `in_progress`. En fejl kan kun have én arbejdsordre; en arbejdsordre kan udbedre flere fejl.
- `complaint_date` er datoen for en reklamation til sælgeren, og `claim_id` en forsikringsskade. En fejl er "inden for reklamationsretten", når `found_date` ikke ligger efter genstandens egen `complaint_until`.
- Modulet er `home`. Fejl søges på titel, beskrivelse og genstandens navn. Bilag kobles med `document_link.target_type = 'defect'` (fotos, før/efter, rapport, brev, tilbud, faktura, andet). Rækker slettes ikke.
- Fejl kobles kun til genstande og komponenter, ikke til bygningsdele, biler eller boliger.
- MCP: `list` tager `type: "defect"` (dato: `found_date`), og AI kan foreslå `defect` med `propose`.
## Personer og husstand på posteringer (schemaVersion 25)

- [schema-0025.sql](schema-0025.sql) tilføjer `transaction_person` (en postering kan høre til en eller flere personer, i eller uden for husstanden) og `bank_transaction.household_id` (posteringen hører til en hel husstand). Begge er valgfri og kan kombineres.
- Personer og husstand vises og redigeres i en egen kolonne under *Økonomi › Posteringer*. Arkiverede personer og husstande kan ikke tilføjes.
- Filteret "personer" (person- eller husstands-id'er, eller `none` for posteringer uden nogen af delene) findes på posteringslisten, på tidslinjen på Overblik (`filters.partyIds` i layoutet; det gælder serierne Udgifter, Indtægter, Netto og Kategori, ikke Budget) og i detaljevisningen for en periode. En postering tæller med, hvis den har mindst én af de valgte personer eller husstande. Der er ingen arv: en person i husstanden finder ikke posteringer, der kun er markeret med husstanden.

## Adresse på husstande og husstand som ejer (schemaVersion 27)

- [schema-0027.sql](schema-0027.sql) tilføjer `household.address` (valgfri fri tekst, vist og søgbar under *Lister › Husstande*) og `item.household_id` (en genstand eller komponent ejes af en hel husstand, i stedet for eller ud over personerne i `person_link`).
- Husstanden vælges under *Ejere* på genstanden eller komponenten. Arkiverede husstande kan ikke vælges. Genstandslisten viser husstanden, og filteret *Ejer* tilbyder husstande. Der er ingen arv mellem husstand og personer.

## Arkivering af flere poster og egne virksomhedstyper (schemaVersion 28)

- [schema-0028.sql](schema-0028.sql) tilføjer `archived_at` på `work_order`, `lending`, `gift` og `document`. Posterne arkiveres fra detaljepanelet som alle andre poster og slettes aldrig; arkiverede poster vises ikke i lister, importkø, bilag, kalender og tidslinje, men bevares i arkivet og eksporten.
- `contact.company_type` er virksomhedens type som fri tekst fra listen *Lister › Virksomhedstyper*, som brugeren selv retter og udvider (standard: Butik, Håndværker, Forsikringsselskab, Læge, Tandlæge, Værksted, Bank, Andet). `contact.kind` beholdes og sættes af core ud fra typen: den faste type med samme navn, ellers `other`. Eksisterende virksomheder får typen, der svarer til deres `kind`.

## Privat med udløbsdato (schemaVersion 29)

- [schema-0029.sql](schema-0029.sql) tilføjer `private_user_id` og `private_until` på `item` og `gift`. En genstand, komponent eller gave med `private_user_id` vises kun for den bruger til og med `private_until`. Fra dagen efter kan alle se den igen. NULL i `private_until` betyder, indtil brugeren fjerner mærket. Felterne ryddes ikke, når datoen er passeret.
- Mærket breder sig: fra en genstand til dens komponenter (alle niveauer), til de bilag og posteringer, der er koblet til den (og bilagene på de posteringer), og til en gave, der peger på den. Fra en gave til den genstand, gaven peger på. Opgaver, arbejdsordrer, udlån og dækninger, der peger på en skjult genstand, skjules også.
- Core beregner, hvad en bruger ikke må se på en given dag (`hiddenFor`). Lister, søgning, Overblik, kalender, tidslinje, forsikringsrapporten, mobilappen og MCP (som `ai.as_user_id`) udelader det. Summer (budget, månedsforbrug, tidslinjens serier) tæller stadig beløbene med, men uden tekst.
- En bruger kan kun gøre en post privat for sig selv. En post, der er privat for en anden bruger, kan ikke ændres. Fjernes mærket, fjernes datoen også. En udløbsdato kræver mærket.
- Brugerfladen viser fluebenet *Privat – kun synlig for mig*. Datoen *Privat til og med* vises, når fluebenet er sat. Den skal forklare, at det ikke er en sikkerhedsgrænse, fordi arkivet ikke er krypteret.

## Opbevaring under rum (schemaVersion 30)

- [schema-0030.sql](schema-0030.sql) tilføjer `location.kind`. NULL er et rum eller område som før. Ellers er stedet en opbevaring (skab, reol, hylde, skuffe, kasse, flyttekasse, bøtte …), og `kind` er dens type fra listen *Lister › Opbevaringstyper*, som brugeren selv retter og udvider.
- En opbevaring ligger i et rum eller en anden opbevaring (`parent_id`) i samme bolig, i så mange niveauer som brugeren vil. Core afviser en opbevaring uden `parent_id`, et sted i en anden bolig end det, det ligger i, og et sted, der ville komme til at ligge i sig selv.
- Under *Bolig og inventar › Boliger og rum* vises rum og opbevaring som et træ med antal genstande. Hvert sted har *+ Opbevaring* og *Redigér*.
- Steder vises med deres sti overalt, hvor man vælger dem (fx "Garage › Skab A › Bøtte 3"). Genstandslisten har kolonnerne *Placering* (rummet) og *Opbevaring* (stien under rummet), som kan sorteres og filtreres.

## Forbrugsvarer og lagerbevægelser (schemaVersion 31)

- [schema-0031.sql](schema-0031.sql) tilføjer `item.consumable` (forbrugsvare, 0/1), `item.unit` (enhed fra listen *Lister › Enheder*: stk., m, cm, mm, g, kg, l, ml, pakke, rulle, sæt, par) og tabellen `stock_movement`. `quantity` må have decimaler.
- Core sætter `consumable = 1`, når en genstand eller komponent får rollen `consumable` eller `spare_part`, medmindre den samme ændring selv angiver `consumable`. En ny genstand uden flaget får 0.
- `adjustStock` retter antallet op eller ned med dato, note og evt. den genstand, varen blev brugt på (`used_on_item_id`), og skriver en `stock_movement`. Antallet kan ikke blive negativt. `setStockCount` retter til et optalt antal og skriver forskellen.
- Historik på en genstand viser dens egne lagerbevægelser og de forbrugsvarer, der er brugt på den. Genstandslisten har kolonnerne *Forbrugsvare* (Ja/Nej) og *Antal* med enhed. En forbrugsvare har fanen *Lager*.

## Lagerstatus (schemaVersion 32)

- [schema-0032.sql](schema-0032.sql) tilføjer `item.stock_checked_date`: den dag, varen sidst blev tjekket af under en optælling. NULL = ikke tjekket.
- *Bolig og inventar › Lagerstatus* (og *Ting › Lagerstatus* på telefonen) viser forbrugsvarer – eller alle genstande – med rum, opbevaring, antal og enhed, status og hvornår de sidst blev tjekket. En komponent uden egen placering står på genstandens.
- Hver række har − og + (1 ad gangen), ✓ (tjek af i dag, tryk igen for at fjerne) og *Skal købes* (`stock_status = 'to_buy'`). Detaljen har rettelse med antal, note og *Brugt på* samt *Optalt antal* (`adjustStock` og `setStockCount`, 31). Der kan filtreres på rum og opbevaring.

## Sager koblet til det, de handler om (schemaVersion 33)

- [schema-0033.sql](schema-0033.sql) tilføjer `comm_case_link`: en sag under Kommunikation kobles til genstande og komponenter, bygningsdele, biler, boliger, husdyr, personer, policer, skadesager, fejl og mangler, lægebesøg og arbejdsordrer.
- *Start forsikringssag* (under en police eller fra *Ny sag* på en genstand) opretter i én transaktion en skadesag (`claim`) på policen og en sag med kategorien `insurance`. Sagens instans er forsikringsselskabet, og sagen kobles til policen, skadesagen og det, der er skadet.
- *Ny sag* på en genstand, en police osv. opretter en reklamation, en sag med lægen eller en anden sag, der er koblet til posten. Sagen og dens log vises under Kommunikation som alle andre sager. Fanen *Sager* på posten viser de koblede sager: på en genstand også sager om dens komponenter, på en police også sager om dens skadesager. Private sager følger reglerne fra schemaVersion 20.

## Dagbog (schemaVersion 34)

- [schema-0034.sql](schema-0034.sql) tilføjer `diary_entry` (dato, titel, tekst, `private_user_id`, `author_user_id`), `diary_link` (personer, genstande, bygningsdele, biler, boliger, husdyr, sager, policer og arbejdsordrer) og `diary_entry` som mål i `document_link`, så billeder og bilag kan kobles til et indlæg.
- Et indlæg er privat for den, der skrev det, eller synligt for alle lokale brugere. Kun forfatteren kan ændre det. Private indlæg kommer ikke i det fælles søgeindeks. Dagbogen hører til modulet `communication` og deles aldrig med AI.
- Dagbogen findes under *Kommunikation › Dagbog*. Fanen *Dagbog* på genstande og sager viser indlæg, der er koblet til dem. På telefonen skriver man fra *Overblik › Skriv i dagbogen*, med billeder, personer, ting og *Privat*, og læser under *Læs dagbogen*.

## Beredskab (schemaVersion 35)

- [schema-0035.sql](schema-0035.sql) tilføjer `item.preparedness` (kategori: `water`, `food`, `medicine`, `first_aid`, `hygiene`, `heat`, `light`, `power`, `cash`, `radio`, `iodine`, `pet`, `other`) og `item.expiry_date` (sidste holdbarhedsdag). En genstand med en kategori er en beredskabsvare og altid en forbrugsvare (core sætter `consumable = 1`).
- `preparednessStatus` regner behovet ud fra myndighedernes råd om at kunne klare sig i et antal døgn (indstillingen `preparedness.days`, standard 3): 3 liter drikkevand pr. person i husstanden pr. døgn (målt i l, dl, cl eller ml) og én døgnration mad pr. person pr. døgn (enheden *døgnration*). De øvrige kategorier er dækket af mindst én vare. Jodtabletter kræves, når en person i husstanden er under 40 år, og foder til husdyr, når husstanden har husdyr. Udløbne varer og varer med antal 0 tæller ikke med.
- En beredskabsvare med holdbarhedsdato får en automatisk opgave (`system_ref = item.expiry:<id>`) med påmindelse 30 dage før. *Halvårligt eftersyn* (hver 6. måned) og *Oplad powerbanks* (hver 3. måned) er gentagne opgaver med `system_ref` `preparedness.check` og `preparedness.power`, som slås til og fra på siden *Beredskab*.
- *Beredskab* er et eget menupunkt og modul (`preparedness`), der kan slås fra. Siden viser dækning pr. kategori, varer der udløber, og påmindelserne. *Overblik* har et Beredskab-panel med mangler og udløb. *Lagerstatus* (32) har filtret *Beredskab* og kolonnen *Holdbar til*, også på telefonen (`GET /api/stock?preparedness=1`).

## Kriseplan og nødmappe (schemaVersion 36)

- [schema-0036.sql](schema-0036.sql) tilføjer `preparedness_scenario` (trin, mødested og ansvarlig for hvert af de fire scenarier `utility`, `fire`, `communication` og `weather`), `preparedness_place` (vigtige steder som hovedhane og sikringer, koblet til en bygningsdel, et rum eller en genstand), `preparedness_contact` (kontakter i en krise, evt. på kontaktkortet til børn), `location.grab_bag` (beredskabstasken), `person.blood_type` og `policy.claims_phone`.
- Har husstanden ikke skrevet sine egne trin, viser PPM et forslag. Tomme trin betyder forslaget igen. Husstandens voksne med telefonnummer kommer altid med som kontakter. Faste numre: 112, 114, 1813 og Giftlinjen.
- Blodtype hører til helbred og vises kun, når personens helbred ikke er privat for en anden bruger (`health_private_user_id`). Det samme gælder medicin og allergier i nødmappen.
- *Nødmappe (PDF)* laves lokalt med numre, kontakter, forsikringer med skadetelefon, kriseplanen, vigtige steder, helbred, beredskabstasken med huskeliste, lageret og et kontaktkort pr. barn under 18. Private genstande for andre brugere er udeladt.
- Telefonen viser *Beredskab* fra *Overblik* (`GET /api/preparedness` og `GET /api/preparedness/pdf`) og gemmer den seneste kopi på telefonen. En service worker gemmer appens filer, så planen kan åbnes uden forbindelse til computeren. Den henter altid fra netværket først og rører aldrig `/api/`.


## Køreplaner ved dødsfald, sygdom og brand (schemaVersion 37)

- [schema-0037.sql](schema-0037.sql) tilføjer `runbook_step` (husstandens rettelser til PPM's trin og egne trin), `runbook_event` og `runbook_event_step` (en køreplan, der er sat i gang, med frister som datoer og afkrydsning), `funeral_wish` (én persons ønsker til begravelse eller bisættelse) og `death_notify` (hvem der skal have besked ved en persons død eller ved dødsfald i husstanden).
- Køreplanerne er `death` (dødsfald), `illness` (alvorlig sygdom) og `fire` (efter brand eller vandskade). Hvert trin har en fase (de første døgn, første uge, første måned, senere), en frist i dage efter hændelsen, en ansvarlig person og evt. en henvisning til, hvor oplysningerne står i PPM. PPM's forslag står i core (`DEFAULT_STEPS`). En række med `step_key` retter eller skjuler et af PPM's trin; *Brug forslaget* sætter det tilbage.
- *Sæt køreplanen i gang* kopierer de viste trin til `runbook_event_step` med `due_date = event_date + due_days`. Senere ændringer af køreplanen ændrer ikke en igangværende tjekliste. Køreplanen afsluttes med `closed_date`.
- *Ved dødsfald* viser personens ønsker, listen over hvem der skal have besked (personens egne og husstandens fælles) og det, PPM ved: gældende testamenter og pensioner for personen, faste udgifter koblet til personen samt husstandens forsikringer, lån, boliger, konti og biler.
- *Køreplan (PDF)* laves lokalt med trinnene eller den igangværende tjekliste, ønskerne, beskedlisten og overblikket. Strømsvigt og andre kortvarige kriser hører til kriseplanen (36).
- Tabellerne er i modulet `home` som kriseplanen og står ikke i søgeindekset.

## Skat (schemaVersion 38)

- [schema-0038.sql](schema-0038.sql) tilføjer `tax_deduction` på `category` og `bank_transaction` (`commuting`, `service`, `green`, `interest`, `union`, `unemployment_fund`, `charity`, `private_pension`, `other`; på en postering også `none`), `tax_deduction` (`service`/`green`), `labour_minor` og `tax_person_id` på `work_order`, `purchase_date` og `purchase_price_minor` på `property` samt tabellerne `property_valuation`, `tax_return`, `investment_account`, `investment_year`, `mileage_trip`, `rental` og `rental_entry`. `document_link` kan pege på `tax_return`, `property_valuation`, `investment_account` og `rental`.
- **Fradrag fra posteringer:** en posterings egen fradragstype vinder over kategoriens, og en kategori uden type arver fra sin nærmeste overkategori. `none` på en postering fjerner den. Fradraget er udgiften som positivt beløb (en refusion trækker fra). En postering med flere personer (`transaction_person`) deles ligeligt; uden personer er den *Ikke fordelt*. En postering, der er koblet til en arbejdsordre med `tax_deduction`, tælles ikke, så samme faktura ikke tælles to gange.
- **Servicefradrag og grøn istandsættelse** fra arbejdsordrer tælles efter udførelsesdato (ellers registreringsdato), ikke annullerede eller arkiverede. Kun arbejdslønnen tæller, og summen loftes pr. person og type med årets loft. En arbejdsordre mangler noget, hvis arbejdsløn, faktura (bilag med rollen `invoice` eller `receipt`) eller person ikke er udfyldt.
- **Kørebog:** `km` er km pr. dag, tur og retur, og `days` antal dage med samme tur. Befordringsfradraget regnes pr. dag: intet for de første 24 km, derefter satsen for 25–120 km og satsen over 120 km. Ture på samme dag (med `days = 1`) lægges sammen først. For erhvervsmæssig kørsel vises den højeste skattefri godtgørelse efter statens takst (20.000 km til den høje sats) mod den modtagne.
- **Satser** pr. indkomstår (befordringsfradrag, kørselsgodtgørelse, loft for servicefradrag og grøn istandsættelse) ligger i koden for de kendte år (2025–2027, tjekket 19.12.2026) og kan rettes i indstillingen `tax.rates` (JSON pr. år, øre). Et år uden kendt sats bruger sidste kendte år og markeres som skønnet.
- **Opgørelser:** den nyeste forskudsopgørelse (efter dato, ellers oprettelse) sammenlignes felt for felt med årsopgørelsen. `result_minor` tom betyder skat i alt minus betalt skat. *Forskudsopgørelse mod det registrerede* sammenligner ligningsmæssige fradrag med fradragene i PPM uden renter (regnet op til et helt år for indeværende år) og markerer en forskel på mindst 5.000 kr. og 10 %.
- **Bolig:** forbedringer er arbejdsordrer af typen `improvement` på boligen eller dens bygningsdele. Købspris plus forbedringer vises som det, boligen har kostet. Vurderinger vises med ændring i procent fra den forrige.
- **Værdipapirer:** afkast = værdi 31.12. − værdi 1.1. − indskud + hævet. For aktiesparekontoen anslås skatten til 17 % af et positivt afkast, når skatten ikke er skrevet ind.
- **Frister:** årsopgørelsen (ca. 15.3.), rettelse af årsopgørelsen (1.5.), restskat uden procenttillæg (1.7.) og forskudsopgørelsen (ca. 15.11.). De kan oprettes som årlige opgaver under modulet `finance` (`system_ref = tax.deadline:<nøgle>`), én gang.
- Alt hører til modulet `finance`. PPM henter intet fra Skattestyrelsen.

## Målere og afskrivning (schemaVersion 39)

- [schema-0039.sql](schema-0039.sql) tilføjer `meter` (navn, type, enhed, bolig, målernummer, noter), `meter_reading` (dato, tællerstand, `reset`, note) og `item.useful_life_years`.
- `reset = 1` betyder, at tælleren er startet forfra (ny måler eller nulstilling); forbruget siden forrige aflæsning er så tællerstanden selv. Core afviser en tællerstand under den forrige aflæsning uden `reset`. Målere og aflæsninger arkiveres i stedet for at blive slettet og hører til modulet `home`.
- `item.useful_life_years` er levetiden i hele år til afskrivning (04, Værdi og garantier). NULL = standard for kategorien, 0 = afskrives ikke.

## Events (schemaVersion 40)

- [schema-0040.sql](schema-0040.sql) tilføjer `event` (noget, husstanden skal til eller har været til) og `event_person` (hvem der er inviteret eller skal med, også personer uden for husstanden). `document_link` kan pege på `event` og har fået rollerne `ticket` og `invitation`.
- `event.kind` er `invitation`, `ticket` eller `other`. `event.type` er en værdi fra værdilisten `event_type` (Bryllup, Konfirmation, Begravelse, Koncert …), som brugeren kan rette under Lister.
- **Svar:** kun en invitation har et svar. En ny invitation får `response = 'pending'`. Core sætter `answered_date` til dagen, når svaret bliver `yes`, `maybe` eller `no`, og tømmer den ved `pending`. Skifter `kind` til noget andet, tømmes begge.
- Core afviser en slutdato før startdatoen og en svarfrist efter eventets sidste dag. `end_time` kan være før `start_time` (en fest, der slutter efter midnat).
- **Status** gemmes ikke, men regnes ud (`eventStatus`): aflyst, meldt afbud, overstået (invitation uden ja), har været til, svarfrist overskredet, mangler svar, måske, deltager eller kommende. Eventets sidste dag tæller som kommende.
- **Privat:** `private_user_id` virker som på en sag (20), men skjuler også de dokumenter, der er koblet til eventet, for andre brugere (`hiddenFor`). Private events kommer ikke i det fælles søgeindeks.
- Events er modulet `events`, som aldrig deles med AI. Et dokument, der kun er koblet til et event, er heller ikke synligt for AI.

## Abonnementer (schemaVersion 41)

- [schema-0041.sql](schema-0041.sql) tilføjer `subscription_type`, `subscription_plan`, `subscription_url` og `trial_until` på `recurring_expense`. Et digitalt abonnement er en fast udgift med `subscription_type`, en værdi fra værdilisten `subscription_type` (Streaming, Musik, Lydbøger og e-bøger, Cloud-lager, Backup …). Der er ingen egen tabel, så beløbet tælles kun med én gang i faste udgifter og budget.
- Betalingerne er `transaction_link` med `target_type = 'recurring_expense'`. Core afviser at koble en postering, der allerede betaler en fast udgift eller et lån.
- `trial_until` på et abonnement giver den automatiske opgave "Prøveperiode slutter: <navn>" (`recurring_expense.trial:<id>`) med påmindelse 7 dage før.

## Kvalitet og stand (schemaVersion 41)

- `item.quality` og `item.condition` er en vurdering 1–5 (5 er bedst) af en genstand eller komponent. `item.rating_note` er én fælles note til begge. Alle er valgfri; NULL betyder ikke vurderet og vises som en helt tom celle, uden streg.
- Deles en reservedel ved brug, følger vurderingen med til den brugte del.

## Gavekort (schemaVersion 42)

- [schema-0042.sql](schema-0042.sql) tilføjer `gift_card`, og `document_link` kan pege på `gift` og `gift_card`. `direction` er `received` (husstanden har fået kortet) eller `given`. `title` er butikken, kæden eller oplevelsen; `person_id` er giveren eller modtageren og er valgfri. `occasion` bruger værdilisten `gift_occasion` sammen med `gift`.
- **Restbeløb:** kun et kort, husstanden har fået, har `balance_minor`. Det starter som hele beløbet og følger et rettet beløb, så længe intet er brugt. Core afviser et restbeløb over beløbet. Når det bliver 0, sætter core `used_date` til dagen; bliver det større igen, tømmes `used_date`. Et kort uden beløb (en oplevelse) er brugt, når `used_date` er sat.
- **Status** gemmes ikke, men regnes ud (`giftCardStatus`): givet, brugt, udløbet, udløber snart (inden for 60 dage), delvist brugt eller ubrugt. `expiry_date` er den sidste dag, kortet kan bruges.
- **Hvor kortet ligger** er `location_id` (rum eller opbevaring) og `location_note` (fri tekst, fx "i pungen").
- **Koder:** `card_code` og `card_pin` skrives som `[skjult]` i `audit_log` og kommer ikke i søgeindekset. De er med i eksport og backup.
- **Privat:** `private_user_id` og `private_until` virker som på en gave (29). Mærket på en gave eller et gavekort skjuler også de dokumenter, der er koblet til den.
- Gavekort er modulet `gifts`, som aldrig deles med AI. Et dokument, der kun er koblet til et gavekort, er heller ikke synligt for AI. `gift` hører fortsat til modulet `home`.
