# Status (branch `claude/app`)

Opdateret: 13.12.2026, version 0.18.0. Fase 1, 2, 2b, 3 og 4 er bygget; 4.5 (skabeloner med officielle kilder) venter, fordi kilderne ikke kunne kontrolleres fra udviklingsmiljøet. Telefonen virker på det lokale netværk (spec 08). Migrationerne 0001–0014 er en del af specifikationen på main (PR #4–#7); 0015 og 0016 er merget (PR #10 og #13), og 0018–0023 (selvrisiko, diagnoser, kommunikation, pension og testamente, BBR, fejl og mangler) er foreslået i den samlede PR. CI kører lint og test, E2E på Linux (12 scripts) og Windows-build med installer og E2E i den rigtige app på Windows (siden 0.7.1). De nyeste ønsker står øverst nedenfor, ældre fasekriterier længere nede.

## AI kan rydde op og føre lager, målere, kategorier og skat (ønske 31.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Arkivere poster | Opfyldt **[T]** | `prepareArchive`, `ARCHIVE_TYPES` i `ai/drafts.ts`; `ai.test.ts` ("archive, links, stock …") |
| Fjerne og flytte koblinger på dokumenter, posteringer og policer | Opfyldt **[T]** | `prepareLinkChange`, `changeLink`; `ai.test.ts` |
| Lagerbevægelser, målere og aflæsninger | Opfyldt **[T]** | `proposalSchema`, `stockMovement`, `addMeterReading`; `ai.test.ts` |
| Kategorier og regler for posteringer | Opfyldt **[T]** | `PROPOSE_TYPES`; `ai.test.ts` |
| Kørebog og boligværdier | Opfyldt **[T]** | `PROPOSE_TYPES`; `ai.test.ts` |

- Alt godkendes i AI-indbakken. Ingen migration. Fortolkninger: AFVIGELSER F92.

## AI erstatter billeder og retter dokumenter (ønske 31.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Et billede på en genstand kan erstattes gennem MCP; plads, navn og kategori bevares, og det gamle arkiveres | Opfyldt **[T]** | `replaceImage`, `DOC_POSITION_SQL` (core `documents.ts`), `replaces` i `ai/drafts.ts`; `ai.test.ts` ("replace images and change documents through propose") |
| AI-indbakken viser før og efter | Opfyldt **[T]** | `ReplacePreview.tsx`; `rendered.test.tsx` |
| Dokumenters navn, dato og kategori kan rettes gennem MCP | Opfyldt **[T]** | `setDocumentRole`, `takeDocumentRole`; `ai.test.ts` |

- Ingen migration. Fortolkninger: AFVIGELSER F91.

## Abonnementer, kvalitet og stand (ønske 31.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Overblik over digitale abonnementer med pris pr. måned, år og type | Opfyldt **[T]** | migration 0041, `subscriptionOverview` (core `subscriptions.ts`), `Subscriptions.tsx`; `subscriptions.test.ts`, `subscriptions.test.tsx` |
| Posteringer kobles til et abonnement eller en fast udgift | Opfyldt **[T]** | `paymentCandidates`, `linkPayments`, `unlinkPayment`, `RecurringPanel.tsx`; samme tests |
| Budgettet vises pr. kategori og kan dække abonnementerne | Opfyldt **[T]** | `budgetForSubscriptions`; samme tests |
| Kvalitet og stand 1–5 med note på komponenter, også som kolonner, tomme uden værdi | Opfyldt **[T]** | `item.quality`, `item.condition`, `item.rating_note`, `Home.tsx`, `Components.tsx`; samme tests |
| Kontakter i kriseplanen kan gemmes uden flueben og beholder koblingen, når de rettes | Opfyldt **[T]** | `fromFormValues` i `EntityForm.tsx`, `crisisPlan`; samme tests |

- Afvigelser og fortolkninger: AFVIGELSER F90.

## Økonomi og hjem: faste udgifter, lån, værdi, målere, skatteår og årsrapport (ønske 19.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Faste udgifter findes i posteringerne (måned, kvartal, halvår, år) og kan oprettes med posteringerne koblet eller afvises | Opfyldt **[T]** | `detectRecurringCandidates`, `createRecurringFromCandidate`, `dismissRecurringCandidate` (core `recurringDetect.ts`), `RecurringFinds.tsx`; `economy.test.ts`, `economy.test.tsx` |
| Prisstigninger på faste udgifter vises og kan rettes eller ignoreres | Opfyldt **[T]** | `recurringPriceChanges`, `acceptPriceChange`, `dismissPriceChange`; `economy.test.ts`, `economy.test.tsx` |
| Lån har en afdragsplan med indfrielsesdato, renter og ekstra afdrag | Opfyldt **[T]** | `loanPlan`, `planBalanceOn` (core `loanPlan.ts`), `LoanPlan.tsx`; `economy.test.ts`, `economy.test.tsx` |
| Værdi og garantier: værdi nu (afskrivning), garanti og reklamationsret, summer og forsikringsrapport | Opfyldt **[T]** | `itemValue`, `inventoryValuation`, `deadlineStatus` (core `valuation.ts`), `Valuation.tsx`, `item.useful_life_years`; `economy.test.ts`, `economy.test.tsx` |
| Målere med aflæsninger og forbrug pr. år | Opfyldt **[T]** | migration 0039, `addMeterReading`, `meterConsumption` (core `meters.ts`), `Meters.tsx`; `economy.test.ts`, `economy.test.tsx` |
| Dokumenter pr. skatteår med eksport af et år | Opfyldt **[T]** | `documentTaxYears`, `exportTaxYear` (core `docnames.ts`), kolonnen *Skatteår* og *Eksportér skatteår…* i `Documents.tsx`; `economy.test.ts` |
| Årsrapport på skærmen og som PDF | Opfyldt **[T]** | `annualReport`, `annualReportPdf` (core `report/annual.ts`), `AnnualReport.tsx` under Eksport; `economy.test.ts`, `economy.test.tsx` |

- Budget mod faktisk forbrug fandtes allerede (Økonomi › Budget) og indgår nu i årsrapporten. Afvigelser og fortolkninger: AFVIGELSER F88. Migration 0039.

## Vis alle værdier i filtermenuer (ønske 13.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Filtermenuens liste viser de første 300 værdier og knappen *Vis alle* | Opfyldt **[T]** | `ColumnMenu` i `ColumnMenu.tsx`, `FILTER_LIST_PAGE` (core); `tableViews.test.tsx` ("list the first 300 with Vis alle …") |
| Indstilling *Vis altid alle værdier i filtermenuer* (standard fra, gælder alle tabeller) | Opfyldt **[T]** | `getFilterShowAllValues`/`setFilterShowAllValues` (core `tableViews.ts`), `FilterMenuPanel.tsx`, `Settings.tsx`; `tableViews.test.tsx` |

- Indstillingen gemmes i arkivet som `tables.filter_show_all_values`. Ingen migration.

## Hurtigere posteringsliste (ønske 13.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Rækkernes rullelister (Kategori, Debitor/Kreditor, Komponent) fyldes først, når de bruges | Opfyldt **[T]** | `useOpenOnFirstUse` i `lib/lazyRender.ts`, `CategorySelect`, `CounterpartySelect`, `ItemSelect` i `Finance.tsx`; `rendered.test.tsx` ("a long list draws rows in portions …") |
| Listen tegner rækker i portioner (150 ad gangen, flere ved rulning eller *Vis flere*); total, *Vælg alle viste* og filtre gælder alle rækker | Opfyldt **[T]** | `useProgressiveCount` i `lib/lazyRender.ts`, `Transactions` i `Finance.tsx`; `rendered.test.tsx` ("a long list draws rows in portions …") |
| Søgningen kører, når der holdes pause i skrivningen | Opfyldt | `useDebounced` i `lib/lazyRender.ts`; `searchTransactions` i `rendered.test.tsx` venter på den |
| Kolonnerne bygges kun, når deres data ændres (tabellen sorterer og filtrerer ikke igen ved hvert klik); listens cache frigives efter 30 s | Opfyldt | `transactionColumns`, `useMemo` og `gcTime` i `Finance.tsx` |

- Målt i jsdom med 3.000 posteringer, 80 kategorier, 200 firmaer og 40 genstande: 1,09 mio. → 4.100 DOM-elementer, første visning 45 s → 1 s, valg af en række 17,7 s → 0,13 s. Ingen migration.

## Kolonnefiltre søger i alle posteringer (ønske 13.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Et kolonnefilter finder alle posteringer i perioden, ikke kun dem under loftet | Opfyldt **[T]** | `listTransactions({ columns })` (core), `transactionQueryFilters` i `lib/transactionFilters.ts`, `Transactions` i `Finance.tsx`; `finance.test.ts` ("column filters run in the query …"), `rendered.test.tsx` ("column filters search every transaction …") |
| Filterlisterne viser alle periodens værdier (fx alle debitorer) | Opfyldt **[T]** | `transactionColumnValues` (core), `ColumnDef.options` i `columnFilter.ts`; `finance.test.ts`, `columnFilter.test.ts`, `rendered.test.tsx` |
| Indstilling til at slå det fra (standard til) | Opfyldt **[T]** | `getFilterAllTransactions`/`setFilterAllTransactions` (core), `TransactionLimitPanel.tsx`; `finance.test.ts`, `rendered.test.tsx` |

- Afvigelser og fortolkninger: AFVIGELSER F76. Ingen migration.

## Antal posteringer i statuslinjen (ønske 13.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Statuslinjen viser *Viser X af Y posteringer*, mens posteringslisten er åben; Y følger periode og søgning, men ikke loftet | Opfyldt **[T]** | `countTransactions` (core), `lib/statusInfo.ts`, `StatusBar.tsx`, `Finance.tsx`; `finance.test.ts`, `statusBar.test.tsx`, `rendered.test.tsx` ("the status bar shows how many …") |
| Klik på tallet åbner loftets indstilling over statuslinjen (samme panel som under Indstillinger) | Opfyldt **[T]** | `StatusInfoArea` i `StatusBar.tsx`, `TransactionLimitPanel.tsx`; `rendered.test.tsx` ("the status bar shows how many …") |
| Filterlinjen med labels ved siden af felterne står på én linje (knapper får ikke labels' bundmargen) | Opfyldt **[T]** | `styles.css`; `stylesheet.test.ts` ("lines up a filter row …") |

## Rullelister i posteringstabellen, manuelle posteringer, Åbn mappe og tidslinjen (ønske 09.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Debitor og Kreditor er én kolonne med én rulleliste; kreditorens værdier beholdes, en ældre debitor vises | Opfyldt **[T]** | `CounterpartySelect` i `Finance.tsx`, `setTransactionsCounterparty`, `shownCounterparty` (core); `companies.test.ts`, `rendered.test.tsx` ("one Debitor/Kreditor column …") |
| Personer er en flervalgsliste og Komponent en rulleliste i rækken | Opfyldt **[T]** | `PartiesSelect`, `ItemSelect` i `Finance.tsx`; `rendered.test.tsx` ("Personer as a multiselect …") |
| Ved massevalg spørger Debitor/Kreditor, Personer og Komponent om kun denne eller alle valgte | Opfyldt **[T]** | `pickChange` og dialogen *Skift …* i `Finance.tsx`, `setTransactionsParties`, `setTransactionsItem` (core); `transactionParties.test.ts`, `rendered.test.tsx` ("… ask for one or all …") |
| Note er en kolonne med et flerlinjet felt; *Kobl* er fjernet | Opfyldt **[T]** | `NoteCell` i `Finance.tsx`; `rendered.test.tsx` ("the Note column …") |
| Personfilteret og *Kun uden kategori* er fjernet (kolonnefiltrene gør det samme) | Opfyldt **[T]** | `Finance.tsx`; `rendered.test.tsx` ("Personer as a multiselect …") |
| En postering kan oprettes i hånden | Opfyldt **[T]** | `createManualTransaction` (core), `NewTransactionDialog` i `Finance.tsx`; `finance.test.ts`, `rendered.test.tsx` ("created by hand") |
| *Eksport* har *Åbn mappe* ved eksportmappen og dokumentmappen | Opfyldt **[T]** | `openDir` i `Export.tsx`; `rendered.test.tsx` ("Eksport …") |
| *Bolig og inventar › Genstande* har kolonnen *Mærke* (biler: bilens mærke) | Opfyldt **[T]** | `Home.tsx`; `rendered.test.tsx` ("inventory: the items table has a Mærke column") |
| En genstand har fanen *Posteringer* med alle posteringer, der har den eller en af dens komponenter som Komponent | Opfyldt **[T]** | `itemTransactions` (core), `ItemTransactions` i `Home.tsx`; `transactionParties.test.ts`, `rendered.test.tsx` ("an item's Posteringer tab …") |
| Tidslinjen: forklaringen for søjleserier beskæres ikke (egen klasse `ot-d-<visning>` i stedet for den globale `.bar`) | Opfyldt **[T]** | `TimelinePanel.tsx`, `timeline.css`; `timeline.test.tsx` ("the legend of bar series …") |
| Tidslinjen: *Skjul kategorier uden punkter* (gemmes i visningen som `options.hideEmpty`) | Opfyldt **[T]** | `seriesHasPoints`, `layoutSchema` (core), `TimelinePanel.tsx`; `timelineChart.test.ts`, `timeline.test.tsx` |
| Tidslinjen: fra/til-dato i toppen | Opfyldt **[T]** | `TimelinePanel.tsx` (`range.kind = "custom"`); `timeline.test.tsx` ("from/to dates …") |
| *Økonomi › Overblik*: fra/til-dato for graferne | Opfyldt **[T]** | `monthSpan` (core), `FinanceOverview` i `Finance.tsx`; `timelineChart.test.ts`, `rendered.test.tsx` ("Økonomi …") |

- Afvigelser og fortolkninger: AFVIGELSER F75. Ingen migration.
- Ikke kontrolleret i et rigtigt Tauri-vindue fra udviklingsmiljøet; dækket af de renderede tests.

## Loft over posteringslisten og afstemning (ønske 09.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Loftet over posteringslisten sættes under Indstillinger (standard 5000, eller ingen grænse) | Opfyldt **[T]** | `getTransactionLimit`/`setTransactionLimit` i `repo/finance.ts` (core), `TransactionLimitPanel` i `Settings.tsx`; `finance.test.ts` ("the transaction list limit is a setting …"), `rendered.test.tsx` ("posteringer: the list limit …") |
| En måned eller et år kan afstemmes; totaler fryses pr. kategori og pr. kreditor/debitor | Opfyldt **[T]** | `reconcilePeriod`, `reconciledMonths` i `repo/reconciliation.ts` (core); `reconciliation.test.ts` |
| Afstemte måneder vises som totaler, og deres posteringer tæller ikke med i loftet | Opfyldt **[T]** | `listTransactions({ excludeMonths })`, `Reconciliation` i `Finance.tsx`; `reconciliation.test.ts`, `rendered.test.tsx` |
| En afstemt måned, der ændres bagefter, markeres og kan afstemmes igen | Opfyldt **[T]** | `reconciledMonths` (`changed`); `reconciliation.test.ts` |

- Afvigelser og fortolkninger: AFVIGELSER F74. Ingen migration (gemt som indstillingerne `finance.transaction_limit` og `finance.reconciled`).

## Vælg flere posteringer og skift kategori på alle (ønske 09.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Posteringer kan vælges med afkrydsning, Shift-klik (område) og Ctrl/Cmd-klik på rækken | Opfyldt **[T]** | `useRowSelection` (`rowChoose`) i `Selection.tsx`, `Transactions` i `Finance.tsx`; `rendered.test.tsx` ("posteringer: Shift-click chooses only the range …") |
| Vælges en kategori på en postering, mens flere er valgt, spørges der om kun denne eller alle valgte | Opfyldt **[T]** | `setTransactionsCategory` (core), dialogen *Skift kategori* i `Finance.tsx`; `finance.test.ts` ("one category can be set on several chosen transactions …"), `rendered.test.tsx` (samme test som ovenfor) |
| Shift-klik efterlader ikke en tidligere enkeltvalgt række som valgt (alle tabeller med massevalg) | Opfyldt **[T]** | `nextChosen` i `Selection.tsx`, brugt i `useRowSelection` og `Home.tsx`; `selection.test.ts`, `rendered.test.tsx` |

- Afvigelser og fortolkninger: AFVIGELSER F73. Ingen migration.
- Ikke kontrolleret i et rigtigt Tauri-vindue fra udviklingsmiljøet; dækket af de renderede tests.

## Simpelt login, enklere indstillinger og eksport til Excel (ønske 09.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Login-skærmen viser ikke arkivets mappe og har ikke *Skift arkiv* (det ligger under *Indstillinger › Generelt*) | Opfyldt **[T]** | `screens/Login.tsx`, `Settings.tsx` (`ArchivePanel`); `login.test.tsx` |
| Login som Windows: én konto i midten, de andre i hjørnet; en PIN logger på, når dens antal cifre er tastet, og en forkert PIN ryddes med en besked | Opfyldt **[T]** | `Login.tsx`, `login.pin_lengths` i `repo/users.ts` (core); `login.test.tsx`, `repo.test.ts` |
| Man kan vælge en konto, der logges automatisk på ved opstart (med PIN vises den klar til koden) | Opfyldt **[T]** | `startScreen` i `App.tsx`, `autoLoginUserId` i `config.json`, `UsersPanel` i `Settings.tsx`; `login.test.tsx` |
| Man kan slå PIN-kode til og fra med én kontakt | Opfyldt **[T]** | `UsersPanel` i `Settings.tsx`; `login.test.tsx` |
| Indstillinger er forenklet: fire faner, og moduler, ikoner, farver og om et modul vises er samlet i én tabel | Opfyldt **[T]** | `Settings.tsx`, `AppearancePanel.tsx`; `modulesAndLists.test.tsx`, `rendered.test.tsx` ("Udseende", "Mobil", "C1") |
| Eget modul *Eksport*: hele PPM som én Excel-fil med et ark pr. tabel og links på kryds af tabeller og poster | Opfyldt **[T]** | `exportXlsx`, `exportWorkbook` (core), `report/xlsx.ts`, `pages/Export.tsx`; `xlsxExport.test.ts`, `rendered.test.tsx` ("Eksport …") |
| Valgfri mappe til alle dokumenter, som Excel-filen linker til | Opfyldt **[T]** | `exportWorkbook` (`documentsFolder`); `xlsxExport.test.ts` |
| Én bestemt liste kan eksporteres (Excel, CSV, JSON) | Opfyldt **[T]** | `Export.tsx`, `exportXlsx({ tables })`; `xlsxExport.test.ts`, `rendered.test.tsx` |
| Lister, posteringer og andre tabeller kan eksporteres til Excel, som de vises | Opfyldt **[T]** | `view.sheet()` i `ColumnMenu.tsx`, `TableViews.tsx`, `tableXlsx` (core); `tableViews.test.tsx` |

- Afvigelser og fortolkninger: AFVIGELSER F72. Ingen migration.
- Excel-filen er åbnet med openpyxl og LibreOffice fra udviklingsmiljøet (62 ark fra demoarkivet, links og datoer virker). Ikke kontrolleret i Microsoft Excel eller i et rigtigt Tauri-vindue; E2E-scripts er opdateret til det nye login og fanerne i Indstillinger.

## Ens trævisning under Lister og egne SVG-ikoner (ønske 09.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Trævisningerne under *Lister* (Rum og placeringer, Virksomheder, Økonomikategorier) er ens: samme indrykning pr. niveau, navne på samme niveau flugter | Opfyldt **[T]** | `Lists.tsx` (`tree-cell`, `tree: true` på `location`); `rendered.test.tsx` ("Lister → Økonomikategorier …", Kommunikation) |
| En post med underposter kan foldes ud og ind med + / − (også alle på én gang og med piletasterne); en søgning eller et filter viser alle fund | Opfyldt **[T]** | `hideFolded` (core), `TreeToggle` i `Lists.tsx`; `tree.test.ts`, `rendered.test.tsx` ("Lister → Økonomikategorier …") |
| Egne ikoner kan uploades i SVG-format i ikonvælgeren og bruges på poster; farlige filer afvises; et ikon kan slettes | Opfyldt **[T]** | `checkSvgIcon`, `addCustomIcon`, `removeCustomIcon`, `setRecordIcon` (core), `IconPicker` og `RecordIconGlyph` i `RecordIcon.tsx`; `recordIcons.test.ts`, `rendered.test.tsx` ("custom icons …") |

- Afvigelser og fortolkninger: AFVIGELSER F70. Ingen migration.
- Ikke kontrolleret i et rigtigt Tauri-vindue fra udviklingsmiljøet; dækket af de renderede tests.

## Indlæsningsindikator og biler i inventaret (ønske 09.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| En indlæsningsindikator, mens databasen eksporteres (CSV, JSON, alt som JSON, ICS) og ved backup og gendannelse; knapperne er låst imens | Opfyldt **[T]** | `BusyIndicator` og `nextPaint` i `QueryState.tsx`, `Settings.tsx`; `rendered.test.tsx` ("export: a spinner …") |
| En indlæsningsindikator, mens et kontoudtog læses (forhåndsvisning) og posteringerne importeres | Opfyldt **[T]** | `ImportWizard` i `Finance.tsx`; `rendered.test.tsx` ("bank import: a spinner …") |
| Biler vises under *Bolig og inventar › Genstande* og åbnes på siden *Bil* | Opfyldt **[T]** | `Home.tsx` (`VEHICLE_ROW`); `rendered.test.tsx` ("inventory: cars …") |
| En bil kan vælges som komponent på en postering, og udgiften tæller med i bilens omkostninger | Opfyldt **[T]** | `transactionItemOptions`, `setTransactionItem(…, "vehicle")` (core); `transactionParties.test.ts`, `rendered.test.tsx` (posteringer: komponent) |

- Afvigelser og fortolkninger: AFVIGELSER F69. Ingen migration.
- Ikke kontrolleret i et rigtigt Tauri-vindue fra udviklingsmiljøet; dækket af de renderede tests.

## Moduler, lister og afstand (ønske og gennemgang 05.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| *Indstillinger › Moduler*: hvert modul kan slås fra; det forsvinder fra menu, overblik, kalender, søgning og opgavernes modulvalg, og siden siger "Modulet er slået fra" | Opfyldt **[T]** | `moduleSwitches.ts` (core), `ModulesPanel.tsx`, `lib/moduleSwitches.ts`; `modulesAndCodeLists.test.ts`, `modulesAndLists.test.tsx` |
| Alle rullelister med data hører til en liste under *Lister*: frie værdier som værdilister, faste koder under *Faste værdier* (eget navn, skjul) | Opfyldt **[T]** | `repo/codeLists.ts` (core), `lib/codeLists.ts`, `CodeListsTab.tsx`; testen fejler, hvis en kodet rulleliste i en formular ikke har en liste |
| *Butiksafdelinger* kan rettes under Lister og bruges på indkøbslisten | Opfyldt **[T]** | `TEXT_LISTS` (`shop_category`), `Food.tsx`; `modulesAndCodeLists.test.ts` |
| Afstand mellem værktøjslinje og kort (Økonomi › Overblik, Pension, rum, madplan) | Opfyldt **[T]** | `styles.css` (`.row + :is(…)`); `stylesheet.test.ts`. Alle sider og faner er renderet og målt i Chromium |
| Tabellen *Udgifter pr. kategori* i Økonomi-detaljer: kantlinjerne flugter igen | Opfyldt **[T]** | `.fd-cat-cell`; `stylesheet.test.ts` (ingen celle med `display: flex`) |
| Kommunikations farve kan ændres under *Udseende* | Opfyldt **[T]** | `COLOR_TOKENS` (core); `appearance.test.ts`, `contrast.test.ts` |

- Afvigelser og fortolkninger: AFVIGELSER F68.
- Ikke kontrolleret i et rigtigt Tauri-vindue fra udviklingsmiljøet; dækket af de renderede tests og af statiske snapshots af alle sider i Chromium.

## Ens UI, del 2 (gennemgang 04.12.2026, punkt 3, 5, 7, 8, 9 og 11–16)

| Krav | Status | Bevis |
| --- | --- | --- |
| 3: Kolonnefiltre i stedet for rullelister i Kommunikation (status, kontakter), Genstande (ejere, bolig) og Gaver (givet/fået, person, år) | Opfyldt **[T]** | `useColumnTable` (`filters`, `setFilter`), `listCases` (`contact_paths`), `itemPropertyNames`; `rendered.test.tsx` (Kommunikation, items: Ejere/Bolig), `itemsInProperty.test.ts` |
| 5: Én "Ny …"-knap i sidehovedet eller yderst i værktøjslinjen; *Ny opgave* i dialog | Opfyldt **[T]** | `NewButton` i `visual.tsx`; `uniformUi.test.tsx`, `rendered.test.tsx` (udlån, gaver, helbred) |
| 7: Alle rækker bruger `rowProps` (klik, Enter, mellemrum); Helbred og Faste udgifter åbner sidepanelet | Opfyldt **[T]** | `ui.tsx`; `uniformUi.test.tsx`, `rendered.test.tsx` (Helbred: Diagnoser) |
| 8: Overblik bruger `PageHeader`, også under indlæsning | Opfyldt | `Overview.tsx` |
| 9: Modulet `maintenance` hedder *Arbejdsordrer* | Opfyldt **[T]** | `MODULE_LABELS`; `uniformUi.test.tsx` |
| 11: *– vælg –* (påkrævet), *– ingen –* (valgfri), *Alle* (filter) og *+ Ny …* | Opfyldt **[T]** | `lib/choices.ts`; `uniformUi.test.tsx`, `rendered.test.tsx` (dropdowns, Nyt rum) |
| 12: Tomme celler viser en grå *–* | Opfyldt **[T]** | `emptyCell` i `ColumnMenu.tsx`; `uniformUi.test.tsx` |
| 13: *Indlæser…* og "… kunne ikke hentes" med *Prøv igen* i tabellerne | Opfyldt **[T]** | `QueryState.tsx`; `uniformUi.test.tsx`, `rendered.test.tsx` (D1) |
| 14: `?tab=` og `?id=` overalt; gamle links omskrives; Helbred husker person og fane | Opfyldt **[T]** | `modernSearch` i `lib/routes.ts`, skallen; `uniformUi.test.tsx` |
| 15: Fælles værdier for hjørner, skriftstørrelser og skygger; ingen farve-fallbacks; klassen `sortable` fjernet | Opfyldt **[T]** | `styles.css`, `timeline.css`; `stylesheet.test.ts` |
| 16: Massevalg og *Arkivér…* i Arbejdsordrer og Dokumenter | Opfyldt **[T]** | `Selection.tsx`, `archiveEntities` (core); `archiveEntities.test.ts`, `rendered.test.tsx` |

- Afvigelser og fortolkninger: AFVIGELSER F66.
- Ikke kontrolleret i et rigtigt Tauri-vindue fra udviklingsmiljøet; dækket af de renderede tests.

## Ens UI og tabeller (ønsker og gennemgang 04.12.2026, migration 0028)

| Krav | Status | Bevis |
| --- | --- | --- |
| Ét fælles detaljepanel med titel, Luk og Arkivér; Esc lukker (ikke i felter eller med åben dialog/menu) | Opfyldt **[T]** | `DetailPanel.tsx` på alle sider; `rendered.test.tsx` ("uniform UI … Luk and Escape") |
| Ens værktøjslinje: søgning, "x af y", *Nulstil filtre*, og "Ingen … passer til filtrene" i Opgaver, Forsikring, Bil, Pension, Testamente, Helbred, Udlån, Gaver, Fejl og mangler og Lister | Opfyldt **[T]** | `TableToolbar.tsx` (`NoMatchRow`); `rendered.test.tsx` (opgaver, forsikring, bil, udlån) |
| Arkivér i panelet på arbejdsordrer, opgaver, dokumenter, udlån og gaver; gaver slettes ikke længere | Opfyldt **[T]** | `archiveAndCompanyTypes.test.ts` (core), `rendered.test.tsx` (arbejdsordre, opgave, gave) |
| Én fælles bekræftelsesdialog i stedet for `window.confirm` (10 steder) | Opfyldt **[T]** | `Confirm.tsx` (`askConfirm`, `ConfirmHost` i skallen); `rendered.test.tsx` (C5: bilag og dækning, uden `window.confirm`) |
| Fanen hedder *Bilag* overalt; *Oplysninger* først og *Bilag* sidst | Opfyldt **[T]** | `rendered.test.tsx` (policens faner); undtagelser i AFVIGELSER F65 |
| Ens ordvalg: *Annullér*, *Nulstil filtre*, *visning* på tidslinjen, ellipse uden mellemrum | Opfyldt **[T]** | `timeline.test.tsx`, `columnMenu.ts`, `rendered.test.tsx` |
| *Lister › Virksomhedstyper* kan rettes; *Type* på virksomheder bruger listen | Opfyldt **[T]** | `contact.company_type`, `companyKindOf`; `archiveAndCompanyTypes.test.ts`, `rendered.test.tsx` |
| Statuslinjen fast nederst, 50 px; sidehovedet "PPM · … Udskrevet …" kun på papir og i *Sidelayout* | Opfyldt **[T]** | `stylesheet.test.ts`, `statusBar.test.tsx` |
| Dokumenter: kolonnerne *Kategori*, *Filtype*, *Importeret*, *GDPR* og *Komponent* med kolonnefilter i stedet for rullelister; *Importkø* bevaret; *Åbn indbakken i Stifinder* | Opfyldt **[T]** | `open_folder` (Rust, `files::openable_dir` med test), `rendered.test.tsx` |
| Arbejdsordrer: kolonnen *Komponent* | Opfyldt **[T]** | `workOrdersWithNames` (`component_name`), `rendered.test.tsx`, `tableViews.test.tsx` |
| Opgaver: kolonnen *Opgavetype*, søgning, filtre og gemte visninger | Opfyldt **[T]** | `taskTypeOf`, `rendered.test.tsx` |

- **Migration 0028** (`docs/spec/schema-0028.sql`, godkendt af brugeren 04.12.2026). Se AFVIGELSER F65.
- Indbakken var allerede importkøen: filer i `indbakke` importeres hvert 2. sekund og står i importkøen, indtil de kobles. Knappen åbner mappen.
- Sidelayout-knappen virkede ikke i 0.2.2-builds, hvor en manglende `}` i `styles.css` fjernede alle regler efter sig (rettet i #41); visningen er kontrolleret i en browser med det nye stylesheet.
- Ikke kontrolleret i et rigtigt Tauri-vindue fra udviklingsmiljøet.

## Visninger og kolonner i alle tabeller, som i SharePoint (ønske 03.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| En knap i hver tabel (i den sidste kolonneoverskrift) åbner *Visninger og kolonner*: vælg visning, vis/skjul kolonner, flyt dem til venstre/højre, automatisk bredde, gem, fortryd og slet | Opfyldt **[T]** | `TableViews.tsx`, `apps/desktop/test/tableViews.test.tsx` |
| Kolonner flyttes ved at trække i overskriften; cellerne følger med | Opfyldt **[T]** | Pointer-hændelser (HTML-træk-og-slip bruges af Tauris fil-drop på Windows); `useColumnTable().cells` / `<Cells>` stiller cellerne i den valgte rækkefølge; `tableViews.test.tsx` |
| Kolonnebredden ændres ved at trække i overskriftens højre kant (dobbeltklik: automatisk, piletaster: 16 px) | Opfyldt **[T]** | `tableViews.test.tsx` |
| Navngivne visninger med kolonner, bredder, sortering og filtre fra kolonnemenuen; pr. bruger og pr. tabel; den sidst valgte åbner næste gang | Opfyldt **[T]** | `packages/core/src/tableViews.ts` (indstillingen `table_views:<bruger>:<tabel>`, ingen migration), `packages/core/test/tableViews.test.ts`, `tableViews.test.tsx` |
| Alle tabeller med kolonnemenuen har visninger (33 tabeller), også budgettet (månederne er nu kolonner) og udviklingen under *Økonomi › Overblik* | Opfyldt | Sumrækker (`table.foot`) følger kolonnerne |

- Ændringer i kolonnerne (rækkefølge, skjulte, bredder), der ikke er gemt i en visning, huskes på denne computer (`localStorage`). En sortering eller et filter, der ikke er gemt, gælder kun, til siden forlades, som før.
- Standardvisningen kan ikke overskrives; navnet *Standard* er reserveret. Højst 50 visninger pr. tabel.
- Ikke kontrolleret i et rigtigt Tauri-vindue fra udviklingsmiljøet; trækket er testet med syntetiske pointer-hændelser i jsdom.

## Adresse på husstande og husstand som ejer af genstande (ønske 03.12.2026, migration 0027)

| Krav | Status | Bevis |
| --- | --- | --- |
| En husstand har en adresse, som kan udfyldes under *Lister › Husstande* og vises i en egen kolonne (kan søges) | Opfyldt **[T]** | `itemHousehold.test.ts` (`listHouseholds`), `rendered.test.tsx` (ny husstand med adresse) |
| Under *Ejere* på en genstand eller komponent kan en husstand vælges som alternativ til (eller sammen med) personer; et klik gemmer, et nyt klik fjerner den | Opfyldt **[T]** | `setItemHousehold` (audit, arkiverede husstande afvises), `itemHouseholds`, `itemHousehold.test.ts`, `rendered.test.tsx` |
| Husstanden vises i genstandslisten, og filteret *Ejer* tilbyder husstande ("Husstand: …") | Opfyldt **[T]** | `rendered.test.tsx` |
| *Ny genstand* kan også få en husstand som ejer | Opfyldt | `NewItem` i `Home.tsx` |

- **Migration 0027** (`docs/spec/schema-0027.sql`, foreslået i denne PR med brugerens godkendelse): `household.address` og `item.household_id`. Den hed først 0026, men det nummer gik til virksomheder (#38).
- Som på posteringer er der ingen arv mellem husstand og personer: filteret på en person viser ikke genstande, der kun ejes af husstanden. Trævisningen grupperer stadig kun efter personer.

## Statuslinje med zoom og versionsnummer, sidelayout og udskrift (ønske 03.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Statuslinje nederst som i Office med programversionen | Opfyldt **[T]** | `StatusBar.tsx`, `statusBar.test.tsx`, `rendered.test.tsx` (statuslinjen i skallen) |
| Zoom af hele brugerfladen 50–200 %: skyder, − og +, procentmenu, Ctrl + / Ctrl − / Ctrl 0 og Ctrl + musehjul; huskes pr. computer | Opfyldt **[T]** | `lib/zoom.ts` (webviewets egen zoom i appen, CSS-zoom som reserve), `statusBar.test.tsx`. Ctrl + hjul i kalenderens tidslinje zoomer vinduet, ikke tidslinjen |
| Alle visninger kan udskrives: *Udskriv* og Ctrl+P; menu, statuslinje, knapper og tomme søgefelter udelades; rulleområder og tabeller udskrives i fuld længde med gentagne overskrifter; en åben dialog udskrives alene | Opfyldt **[T]** | `@media print` i `styles.css`, `lib/printing.ts`, `statusBar.test.tsx` |
| Sidelayout: indholdet vises som et A4-ark, stående eller liggende; sidehoved med modul, dato og bruger og sidetal | Opfyldt **[T]** | `html[data-view="page"]` i `styles.css`, `@page` med sidetal, `rendered.test.tsx` (sidehovedet) |

- Zoom kræver tilladelsen `core:webview:allow-set-webview-zoom` (tilføjet i `capabilities/default.json`).
- Sidelayout og papirretning gemmes som zoom pr. computer (ikke i arkivet), fordi de hører til skærmen og printeren.
- Meget brede tabeller kan stadig blive for brede til stående papir; vælg *Liggende*.

## Filtrér genstande efter bolig (ønske 03.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| *Bolig og inventar › Genstande* har en rulleliste *Alle boliger* ved siden af *Alle personer*; vælges en bolig, vises de genstande, hvis placering hører til boligen, også i rum under rum | Opfyldt **[T]** | `itemIdsInProperty` (`itemsInProperty.test.ts`), `rendered.test.tsx` |
| Komponenter uden egen placering følger den genstand, de sidder i | Opfyldt **[T]** | `itemsInProperty.test.ts` |

- Rum er knyttet til en bolig, ikke til BBR-bygningerne (`property_building`), så filteret går på bolig.

## Virksomheder, debitor og kreditor (ønske 03.12.2026, migration 0026)

| Krav | Status | Bevis |
| --- | --- | --- |
| *Kontakter* hedder *Virksomheder* i brugerfladen (fanen i Lister, *Ny virksomhed*, feltetiketter som *Forhandler (virksomhed)*, søgning og dokumentkoblinger) | Opfyldt **[T]** | `rendered.test.tsx` (fanerne i Lister, "+ Ny virksomhed…" på en genstand, Kommunikation) |
| Adresse og CVR-nummer på en virksomhed, vist som kolonner | Opfyldt **[T]** | `zCvr` (8 cifre, mellemrum fjernes, tom = ingen) i `companies.test.ts`; `rendered.test.tsx` (kolonner og formular) |
| En person kan knyttes til en eller flere virksomheder | Opfyldt **[T]** | `setPersonCompanies` med audit, arkiverede afvises (`companies.test.ts`); valg i personformularen og kolonnerne *Virksomheder* og *Personer* (`rendered.test.tsx`) |
| *Debitor* og *Kreditor* på posteringer, valgt blandt virksomheder eller personer, i kolonnemenuen | Opfyldt **[T]** | `setTransactionCounterparty` (én part, den anden kolonne ryddes, arkiverede afvises) og navnene i `listTransactions` (`companies.test.ts`); dialog med grupperne Virksomheder og Personer (`rendered.test.tsx`) |

- **Migration 0026** (`docs/spec/schema-0026.sql`, foreslået i denne PR): `contact.address`, `contact.cvr`, `person_company` og fire kolonner på `bank_transaction`. Se AFVIGELSER F64.

## Ens filtrering og sortering i alle tabeller, som i Excel (ønske 03.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Klik på en kolonneoverskrift åbner en menu: *Sortér fra A til Å* og *Sortér fra Å til A* (tal: mindste/største, datoer: ældste/nyeste), tekstfilter (indeholder), afkrydsningsliste med søgning og *(Markér alle)*, *Ryd filter fra "…"*, OK og Annuller | Opfyldt **[T]** | `ColumnMenu.tsx` og `lib/columnFilter.ts` (`columnFilter.test.ts`), `test/columnMenu.ts` bruges i `rendered.test.tsx` |
| Afkrydsningslisten viser kun de værdier, de andre kolonners filtre efterlader; tomme celler hedder *(Tomme)*; datoer grupperes pr. år; celler med flere værdier (koblinger, tags, personer) kan vælges hver for sig | Opfyldt **[T]** | `columnFilter.test.ts`, `rendered.test.tsx` (arbejdsordrer, dokumenter) |
| Samme menu i alle tabeller: arbejdsordrer, posteringer, faste udgifter, budget, lån, forslag til kategorier, importforhåndsvisning, økonomioverblik, detaljer for en periode, dokumenter, kommunikation, lister (også træet, hvor søskende sorteres), genstande, bygningsdele, husdyr, udlån, arkiv, gaver, fejl og mangler, arbejdsordrer på en genstand, biler og deres omkostninger, forsikring, pension, testamenter, opgaver, helbred, opskrifter, AI-loggen og tidslinjens tabel | Opfyldt | Den gamle `useSort` og filterrækken under overskrifterne er fjernet |
| Rullelister over tabellerne, som nu er kolonnefiltre, er fjernet (fx status, mål, år og pris på arbejdsordrer; type og kategori på posteringer; kilde og kobling på dokumenter) | Opfyldt **[T]** | Filtre på noget, der ikke er en kolonne (periode, person, importkø, filtype), er bevaret |
| Undtagelser: redigeringstabeller (ingredienser i en opskrift, forslag fra en kvittering) og kategoritræet i *Detaljer*, der bruges til at vælge kategorier | Bevidst | Rækkefølgen er en del af indholdet, eller tabellen er en formular |

## Personer, konto og komponent på posteringer (ønske 03.12.2026, migration 0025)

| Krav | Status | Bevis |
| --- | --- | --- |
| En postering kan knyttes til en eller flere personer og/eller en husstand, i en egen kolonne *Personer* under *Økonomi › Posteringer* | Opfyldt **[T]** | `transactionParties.test.ts` (sæt, erstat, audit, arkiverede afvises), `rendered.test.tsx` (dialog, chips i kolonnen) |
| Kolonnen *Konto* viser, hvilken konto posteringen er fra (kan sorteres) | Opfyldt **[T]** | `rendered.test.tsx` |
| Kolonnen *Komponent* knytter en udgift til en genstand eller komponent ("Printer › Dyse") | Opfyldt **[T]** | `setTransactionItem` (gemmes som `transaction_link` med typen `item`; andre koblinger røres ikke), `transactionParties.test.ts`, `rendered.test.tsx` |
| Filter på personer og husstand (og "Ingen") på posteringslisten, tidslinjen på Overblik og detaljevisningen for en periode | Opfyldt **[T]** | `partySql` i `listTransactions`, `flowBreakdown` og `timelineData` (`filters.partyIds`; Udgifter, Indtægter, Netto og Kategori), `timeline.test.tsx` (filteret følger med til `/okonomi/detaljer?…&personer=…`) |

- **Migration 0025** (`docs/spec/schema-0025.sql`, foreslået i denne PR; 0017 er stadig reserveret): tabellen `transaction_person` og `bank_transaction.household_id`. Den hed først 0024, men det nummer gik til navngivning af dokumenter (#28).
- Der er ingen arv mellem husstand og personer: filtrerer man på en person, kommer posteringer, der kun er markeret med husstanden, ikke med. Vælg både personen og husstanden for at se begge.

## Detaljer for en måned i tidslinjen (ønske 03.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Klik (eller Enter) på en måned i tidslinjen på Overblik åbner en ny visning med Tilbage | Opfyldt **[T]** | `timeline.test.tsx` (klik og Enter giver `/okonomi/detaljer?fra=…&til=…`, kontofilteret følger med), `financeDetail.test.tsx` (Tilbage) |
| Udgifter og indtægter kan slås til og fra; nøgletal for udgifter, indtægter og netto | Opfyldt **[T]** | `financeDetail.test.tsx` |
| Grupperet pr. overkategori med underkategorier (fold ud), andel, antal og beløb | Opfyldt **[T]** | `flowBreakdown` i `financeBreakdown.test.ts` (samme regler som `monthlyFlow`: overførsler tæller ikke, refusion trækker fra, uden kategori efter fortegn) |
| Kategorier vælges hver for sig for udgifter og indtægter (fx kun Forsikringer og Lån / kun Børnepenge) | Opfyldt **[T]** | Flueben pr. kategori; en valgt overkategori tager underkategorierne med; valget står i adressen |
| Liste over posteringerne med søgning og sortering, forrige/næste måned og "Alle perioder" | Opfyldt **[T]** | `financeDetail.test.tsx`; visningen kan også åbnes fra *Økonomi › Overblik* |

## Navngivning af dokumenter (ønske 03.12.2026, migration 0024)

| Krav | Status | Bevis |
| --- | --- | --- |
| Fast nummer pr. dokument (`D00042`), tildelt ved import, unikt og søgbart | Opfyldt **[T]** | `docnaming.test.ts` (import, dublet beholder nummer, unikt indeks, søgning, migration nummererer eksisterende i importrækkefølge) |
| Arkivnavn `ÅÅÅÅMMDD_D00042_Område-Type_Beskrivelse.ext` ud fra dato og første kobling | Opfyldt **[T]** | Eksempler fra bolig, inventar, mangel, bil, forsikring, lån, bank, opskrift og ukategoriseret; navnet følger kobling og dato |
| Uden æ, ø og å; faste regler for forkortelse og længde | Opfyldt **[T]** | `toAscii`, `shortDescription` (fyldord, forkortelser, 4 ord, 30 tegn), højst 100 tegn, CPR- og kontonumre fjernes |
| GDPR-markering `-P`/`-F` | Opfyldt **[T]** | Fra koblinger, bankimport og CPR/kontonumre i teksten; strengeste vinder; brugeren kan hæve den; `-F` uden beskrivelse |
| Navnet bruges overalt | Opfyldt **[T]** | Indbakkens `importeret/` (`documents2.test.ts`), eksport med kollisioner og bekræftelse af `-F`, dokumentliste med filter og søgning (`rendered.test.tsx`), telefon-download, forsikringsrapport, AI (nummer og markering) |
| `bilag/` uændret | Opfyldt | Brugerens valg 03.12.2026; se AFVIGELSER F63 |

## Ønske 01.12.2026: Mac-udgave (fase 7 punkt 7, macOS-delen)

| Krav | Status | Bevis |
| --- | --- | --- |
| CI bygger en `.dmg` til macOS med `ppm-mcp` til platformen | Opfyldt | CI-jobbet `build-macos` (arm64 på `macos-latest`, x64 på `macos-15-intel`), artefakterne `ppm-macos-arm64-dmg` og `ppm-macos-x64-dmg` (F67) |
| `ppm-mcp` røgtestes på macOS | Opfyldt | `smoke.mjs` mod den byggede binær og mod den, der ligger i `PPM.app` |
| Mobiladgang genkender routeren på macOS | Opfyldt **[T]** | `parseMacGateway` i `network.test.ts` |
| Pakkestørrelse og opstartstid | Delvist | Størrelsen skrives i CI-loggen (`ls -l` på `.dmg`); opstartstid er ikke målt, fordi der ikke er E2E på macOS |
| Linux `.deb`/AppImage med `ppm-mcp` i `PATH` | Ikke påbegyndt | Uden for dette ønske |

## Fortryd sletning (ønske 03.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| Ctrl+Z fortryder en sletning i hele programmet | Opfyldt **[T]** | `UndoToast` lytter på Ctrl+Z/Cmd+Z; `apps/desktop/test/undo.test.tsx` |
| Ctrl+Z i tekstfelter bevarer feltets egen fortryd | Opfyldt **[T]** | `isTextField`; samme test |
| Alt bringes tilbage, også koblinger, bilag og følgeændringer | Opfyldt **[T]** | Undo-journal i core (`db/journal.ts`, `repo/undo.ts`) registrerer rækker før sletning (også ON DELETE CASCADE) og ændringer i samme handling; `packages/core/test/undo.test.ts` (permanent sletning af genstand med komponenter, bilag, personer, ikon, udlån, opgave og arbejdsordre; arkivering; dækning; henvendelse med bilag; layout) |
| Besked med *Fortryd* efter sletning | Opfyldt **[T]** | Beskeden navngiver posten, fx "Printer" og 2 til er slettet |

Hver gemning via React Query er én handling. Kun handlinger, der sletter eller arkiverer, kan fortrydes (højst 20 i træk pr. bruger, så længe arkivet er åbent). Fortrydelsen auditeres som `create`/`restore`/`update`, og søgeindekset opdateres. Filer i arkivet slettes aldrig ved sletning, så de skal ikke gendannes.

## Åbn originalt dokument og Vis i Stifinder (ønske 03.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| *Åbn originalt dokument* og *Vis i Stifinder* i dokumentlisten | Opfyldt **[T]** | `rendered.test.tsx` ("documents open in their default program …"); kommandoerne `open_file`/`reveal_file` |
| Samme muligheder under *Bilag* på en post (fx komponent) | Opfyldt **[T]** | Ikonknapper på hver bilagslinje og i forhåndsvisningen; samme test |
| Kun filer i arkivet, kun dokumenttyper åbnes | Opfyldt **[T]** | `files::openable`/`revealable` med scope-tjek og liste over tilladte filtyper (`open_and_reveal_respect_scope_and_type`) |

## Kategorier som træ med filtre og sortering (ønske 03.12.2026)

| Krav | Status | Bevis |
| --- | --- | --- |
| *Lister › Økonomikategorier* viser hver underkategori lige under sin overkategori, indrykket, i alle niveauer | Opfyldt **[T]** | `treeOrder` i core, `masterListRows("category")` (`tree.test.ts`), `rendered.test.tsx` |
| Sortering på hver kolonne (klik på overskriften, klik igen for omvendt), som bevarer træet ved at sortere søskende | Opfyldt **[T]** | `tree.test.ts`, `rendered.test.tsx` |
| Filterfelt under hver kolonne; overkategorier til et match vises nedtonet, så træet kan læses | Opfyldt **[T]** | `tree.test.ts`, `rendered.test.tsx` |
| "Vis som træ" kan slås fra for en flad liste, der sorteres på tværs af niveauer | Opfyldt **[T]** | `rendered.test.tsx`. Sortering og kolonnefiltre gælder også de andre lister, og kontakter bruger samme træ |

## Kommunikation (ønske 01.12.2026, migration 0020)

| Krav | Status | Bevis |
| --- | --- | --- |
| Fanen Kommunikation med sager mod offentlige og private instanser (udredning, kommune, jobsøgning, arbejdsplads, skole, PPR, bank, reklamation m.fl.) | Opfyldt **[T]** | `communication.test.ts`, `rendered.test.tsx` (side, liste, filtre, detalje) |
| Flere kontakter pr. sag med rolle | Opfyldt **[T]** | `caseContacts`/`addCaseContact`; filtrering på instans finder også sager med kontakter under den |
| Kontakter i flere niveauer (sagsbehandler under kommune) | Opfyldt **[T]** | `contact.parent_id`, cykler afvises, træ i *Lister › Kontakter* og stier i rullelister |
| Log over henvendelser med bilag | Opfyldt **[T]** | Retning, kanal, kontakt, emne, referat; bilag via `document_link`; modtaget svar genåbner en afventende sag |
| Kobling til Overblik og tidslinje | Opfyldt **[T]** | Begivenhedstypen `communication` i `timelineEvents` (kalender, tidslinje og PR #19's datakilde `events.communication`), panel på Overblik med frister og afventende sager |
| Private sager | Opfyldt **[T]** | Skjult for andre brugere i liste, tidslinje, Overblik og søgning (F60) |

## Fase 1: kriterier

| # | Status | Bemærkning |
| --- | --- | --- |
| 1 | Opfyldt | Alle kommandoer virker lokalt og i CI. `pnpm mcp` afslutter med en forklaring og exit-kode 2 (spec 01). |
| 2–4 | Opfyldt **[T]** | Arkiv, migrationer og lås (`archive.test.ts`) |
| 5 | Opfyldt | Brugere, personer og PIN (core-tests og E2E) |
| 6 | Opfyldt **[T]** | Hash og dubletter (`repo.test.ts`) |
| 7 | Opfyldt **[T]** | Alle 8 eksempler i eksempeltabellen fra spec 04 og flere andre (`recurrence.test.ts`) |
| 8 | Opfyldt **[T]** | Audit og søgning ved oprettelse, ændring, arkivering, gendannelse og sletning af links. `pin_hash` står aldrig i auditloggen (`modules.test.ts`). |
| 9 | Opfyldt **[T]** | Backup og gendannelse (`backup.test.ts`) |
| 10 | Opfyldt | `pnpm seed` (CI-røgtest) |

## Fase 2: kriterier

| # | Kriterium | Status | Bevis |
| --- | --- | --- | --- |
| 1 | Bolig og inventar **[T]** | Opfyldt | CRUD (arkivering i stedet for sletning), fotos og kvittering, forslag til reklamationsret, automatiske opgaver (`modules.test.ts`). E2E: ny genstand med forslag. |
| 2 | Arbejdsordrer **[T]** | Opfyldt | Statusflow med tidslinje, noter (søgbare), bilag med roller, historik og km-stand fra arbejdsordre. Skadesag ved skade. |
| 3 | Bil **[T]** | Opfyldt | Km-stand, skabelonforslag og driftsomkostninger pr. år |
| 4 | Økonomi **[T]** | Opfyldt | `sparkron` og `generic` med forhåndsvisning. Anden import giver 0 nye rækker. Windows-1252 og danske beløb. Regler og lærte regler, budget mod faktisk forbrug og faste udgifter (`finance.test.ts`). |
| 5 | Forsikring **[T]** | Opfyldt | Dækning (også via bolig), advarsel om underforsikring, normaliseret præmie og automatisk opgave ved fornyelse |
| 6 | Forsikringsrapport **[T]** | Opfyldt | Antal og totalsum, filtre, fotos og kvitteringer som bilag (`documents2.test.ts`). E2E: rapporten gemmes i `eksport/`. |
| 7 | Helbred **[T]** | Opfyldt | Seks faner, graf over målinger, privat synlighed og automatiske opgaver |
| 8 | Dokumenter **[T]** | Opfyldt | Tekstudtræk (PDF og eml), liste med filtre, forhåndsvisning (pdf.js), importkø og kobling. Overvåget indbakke testet med falsk ur. E2E i den rigtige app. |
| 9 | Overblik **[T]** | Opfyldt | Alle 7 sektioner med hurtighandlinger. Fortolkning i AFVIGELSER F4–F6. |
| 10 | Global søgning | Opfyldt | Ctrl+K, grupperet pr. modul (E2E) |
| 11 | Eksport **[T]** | Opfyldt | CSV, JSON, alt som JSON og ICS uden noter og med neutrale helbredstitler |
| 12 | Tastatur | Delvist verificeret | Alle handlinger er knapper og felter. Tabelrækker kan fokuseres og vælges med Enter. Dialoger lukkes med Escape, og fokus vender tilbage. Der er ingen automatiseret test af hele forløbet kun med tastatur. |
| 13 | Filadgang **[T]** | Opfyldt | Rust-tests gennem samme funktioner som kommandoerne: uden for scope, `..`, `ATTACH`, `VACUUM INTO` uden for arkivet, database uden for scope og config-sti, der ikke er valgt i en dialog. Desuden E2E gennem rigtig IPC (fase 1). |
| 14 | Appens database-driver **[T]** | Opfyldt | Rust-tests: transaktion over flere kald (rollback og commit, isolation fra anden forbindelse), FTS5 med æøå, parametertyper og `VACUUM INTO` |
| 15 | Streaming backup | Opfyldt | 500 MB bilag, se målingerne nedenfor |
| 16 | Låsen fjernes ved lukning | Opfyldt | Verificeret i den rigtige app ved at lukke vinduet via en window manager (`wmctrl -c`). `.lock` er væk bagefter. |

## Fase 2b: kriterier

| # | Kriterium | Status | Bevis |
| --- | --- | --- | --- |
| 1 | Migration 0002 **[T]** | Opfyldt | `0002_meal_plan.sql` er en uændret kopi af `docs/spec/schema-0002.sql`. `pnpm gen:check` sammenligner nu både 0001 og 0002 med specifikationen. Et arkiv på `schemaVersion 1` med `ai.modules` uden `food` opgraderes til 2, og `food` sættes. En anden kørsel ændrer intet. Nye arkiver får `food.meals` og `food.default_servings` (`food.test.ts`, `archive.test.ts`). |
| 2 | Opskrifter **[T]** | Opfyldt | CRUD med ingredienstabel, tags, pris, foto og allergener. Arkivering i stedet for sletning. Ingredienslisten erstattes i én transaktion, og hver sletning og indsættelse af en ingrediensrække får sin egen auditlinje. En fejl ruller hele ændringen tilbage. Søgning finder opskriften på ingrediensnavne efter udskiftningen. |
| 3 | Ingrediens-parser **[T]** | Opfyldt | Alle 7 eksempler fra spec 05 samt hele enhedstabellen, brøker (`1/2`, `½`, `1½`), `500g` og noter efter komma |
| 4 | Uge **[T]** | Opfyldt | ISO-uger (også uge 53 og årsskifte), retter og frie titler, flyt, *Kopiér sidste uge* (uden dubletter), anslået pris (`pris × portioner / servings`, retter uden pris tælles for sig) og budget for ugen (månedsbudget for "Mad og dagligvarer" og underkategorier / dage × 7, også når ugen går over to måneder) og faktisk forbrug |
| 5 | Allergi-advarsler **[T]** | Opfyldt | Markerede og udledte allergener matches mod `health_allergy` uden forskel på store og små bogstaver. Privat helbred vises som "Allergi hos et husstandsmedlem (privat)" uden navn, stof og allergen-nøgle. Ejeren af de private data ser navn og stof. |
| 6 | Indkøbsliste **[T]** | Opfyldt | Skalering, g/kg og ml/dl/l lægges sammen (vises som kg/l fra 1000), varer uden mængde ("salt og peber (3 retter)"), ny generering bevarer manuelle varer, afkrydsning og en afdeling, brugeren har valgt. Gruppering i afdelinger, sletning med audit og kopiér som tekst. |
| 7 | Open Planner **[T]** | Opfyldt | Import af `fixtures/open-planner/v1.json` (ingredienser som liste og tekst, ret uden ingredienser, relativ billedsti afvist med besked) og `v2.json` (indlejret PNG som `document`, opdatering via `source_ref`, ændrede retter kan vælges fra). Eksport af version 2 med indlejrede fotos, som kan importeres igen uden ændringer. Ugyldige filer, mere end 200 retter og over 50 MB afvises. |
| 8 | Startkatalog **[T]** | Opfyldt | "Tilføj startkatalog" opretter de 40 retter fra `templates/da/retter.json` én gang (`source = 'template'`). Tilbuddet kan afvises. En senere Open Planner-import udfylder de samme opskrifter i stedet for at lave dubletter. |
| 9 | Visuel stil **[T]** | Opfyldt | `lucide-react` 0.468 (ISC). Ikoner i menu, sidehoveder, lister (opgaver på overblikket, dokumenter med filtypeikon), søgeresultater og status-badges (forfalden, i dag, mangler, allergi med ikon og tekst). Farvetokens pr. modul i lyst og mørkt tema. Nøgletalskort, der fører til sektionen, vandrette søjler for budget og forbrug (rød og med teksten "over budget"), graf over 6 måneders forbrug og tomme tilstande med ikon, sætning og primær handling. Tests: kontrast ≥ 4,5:1 for alle tekstpar og modultokens i begge temaer (`contrast.test.ts`). Alle 12 sider renderes med et rigtigt arkiv, og hver knap uden tekst skal have `aria-label` og `title`, og grafer skal have en tekstlig opsummering (`rendered.test.tsx`). Testen fejler, hvis `aria-label` fjernes fra ikonknapperne (afprøvet). |
| 10 | Søgning og overblik | Opfyldt | Ctrl+K finder opskrifter (gruppen "Madplan") og åbner dem. Overblikket viser dagens og morgendagens ret med allergi-advarsel (E2E og `rendered.test.tsx`). |

### E2E for fase 2b i den rigtige app (tauri-driver og WebKitWebDriver i Xvfb)

`apps/desktop/e2e/phase2b.mjs` mod release-builden og et nyt seed-arkiv. Alle 19 trin bestod: login, menu med ikoner (Madplan mellem Økonomi og Forsikring), 4 nøgletalskort, graf over 6 måneders forbrug, madplankort på overblikket, nøgletalskort flytter fokus til sektionen, ugevisning, allergi-advarsel ved rejer, anslået pris, budget for ugen, fri titel via dialog, *Kopiér sidste uge*, indkøbsliste, varer uden mængde, opskrift med ingredienstabel, Ctrl+K finder en opskrift, søgeresultatet åbner opskriften og 0 ikonknapper uden `aria-label`/`title` på den levende side. Skærmbilleder af Overblik, Madplan (uge, opskrifter og indkøbsliste) og søgning er gennemset.

Fundet og rettet under E2E:

- Faner skiftede ikke, når URL'en ændrede sig på en side, der allerede var åben (fx "Lav indkøbsliste" eller et søgeresultat). `Tabs` kan nu styres udefra.
- Opskriftsfotos stod i Dokumenter som "uden kobling" og lå i importkøen for evigt, fordi `document_link` ikke kan pege på `recipe`. Et foto, som en opskrift bruger, tæller nu som en kobling (F17).
- "Grøntsagsbouillon" blev gættet som Frugt og grønt. Nu Kolonial.
- Allergi-badgen løb ud over retkortet.

## Fase 3: kriterier

| # | Kriterium | Status | Bevis |
| --- | --- | --- | --- |
| 1 | `ppm-mcp` starter og svarer med `instructions` | Opfyldt | Instruktionerne er 379 tegn (`server.test.ts`). `ppm-mcp --archive <sti>`, eller uden `--archive` med stien fra appens `config.json`. Serveren tager ingen lås og kører ingen migrationer. |
| 2 | Alle værktøjer korrekte mod seed-arkivet **[T]** | Opfyldt | Alle 14 værktøjer er testet mod seed-arkivet, også `overview`, `meal_plan` og `recipes` (`ai.test.ts`) |
| 3 | Filtrering af moduler og privat helbred **[T]** | Opfyldt | Moduler, der er slået fra, giver fejlteksten fra spec 06. `search`, `get`, `list`, `document`, `health` og allergi-advarslerne i `meal_plan` filtreres. Advarslerne vises kun, når `health` er delt, og private personer maskeres. Et dokument kræver `documents` og et delt modul blandt koblingerne. |
| 4 | Hvert kald logges **[T]** | Opfyldt | `ai_access_log` med værktøj, argumenter, returnerede `{type,id}`, klientens navn fra `initialize`, `as_user_id` og `denied_reason` (også ved ukendte værktøjer og ugyldige argumenter, fordi valideringen sker i core) |
| 5 | `propose` **[T]** | Opfyldt | Én kladdegruppe pr. kald. Ugyldige data afvises med operationens indeks, og intet gemmes. `$n`-referencer virker (opskrift og planlægning, genstand og kvittering). `file_path` uden for de tilladte mapper og `..` afvises. |
| 6 | MCP skriver ikke til andre tabeller **[T]** | Opfyldt | En test sammenligner alle tabeller undtagen `ai_draft` og `ai_access_log` og filerne i `bilag/` før og efter 9 læsekald og et `propose` med fil. Kun `indbakke/ai/<gruppe>-<n>.pdf` er ny. |
| 7 | AI-indbakken **[T]** | Opfyldt | Godkend alle (via `ai_draft` i audit), godkend valgte, redigér (valideres med samme skema), afvis alle (filer i `indbakke/ai/` slettes), advarsel om konflikt med bekræftelse, og fuld tilbagerulning med `failed` og fejltekst. `attach_document` importerer filen ved godkendelse. Desuden en renderet UI-test, der godkender via knappen. |
| 8 | Få tokens **[T]** | Opfyldt | 14 værktøjer, beskrivelser på højst 160 tegn, ingen `description` på felter, `tools/list` på 4.311 tegn, `overview` på 1.125 tegn for seed-arkivet, ingen `null`/tomme felter i svar og `ref` på 8 tegn i alle værktøjer (`ai.test.ts`, `server.test.ts`) |
| 9 | Færdigpakket | Delvist | `ppm.mcpb` bygges i CI (artefakt `ppm-mcpb`). Claude Code-plugin og marketplace ligger i repoet. Indstillingssiden viser knap og kommandoer for de tre kanaler og datoen for seneste verifikation. **Claude Code: afprøvet** med en rigtig klient (`claude plugin validate .` bestod; `marketplace add` og `plugin install ppm@ppm` i en ren profil; `claude mcp list` viser `plugin:ppm:ppm: ppm-mcp – ✓ Connected`). **Claude Desktop: afprøvet af brugeren på Windows 25.11.2026** (forbindelse og værktøjskald virker). Formatet er kontrolleret mod MCPB `MANIFEST.md` (version 0.3), og E2E viser, at knappen bygger en gyldig `ppm.mcpb`. **Codex: ikke afprøvet og ikke verificeret.** OpenAIs dokumentation kunne ikke hentes fra dette miljø, og installation af Codex-CLI'en blev afvist. |
| 10 | `ppm-mcp.exe` uden Node og i `PATH` | Opfyldt | CI-kørsel 45568056010: Windows-installeren er installeret lydløst. `ppm-mcp.exe` ligger i `%LOCALAPPDATA%\PPM\resources\mcp`, og den mappe står i brugerens `PATH`. `ppm-mcp.exe --version` virker, og MCP-røgtesten mod et seed-arkiv giver 14 værktøjer, `tools/list` på 4.311 tegn og `overview` på 1.125 tegn. Efter lydløs afinstallation er mappen fjernet fra `PATH`. Binæren er en Node SEA og bruger ikke en installeret Node. På Linux er den testet uden Node i `PATH`. |

### E2E for fase 3 i den rigtige app

`apps/desktop/e2e/phase3.mjs`: alle 12 trin bestod. Appen kører med arkivet åbent, mens en rigtig MCP-klient bruger den byggede binær (`overview` og `propose` med genstand, kvittering fra `Downloads` via `$1`, opskrift og planlægning via `$3`). AI-indbakken viser gruppen, og menuen viser antallet. Operationer kan foldes ud, og *Godkend alle* opretter genstanden og retten. Loggen viser klientens kald, og *Installér i Claude Desktop* bygger `ppm.mcpb`.

Fundet og rettet under E2E: typenavne stod på engelsk i AI-indbakken ("item", "recipe"). Nu på dansk, og ingredienser vises som korte linjer.

## Mobil (iPhone) på det lokale netværk (ønske 26.11.2026)

PPM kan bruges fra iPhone som en app på hjemmeskærmen, når telefonen er på samme wifi som computeren. Intet går via internettet eller en sky.

- **Server:** `ppm-mcp serve` (samme selvstændige binær som AI-forbindelsen, så installeren ikke får en ekstra Node-runtime). Appen starter den fra Indstillinger → *Mobil (iPhone)* og stopper den ved lukning eller *Slå fra*; valget huskes (`mobile.enabled`). Kun forbindelser fra lokale adresser (10/8, 172.16/12, 192.168/16, link-local, loopback) accepteres.
- **HTTPS med egen CA:** computeren laver sin egen lille certifikatudsteder (node-forge 1.4.3, BSD-3-Clause) og et servercertifikat for sine LAN-adresser (SHA-256, RSA 2048, SAN, serverAuth, 800 dage, som iOS kræver). CA'en installeres én gang på iPhone via en QR-kode og en vejledningsside på en HTTP-port, der kun udleverer CA'en. Nøglerne ligger i appens konfigurationsmappe (`ppm/mobile`), ikke i arkivet. Et nyt servercertifikat laves, når IP-adressen skifter; CA'en bevares.
- **Parring:** en 6-tegns kode (gyldig 10 minutter, annulleres efter 5 forkerte forsøg) giver telefonen en nøgle. Kun SHA-256-hashes gemmes (`mobile.pairing`, `mobile.devices`). Telefonen handler som den bruger, der lavede koden; parrede telefoner kan fjernes.
- **Mobilappen** (React, 64 KB gzip, `apps/desktop/mobile`, bygges til `resources/mobile`): Overblik (forfaldne og kommende opgaver med *udført*, udløber snart, dagens og morgendagens ret, udlånt med *afleveret*), Kalender (dagsliste), Mad (ugens madplan og indkøbsliste med afkrydsning), Ting (genstande med fotos, fakta og bilag), Søg, og kameraknap til kvitteringer og fotos (lander i Dokumenter eller på genstanden). Fuld skærm fra hjemmeskærmen, iOS-ikon, mørk tilstand, safe areas.
- **Dagbog (0.26.0, F83, migration 0034):** `diary_entry`, `diary_link`; `createDiaryEntry`, `updateDiaryEntry`, `listDiary` i core; *Kommunikation › Dagbog*, fanen *Dagbog*, mobil (`/api/diary`). Tests: `diary.test.ts`, `mobile.test.ts`, `e2e/mobile.ts` (17/17), `e2e/diary.mjs`.
- **Sager som omdrejningspunkt (0.25.0, F82, migration 0033):** `comm_case_link`; `startInsuranceCase`, `startLinkedCase`, `casesFor`, `caseLinks` i core; fanen *Sager*, *Start forsikringssag* og *Hører til*. Tests: `caseLinks.test.ts`, `e2e/cases.mjs`.
- **Lagerstatus (0.23.0, F81, migration 0032):** `stockList`, `checkStock`, `setStockStatus` i core; fanen *Lagerstatus* (desktop) og *Ting › Lagerstatus* (mobil, `/api/stock`). Tests: `stock.test.ts`, `mobile.test.ts`, `e2e/mobile.ts` (16/16), `e2e/stockstatus.mjs`.
- **Forbrugsvarer (0.22.0, F80, migration 0031):** `item.consumable`, `item.unit`, `stock_movement`; `adjustStock`/`setStockCount`/`stockMovementsFor` i core; fanen *Lager*. Tests: `stock.test.ts`, `e2e/consumables.mjs`.
- **Opbevaring under rum (0.21.0, F79, migration 0030):** `location.kind` + `parent_id`; `locationPaths`/`locationTree` i core; tekstlisten `storage_kind`. Tests: `storage.test.ts` og `e2e/storage.mjs`.
- **Fast detaljepanel (0.20.0):** `.split > .detail` er sticky både foroven og i højre side; `lib/detailPanel.ts` husker det sidst lukkede panel pr. side, og *Detaljepanel* i statuslinjen åbner/lukker det. Test: `e2e/sticky.mjs`.
- **Privat med udløbsdato (0.19.0, F78, migration 0029):** `private_user_id` og `private_until` på genstande og gaver; `hiddenFor` i core bruges af lister, søgning, Overblik, kalender, forsikringsrapport, mobil og MCP. Tests: `privacy.test.ts` i core, `mobile.test.ts` i mcp-server og `e2e/privacy.mjs` (desktop: Anna markerer, Bo ser den ikke).
- **Billeder ved ny genstand og ret personer (0.17.0, F77):** *Ny genstand* kan tage billeder (kamera eller fotobibliotek), som sendes til genstanden, når den er oprettet. Personer uden for husstanden kan rettes (navn, relation, noter) fra *Folk*. Tests: `gifts.test.ts` (`updateOutsidePerson`), `mobile.test.ts` i mcp-server (PATCH, husstanden afvises) og `e2e/mobile.ts` (15/15, bl.a. *Person rettet fra telefonen* og *Ny genstand oprettet med billede*).
- **Privatliv:** helbred vises ikke på telefonen (kalender, opgaver, søgning), og dokumenter koblet til helbredsdata kan ikke hentes.
- **Tests:** `mobile.test.ts` i core (parring, nøgler, LAN-adresser), `mobile.test.ts` i mcp-server (rigtig HTTPS mod demoarkivet: certifikatets egenskaber, parring, overblik, udført, kalender, indkøb, madplan, søgning, upload, helbredsspærring, HTTP-porten), `rendered.test.tsx` (Indstillinger → Mobil). E2E: `e2e/mobile.ts` (iPhone-visning i Chromium mod rigtig server, 9/9) og `e2e/mobile-desktop.mjs` (den rigtige app starter og stopper serveren, 6/6). Selve iPhone (Safari, certifikatinstallation, hjemmeskærm) er **ikke** afprøvet; det kræver en rigtig iPhone.

## Ønske 01.12.2026: ikoner med farve på poster i listerne

- Ingen migration: ikonet gemmes i `setting` under `record_icon:<type>:<id>` som `{"icon","color"}` (AFVIGELSER F56). Core (`recordIcons.ts`) validerer type, ikon (Lucide-ikoner med danske navne) og farve (`#rrggbb`), auditlogger og sletter ikonet, når en genstand slettes helt.
- Formularerne for genstande, bygningsdele, husdyr, biler, policer, rum, boliger, kontakter, personer, husstande, konti, betalingskanaler og kategorier har *Ikon i listen*: et gitter af ikoner, 9 færdige farver, *Temaets farve* og *Egen farve*. *Intet ikon* går tilbage til standarden.
- Ikonet erstatter modulets ikon og postens foto i rækken (Bolig og inventar, komponenter, træet, Bil, Forsikring, Udlån). *Lister* viser nu et ikon foran navnet i alle postlister.
- Tests: `recordIcons.test.ts` (sæt, ret, fjern med audit, validering, slet helt), `rendered.test.tsx` "record icons: …".

## Ønske 03.12.2026: flere ikoner og søgning i ikonvælgeren

- 275 Lucide-ikoner (før 66) i 15 grupper: Hjem og bolig, Køkken og mad, Teknik og elektronik, Værktøj og vedligehold, Energi og forsyning, Have og natur, Køretøjer og transport, Rejser og fritid, Hobby og sport, Tøj og personligt, Dyr, Personer og kontakter, Økonomi, Sundhed og forsikring samt Dokumenter og andet. Alle tidligere ikonnavne er bevaret, så gemte ikoner virker uændret.
- Vælgeren har et søgefelt. `searchRecordIcons` i core matcher hvert ord mod ikonets danske navn, ekstra søgeord (fx *benzin* → brændstof), gruppen og Lucide-navnet. Grupperne vises med overskrift, og listen ruller.
- Tests: `recordIcons.test.ts` (gamle navne findes, hvert ikon i præcis én gruppe, unikke navne, søgning), `rendered.test.tsx` "record icons: …" (grupper, søgning, ingen træf).
## Ønske 01.12.2026: pension og testamente (migration 0021)

- **Migration 0021** (`docs/spec/schema-0021.sql`, foreslået i denne PR): tabellerne `pension` og `testament`, og `document_link` genopbygges, så begge kan få bilag. Nummeret er valgt, så det ikke støder sammen med 0015–0020 fra andre åbne ændringer; listen over bilagsmål tager også `comm_case` og `comm_entry` fra 0020 med (F62).
- **Økonomi › Pension:** ordninger med ejer, type, selskab, depotværdi pr. dato, indbetaling og forventet udbetaling pr. måned, udbetaling fra (alder eller dato, år beregnes ud fra fødselsåret), dækninger ved død, tab af erhvervsevne og kritisk sygdom og begunstigede. Øverst summer, og en tabel pr. person, når flere har ordninger. En værdi over et år gammel markeres. Detaljen har *Oplysninger* og *Bilag* (fx PDF fra PensionsInfo).
- **Økonomi › Testamente:** testamenter, gensidige testamenter, ægtepagter og fremtidsfuldmagter med form, personer, underskriftsdato, registrering i Centralregistret, hvor originalen ligger, advokat, bobestyrer, arvinger, næste gennemgang og tilbagekaldelse. Status er *Gældende*, *Gennemgå* eller *Tilbagekaldt*. Detaljen har *Oplysninger* og *Bilag*.
- Søgning, dokumentlisten (filtrér på kobling *Pension* og *Testamente*), MCP (`finance` med `kind: "pensions"` og `"testaments"`, `list`, `propose`). Demoarkivet har tre syntetiske ordninger og et gensidigt testamente.
- Tests: `pension.test.ts` (migration og bevarede bilag, summer pr. person, gammel værdi, udbetalingsår, validering, søgning, testamentestatus og bilag), `ai.test.ts` (finance pensions/testaments), `rendered.test.tsx` "Økonomi › Pension …" og "Økonomi › Testamente …".
## Ønske 01.12.2026: fejl og mangler på komponenter (migration 0023)

- **Migration 0023** (`docs/spec/schema-0023.sql`, foreslået i denne ændring): tabellen `defect` med genstand eller komponent, titel, beskrivelse, alvor, status, fundet- og udbedringsdato, arbejdsordre, reklamationsdato og forsikringsskade. `document_link` genopbygges med `defect` (og typerne fra 0020 og 0021, så genopbygningen ikke fjerner dem). Nummeret er valgt, så det ikke støder sammen med 0015–0022 fra andre åbne ændringer.
- **Fanen Fejl og mangler** på genstanden viser genstandens og komponenternes fejl (mærket "på …"), åbne og alvorlige først, med *Vis lukkede*, *Ny fejl eller mangel*, *Opret arbejdsordre* og reklamationsstatus. En fejl åbnes i en dialog med *Fotos og bilag*. Komponenterne har "Fejl …" og et mærke med antallet af åbne fejl.
- Core: `defectsForItem`, `openDefectCounts`, `defectsForWorkOrder` og `createWorkOrderForDefect`; udbedringsdatoen sættes og ryddes med status. Søgning, MCP `list` og `propose` kender `defect`. Demoarkivet har to syntetiske fejl.
- Tests: `defects.test.ts` (migration, rækkefølge, stier, reklamation, datoregler, arbejdsordre, bilag) og `rendered.test.tsx` "defects on components …".

## Ønske 27.11.2026: arkivér med årsag, Arkiv og slet helt (migration 0013)

- **Migration 0013** (`docs/spec/schema-0013.sql`, merget i PR #6): `item.disposal_kind` (givet væk, givet til, solgt, smidt ud, andet), `disposal_date`, `disposal_price_minor`, `disposal_person_id` og `disposal_note`.
- **Arkivér …** på genstanden og i værktøjslinjen for valgte genstande åbner en dialog: *Givet væk*, *Givet til* (en person, også uden for husstanden, og eventuelt *Registrér også som gave*), *Solgt* (pris og eventuelt køber), *Smidt ud*, *Andet*, *Bare arkivér* og *Slet helt*. Komponenter arkiveres med og får samme årsag og dato.
- **Bolig og inventar › Arkiv:** alle arkiverede genstande med årsag, dato, person og pris, søgning (navn, mærke, model, kategori, note og person), filter på årsag og "Solgt for i alt". *Gendan* gendanner genstanden og de komponenter, der blev arkiveret med den, og rydder årsagen.
- **Slet helt** er den eneste valgmulighed, der fjerner noget permanent, og kræver, at man skriver "slet". Dialogen viser, hvor mange bilag, arbejdsordrer, udlån og gaver der berøres. Koblinger og søgeindeks slettes, udlån og gaver beholder navnet, arbejdsordrer og opgaver beholdes uden genstand (opgaverne arkiveres), og selve bilagsfilerne bliver i arkivet. Komponenter slettes med eller bliver selvstændige. Sletningen auditeres med hele rækken (`deleteItemsPermanently` i core).
- Demoarkivet har en solgt cykel og en kasseret elkedel i Arkiv.
- Tests: `disposal.test.ts` (migration, årsager, søgning, gendan, slet med og uden komponenter), `rendered.test.tsx` "archive reasons …" og C5.
- **Shift-klik (ønske 27.11.2026):** Shift-klik vælger alle genstande fra den åbne (eller sidst klikkede) genstand til den, der klikkes på, i den viste rækkefølge – både i listen og i træet (kun udfoldede grene, hver genstand én gang). Test: `rendered.test.tsx` "multi-select: Shift-click selects from the open item …".

## Ønske 01.12.2026: BBR-oplysninger på huset (migration 0022)

| Krav | Status | Bevis |
| --- | --- | --- |
| BBR-stamdata på boligen (BFE, matrikel, kommune, grundareal, dato) | Opfyldt **[T]** | `bbr.test.ts`, `rendered.test.tsx` |
| Bygninger med år, arealer, materialer, varme, vand, afløb og rum; arkivering | Opfyldt **[T]** | `bbr.test.ts` (validering, summer, arkiverede tælles ikke), `rendered.test.tsx` (opret bygning i UI) |
| Opmærksomhedspunkter for vedligehold ud fra BBR | Opfyldt **[T]** | `bbr.test.ts` (asbest, PCB, stråtag, olie, vand, afløb) |
| Import fra offentlige BBR-data | Ikke bygget | Ingen netværkskald (AGENTS.md). Se AFVIGELSER F63. |

## Ønske 01.12.2026: lyst og mørkt tema og egne farver

| Ønske | Status | Bevis |
| --- | --- | --- |
| Skift mellem lyst og mørkt tema | Opfyldt | *Indstillinger › Udseende*: *Følg Windows*, *Lyst* eller *Mørkt*. Valget sættes som `data-theme` på `<html>`, og det mørke tema bruger de samme farver som før (`contrast.test.ts` sammenligner de to blokke). |
| Egne farver | Opfyldt | Accentfarven og alle 14 modulfarver kan vælges for lyst og mørkt tema hver for sig og nulstilles enkeltvis eller samlet. Tekst og ikoner på en egen farve bliver automatisk hvide eller mørke (mindst 4,5:1), og en farve, der er svær at se mod baggrunden, giver en advarsel (`appearance.test.ts`). |
| Gemmes pr. bruger | Opfyldt | Indstillingen `appearance:<bruger-id>` i tabellen `setting` med audit, så der er ingen ny migration. Det sidste valg huskes også lokalt, så start- og loginskærmen har samme tema. E2E i jsdom: `rendered.test.tsx` ("Udseende"). |

## Ønske 01.12.2026: note på posteringer

- Ingen migration: `bank_transaction.note` findes allerede i skemaet (0001). MCP kunne i forvejen foreslå en note via kladder.
- *Økonomi › Posteringer* har knappen *Note* på hver postering. Dialogen *Note på postering* gemmer, retter og fjerner noten (`setTransactionNote` i core; tom tekst rydder feltet, og ændringen auditlogges). Noten vises under posteringsteksten.
- Søgefeltet søger nu i både posteringstekst og noter (`listTransactions`), og noten var allerede med i den globale søgning.
- Tests: `finance.test.ts` "a note on a transaction …", `rendered.test.tsx` "posteringer: a note can be added …".

## Ønske 01.12.2026: interaktiv tidslinje på Overblik

| Ønske | Status | Bevis |
| --- | --- | --- |
| Tidslinje øverst på overblikket | Opfyldt | `TimelinePanel` før nøgletalskortene (AFVIGELSER F59). |
| Kurver kombineret med søjler, kategorier og overlays | Opfyldt | Søjler (side om side eller stablet), kurve, område med farveforløb, trappe og markører for begivenheder i én graf. Højre akse, når enhederne er forskellige. 9 dataelementer plus 11 slags begivenheder (`timelineSources`/`timelineData` i core, `timelineChart.test.ts`). |
| Bestemme farver og visning | Opfyldt | Pr. serie: navn, visning, farve (14 temafarver, så egne farver under *Udseende* slår igennem, eller en egen hex-farve), akse, løbende total, stiplet og blød kurve. |
| Dynamisk, flot og animeret | Opfyldt | Søjler vokser op, kurver tegnes, punkter og markører popper frem. Krydshår og værktøjstip med mus og piletaster, zoom ved at trække hen over grafen. Animationer kan slås fra og respekterer *reducér bevægelse*. |
| Filtre | Opfyldt | Periode, måneder frem, opdeling (uge, måned, kvartal), konti, og serier vises/skjules fra forklaringen. |
| Træk og slip | Opfyldt | *Tilpas* viser dataelementerne; et element trækkes ind i grafen (eller tilføjes med plus), og en dialog spørger, hvordan det skal vises. Serierne kan omarrangeres med træk eller pile. |
| Gem layout | Opfyldt | *Gem layout*, *Gem som nyt…*, *Fortryd*, omdøb og slet. Valget af layout huskes pr. bruger. |
| Med i backup | Opfyldt | Layouts ligger i tabellen `setting`; testen tager backup, gendanner og finder layoutet og det valgte layout igen, og tjekker JSON-eksporten (`timelineChart.test.ts`). |

Tests: `packages/core/test/timelineChart.test.ts` (perioder, ISO-uger over årsskiftet, økonomi med kontofilter, kumuleret og budget pr. uge, km interpoleret uden ekstrapolation, opgaver og begivenheder, ukendt dataelement, lagring, backup og gendannelse) og `apps/desktop/test/timeline.test.tsx` (tekstopsummering, forklaring, periode, kvartal, tabel, piletaster, træk og slip, dialog, gem som nyt og skift layout). Grafen er også gennemset som skærmbillede i lyst og mørkt tema.

Senere: flere dataelementer (helbredsmålinger, forbrugsaflæsninger, saldo pr. konto), flere grafer på samme overblik (små multipler), eksport af grafen som billede, deling af layouts som fil, og at klikke på en markør åbner posten.
## Ønske 01.12.2026: diagnoser under helbred (migration 0019)

- **Migration 0019** (`docs/spec/schema-0019.sql`, foreslået i denne PR): tabellen `health_diagnosis` med diagnose, kode (fx ICD-10), dato, behandler (kontakt), noter og ophørsdato (tom = aktiv). Nummeret springer 0017–0018 over, som er reserveret til andre åbne ændringer.
- **Helbred › Diagnoser** (ny fane efter *Besøg*): diagnose, kode, *Stillet* og *Status* (*Aktiv* eller *Ophørt dd.mm.åååå*), aktive først. Formularen har også *Stillet af* (kontakt, "+ Ny" opretter en læge) og *Noter*.
- Diagnoser følger reglerne for private helbredsdata, søges på navn, kode, behandler og noter, og kommer med i MCP-værktøjet `health` (`diagnoses`), `list` og `propose`. Demoarkivet har en syntetisk diagnose (Astma, J45) på Ida.
- Diagnoser kan endnu ikke få bilag (`document_link.target_type` tillader ikke typen; kræver en senere migration).
- Tests: `diagnoses.test.ts` (migration, validering, rækkefølge, søgning, privat synlighed), `ai.test.ts` "with health shared …", `rendered.test.tsx` "Helbred: the Diagnoser tab …".

## Ønske 30.11.2026 (3): arbejdsordrer på komponenter

- En komponent er en genstand, så en arbejdsordre kunne allerede pege på den; nu kan det også gøres fra brugerfladen. Fanen *Komponenter* har "Arbejdsordre …" på hver komponent, og genstanden har fanen *Arbejdsordrer* med sine egne og komponenternes arbejdsordrer i hele træet (mærket "på …"), med *Ny arbejdsordre …* (`workOrdersForItem` i core).
- Når en ny arbejdsordre får en genstand som mål, vises komponenter med deres sti ("Printer › Hotend", `itemOptions`), og arbejdsordrelisten viser målet på samme måde.
- **Dokumenter:** kolonneoverskrifterne sorterer (titel, størrelse, kilde, importeret og koblinger; tomme sidst), og nye filtre på kobling (type eller "ingen"), filtype og importperiode, med antal og "Nulstil filtre". Sorteringen er en fælles hjælper (`useSort` i `components/ui.tsx`), som *Faste udgifter* nu også bruger. Test: `rendered.test.tsx` "documents: sort …".
- **Posteringer:** kategorivalget grupperer efter fortegn: *Udgifter* først for negative beløb, *Indtægter* først for positive, så *Overførsler* og til sidst *Andre* (en refusion kan høre til en udgiftskategori), med "Overkategori › Underkategori". Kolonnen *Type* viser kategoriens art eller fortegnet uden kategori. Alle kolonner sorterer (`useSort`), filtre på type og kategori, og summen viser også indtægter og udgifter. Test: `rendered.test.tsx` "posteringer: category choices …".
- **Arbejdsordrer:** alle kolonner sorterer (`useSort`; status i arbejdsgangens rækkefølge, pris og registreret nyeste/højeste først, tomme sidst). Nye filtre: konkret mål (fx den enkelte genstand) under det valgte måltype, "Intet bestemt mål" og med/uden pris, med antal og "Nulstil filtre". Test: `rendered.test.tsx` "work orders: sort …".
- Rettet: toast-timere ryddes, når vinduet lukkes (fejl i CI: en timer fyrede efter testmiljøet var lukket).
- Tests: `components.test.ts` "work orders on components", `rendered.test.tsx` "work orders on components …".

## Ønske 01.12.2026: selvrisiko, dækningsloft og underpunkter på forsikringer (migration 0018)

- **Migration 0018** (`docs/spec/schema-0018.sql`, foreslået i denne PR; 0015 og 0016 er merget, 0017 er reserveret): `policy.annual_deductible_minor`, `claim_cap_minor`, `period_cap_minor`, `period_reset_md`, tabellen `policy_section` (underpunkter med egen selvrisiko, evt. gratis og uden om den samlede selvrisiko, og eget loft) og `claim.amount_minor` og `claim.section_id`.
- Migrationskøreren kører nu alle migrationer, der ikke er registreret, også lavere numre end den højeste. Så skader det ikke, at 0018 merges før 0015–0017.
- *Forsikring › Selvrisiko og dækning* viser periode, betalt og resterende samlet selvrisiko, brugt og resterende dækning og underpunkterne. Skadesager har *Beløb* og *Underpunkt*, viser selvrisiko og dækket beløb pr. sag og kan rettes.
- Fornyelsesdatoen er valgfri: policer uden fornyelse står ikke længere under "Mangler oplysninger" (F57).
- Rettet: *Ny skadesag* krævede, at man valgte en status; nu er "Anmeldt" forvalgt.
- Tests: `deductibles.test.ts` (migration, rækkefølge af migrationer, perioder, tandforsikring, lofter og udbetalinger), `documents2.test.ts` (ingen "mangler" for fornyelse), `rendered.test.tsx` "a policy tracks a yearly deductible …".

## Ønske 01.12.2026: kontaktoplysninger og billeder på personer (migration 0016)

- **Migration 0016** (`docs/spec/schema-0016.sql`, foreslået i denne PR, bygger oven på 0015): `person.phone`, `person.email` og `person.address` (valgfri fri tekst).
- Personens billede er et bilag med rollen *Foto* (ingen ny kolonne). `setPersonPhoto` i core erstatter tidligere fotolinks i én transaktion; dokumenterne bevares under *Dokumenter*. Kun JPG og PNG.
- *Lister › Personer*: miniature, kolonnen *Kontakt* (telefon · e-mail), søgning i telefon, e-mail og adresse. Detaljen viser billedet med *Vælg/Skift/Fjern billede*.
- Tests: `persons.test.ts` (migration 0016, kontaktfelter, billede erstattes og fjernes, kun billedfiler), `rendered.test.tsx` "a person gets contact information and a photo …".

## Ønske 01.12.2026: fødselsdato på personer (migration 0015)

- **Migration 0015** (`docs/spec/schema-0015.sql`, foreslået i denne PR): `person.birth_date` (valgfri, ÅÅÅÅ-MM-DD). `birth_year` beholdes til personer, hvor kun året kendes; eksisterende personer beholder deres fødselsår.
- Personformularen har *Fødselsdato*; core holder *Fødselsår* lig med datoens år. *Lister › Personer* har kolonnen *Født*, og *Indstillinger › Personer i husstanden* viser fødselsdatoen med alder (fx "f. 20.05.2018 (8 år)").
- Tests: `persons.test.ts` (migration, validering, synkronisering af år, alder), `rendered.test.tsx` "a person's birth date is saved …".

## Ønsker 30.11.2026 (2): husstande, betalingskanaler, dyr på forsikring, sortering og renter (migration 0014)

- **Migration 0014** (`docs/spec/schema-0014.sql`, merget i PR #7): `household` (navn, intern/ekstern), `person.household_id`, `payment_channel` (Betalingsservice, MobilePay, PayPal, kort, overførsel, faktura, kontant, andet; konto) og `recurring_expense.payment_channel_id`. Migrationen opretter "Husstanden" for de eksisterende personer i husstanden.
- **Husstande:** *Lister › Husstande* opretter interne og eksterne husstande; personens formular har *Husstand* med "+ Ny husstand…". Core holder `person.household` i trit med husstandens art, også når en husstand skifter art. *Lister › Personer* viser husstanden.
- **Betalingskanaler:** *Økonomi › Konti* viser kanalerne under kontoen, de trækker fra ("+ Betalingskanal"), og *Lister › Betalingskanaler*. En fast udgift har *Betales med* ("+ Ny betalingskanal…"), og listen viser kolonnen *Betaling* (kanal og konto).
- **Faste udgifter:** klik på en kolonneoverskrift sorterer (igen for omvendt rækkefølge, `aria-sort`); søgning og filtre på kategori, prioritet og betaling (også "uden"), "Nulstil filtre", og summen for de viste. Lån vises ikke, mens der er filtreret.
- **Forsikring:** husdyr vælges som knapper på policen ligesom personer (det var muligt før, men gemt i listen *Dækker*).
- **Renter:** *Økonomi › Lån* viser rente pr. måned nu, betalt i renter indtil nu (skøn: ydelser siden start minus afdrag; kræver hovedstol og startdato) og tilbage i renter (simulering med nuværende rente og ydelse), med totaler. *Før fradrag* / *Efter fradrag* skifter alle beløb; fradragets værdi er 33 % som standard og kan rettes (gemmes i `finance.interest_deduction_pct`). Lån, hvor ydelsen ikke dækker renten, markeres.
- Tests: `households.test.ts` (migration, husstandsregler, kanaler), `finance.test.ts` "interest on loans", `rendered.test.tsx` "households, payment channels …" og "loans show interest …".

## Ønsker 30.11.2026: Økonomi

- **Posteringer:** periode med *Fra* og *Til* og hurtigvalg (Seneste 12 måneder, Denne måned, Sidste måned, I år, Sidste år, Alle). Seneste 12 måneder er standard (`datePeriods` i core); en egen dato viser "Valgfri periode". Op til 5.000 posteringer vises.
- **Importér kontoudtog:** kontolisten har "+ Ny konto…", der opretter kontoen og vælger den.
- **Budget:** fundet ved gennemgang: "Hent beløb fra faste udgifter" sprang stille over faste udgifter uden kategori og meldte "har allerede en budgetlinje"; posteringer i underkategorier talte ikke med i overkategoriens budget; årsfeltet var et frit talfelt. Nu: årsvælger med ‹ ›, kolonnen *Budget pr. md.* kan skrives direkte i tabellen (gemmes ved Enter eller når feltet forlades, `setBudgetMonthly`), *Vis alle kategorier* (slået til, mens budgettet er tomt), underkategorier uden eget budget tæller med i overkategoriens, totaler for udgifter og indtægter, og "Hent beløb" siger, hvad der blev tilføjet, og hvilke udgifter der mangler kategori.
- **Faste udgifter:** lånenes ydelser vises som en sektion *Lån (ydelser)* med link til lånet, og summen er "I alt pr. måned inkl. lån". En fast udgift med samme beløb som en låneydelse tælles kun én gang (`fixedCostsWithLoans`).
- Tests: `finance.test.ts` (perioder, budget pr. måned, underkategorier, lån i faste udgifter), `rendered.test.tsx` "Økonomi 30.11.2026 …".
- **Dialoger lukkede, mens man skrev (fundet af E2E `vendor`):** dialogens fokus-effekt kørte igen ved hver opdatering af siden bagved (fx når data hentes igen i baggrunden) og flyttede fokus til "Luk"; et mellemrum i teksten lukkede så dialogen, og det skrevne gik tabt. Nu sættes fokus kun, når dialogen åbner, og det første felt får fokus i stedet for "Luk". Test: `modal.test.tsx` (fejler uden rettelsen).
- E2E: `phase3` brugte en fast søndag (29.11.2026) til madplanen og fejlede ugen efter; den bruger nu søndagen i den aktuelle uge. Scripts, der klikker i genstandstabellen, vælger *Liste* først, fordi visningen huskes mellem scripts.

## Fejl fundet ved brugerens test 30.11.2026: træk og slip og Shift-klik i Windows-appen

- **Årsag:** Windows-appen (WebView2) tager selv imod filer trukket ind fra Stifinder (`dragDropEnabled`), så HTML5-træk-events når aldrig siden. Trærækkerne var markeret `draggable`, så en lille musebevægelse under et klik startede et træk og slugte klikket, også ved Shift-klik. På Linux (E2E i CI) virkede det, derfor blev det ikke fanget.
- **Rettelse:** Træet trækker nu med pointer-events (ned, flyt mindst 6 px, slip) med en mærkat ved musen, der viser målet; Escape annullerer. Rækkerne er ikke længere `draggable`, og fil-drop fra Stifinder virker som før.
- **Tests:** `rendered.test.tsx` (træk med pointer-events), og den nye E2E `treedrag.mjs`, der bruger WebDriver-mushandlinger (træk til rum, træk ind under en genstand, Shift-klik i liste og træ) i den rigtige app.
- **Også rettet:** feltet "Slip her for at gøre … til en hovedgenstand" dukkede op over træet, når et træk startede, og skubbede rækkerne ned, så man slap på rækken under målet. Det svæver nu nederst i vinduet. Fundet af `treedrag.mjs`.

## Ønske 27.11.2026: udløbet reklamationsret

- Når reklamationsretten (eller garantien) er udløbet, afsluttes den automatiske opgave af sig selv: forekomsten får status "sprunget over" på udløbsdatoen med noten "Udløbet" og auditeres som `via = 'system'` (`closeExpiredDeadlines` i core). Det sker, når appen åbner, og hver time mens den kører (mobilserveren startes af appen og gør det ikke selv).
- Genstandslisten, fanen *Komponenter* og trævisningen viser "Reklamationsret udløbet" og "Garanti udløbet"; telefonen viser "(udløbet)" ved datoen.
- Tests: `components.test.ts` "expired complaint period and warranty", `rendered.test.tsx` "expired complaint period".
- **Garanti som reklamationsret:** under *Garanti til* på genstandskortet sætter knapperne 1, 2, 3, 5 og 10 år garantien fra købsdatoen. Genstanden viser øverst "Reklamationsret til … (N dage tilbage)" og "Garanti til … (ca. N år tilbage)", markeret gult de sidste 60 dage, og *Meld fejl …*, så længe en af fristerne løber. Den opretter en arbejdsordre (reparation) på genstanden med fristerne og forhandleren i beskrivelsen, så man reklamerer i tide. Den automatiske opgave minder 60 dage før.
- **Træk og slip i trævisningen:** en linje sluppet på et rum skifter placering, på en kategori skifter kategori, på en ejer skifter ejer (fra den ejer, den blev trukket fra), og på en anden genstand bliver den en del af den (indbygget del). Feltet "Slip her …" gør den til hovedgenstand igen, og *Fortryd* tager flytningen tilbage. Kredsløb afvises som før. Tomme rum vises nu i træet (undtagen ved søgning), så man kan trække ting ind i dem (`moveItem`/`undoMove` i core).
- **Grupper foldes sammen:** grupperne i fanen *Komponenter* (indbyggede dele, tilbehør, forbrugsstoffer, reservedele) kan foldes sammen med antal; træet foldes som før med pilene og *Fold alt ud/sammen*.
- Tests: `components.test.ts` "drag and drop in the tree", `rendered.test.tsx` "warranty: 5 years …" og "tree: dragging …".
- **Multiselect:** genstande vælges med afkrydsningsfelter i listen og træet, Ctrl/Cmd-klik vælger enkeltvis og Shift-klik et interval (i listen); "Vælg alle viste" i listens overskrift. En værktøjslinje for de valgte flytter dem til en placering, en kategori eller under en anden genstand (eller op som hovedgenstande), tilføjer eller fjerner en ejer, sætter rolle og lagerstatus, og arkiverer (med bekræftelse). Flytninger kan fortrydes. Trækkes én af de valgte i træet, flyttes alle. Hver handling sker samlet: fejler én, ændres ingen (`moveItems`, `undoMoves`, `editItems`, `archiveItems` i core).
- Tests: `components.test.ts` "several items at once", `rendered.test.tsx` "multi-select …".

## Ønske 26.11.2026: komponenter og trævisning (migration 0012)

- **Migration 0012** (foreslået som `docs/spec/schema-0012.sql`): en genstand kan høre til en anden (`parent_item_id`) som indbygget del, tilbehør, forbrugsstof eller reservedel (`component_role`), med varenummer, antal og lagerstatus (på lager, brugt, skal købes). En brugt del peger på arbejdsordren og datoen. Reservedele fra `item_part` er flyttet til `item` med samme id, og deres bilag følger med; `item_part` står tom.
- **Core** (`repo/components.ts`): kredsløb afvises (også fra telefonen og AI), `componentsOf`, `ancestorsOf`, `consumeComponent` (bruger en del af lageret og deler rækken, så resten står "På lager"), `componentsInStockFor` (hele træet under en genstand) og `itemTree`.
- **Trævisning:** Bolig og inventar → Genstande har *Liste* og *Træ*. Træet grupperes efter placering (bolig › rum › underrum › genstand › komponenter), ejer eller kategori og foldes ud med pilene, *Fold alt ud* og *Fold alt sammen*. En genstand med flere ejere står under hver ejer; komponenter arver ejer fra genstanden. En komponent med egen placering står både under sin genstand og i sit eget rum, mærket "del af …". En søgning viser træfferne med vejen til dem.
- **Genstand:** fanen *Komponenter* (erstatter *Reservedele*) grupperet efter rolle, med *Tilføj komponent* og *Brug …* (antal, arbejdsordre og dato). Øverst står "Del af 3D-printer › Hotend" med links. Listen viser kun hovedgenstande og "3 dele"; *Vis også komponenter* viser resten.
- **Arbejdsordre:** fanen *Reservedele* viser, hvad der er brugt, og *Brug fra lager* vælger blandt reservedele og forbrugsstoffer under genstanden.
- **Telefonen:** genstande viser komponenter og "Del af …", og *Tilføj komponent* opretter en reservedel eller andet med antal og lager.
- **Tests:** `components.test.ts` (migration med bilag, kredsløb, sti, brug af lager, træ efter placering, ejer og kategori, søgning), `rendered.test.tsx` "components", `mobile.test.ts`.

## Gennemgang 26.11.2026: top 10 rettet

| Fund | Rettelse | Test |
| --- | --- | --- |
| E1 | Mobil-CA'en har en kritisk navnebegrænsning (private IPv4-intervaller, `localhost`, `.local`), lever 3 år og fornyes 60 dage før udløb. En ældre CA uden begrænsning udskiftes, og panelet beder om at installere certifikatet igen. CA-nøglen krypteres med DPAPI på Windows. | `tls.test.ts` (openssl: begrænsning, afvisning af et falsk certifikat for www.example.com, fornyelse, nøglelager); CI kører den på Windows mod rigtig DPAPI |
| D1 | Fælles `QueryCache`/`MutationCache` viser en fejlbesked, når en hentning fejler, eller når en gemning uden egen fejlhåndtering fejler. Så længe en hentning på siden er fejlet, står et banner med *Prøv igen*, så en tom liste ikke ligner "ingenting". | `rendered.test.tsx` "errors" |
| F1 | Fælles WebDriver-modul (`e2e/lib.mjs`) og `e2e/run-all.mjs`; CI-jobbet `e2e-linux` (ubuntu-24.04) kører alle 11 scripts i den rigtige app. **Windows (0.7.1):** trinnet i `build-windows` starter tauri-driver med en msedgedriver, der passer til WebView2. Årsagen til "DevToolsActivePort file doesn't exist" var, at wry sender sine egne WebView2-argumenter, og så ignorerer WebView2 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`, som msedgedriver bruger til `--remote-debugging-port` (vist i en diagnosekørsel: porten kom heller ikke, når appen blev startet direkte med variablen). Hovedvinduet bygges nu i `setup` og lægger variablen til wry's standardargumenter (`webview2_browser_args`, Rust-test). Trinnet blokerer jobbet (ingen `continue-on-error`). | CI |
| C1 | Indstillinger opretter ikke længere personer og kategorier selv; de linker til Lister. Konti og Boliger og rum bruger samme `EntityForm` som Lister. | `rendered.test.tsx` "C1" |
| C5 | Arkivering af genstande, fjernelse af bilag og fjernelse af dækning spørger først. | `rendered.test.tsx` "C5" |
| E2 | Mobiladgang husker de netværk, hvor den blev slået til, genkendt på routerens MAC-adresse (standard-gateway via ARP), og starter kun selv dér; virtuelle netkort (Hyper-V/WSL, VirtualBox, Docker, VPN) og link-local ignoreres, også i QR-koderne. Ellers forklarer panelet hvorfor. Menuen viser, når den kører. | `network.test.ts`, `mobile.test.ts` (core), `rendered.test.tsx` "E2", Rust `parses_the_network_answer` |
| D2 | Danske Zod-beskeder i core og danske tekster for SQLite-fejl (desktop og mobilserveren). | `gifts.test.ts` "Danish messages" |
| B2 | En fast udgift med samme månedsbeløb som et lån (og ikke på en anden bil/bolig) tælles kun én gang i bilens omkostninger; et navnematch giver kun en advarsel. | `gifts.test.ts` "duplicate a loan" |
| A1 | Brugerfladen skriver ingen SQL; 14 forespørgsler er flyttet til `repo/views.ts`, og en ESLint-regel afviser nye. | `gifts.test.ts` "read models", ESLint |
| G1 | Spec-branchen er merget til `main` (PR #4, merget af brugeren) og flettet ind i `claude/app`. `gen:check` er nu streng: hver migration skal have sin spec-fil i `docs/spec/` og være byte-identisk med den. | `pnpm lint` (gen:check) |

## Ønsker 26.11.2026: mere på telefonen, personer uden for husstanden og gaver (migration 0011)

- **Migration 0011** (foreslået som `docs/spec/schema-0011.sql` på spec-branchen): `person.household` (1 = husstanden, standard for alle eksisterende personer; 0 = familie, venner, naboer) og tabellen `gift` (givet eller fået, person, gave, anledning, dato, pris, evt. genstand).
- **Personer uden for husstanden** kan låne ting og få gaver. De vælges ikke som ejere af genstande, til faste udgifter, forsikringsdækning, husdyrs ejer eller helbred. Core afviser dem i `setPersonLinks`, og `healthPersons` viser kun husstanden. Lister → *Personer* viser kolonnen *Hører til*, og formularen har feltet *Hører til* (standard: husstanden). "+ Ny person" fra udlån og gaver opretter som standard en person uden for husstanden.
- **Gaver:** Bolig og inventar → *Gaver* med filtre (givet/fået, person, år), oversigt pr. person (antal, brugt, senest givet, fået), redigering og sletning med bekræftelse. Værdilisten *Anledninger til gaver* ligger i Lister. Gaver kan vises i kalender og tidslinje (typen *Gaver*, slået fra som standard) og findes i søgning.
- **Mobilappen:** ny fane *Folk* (husstanden og andre, med gaver og udlån pr. person, *Registrér gave*, *Lån noget ud*, *Ny person*), *Ny genstand* og *Ret* på genstande (navn, kategori, placering, mærke, model, serienummer, køb, pris, forhandler, garanti, reklamationsret, noter), *Tilføj billede* og *Kvittering* på genstanden (iOS tilbyder kamera og fotobibliotek, flere billeder ad gangen), *Lån ud* fra genstanden og redigering af gaver. Søg ligger nu som knap på Overblik. Serveren skriver kun tilladte felter og går gennem core.
- **iPhone-vejledningen** siger nu "Indst. til certifikatgodkendelse" (iOS' navn), nævner *VPN og enhedsadministration*, og at telefonen skal parres i hjemmeskærms-ikonet, fordi Safari og ikonet husker hver for sig.
- **Tests:** `gifts.test.ts` (migration, husstandsregler, gaver, søgning, kalender), `mobile.test.ts` i mcp-server (oprette og rette genstande, personer, gaver og udlån over HTTPS), `rendered.test.tsx` (fanen Gaver; personer uden for husstanden tilbydes ikke som ejere). E2E `e2e/mobile.ts` 14/14 (ret genstand, billede fra fotobiblioteket, udlån til ny person, gave, ny genstand).

## Fejl fundet ved brugerens test 26.11.2026 (rettet)

- **"Arkivet er låst – Arkivet er allerede åbent i dette program"** efter genindlæsning af vinduet: låsen med appens eget proces-id overtages nu, i stedet for at afvise (`acquireLock`). Test i `archive.test.ts`.
- **"Ny person" under Lister viste en tom formular med "Required"**: personer havde ingen feltdefinition. Nu: navn, relation, fødselsår og noter (privat helbred sættes stadig under Indstillinger). Test i `rendered.test.tsx`.
- **Faste udgifter kan høre til personer** (migration 0008, siden 0010 via `person_link`): personernes navne i listen, filter *Person* med sum pr. måned for den valgte, og `finance` (MCP) viser personerne.
- **"Nyt rum" gav fejl og "Ligger i" var uklart**: fejlen var den samme genindlæsning som ved forhandleren (dialogen lå inde i genstandens formular) og er rettet med portalen; "+ Nyt rum…" er afprøvet i den rigtige app (`e2e/room.mjs`). Formularen er gjort tydeligere: overskriften bøjes ("Nyt rum", "Nyt husdyr", "Nyt lån"), en påkrævet rulleliste med kun én mulighed (fx den eneste bolig) vælges automatisk, og "Ligger i" hedder nu "Del af (valgfrit)" med en forklaring og viser kun rum i den valgte bolig.
- **Detaljepanelet fulgte ikke med ved scroll**: layoutet er låst til vindueshøjden, så menuen står fast og indholdet scroller; detaljepanelet er "klæbende" med egen scroll (E2E `sticky.mjs`).
- **Flere personer pr. fast udgift og pr. genstand** (migration 0010, tabellen `person_link`; erstatter enkeltfelterne fra 0008 og 0009, hvis indhold flyttes over): personknapper med initialer i dialogen *Fast udgift*, i *Ny genstand* og i genstandens detalje (gemmer med det samme). Listerne viser alle personerne, og filtrene *Person*/*Alle personer* bruger koblingerne. Tests i `lendingTimeline.test.ts` (inkl. flytning af data) og `rendered.test.tsx`.
- Kvitteringsforslaget foreslår ikke længere produktnavnet som forhandler (fx "AirPods Pro" fra en ordrebekræftelse).
- **Billede til venstre på rækkerne** (ønske): genstande, bygningsdele, husdyr, biler, forsikringer (policens eget billede, ellers billedet af noget, den dækker) og udlån viser det første foto (`thumbnailsFor`). Billeder skaleres ned til 96 px første gang, de vises, og først når rækken er synlig. Uden billede vises modulets ikon. Dokumenter viser et preview af billeder og et filikon for andre filer.
- **Koblinger under Dokumenter** viser nu, hvad dokumentet er koblet til ("Genstand: Sofa", "Police: Indbo" …) som knapper, der åbner posten, i stedet for et tal. Helbredskoblinger står kun som "Helbred" (`documentLinkSummaries`). Tests i `thumbs.test.ts` og `rendered.test.tsx`, E2E `thumbs.mjs` 3/3.
- **Kunne ikke tilføje forhandler med "+ Ny kontakt…"**: dialogen lå inde i genstandens `<form>`. I WebKit/WebView2 blev den indre formular sendt af browseren uden at blive annulleret, så appen genindlæste sig (og ramte låsefejlen ovenfor). Dialoger tegnes nu i `document.body` med en portal, formularens submit stopper sin udbredelse, felt-id'er er unikke pr. formular (`useId`), og kontakter oprettet fra et felt får en passende type (forhandler = butik, selskab = forsikringsselskab, långiver = bank, håndværker, dyrlæge/behandler). Reproduceret og verificeret i den rigtige app med `apps/desktop/e2e/vendor.mjs` (fejlede før, 2/2 efter) og testet i `rendered.test.tsx`.

## Ønsker 25.11.2026: kalender, tidslinje, udlån og serienumre (migration 0007)

- **Kalender** (nyt menupunkt efter Opgaver, ikon `calendar-days`, farvetoken `--c-calendar`): *Månedsvisning* med ugenumre, mandag først, i dag fremhævet, op til tre begivenheder pr. dag (+n flere) og et dagspanel, hvor hver begivenhed fører til posten. Piletasterne flytter mellem dagene. Perioder vises på første og sidste dag; igangværende perioder kun på første.
- **Tidslinje**: SVG med en bane pr. type, zoom med rullehjul omkring markøren, +/− og forvalg (uge, måned, kvartal, år, 5 år) med blød animation, træk og piletaster for at flytte, "I dag"-linje, akse der skifter mellem dage, uger, måneder, kvartaler og år, perioder som bjælker (etiket i bjælken, hvis der er plads), punkter som prikker, forfaldne med rød kant, udførte nedtonet, værktøjstip og *Vis som liste*. Hver begivenhed er en knap med en tekst, der kan læses op.
- **Typer, der kan vælges til og fra** (huskes pr. bruger): opgaver, arbejdsordrer, køb, garanti og reklamationsret, udlån, forsikringer, faste udgifter og bindinger, lån, madplan, helbred og dokumenter. Helbred respekterer private helbredsdata. Kernen samler begivenhederne i `timelineEvents`.
- **Udlån** (Bolig og inventar → Udlån): ting (genstand eller fri tekst) lånes ud til en person, kontakt eller et frit navn med udlånsdato og afleveringsdato. Overskredne udlån markeres. *Markér afleveret* afslutter udlånet, og historikken kan vises. En genstand kan kun være udlånt én gang ad gangen, og genstandens detalje viser "Udlånt til …" eller *Lån ud…*. Udlån kan søges og foreslås via MCP.
- **Serienumre**: genstande havde det allerede. Nu også serienummer, mærke og model på bygningsdele (fx varmepumpe) og serienummer på reservedele. Bygningsdele kan søges.
- **Sparekassen Kronjylland** er standardprofilen `sparkron` ved import af kontoudtog og genkendes automatisk.
- Tests: `lendingTimeline.test.ts` (migration 0007, udlån, begivenheder og privatliv) og `rendered.test.tsx` (måned, tidslinje og udlån). E2E `calendar.mjs` 4/4, skærmbilleder gennemset.

## Fase 4: kriterier

Kriterierne er udkastet på spec-branchen `claude/spec-fase-2b-praeciseringer` (07 "Fase 4: Uddybning"). Brugeren bad om at starte 25.11.2026 i rækkefølgen 2, 1, 3, 4, 6, 5, 7.

| Nr. | Kriterium | Status | Test |
| --- | --- | --- | --- |
| 4.1 | Mindst fire bankprofiler ud over `sparkron`, genkendt på overskrifter, kan rettes som generisk profil, én beløbskolonne eller ud/ind, "ikke verificeret" i UI | Opfyldt (formaterne er ikke verificeret mod rigtige filer) | `bankPresets.test.ts` (10) med `fixtures/bank/`, `rendered.test.tsx` |
| 4.3 | Lokal OCR af jpg/png med Tesseract og dansk sprogdata pakket med appen, uden netværk, i baggrunden, søgbar | Opfyldt (verificeret i den rigtige app på Linux; Windows ikke verificeret endnu) | `ocr.test.ts` (2) med `fixtures/ocr/kvittering-syntetisk.png`, E2E `phase4.mjs` 3/3 |
| 4.4 | Forslag fra kvitteringer: totalbeløb, dato og forhandler fra OCR- eller PDF-tekst, udfyldes på genstanden efter bekræftelse | Opfyldt | `receipt.test.ts` (10, heraf 7 syntetiske kvitteringstekster og 4 som én linje), `ocr.test.ts` (parseren på rigtig OCR-tekst), `rendered.test.tsx` |
| 4.5 | Skabeloner med officielle kilder | **Ikke opfyldt endnu**: kilderne kunne ikke kontrolleres, fordi miljøets netværk blokerer retsinformation.dk, borger.dk, sst.dk, brs.dk og fstyr.dk. Ingen kilder er skrevet ind uden kontrol | – |
| 4.6 | Opstartsguide i nyt arkiv: bolig, ejer/lejer, brændeovn, regnvandsbrønd, varmepumpe, bil og børn giver skabelonforslag, der vælges til og fra og oprettes med `template_id`/`template_version` uden dubletter; kan springes over og åbnes fra Indstillinger | Opfyldt | `onboarding.test.ts` (3), `rendered.test.tsx` |
| 4.2 | Kategoriforslag ud fra modtagernøgle, 2-eller-1-reglen, regler først, godkend enkeltvis eller alle, gør til regel | Opfyldt | `categorySuggest.test.ts` (4), `rendered.test.tsx` |

**4.1 Bankprofiler:** Danske Bank, Nordea, Jyske Bank, Arbejdernes Landsbank og Lunar. Import-guiden genkender banken på overskriftsrækken og viser "Ikke verificeret", fordi formaterne er bygget ud fra syntetiske filer og ikke rigtige eksportfiler. *Ret opsætningen* åbner den generiske profil udfyldt med bankens kolonner. Den generiske profil har nu også decimaltegn (komma eller punktum), ud/ind i to kolonner og datoformaterne `DD/MM/YYYY` og `YYYY/MM/DD`. En profil markeres verificeret (`verified: true`), når den er afprøvet med en rigtig fil.

**4.3 Lokal OCR:** tesseract.js 7.0.0 (Apache-2.0) med de tre LSTM-kerner og den kompakte danske model `4.0.0_best_int` fra `@tesseract.js-data/dan` (MIT, 1,8 MB). `vite.config.ts` kopierer filerne til `/ocr` i appen, så intet hentes fra nettet, og der caches ikke i IndexedDB. CSP har fået `script-src 'self' 'wasm-unsafe-eval'` og `connect-src 'self'` (kun appens egne filer). Appen kører OCR på ét billede ad gangen hvert 4. sekund (`ocrPendingDocuments`), så importen aldrig venter. Et billede, hvor OCR intet finder eller fejler, får tom tekst og prøves ikke igen. HEIC får ikke OCR (Tesseract kan ikke læse formatet). MCP-serveren har ikke OCR; billeder fra AI får tekst, næste gang appen kører. Frontend-filerne vokser med ca. 13,6 MB ukomprimeret.

**4.4 Forslag fra kvitteringer:** `parseReceipt` finder totalbeløbet ud fra nøgleord med rang ("At betale" > "I alt"/"Total" > "Sum" > "Beløb"; ved samme rang vinder den sidste linje) og springer moms-, subtotal-, rabat- og byttepengelinjer over ("Total inkl. moms" tæller). Datoen er den første gyldige i formaterne `DD.MM.YYYY`, `DD-MM-YY`, `DD/MM/YYYY`, ISO og "3. februar 2026". Forhandleren er den første linje, der mest består af bogstaver og ikke er "Kvittering", "Faktura", dato, telefon eller CVR. PDF-tekst, der er gemt på én linje, deles efter hvert beløb. Genstandens detalje viser "Kvitteringen foreslår …", når en kvittering eller faktura med tekst kan udfylde et tomt felt. *Gennemse og udfyld…* viser nuværende og foreslåede værdier med afkrydsning (tomme felter er valgt på forhånd), og *Afvis* skjuler forslaget for den kvittering. Mens et kvitteringsfoto venter på OCR, står der "Kvitteringen læses …".

**4.6 Opstartsguide:** Overblik viser "Kom godt i gang" i et arkiv uden opgaver og genstande. Guiden spørger om bolig, ejer/lejer, brændeovn, regnvandsbrønd, varmepumpe, bil og børn og viser forslag med begrundelse (fx "Hus, du ejer"), som vælges til og fra. De valgte oprettes som opgaver (`source = 'template'`) på den første bolig og bil, eller på "Min bolig" og "Bil", og på bygningsdelene Brændeovn, Regnvandsbrønd og Varmepumpe, som oprettes efter behov. En opgave med samme skabelon og mål oprettes ikke igen. *Spring over* og afslutning gemmer `onboarding.done`. Indstillinger → Opstartsguide åbner den igen. Fem nye skabeloner: skorstensfejning og eftersyn af brændeovn, efterse tag, rens gulvafløb og børneundersøgelse. Skabelontypen ligger nu i core (`TaskTemplate`).

**4.2 Kategoriforslag:** Modtagernøglen er teksten med små bogstaver uden datoer, maskerede kortnumre og andre tal (`payeeKey`). Forslaget er den hyppigste kategori blandt kategoriserede posteringer med samme nøgle og fortegn. Det kræver mindst 2 forekomster, eller 1, hvis nøglen ikke har andre kategorier. Står to kategorier lige, gives intet forslag. Passer en regel, foreslås reglens kategori. *Posteringer* viser panelet "Forslag til kategorier" med *Godkend alle* og *Godkend* pr. postering (`category_source = 'user'`). Valget "Lav også en regel" opretter en lært `contains`-regel med den længste del af teksten uden tal (fx "dankort-nota netto").

## Fejl fundet ved brugerens test på Windows (25.11.2026)

**Et nyt arkiv kunne ikke oprettes i den rigtige app.** Fejlen var "VACUUM/ATTACH er ikke tilladt i scripts". Rust-kommandoen `db_execute_script` afviste ethvert script, hvis tekst indeholdt "ATTACH", og skemaet indeholder værdien `'attach_document'` i en CHECK-regel. Fejlen har været der siden fase 1. Ingen test opdagede den, fordi E2E altid åbnede et seed-arkiv (oprettet i Node), og den manuelle test på Windows ikke var gennemført. Nu tjekkes kun hele nøgleord uden for strenge, citerede navne og kommentarer. Rust-tests kører begge migrationer gennem `execute_script` (regressionstest) og afviser stadig `ATTACH` og `VACUUM` som nøgleord.

**Installerens danske tekster manglede.** Siden "allerede installeret" viste radioknapper uden tekst, valget om skrivebordsgenvej var tomt, og boksen "PPM kører" havde ingen tekst. Tauri leverer NSIS-tekster til 23 sprog, men ikke dansk. Nu ligger `windows/Danish.nsh` med alle 28 nøgler fra Tauris engelske fil og er sat som `customLanguageFiles`. Filen er kompileret med `makensis -WX`.

**Claude Desktop-knappen (fundet ved brugerens test):** Windows viste "Vælg en app for at åbne denne .mcpb fil", fordi filtypen ikke var knyttet til Claude Desktop. Stierne havde desuden Windows' præfiks `\\?\` (fra Tauris ressourcemappe), også i den kopierbare konfiguration. Nu fjernes præfikset (Rust-test). Knappen hedder *Lav ppm.mcpb til Claude Desktop* og viser filen markeret i Stifinder, så den kan trækkes ind i Claude Desktop. Siden forklarer begge veje (udvidelse eller `claude_desktop_config.json`). Claude Desktop er stadig ikke afprøvet med en rigtig klient.

**Claude Desktop gjort let (brugerens ønske):** Indstillinger → AI-adgang har nu *Tilføj PPM til Claude Desktop*. Knappen skriver `mcpServers.ppm` ind i `claude_desktop_config.json` (`%APPDATA%\Claude`, og på Windows også Microsoft Store-versionens pakkemappe, hvis den findes). Andre indstillinger og servere bevares, og den tidligere fil gemmes som `.ppm-backup`. *Test forbindelsen* starter `ppm-mcp` som en MCP-klient og gennemfører `initialize` og `tools/list`. Rust-tests: sammenfletning af konfigurationen, afvisning af ødelagt JSON og selvtest mod den byggede binær (fejl uden arkiv, håndtryk med 14 værktøjer med arkiv). E2E i den rigtige app (`phase3.mjs`, 14/14): selvtesten svarer med 14 værktøjer, og konfigurationsfilen er skrevet med de eksisterende poster bevaret. Om Claude Desktop selv indlæser serveren, er ikke afprøvet herfra.

**Claude Desktop virker (brugerens test 25.11.2026):** Claude Desktop forbandt til `ppm-mcp` og brugte værktøjerne. `propose` fejlede dog fem gange, fordi Claude ikke kunne se de gyldige feltnavne, og fordi husstand (`person`) og boliger (`property`) ikke kunne foreslås. Nu viser fejlen fra `propose` de gyldige felter, og `person`, `property` og `policy_coverage` kan foreslås, så fx en husforsikring kan kobles til huset. `dry_run` validerer uden at oprette en kladde, og alle fejlende operationer rapporteres på én gang (feedback fra brugerens Claude Desktop-session). Tests i `ai.test.ts`.

**Feedback runde 2 fra udfyldningen af et rigtigt arkiv (25.11.2026), rettet:**

- `attach_document` til en type, der ikke kan have bilag (fx `contact`), afvises nu i `propose` med listen over gyldige mål, også via `$n`. Før fejlede den først ved godkendelsen og rullede 27 operationer tilbage.
- Fejler en godkendelse, rulles alt tilbage som før, men kun den fejlende operation markeres `failed`. De øvrige venter stadig og kan godkendes uden den.
- `propose` advarer om dubletter (samme navn, policenummer eller nummerplade) i svaret og i AI-indbakken ("Findes allerede").
- Opgaver: `recurrence` og `first_due_date` ved `create`, `due_date` (næste forekomst) og `recurrence` ved `update`.
- Dokumenter: `update` af `title` og `doc_date`. `attach_document` accepterer `ref` på operationen som mål, og fejlen viser alle felter.
- `inbox` forklarer filer i `indbakke/ai`, der ikke hører til et ventende forslag (mappen importeres ikke).
- Overblikket: en faktura opfylder kravet om kvittering på genstande med pris.
- Advarsel, når arkivet ligger i en midlertidig mappe (tmp/temp), både ved oprettelse og i Indstillinger.

Venter på brugerens beslutning (kræver migration 0005): dokumentroller (garanti, kontrakt, certifikat), bilag på alle posttyper (fx kontakter), købsdato og købspris på bil, kobling, slutdato og variabelt beløb på faste udgifter samt lån.

**Geninstallation, mens Claude Desktop kører (fundet ved brugerens test):** Installeren kunne ikke skrive `better_sqlite3.node`, fordi en kørende `ppm-mcp.exe` (startet af Claude Desktop) låser filen. NSIS-hooks stopper nu `ppm-mcp.exe` før installation og afinstallation (`taskkill`), og AI-klienten starter den igen efter behov. CI geninstallerer, mens `ppm-mcp.exe` kører, og kører derefter MCP-røgtesten igen.

**Husdyr (godkendt af brugeren 25.11.2026):** Migration 0004 tilføjer tabellen `pet` (navn, art, race, køn, fødselsdato, chipnummer, ejer, dyrlæge og noter) og udvider `document_link` og `policy_coverage`, så fotos, bilag og forsikringsdækning kan pege på et husdyr. Bolig og inventar har fanen **Husdyr**, og Forsikring kan dække et husdyr. Husdyr kan foreslås via `propose`, listes og søges. Skemaet er foreslået på spec-branchen (`schema-0004.sql`). Tests: migrationen (data og `ON DELETE CASCADE` bevaret), søgning og audit (`lists.test.ts`), `propose` (`ai.test.ts`) og fanen (`rendered.test.tsx`).

**Ønsker fra brugerens test (bygget):**

- Fotos og kvittering kan vælges allerede i *Ny genstand*. Fotos kan vælges i *Ny bygningsdel*, *Ny bil* og *Tilføj reservedel*. Detaljevisningen viser fotos som miniaturer med *Flere fotos…*.
- **Fotos på reservedele** kræver migration 0003 (`document_link` genopbygget med `item_part`). Den er foreslået i specifikationen (`schema-0003.sql` på spec-branchen) og kopieret uændret hertil. Reservedele kan nu foldes ud med fotos og redigering.
- Genstandens **kategori** og bygningsdelens **type** vælges fra en redigerbar værdiliste med *+ Tilføj ny…*.
- Nyt menupunkt **Lister**: rum og placeringer, boliger, kontakter, personer, konti, økonomikategorier, genstandskategorier og bygningsdelstyper. Alle rullelister, der henviser til poster, har *+ Ny …*.
- Tests: migration 0003 (opgradering fra version 2 bevarer koblinger) og værdilister (`lists.test.ts`). Rullelister, *+ Ny rum…* og Lister i `rendered.test.tsx`.

**Feedback runde 3 fra brugerens test (25.11.2026), bygget:**

- **Økonomi → Overblik** (ny første fane): kurve over indtægter og udgifter for 6, 12 eller 24 måneder med gennemsnit og over-/underskud, **Madbudget** (forbrug i "Mad og dagligvarer" med underkategorier pr. måned mod budgettet, gennemsnit og et felt til at sætte madbudgettet i ét trin) og **Historik pr. kategori** (tabel med minikurver; klik viser kurven, fx for Abonnementer eller en underkategori "Streaming"). Grafer har tekstresumé og forklaring, så farve ikke bærer betydningen alene.
- **Budget** forklarer sig selv: "Sådan virker budgettet" (åben, indtil der er budgetlinjer), antal posteringer i året og hvor mange der mangler kategori, og *Hent beløb fra faste udgifter*, som laver månedlige linjer ud fra de faste udgifter.
- **Faste udgifter** kan arkiveres (ikon på rækken og *Arkivér* i dialogen; data bevares jf. spec README "Sletning"). Ny **prioritet 1–5** (5 = obligatorisk, 1 = kan undværes) vises som prikker med tekst, kan sorteres, og summen for prioritet 1–2 vises pr. måned og år. Kræver **migration 0005** (`recurring_expense.priority`), foreslået på spec-branchen som `schema-0005.sql`.
- **Forsikring**: kolonnen *Dækker* viser dækkede personer som runde initialer og andre dækninger som små ikoner. Fanen *Dækning* har personknapper, der til- og fravælger personer med ét klik.
- **Dokumenter**: filteret hedder *Alle kategorier*, og feltet hedder *Kategori* (rollerne er uændrede i data).
- Tests: `finance.test.ts` (indtægt/udgift pr. måned, kategorihistorik, madbudget, budget fra faste udgifter, prioritet og arkivering), `modules.test.ts` (dækkede personer), `lists.test.ts` (migration 0005) og `rendered.test.tsx` (initialer og personknapper, Overblik, madbudget, prioritet og arkivering). E2E i den rigtige app: `apps/desktop/e2e/finance.mjs`, 11/11 trin OK, skærmbilleder gennemset.

**Migration 0006 (godkendt af brugeren 25.11.2026), bygget:**

- **Lån**: ny tabel `loan` (type, långiver, lånenummer, hovedstol, restgæld pr. dato, rente, ydelse pr. termin, start, sidste ydelse, bolig, bil og konto). Ny fane **Økonomi → Lån** med restgæld og ydelse pr. måned i alt, detalje med bilag og arkivering. Lån kan foreslås og listes via MCP (`finance` med `kind: "loans"`), søges og kobles til posteringer.
- **Bilag på flere posttyper**: kontakter, konti og lån (personer kunne allerede). Lister → Kontakter, Personer, Konti og Boliger har fanen *Bilag*. Dokumenter kan kobles til kontakt, konto, husdyr og lån.
- **Nye dokumentroller**: garantibevis, kontrakt/aftale og certifikat/attest.
- **Bil**: købsdato og købspris.
- **Faste udgifter**: kobling til bolig eller bil, slutdato (derefter vises "Ophørt" og udgiften tælles ikke med) og *Beløbet er: fast / variabelt (skøn)*, vist som "ca.". Bilens fane *Driftsomkostninger* viser bilens faste udgifter og lån pr. måned.
- Formularerne for nyt lån og ny fast udgift har standardværdier, så påkrævede rullelister ikke står tomme.
- Tests: migrationen (data, `ON DELETE CASCADE` og CHECK-regler, `lists.test.ts`), lån og faste udgifter (`finance.test.ts`), bilag på kontakter via `propose` (`ai.test.ts`) og Lån-fanen samt *Bilag* i Lister (`rendered.test.tsx`). E2E `finance.mjs` 13/13.

CI laver nu også artefaktet `ppm-demo-backup` med syntetiske demodata, som kan gendannes i appen (Indstillinger → Backup).

## Tests

| Suite | Antal | Resultat |
| --- | --- | --- |
| core (Vitest) | 206 (heraf 29 for madplan, 18 for AI/MCP i `ai.test.ts`, 3 for personer uden for husstanden og gaver i `gifts.test.ts`) | Grøn |
| mcp-server (Vitest) | 12 (protokol, `tools/list`, log, versionsfejl, mobilserveren over rigtig HTTPS og den lokale CA) | Grøn |
| desktop (Vitest) | 57 (kontrast, renderede sider, AI-indbakke, AI-adgang, fotos, rullelister, Lister, husdyr, forsikringsdækning, økonomi, Mobil og Gaver) | Grøn |
| Rust (`cargo test`) | 18 (+1 ignoreret måletest) | Grøn |
| **I alt** | **293** | **Grøn** |

ESLint, `tsc -b`, `cargo fmt --check` og `cargo clippy -D warnings` er rene.

### E2E i den rigtige app, fase 2 (tauri-driver og WebKitWebDriver i Xvfb)

Alle 11 trin bestod:

- overblikkets sektioner
- genstand med forhåndsvisning af PDF (pdf.js-worker under CSP)
- ny genstand med forslag til reklamationsret, som derefter står under "Mangler oplysninger"
- arbejdsordrens tidslinje
- bilens driftsomkostninger og skabeloner
- økonomifanerne
- forsikring med advarsel om underforsikring og rapport
- helbred
- overvåget indbakke, inklusive advarsel om en fil, der ikke understøttes
- Ctrl+K
- ICS-eksport med neutral helbredstitel.

Fundet og rettet under E2E: "Udløber snart" viste reklamationsret, der var udløbet for flere år siden (nu afgrænset, se F4).

## Målinger

| Måling | Værdi | Metode |
| --- | --- | --- |
| Backup og gendannelse via Rust (zip og udpakning), 500 MB | Højst 4,4 MB RSS, 4,8 s | `cargo test --release large_archive_zip_streams -- --ignored` med `/usr/bin/time -v` |
| Backup og gendannelse via core (Node), 500 MB | Højst 159 MB RSS (132 MB før backuppen). Backup 4,1 s, gendannelse 10,0 s. | `packages/core/scripts/bench-backup.ts 500` |
| Det samme, 100 MB | Højst 148 MB RSS (115 MB før backuppen) | Hukommelsen vokser ikke med arkivets størrelse |
| Installerstørrelse, Windows (NSIS) | 2,92 MiB (`PPM_0.1.0_x64-setup.exe`) | CI-kørsel 45497726521 (commit 384d135), jobbet `build-windows`. Tauri-bundlerens log viser størrelsen på selve exe-filen. Artefaktets zip er 3.046.919 byte. |
| Opstartstid til login-skærm | ca. 0,95 s (fase 1-måling) | Median af 3, release-build, Linux i Xvfb |
| Linux-pakke (`.deb`) efter fase 2b | 3,34 MiB | `pnpm build` lokalt (release) |
| Frontend-bundle efter fase 2b | 1,30 MB JavaScript (minificeret, før komprimering) | `vite build`. Kun de brugte Lucide-ikoner kommer med (tree-shaking). |
| `ppm-mcp`, selvstændig binær (Linux) | 125,6 MB (`better_sqlite3.node` 2,1 MB ved siden af) | `pnpm build:mcp` (Node 22 SEA) |
| Linux-pakke (`.deb`) efter fase 3 | 46,75 MiB | `pnpm build` lokalt. Næsten hele væksten er Node-runtimen i `ppm-mcp`. |
| Installerstørrelse, Windows efter fase 3 | 25,31 MiB (26.541.138 byte, `PPM_0.1.0_x64-setup.exe`) | CI-kørsel 45568056010 (commit b19ef8a), trinnet "Installer size". Væksten fra 2,94 MiB er Node-runtimen i `ppm-mcp.exe`. `ppm.mcpb`-artefaktet er 34,9 MB som zip. |
| Installerstørrelse, Windows efter fase 4 (OCR, kalender, udlån) | 30,87 MiB (32.368.916 byte) | CI-kørsel 45713196379 (commit 8716c60). Væksten fra 25,31 MiB er især OCR-motoren og den danske sprogmodel. |
| Installerstørrelse, Windows efter fase 2b | 2,94 MiB (`PPM_0.1.0_x64-setup.exe`, +0,02 MiB i forhold til fase 2) | CI-kørsel 45512953033 (commit ff6c794), jobbet `build-windows`. Både `lint-test` og `build-windows` er grønne. |

## Manuel test på Windows (spec 07)

**Ikke gennemført.** Det kræver en fysisk Windows-maskine. Installeren bygges i CI-jobbet `build-windows`.

## Ikke verificeret

- Det manuelle testforløb på Windows (se ovenfor).
- De native dialoger (vælg mappe og filer) lod sig ikke automatisere i Xvfb. Det gælder også bank-import via filvælgeren, men parsing og import er dækket af core-tests.
- En fuld automatiseret test af tastaturbetjeningen (fase 2 nr. 12).
- Filvælgeren i Open Planner-importen og ved valg af opskriftsfoto (native dialoger kan ikke automatiseres i Xvfb). Import og fotos er dækket af core-tests med fixtures.
- Mørkt tema er kun kontrolleret ved beregning af kontrast (tests), ikke med skærmbilleder.
- Fase 3: Claude Desktop og Codex med rigtige klienter (kriterium 9). Installation og `PATH` på Windows er verificeret i CI, ikke på en fysisk maskine.

## Ønske 1.12.2026: vis kun aktiv reklamationsret

- Listen og trævisningen i Bolig og inventar samt komponentoversigten viser mærket **Reklamationsret** (med datoen som værktøjstip), mens reklamationsretten løber, og intet, når den er udløbet eller ikke er udfyldt. Mærket "Reklamationsret udløbet" er fjernet (F55).
- Genstandens fristpanel og telefonens visning af en genstand udelader en udløbet reklamationsret. "Garanti udløbet" og garantiens frist vises som før.
- Tests: `rendered.test.tsx` "complaint period: a running one is shown …" og "complaint period: the item's deadline panel leaves out an expired complaint period".

## Ønske 18.12.2026: beredskab, del 1 (lager, beregning og påmindelser)

- Migration 0035: `item.preparedness` og `item.expiry_date`. Nyt menupunkt *Beredskab* med dækning pr. kategori for husstandens antal døgn (standard 3), udløb og påmindelser (halvårligt eftersyn, oplad powerbanks). Automatisk opgave 30 dage før en beredskabsvare udløber. *Overblik* viser mangler og udløb. *Lagerstatus* har filtret *Beredskab* på pc og telefon (F84).
- Tests: `packages/core/test/preparedness.test.ts`, `rendered.test.tsx` "Beredskab shows the need …", `mobile.test.ts` (Lagerstatus) og E2E `apps/desktop/e2e/preparedness.mjs`.
- Del 2 (kriseplan, grab-and-go-taske, kontaktkort, nødmappe som PDF og offline på telefonen) følger i en senere pull request.

## Ønske 18.12.2026: beredskab, del 2 (kriseplan, kontakter, taske og nødmappe)

- Migration 0036. *Beredskab* har fanerne Lager, Kriseplan, Kontakter og steder og Beredskabstaske samt knappen *Lav nødmappe (PDF)*. Blodtype vælges under Helbred, skadetelefon på policen. Telefonen viser Beredskab fra Overblik og har en kopi, når computeren ikke kan nås (F85).
- Tests: `packages/core/test/crisisPlan.test.ts`, `rendered.test.tsx` "Kriseplan: saving a scenario …", `mobile.test.ts` (Lagerstatus/Beredskab), mobil-E2E "Beredskab: plan og numre, også uden forbindelse" og E2E `preparedness.mjs`.
- Ikke testet på en rigtig iPhone: om iOS beholder service workeren og kopien i lang tid.

## Ønske 19.12.2026: køreplan ved dødsfald (og sygdom og brand)

- Migration 0037. *Beredskab* har fanerne *Køreplaner* (dødsfald, alvorlig sygdom, efter brand eller vandskade med frister, faser, ansvarlig og henvisninger til PPM; kan sættes i gang som tjekliste med datoer) og *Ved dødsfald* (ønsker til begravelsen, hvem skal have besked, og hvad PPM ved om testamente, pension, forsikringer, lån, faste udgifter, boliger, konti og biler). Køreplanen kan laves som PDF (F86).
- Tests: `packages/core/test/runbooks.test.ts`, `rendered.test.tsx` "Køreplaner: hide a step, start the death runbook …".
- Ikke på telefonen endnu.

## Ønske 19.12.2026: skattemodul

- Migration 0038. *Økonomi › Skat* med indkomstår og underfanerne Overblik, Opgørelser, Fradrag, Kørebog, Bolig, Værdipapirer, Udlejning, Årsudskrift og Satser. Fradragstype på kategorier og posteringer, servicefradrag og grøn istandsættelse på arbejdsordrer, købspris på boliger, skattefrister som årlige opgaver og eksport af året til Excel (F87).
- Tests: `packages/core/test/tax.test.ts` (migration, satser, fradrag med arv og undtagelse, servicefradrag med loft og uden dobbelttælling, befordringsfradrag, opgørelser, forskud mod det registrerede, frister, bolig, værdipapirer, udlejning og Excel) og `rendered.test.tsx` "Økonomi › Skat: an årsopgørelse is saved …".
- Ikke med endnu: skat på telefonen og i MCP.


## Ønske 31.12.2026: events med billetter og invitationer

- Migration 0040. Menupunktet *Events* med *Kommende*, *Har været* og *Alle*, svar og svarfrist på invitationer, personer, billetter og invitationer som bilag, private events, panel på *Overblik* og events i kalender og tidslinje (F89).
- Tests: `packages/core/test/events.test.ts` (migration, svar, datoregler, status, personer og bilag, Overblik, kalender, privat og AI) og `rendered.test.tsx` "Events: an invitation is created …".
- Ikke med endnu: oprettelse og billetter på telefonen. Ikke testet i den rigtige app på Windows.

## Ønske 31.12.2026: gaver og gavekort

- Migration 0042. Menupunktet *Gaver og gavekort* med gavekort (kode, pinkode, beløb, restbeløb, udløb, placering, fotos og kvittering), fanen *Gaver* flyttet fra Bolig og inventar og nu med fotos, panel på *Overblik* og udløb i kalender og tidslinje (F93).
- Tests: `packages/core/test/giftCards.test.ts` (migration, restbeløb, status, Overblik, kalender, koder, AI, privat, oversigt pr. person og anledninger) og `rendered.test.tsx` "Gavekort: a card is created …".
- Ikke med endnu: gavekort på telefonen. Ikke testet i den rigtige app på Windows.
