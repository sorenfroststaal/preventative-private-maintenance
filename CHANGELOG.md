# Ændringer

Hver pull request, der ændrer appen, hæver versionen (`pnpm version:set 0.4.1`) og får sit eget afsnit herunder: patch for rettelser, minor for nye funktioner. Programversionen står i appen i statuslinjen og under *Indstillinger › Arkiv*. `pnpm lint` fejler, hvis versionen ikke er den samme i alle filer, og CI fejler, hvis en pull request ændrer appen uden at hæve versionen og skrive i denne fil.

## 0.35.0 – 31.12.2026

- **Gaver og gavekort:** nyt menupunkt med fanerne *Gavekort* og *Gaver*. Fanen *Gaver* er flyttet hertil fra *Bolig og inventar*; gamle links virker stadig.
- **Gavekort:** gem dem, I har fået, og dem, I giver, med kode, pinkode, beløb, udløbsdato, billeder, kvittering og hvor kortet ligger (rum eller skuffe og fx "i pungen"). Koden kopieres med ét klik.
- **Restbeløb:** skriv, hvad du har brugt, så trækker PPM det fra. *Kan bruges* viser, hvor meget der er tilbage i alt, og *Brugt og udløbet* resten.
- **Udløb:** *Overblik* viser gavekort, der udløber inden for 60 dage, og kalenderen viser udløbsdatoen. Har du selv valgt typer i kalenderen, skal *Gavekort, der udløber* slås til dér.
- **Billeder på gaver:** også gaver kan få fotos og kvittering. Oversigten pr. person tæller gavekort med.
- **Privat:** gavekort kan skjules for andre brugere til en dato ligesom gaver, og billederne på en privat gave eller et privat gavekort skjules med. Gavekort og deres koder deles aldrig med AI, og koderne kan ikke søges frem og står ikke i ændringsloggen.

## 0.34.0 – 31.12.2026

- **AI kan rydde op:** Codex og Claude kan foreslå at arkivere poster (fx dubletter af genstande og dokumenter) og at fjerne eller flytte en kobling, fx et bilag på den forkerte genstand. Intet slettes.
- **Lager og målere:** AI kan foreslå lagerbevægelser ("brugt 2"), optælling, nye målere og aflæsninger. Reglerne er de samme som i appen.
- **Kategorier og regler:** AI kan foreslå nye kategorier og regler til automatisk kategorisering. Regex-regler oprettes stadig kun af dig.
- **Kørebog og boligværdier:** AI kan foreslå ture i kørebogen og ejendomsværdier pr. år.
- **AI kan erstatte billeder:** Codex og Claude kan foreslå et nyt billede i stedet for et, der allerede sidder på en genstand. Det nye overtager navn, kategori og plads alle de steder, det gamle sad, så et hovedfoto bliver ved med at være hovedfoto. Det gamle billede arkiveres og slettes ikke. Kvitteringer og andre bilag kan ikke erstattes.
- **Før og efter i AI-indbakken:** et forslag om at erstatte et billede viser begge billeder med mål, før du godkender.
- **AI kan rette dokumenter:** navn, dato og nu også kategori på dokumenter, der allerede ligger i arkivet. AI-indbakken viser det gamle og det nye navn.
- Alt skal stadig godkendes i AI-indbakken, som beskriver hvert forslag på dansk.

## 0.33.0 – 31.12.2026

- **Abonnementer:** ny fane *Økonomi › Abonnementer* til streaming, musik, lydbøger, cloud, backup, software og andre digitale abonnementer. Øverst står prisen pr. måned og år, og hvad hver type koster; klik på en type for kun at se den. Et abonnement har pakke, personer, betalingsmåde, binding, gratis prøveperiode og siden, hvor det opsiges. Typerne kan rettes under *Lister*.
- **Koblet til posteringer:** PPM foreslår abonnementer ud fra dine posteringer og faste udgifter. Under fanen *Posteringer* på abonnementet kobler du betalingerne, også dem med en anden tekst på kontoudtoget, og ser, hvad det har kostet. Fanen findes også på almindelige faste udgifter. Prisstigninger vises øverst.
- **Koblet til budgettet:** for hver kategori med abonnementer vises budgettet, det brugte og de faste udgifter. *Læg i budgettet* eller *Hæv budgettet* retter beløbet pr. måned.
- **Ét beløb, ét sted:** et abonnement er en fast udgift med en type, så det tæller kun med én gang. En gratis prøveperiode giver en opgave en uge før, den slutter.
- **Kvalitet og stand:** komponenter og genstande kan vurderes fra 1 til 5 for kvalitet og stand med en note. *Genstande* har fået kolonnerne *Kvalitet*, *Stand* og *Note til kvalitet og stand*; de er helt tomme, når der ikke er udfyldt noget. Slå *Vis også komponenter* til for at se komponenterne i listen. Vurderingen står også under fanen *Komponenter*.
- **Rettet:** en ny kontakt under *Beredskab › Kontakter og steder* kan gemmes uden at sætte flueben ved *På kontaktkortet til børn*. Når du retter en kontakt, mister den ikke længere koblingen til personen eller virksomheden.

## 0.32.0 – 31.12.2026

- **Events:** nyt menupunkt til det, I skal til og har været til. *Kommende*, *Har været* og *Alle* viser invitationer (bryllup, konfirmation, begravelse …) og billetter (koncert, teater, kamp …) med dato, klokkeslæt, sted og hvem der skal med. Eventtyperne kan rettes under *Lister*.
- **Billetter og invitationer:** vælg filerne (PDF, billede eller mail), når du opretter eventet, eller tilføj dem senere under *Billetter og bilag*. Dokumenter har fået kategorierne *Billet* og *Invitation*.
- **Svar på invitationer:** *Ja, vi kommer*, *Måske* eller *Nej tak* med svarfrist, hvem der skal svares til, påklædning og gaveønsker. PPM husker, hvornår I svarede, og markerer en overskredet svarfrist.
- **Overblik og kalender:** *Overblik* viser invitationer, der mangler svar, og events de næste 30 dage. Kalenderen og tidslinjen viser events og svarfrister. Har du selv valgt typer i kalenderen, skal *Events* slås til dér.
- **Privat:** et event kan gøres privat, fx en overraskelsesfest. Så er det og dets bilag skjult for andre brugere. Events deles aldrig med AI, og menupunktet kan slås fra under *Indstillinger › Moduler*.
- **Skarpt logo i installationsguiden:** logoet på velkomst- og slutsiden og øverst på de andre sider er tegnet op i højere opløsning og tilpasses skærmens skalering (125 %, 150 %, 200 % …), så kanterne ikke længere er takkede. Det gælder også afinstallationen.

## 0.31.0 – 19.12.2026

- **Faste udgifter fundet i posteringerne:** *Økonomi › Faste udgifter* foreslår abonnementer og andre udgifter, der kommer igen hver måned, kvartal, halve år eller år, men som ikke er registreret. *Opret* laver den faste udgift og kobler posteringerne til den; *Ikke en fast udgift* skjuler forslaget.
- **Prisstigninger:** stiger en fast udgift (fx et abonnement), står det øverst under *Faste udgifter* med stigningen i procent og pr. år. *Ret beløbet* opdaterer udgiften, *Ignorér* skjuler den til næste betaling.
- **Afdragsplan for lån:** et lån har fanen *Afdragsplan* med renter, afdrag og restgæld pr. år (og pr. ydelse), hvornår lånet er betalt ud, og hvad et ekstra afdrag sparer i renter.
- **Værdi og garantier:** *Bolig og inventar* har fanen *Værdi og garantier* med købspris, værdi nu (afskrevet over levetiden), garanti og reklamationsret for alle ting, summer, en advarsel om garantier, der snart udløber, og forsikringsrapporten. Genstande har fået feltet *Levetid (år)*.
- **Målere:** *Bolig og inventar › Målere* til el, vand, varme og gas. Skriv tællerstanden ind, når du aflæser, og se forbruget pr. år og ændringen fra året før. En ny måler markeres, så forbruget ikke bliver negativt.
- **Dokumenter pr. skatteår:** *Dokumenter* har kolonnen *Skatteår* og knappen *Eksportér skatteår…*, der kopierer årets bilag til `eksport/skatteaar/<år>/`.
- **Årsrapport:** under *Eksport* vælger du et år og ser økonomi, budget, faste udgifter, lån og rentefradrag, vedligehold, forbrug, inventarets værdi og bilag samlet. *Gem som PDF* gemmer rapporten.

## 0.30.0 – 19.12.2026

- **Skat:** ny fane *Økonomi › Skat* med valg af indkomstår. *Overblik* viser registrerede fradrag, restskat eller overskydende skat, forskudsopgørelser der bør rettes, og arbejdsordrer med fradrag, der mangler noget.
- **Forskuds- og årsopgørelser:** skriv tallene ind pr. person og år, og gem PDF'en som bilag. Den nyeste forskudsopgørelse sammenlignes felt for felt med årsopgørelsen, og *År for år* viser skattepligtig indkomst, fradrag, skat og restskat. PPM markerer, når fradragene på forskudsopgørelsen ligger langt fra dem, du har registreret.
- **Fradrag:** giv en kategori en fradragstype (befordring, servicefradrag, grøn istandsættelse, renter, fagforening, A-kasse, gaver til foreninger, privat pension, andet), så summeres posteringerne pr. år og person. En enkelt postering kan få sin egen type eller markeres som *Ikke et fradrag*.
- **Servicefradrag fra arbejdsordrer:** arbejdsordrer har fået *Skattefradrag*, *Arbejdsløn uden moms* og *Trækkes fra af*. Arbejdslønnen summeres pr. person med årets loft (2026: 18.300 kr. servicefradrag og 9.000 kr. grøn istandsættelse), og PPM viser, hvis fakturaen mangler.
- **Kørebog:** ture med bil, person og formål. Befordringsfradraget regnes pr. dag over 24 km (2026: 3,17 kr. og 1,59 kr. over 120 km), og ved erhvervsmæssig kørsel vises den skattefri godtgørelse efter statens takst.
- **Bolig, værdipapirer og udlejning:** ejendoms- og grundværdi pr. år, købspris på boligen og forbedringer fra arbejdsordrer; depoter (aktiesparekonto, frie midler, pension) med afkast pr. år og anslået ASK-skat; indtægter og udgifter ved udlejning.
- **Frister og årsudskrift:** årsopgørelsen, fristen for rettelser, restskat og forskudsopgørelsen kan oprettes som årlige opgaver med påmindelse. *Årsudskrift* kan udskrives eller eksporteres til Excel. Satserne kan rettes under *Satser*.

## 0.29.0 – 19.12.2026

- **Køreplan ved dødsfald:** under *Beredskab › Køreplaner* står, hvad der skal ske, hvis en i husstanden dør – de første døgn, den første uge, den første måned og senere, med frister (fx anmeldelse inden 2 hverdage og begravelse inden 8 dage), hvem der gør hvad, og links til det, PPM allerede ved. Ret trinnene, skjul dem, I ikke skal bruge, og tilføj jeres egne.
- **Sæt køreplanen i gang:** når det sker, bliver køreplanen til en tjekliste med datoer, som kan krydses af. Overskredne frister vises.
- **Ved dødsfald:** ønsker til begravelse eller bisættelse pr. person, en liste over hvem der skal have besked, og et samlet overblik over testamente, pension, forsikringer, lån, faste udgifter og abonnementer, boliger, konti og biler.
- **Alvorlig sygdom og efter brand eller vandskade:** samme slags køreplan med forslag til trin. Strømsvigt og storm står stadig i kriseplanen.
- **Køreplan som PDF:** til de efterladte, der ikke bruger PPM – med trin, ønsker, beskedliste og overblik.

## 0.28.0 – 19.12.2026

- **Kriseplan:** under *Beredskab › Kriseplan* skriver husstanden, hvad I gør ved strøm-, vand- og varmesvigt, brand og evakuering, net-, mobil- og betalingssvigt samt storm og skybrud – med mødested og en ansvarlig. PPM giver et forslag, indtil I skriver jeres eget.
- **Kontakter og steder:** kontakter i en krise (fx nabo og familie) og vigtige steder som hovedhane, sikringer og stopventil, koblet til bygningsdele, rum og genstande.
- **Beredskabstaske:** markér en opbevaring som beredskabstaske, og se indholdet mod en huskeliste.
- **Nødmappe (PDF):** numre, kontakter, forsikringer med skadetelefon, kriseplanen, helbred (medicin, allergier og blodtype), tasken, lageret og kontaktkort til børnene – klar til print. Blodtype vælges under Helbred.
- **På telefonen:** *Beredskab* på Overblik med opkald med ét tryk. Telefonen gemmer en kopi, så planen kan læses, selv om computeren eller nettet er nede.

## 0.27.0 – 19.12.2026

- **Beredskab:** nyt menupunkt, der viser, om husstanden kan klare sig selv i 3 døgn ved strømsvigt, vandsvigt eller storm. PPM regner behovet ud fra husstandens personer (3 liter vand og én døgnration mad pr. person pr. døgn) og viser dækningen for vand, mad, medicin, førstehjælp, hygiejne, varme, lys, batterier og powerbanks, kontanter, FM-radio, jodtabletter (personer under 40) og husdyr. Antallet af døgn kan ændres.
- **Holdbarhed:** genstande har fået *Beredskab* (kategori) og *Holdbar til*. En beredskabsvare får en påmindelse 30 dage før, den udløber, og udløbne varer tæller ikke med.
- **Påmindelser:** *Halvårligt eftersyn* og *Oplad powerbanks* (hver 3. måned) slås til på siden Beredskab og bliver til opgaver.
- **Overblik og Lagerstatus:** Overblik viser, hvad der mangler, og hvad der udløber. Lagerstatus har filtret *Beredskab* og kolonnen *Holdbar til* – også på telefonen.
## 0.26.1 – 19.12.2026

- **Extruda-ikoner i installationsprogrammet:** installations- og afinstallationsprogrammet viser Extruda-symbolet i titellinjen, øverst til højre og på velkomst- og slutsiden i stedet for NSIS' standardikoner. Selve app-ikonet er uændret.

## 0.26.0 – 14.12.2026

- **Dagbog:** under *Kommunikation › Dagbog* skriver du indlæg med dato, titel og tekst. Et indlæg kan være privat (kun for dig) eller fælles for alle lokale brugere og kan kobles til personer, ting, sager, policer og andet. Billeder og bilag tilføjes, når indlægget er gemt.
- **På det, det handler om:** genstande og sager har fået fanen *Dagbog* med de indlæg, der er koblet til dem.
- **På telefonen:** *Skriv i dagbogen* på *Overblik* med billeder, personer, en ting og *Privat*. *Læs dagbogen* viser de indlæg, du må se.

## 0.25.0 – 14.12.2026

- **Start forsikringssag:** under *Forsikring › police › Skadesager* opretter *Start forsikringssag* både skadesagen på policen og en sag under *Kommunikation*, hvor forsikringsselskabet er instans. Skadesagen har et link til sagen.
- **Sager på det, de handler om:** genstande og komponenter samt policer har fået fanen *Sager* med *Ny sag*: forsikring (vælg policen – dem, der dækker genstanden, står først), reklamation, læge eller en anden slags. Sagen vises både på genstanden, på policen og under *Kommunikation*, hvor al korrespondance med selskabet, butikken eller lægen logges. En genstand viser også sager om dens komponenter.
- **Hører til:** en sag under *Kommunikation* viser øverst, hvad den hører til, med links til genstanden, policen osv.
## 0.24.0 – 14.12.2026

- **Failsafe ved afinstallation:** sætter du flueben ved *Slet programdata* under afinstallationen, skal du skrive SLET i en lille boks, før noget slettes. Skriver du noget andet, eller trykker du *Annullér*, bevares dataene. Fluebenet hedder nu *Slet programdata (indstillinger og cache – ikke dit arkiv)*: dit arkiv med database og bilag ligger i den mappe, du selv har valgt, og bliver aldrig slettet af installationsprogrammet.

## 0.23.0 – 14.12.2026

- **Lagerstatus på pc'en:** *Bolig og inventar* har fået fanen *Lagerstatus* med dine forbrugsvarer (eller alle genstande) med rum, opbevaring, antal, status og hvornår de sidst blev tjekket. Du kan filtrere på placering og opbevaring i kolonnerne. Hver række har −, +, ✓ (tjek af ved optælling) og *Skal købes*. Klik på en række for at rette med note og *Brugt på* eller rette til et optalt antal.
- **Lagerstatus på telefonen:** under *Ting* kan du skifte til *Lagerstatus*. Den har samme liste med filter på rum og søgning samt store −, + og ✓. Tryk på en vare for at rette med note, *Brugt på*, optalt antal og *Skal købes*.

## 0.22.0 – 14.12.2026

- **Forbrugsvarer:** genstande og komponenter har fået fluebenet *Forbrugsvare* med *Enhed* (stk., m, g, kg …) fra listen *Enheder* under *Lister*, som du selv kan udvide. Fluebenet sættes af sig selv, når du vælger rollen *Forbrugsstof* eller *Reservedel*.
- **Kolonner:** genstandslisten har *Forbrugsvare* (Ja/Nej) og *Antal* med enhed, fx "2,5 kg", så du kan filtrere på kun forbrugsvarer.
- **Ret antallet op og ned:** en forbrugsvare har fanen *Lager* med − og +, en note og *Brugt på*, hvor du vælger den genstand eller komponent, varen blev brugt på. Du kan også rette til et optalt antal. Rettelsen kommer i *Historik* på varen og på den genstand, den blev brugt på.

## 0.21.0 – 14.12.2026

- **Opbevaring under rum:** under *Bolig og inventar › Boliger og rum* vises rum og opbevaring som et træ med antal genstande. Hvert rum og hver opbevaring har *+ Opbevaring*, så du fx kan oprette en reol i garagen, en hylde på reolen og en bøtte på hylden.
- **Opbevaringstyper:** typen vælges fra listen *Opbevaringstyper* under *Lister* (Skab, Reol, Hylde, Skuffe, Kasse, Flyttekasse, Bøtte, Pose, Andet), som du selv kan rette og udvide.
- **Ny kolonne:** genstandslisten har fået kolonnen *Opbevaring* ved siden af *Placering* (rummet). Begge kan sorteres og filtreres. Overalt hvor du vælger en placering, også på telefonen, står stien, fx "Garage › Reol › Bøtte 3".
## 0.20.0 – 14.12.2026

- **Detaljepanelet står fast i højre side:** i alle tabeller (fx Forsikring, Bolig og inventar og Økonomi) bliver panelet stående i højre kant, mens tabellen scroller. En bred tabel scroller nu sidelæns under panelet i stedet for at skubbe det ud af vinduet. Panelet har sin egen scroll til lange formularer.
- **Åbn panelet igen:** har du lukket detaljepanelet, åbner knappen *Detaljepanel* under *Visning* i statuslinjen det samme panel igen. Knappen lukker også et åbent panel.

## 0.19.0 – 14.12.2026

- **Privat med udløbsdato:** genstande, komponenter og gaver har fået fluebenet *Privat – kun synlig for mig*. Når det er sat, kan du vælge *Privat til og med*, fx 24.12 for en julegave. Fra dagen efter kan alle se posten igen.
- **Det private følger med:** en privat genstand skjuler også dens komponenter, bilag og posteringer samt gaver, opgaver, arbejdsordrer og udlån, der hører til den. En privat gave skjuler den genstand, den peger på. Andre brugere ser det hverken i lister, søgning, Overblik, kalender, forsikringsrapporten, på telefonen eller via AI (MCP). Beløbene tæller stadig med i summer, men uden tekst.
- **Telefonen:** *Ny genstand* og *Ny gave* har samme flueben og dato, så en gave kan registreres privat i butikken.
- Kun du kan gøre noget privat for dig selv, og andre kan ikke rette en post, der er privat for dig. Genstandslisten viser en lås ved dine private genstande. Det er ikke en sikkerhedsgrænse, fordi arkivet ikke er krypteret.

## 0.18.0 – 13.12.2026

- **Vis alle i filtermenuen:** når en kolonne har mange værdier (fx 705 debitorer), viser listen med afkrydsningsfelter i filtermenuen stadig de første 300, men nu med knappen *Vis alle* nederst, så du kan få resten frem uden at søge.
- **Ny indstilling:** *Vis altid alle værdier i filtermenuer* under *Indstillinger › Moduler og udseende › Filtre i tabeller*. Slået til viser filtermenuerne i alle tabeller alle værdier med det samme. Standard er fra.

## 0.17.1 – 13.12.2026

- **Posteringer er meget hurtigere:** *Økonomi › Posteringer* tegnede alle hentede posteringer på én gang, og hver række havde rullelister med alle kategorier, firmaer, personer og komponenter. Med 3.000 posteringer blev det over en million elementer på siden, så listen var længe om at åbne, hvert klik tog sekunder, og resten af programmet blev langsomt bagefter. Nu:
  - Rullelisterne i en række (Kategori, Debitor/Kreditor og Komponent) fyldes først, når du klikker eller tabber ind i dem. Indtil da viser de bare den valgte værdi.
  - Listen tegner de første 150 rækker og flere, efterhånden som du ruller ned (eller klikker *Vis flere*). Totalen i bunden, *Vælg alle viste* og kolonnefiltrene gælder stadig alle posteringer.
  - Søgningen venter, til du holder en kort pause i skrivningen, i stedet for at søge på hvert tastetryk.
  - Store søgeresultater bliver ikke længere liggende i hukommelsen i fem minutter, efter du har forladt siden.
- I en test med 3.000 posteringer faldt antallet af elementer fra ca. 1,1 mio. til ca. 4.000, og første visning gik fra 45 til 1 sekund (målt i testmiljøet, ikke i appen).

## 0.17.0 – 13.12.2026

- **Tag billede, når du opretter en genstand på telefonen:** formularen *Ny genstand* under *Ting* har fået *Tag billede* lige under navnet. iPhone tilbyder kamera eller fotobibliotek, og du kan tage flere billeder og fjerne dem igen med krydset, før du gemmer. Billederne sendes til genstanden, når den er oprettet (*Opret genstand med 2 billeder*). Kommer billederne ikke med, er genstanden stadig oprettet, og du kan åbne den og tilføje dem derfra.
- **Ret personer på telefonen:** under *Folk* har en person uden for husstanden fået knappen *Ret*, hvor du kan rette navn, relation og noter (fx tøjstørrelse eller ønsker). Noterne vises på personen. Personer i husstanden rettes stadig på computeren.

## 0.16.0 – 13.12.2026

- **Kolonnefiltre søger i alle posteringer:** i *Økonomi › Posteringer* finder et filter i en kolonne (fx én debitor, en kategori eller en tekst) nu alle posteringer i den valgte periode, ikke kun dem under loftet. Databasen filtrerer selv på Dato (år), Konto, Kategori, Debitor/Kreditor og Personer, så kun de matchende posteringer hentes. Afstemte måneder vises som enkeltposteringer, mens et filter er slået til.
- **Alle værdier i filterlisterne:** listen med afkrydsningsfelter i kolonnefiltrene viser alle værdier i perioden (fx alle debitorer), også dem, der ikke er blandt de hentede posteringer.
- **Loftet gælder visningen:** passer flere posteringer til filtrene end loftet, vises de første, og totalen i bunden tæller dem alle.
- **Ny indstilling:** *Kolonnefiltre søger i alle posteringer* under *Indstillinger › Moduler og udseende › Posteringer* (og i statuslinjens menu). Standard er til; slå den fra, hvis filtrene kun skal virke på de hentede posteringer.

## 0.15.0 – 13.12.2026

- **Antal posteringer i statuslinjen:** når *Økonomi › Posteringer* er åben, viser statuslinjen nederst, hvor mange posteringer listen viser, og hvor mange der i alt passer til perioden og søgningen, fx *Viser 5.000 af 12.345 posteringer*. Så kan du se, om loftet under *Indstillinger* skal sættes op. Afstemte måneder, der vises som totaler, tælles ikke med.
- **Ret loftet fra statuslinjen:** klik på *Viser X af Y posteringer*, så åbner indstillingen for, hvor mange posteringer listen højst henter, lige over statuslinjen. Den er den samme som under *Indstillinger › Moduler og udseende*. Escape eller et klik ved siden af lukker den.
- **Filterlinjen står på én linje:** i *Økonomi › Posteringer* hang *Ny postering* og *Nulstil filtre* højere end søgefeltet, Periode og Fra/Til. Nu står de på linje.

## 0.14.0 – 09.12.2026

- **Rullelister i posteringstabellen:** i *Økonomi › Posteringer* vælges Debitor/Kreditor, Personer og Komponent nu direkte i rækken, ligesom Kategori, i stedet for via understregede links og en dialog.
- **Én kolonne for debitor og kreditor:** *Debitor* og *Kreditor* er slået sammen til kolonnen *Debitor/Kreditor* med én rulleliste med virksomheder og personer. De værdier, der stod under Kreditor, er bevaret. Om posteringen er en indtægt eller en udgift, ser du i kolonnen *Type*.
- **Personer som flervalg:** kolonnen *Personer* åbner en liste med afkrydsning, hvor du vælger en husstand og så mange personer, du vil. Valget gemmes, når listen lukkes (*Færdig*, et klik ved siden af eller Escape).
- **Kun denne eller alle valgte:** har du valgt flere posteringer, spørger Debitor/Kreditor, Personer og Komponent, om ændringen skal gælde kun denne postering eller alle de valgte, ligesom Kategori. Ændringen på alle valgte kan fortrydes med Ctrl+Z.
- **Note som kolonne:** noten skrives direkte i kolonnen *Note* i et felt med flere linjer og gemmes, når du forlader feltet (Ctrl+Enter gemmer med det samme, Escape fortryder). Linkene *Kobl* og *Note* er fjernet.
- **Færre filtre over tabellen:** *Alle personer* og *Kun uden kategori* er fjernet, fordi filtrene i kolonneoverskrifterne gør det samme.
- **Ny postering:** knappen *Ny postering* opretter en postering i hånden (fx en kontant betaling) med konto, dato, tekst, beløb, kategori og note. Den bliver aldrig regnet som en dublet, når du senere importerer et kontoudtog.
- **Tidslinjen på Overblik:** forklaringerne for søjleserier (fx *Udførte opgaver* og *Opgaver med frist*) blev beskåret, fordi de arvede designet fra en statuslinje. Det er rettet, så de ser ud som de andre. Fluebenet *Skjul kategorier uden punkter* øverst fjerner serier, der ikke har noget i perioden, fra grafen, tabellen og forklaringen (gemmes med visningen). Ved siden af periodeknapperne kan du vælge en *Fra*- og *Til*-dato.
- **Fra- og til-dato i Økonomi › Overblik:** ud over 6, 12 og 24 måneder kan du vælge en fra- og en til-dato for graferne (indtægter og udgifter, madbudget og historik pr. kategori).
- **Mærke i genstandstabellen:** *Bolig og inventar › Genstande* har fået kolonnen *Mærke* lige efter *Navn* (for biler vises bilens mærke). Den kan sorteres og filtreres som de andre kolonner.
- **Posteringer på genstanden:** en genstand har fået fanen *Posteringer*, som automatisk viser alle posteringer, hvor genstanden (eller en af dens komponenter) er valgt i kolonnen *Komponent* under *Økonomi › Posteringer*, med summen nederst.
- **Åbn mappe i Eksport:** ved eksportmappen og dokumentmappen er der en knap *Åbn mappe*, som åbner mappen i Stifinder (Finder på Mac).

## 0.13.0 – 09.12.2026

- **Loft over posteringslisten i Indstillinger:** under *Indstillinger › Moduler og udseende › Posteringer* bestemmer du, hvor mange posteringer listen under *Økonomi › Posteringer* højst henter. Standard er stadig 5.000. Du kan skrive et andet tal eller sætte flueben i *Ingen grænse*. Rammer listen loftet, står der under tabellen, at den kun viser de seneste posteringer, med et link til indstillingen.
- **Afstemning af måneder og år:** under *Økonomi › Posteringer › Afstemning* afstemmer du en måned eller et helt år. Afstemte måneder vises øverst som én række med antal, indtægter, udgifter og i alt, og et klik folder totalerne ud pr. kategori og pr. kreditor/debitor. Deres posteringer hentes ikke ind i listen, så loftet tæller kun de åbne måneder. Ændres en postering i en afstemt måned bagefter, står der *ændret efter afstemning* med knappen *Afstem igen*. *Fjern afstemning* åbner måneden igen. Med *Vis afstemte måneder som enkeltposteringer* (eller når loftet er *Ingen grænse*) ser du de rigtige posteringer i stedet, og søgning og filtre viser altid enkeltposteringer.

## 0.12.0 – 09.12.2026

- **Vælg flere posteringer:** *Økonomi › Posteringer* har fået en afkrydsningsboks foran hver postering og én i overskriften til alle viste, ligesom de andre tabeller. Shift-klik vælger et område, og Ctrl-klik (Cmd på Mac) på rækken vælger eller fravælger den. Mens der er valgt posteringer, viser linjen over tabellen "<n> valgt" og **Sæt kategori**, som sætter (eller fjerner) kategorien på alle de valgte på én gang.
- **Skift kategori på én eller alle valgte:** vælger du en kategori i rullelisten på en postering, mens flere er valgt, spørger appen, om kategorien skal sættes på **kun denne postering** eller på **alle valgte**. Du kan samtidig lave en regel ("Brug altid for tekster der indeholder…"). Ændringen på alle valgte sker på én gang og kan fortrydes med Ctrl+Z.
- **Rettelse af Shift-klik i alle tabeller:** Shift-klik vælger nu kun området fra den sidst klikkede række til den, du klikker på. Før blev en række, du havde valgt for sig selv tidligere, ved med at være valgt. Et nyt Shift-klik flytter enden af området i stedet for at lægge til. Hold Ctrl (Cmd) nede sammen med Shift for at lægge området til det, der allerede er valgt. Gælder genstande (liste og træ), arbejdsordrer, dokumenter og posteringer.

## 0.11.0 – 09.12.2026

- **Simpelt login som i Windows:** login-skærmen viser kun den valgte konto i midten og de andre brugere nederst i hjørnet. Arkivets mappe og *Skift arkiv* er væk fra skærmen (arkivet skiftes nu under *Indstillinger › Generelt*). Har kontoen en PIN-kode, logger appen på, så snart det sidste ciffer er tastet; en forkert kode ryddes med beskeden "PIN-koden er forkert". Uden PIN er det bare *Log på* (eller Enter). PIN-koder fra før denne version virker stadig; her logger appen på, så snart koden er rigtig, og Enter siger, hvis den er forkert.
- **Automatisk login:** under *Indstillinger › Brugere og login* vælger du, hvilken konto der logges på, når appen starter på denne computer. Uden PIN går appen direkte ind; med PIN starter den med at spørge efter koden. *Skift bruger* viser altid login-skærmen.
- **PIN-kode til og fra:** én kontakt, *Brug PIN-kode, når jeg logger på*. Slås den fra, fjernes koden; slås den til, vælger du en ny.
- **Enklere indstillinger:** *Indstillinger* er delt i fanerne *Generelt*, *Brugere og login*, *Moduler og udseende* og *AI og mobil*. Moduler og farver er samlet i én tabel med ikon, navn, kontakten *Vis* og farven for hvert modul.
- **Nyt modul Eksport:** et nyt punkt i menuen. *Eksportér hele PPM til Excel* laver én Excel-fil med et oversigtsark og et ark for hver tabel. Når en række henviser til en anden tabel (fx en genstands rum, en posterings kategori eller et dokuments genstand), står der navnet, og du kan klikke dig hen til rækken. Beløb står i kroner og datoer som datoer. Du kan få alle dokumenter kopieret med til en mappe, du selv vælger, og Excel-filen linker til dem. Du kan også eksportere én bestemt liste som Excel, CSV eller JSON, og *Alt som JSON* og kalenderen (ICS) er flyttet hertil.
- **Eksportér til Excel fra en tabel:** hver tabels visningsmenu har *Eksportér til Excel*, som gemmer tabellen præcis som du ser den (de viste kolonner, sorteret og filtreret) i arkivets mappe *eksport*. Det gælder fx posteringer og listerne under *Lister*.

## 0.10.1 – 09.12.2026

- **E2E på Windows er stabil igen i CI:** `build-windows` fejlede af og til, fordi appen ikke kom op i et E2E-script: enten kunne WebDriver ikke koble sig på WebView2 ("unable to connect to renderer"), eller vinduet nåede aldrig login-skærmen. Scripts starter nu appen gennem en fælles hjælper, der i CI lukker en app tilbage fra det forrige script, venter op til 45 sekunder på appens første skærm og prøver igen op til tre gange, hvis appen ikke starter. Fejl efter den første skærm prøves aldrig igen, så rigtige fejl stadig fejler jobbet. Appen selv er uændret.

## 0.10.0 – 09.12.2026

- **AI kan foreslå kreditor og debitor på posteringer:** et forslag fra Claude, Codex eller en anden AI-forbindelse kan nu sætte kreditor (den, der modtager pengene), debitor (den, der betaler) og husstand på en postering, ikke kun kategori og note. Kreditor og debitor kan være en virksomhed eller en person, også en virksomhed, der oprettes i samme forslag. Vælges en person, fjernes en tidligere virksomhed og omvendt, ligesom i appen. Forslaget skal stadig godkendes i AI-indbakken.
- **AI kan foreslå personer og komponent på posteringer:** et forslag kan sætte, hvilke personer en postering hører til, og hvilken genstand, komponent eller bil den er en udgift til (kolonnen *Komponent*), også en genstand, der oprettes i samme forslag.
- **AI kan foreslå personkoblinger:** et forslag kan knytte husstandens personer til en genstand eller en fast udgift og knytte en person til en eller flere virksomheder. En liste i forslaget sætter præcis de personer eller virksomheder, ligesom vælgerne i appen. Koblingerne vises under *Koblinger*, når du folder en operation ud i AI-indbakken.
- **Reservedele kan foreslås:** AI kan nu oprette og rette reservedele på en genstand. Typen stod i specifikationen, men manglede i programmet.

## 0.9.0 – 09.12.2026

- **Ens trævisning under Lister:** *Rum og placeringer*, *Virksomheder* og *Økonomikategorier* vises nu som træ på samme måde. En post med underposter har en lille **+ / −** foran navnet, som folder underposterne ud og ind (uden at åbne posten). Hvert niveau er rykket lige langt ind, og navne på samme niveau flugter, også når en post ikke har underposter. Tegnet "└" foran underposter er fjernet. *Fold alle ud* og *Fold alle sammen* står i værktøjslinjen, og piletasterne højre/venstre folder den markerede række ud og ind. Hvad der er foldet sammen, huskes for hver liste på computeren. Mens du søger eller filtrerer, er alt foldet ud, så et fund aldrig gemmer sig. *Rum og placeringer* har også fået "Vis som træ".
- **Egne ikoner i SVG-format:** ikonvælgeren på en post har en ny gruppe *Egne ikoner* med **+ Upload SVG-ikon…**. Det uploadede ikon vælges med det samme og kan bagefter bruges på alle poster, ligesom de indbyggede ikoner. Uden farve vises filens egne farver; vælges en farve, farves ikonets form med den. Filer med scripts, hændelser, indlejret HTML eller links til andre filer afvises med en besked, og filen må højst fylde 100 kB. *Slet det valgte egne ikon* fjerner ikonet, og poster med det får deres standardikon igen. Ikonerne gemmes i arkivet (ingen migration).

## 0.8.0 – 09.12.2026

- **Indlæsningsindikator ved eksport og import:** *Indstillinger › Eksport* (CSV, JSON, *Alt som JSON* og ICS), *Tag backup…* og *Gendan fra backup…* viser nu en snurrende indikator med en tekst som "Eksporterer hele databasen som JSON…", mens arbejdet kører, og knapperne er låst imens. Det samme gælder *Økonomi › Importér kontoudtog*, både når forhåndsvisningen bygges ("Læser kontoudtoget og finder dubletter…") og når posteringerne importeres ("Importerer 42 posteringer…").
- **Biler under Bolig og inventar:** biler står nu i listen *Genstande* sammen med genstandene, mærket "Bil" og med nummerplade, købsdato og pris. Et klik åbner bilen under *Bil*. Bilerne er ikke med i trævisningen og massevalget, og de vises ikke, når modulet *Bil* er slået fra.
- **En bil som komponent på en postering:** kolonnen *Komponent* under *Økonomi › Posteringer* kan nu også knyttes til en bil ("Bil: Familiebil"). Udgiften tæller med under bilens *Koblede posteringer*. En postering har stadig én komponent: vælger du en bil, erstatter den en genstand og omvendt.

## 0.7.1 – 05.12.2026

- **E2E på Windows virker igen i CI:** WebDriver kunne ikke koble sig på appen ("DevToolsActivePort file doesn't exist"), fordi WebView2 ignorerer `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`, når appen selv sender browserargumenter. Appen lægger nu variablen til sine egne argumenter, når den er sat. Uden variablen er appen uændret. Trinnet i `build-windows` blokerer nu jobbet, når det fejler, så fejlen ikke længere skjules.
- **CI:** `actions/checkout`, `actions/setup-node` og `actions/upload-artifact` er opgraderet til v7 og `pnpm/action-setup` til v6, som kører på Node 24. Advarslerne om Node.js 20 er væk.

## 0.7.0 – 05.12.2026

- **Slå moduler fra:** *Indstillinger › Moduler* har en kontakt for hvert modul (Opgaver, Kalender, Bolig og inventar, Arbejdsordrer, Bil, Økonomi, Madplan, Forsikring, Helbred, Dokumenter, Kommunikation og AI-indbakke). Et slukket modul forsvinder fra menuen, overblikket, kalenderen og søgningen. Data bliver liggende og kommer frem igen, når modulet slås til. Kun en administrator kan ændre modulerne.
- **Alle rullelister kan rettes under Lister:** den nye fane *Faste værdier* samler de rullelister, hvis værdier programmet selv bruger (fx status på arbejdsordrer, policetyper, perioder og bilagsroller). Hver værdi kan få sit eget navn og skjules i rullelisterne. Navnet bruges overalt, også i tabeller og filtre.
- **Butiksafdelinger** på indkøbslisten er en liste under *Lister*, så du kan tilføje og omdøbe afdelinger.
- **Afstand:** en værktøjslinje (fx *Periode* i *Økonomi › Overblik*) og kortet eller tabellen under den rører ikke længere hinanden. Det gælder også Pension, rum under en bolig og madplanens dage.
- **Rettelser:** kantlinjerne i *Udgifter pr. kategori* flugter igen. *+ Betalingskanal* under Konti står ude til højre. Farven for Kommunikation kan nu ændres under *Udseende* (før var feltet tomt, og valget blev ikke gemt).

## 0.6.0 – 04.12.2026

- **Mac-udgave:** CI bygger en `.dmg` til Apple Silicon og en til Intel-Mac med `ppm-mcp`, ved hver pull request og på main. Appen er ikke signeret med et Apple-certifikat; README forklarer, hvordan den åbnes første gang (højreklik › Åbn, eller `xattr -cr /Applications/PPM.app`).
- **Tekster på en Mac:** kryptering (FileVault), *Vis i Finder*, firewall-spørgsmålet og genvejene ⌘Z og ⌘K følger styresystemet.
- **Mobiladgang på en Mac:** routeren genkendes også på macOS (`route` og `arp`), så mobiladgang kan starte af sig selv på et godkendt netværk.

## 0.5.0 – 04.12.2026

- **Kolonnefiltre i stedet for rullelister:** *Kommunikation* har ikke længere rullelisterne *Status* og *Instans eller kontakt*. Standardvisningen filtrerer kolonnen *Status* til åbne og afventende sager (*Nulstil filtre* viser også de afsluttede), og den nye kolonne *Kontakter* viser instansen og alle kontakter på sagen og kan filtreres. *Genstande* har fået kolonnerne *Ejere* (personer og husstand) og *Bolig* i stedet for rullelisterne *Ejer* og *Bolig*. *Gaver* har kolonnerne *Givet / fået* og *Person* i stedet for rullelisterne, og året vælges i kolonnen *Dato*. Opsummeringen pr. person følger året, og et klik på en person filtrerer listen.
- **Ens "Ny …"-knap:** knappen er altid blå med et plus. Den står øverst til højre på sider uden faner og yderst til højre i værktøjslinjen over tabellen på sider med faner (Genstande, Bygningsdele, Husdyr, Boliger, Opskrifter, Lån, Pension, Testamente, Faste udgifter, Helbred, Udlån og Gaver). *Registrér gave* hedder nu *Ny gave*, *Lån noget ud* hedder *Nyt udlån*, og *Tilføj* i Helbred hedder *Ny registrering*. *Ny opgave* åbner en dialog som alle andre sider i stedet for en formular over tabellen. Bygningsdele og husdyr har fået søgning og *Nulstil filtre*.
- **Rækker åbner panelet til højre overalt:** en registrering i *Helbred* og en fast udgift åbnes nu i panelet ved siden af listen (med *Luk* og *Arkivér*) i stedet for en dialog. Alle rækker kan åbnes med klik, Enter og mellemrum. Taster i en knap eller et felt inde i rækken åbner den ikke. *Faste udgifter* har fået samme værktøjslinje som de andre tabeller.
- **Overblik** viser sidehovedet med ikon, også mens siden indlæser.
- **Arbejdsordrer** hedder også *Arbejdsordrer* i kolonnen *Modul* i Opgaver og i søgningen (før "Vedligehold").
- **Ens rullelister:** et tomt valg står som *– vælg –* i felter, der skal udfyldes, og *– ingen –* i valgfri felter. Valget, der opretter nyt, hedder altid *+ Ny …* (fx *+ Nyt rum…*, *+ Ny værdi…*).
- **Ens tomme celler:** en tom celle i en tabel viser altid en grå *–*.
- **Indlæsning og fejl i tabellen:** mens en liste hentes, står der *Indlæser…* i tabellen. Kan den ikke hentes, står der fx "Arbejdsordrerne kunne ikke hentes: …" med *Prøv igen* i stedet for en tom liste.
- **Ens adresser:** alle sider kalder fanen `?tab=` og den valgte post `?id=`. Gamle links og bogmærker (`?sag=`, `?task=`, `?liste=`, `?visning=` …) virker stadig. *Helbred* husker person og fane, når man går tilbage eller genindlæser.
- **Massevalg:** i *Arbejdsordrer* og *Dokumenter* kan flere rækker vælges med afkrydsning (Shift-klik vælger et interval) og arkiveres på én gang. Ctrl+Z fortryder. Genstandslisten bruger samme linje med *n valgt* og *Ryd valg*.
- **Ens udseende:** hjørner, skriftstørrelser og skygger bruger nu faste værdier fra et fælles sæt i stylesheetet (lyst og mørkt tema).

## 0.4.0 – 04.12.2026

- **Ens detaljepanel:** panelet til højre har på alle sider titel, *Arkivér* (hvor posten kan arkiveres) og en luk-knap. Esc lukker også panelet, medmindre man står i et felt eller har en dialog eller menu åben.
- **Ens værktøjslinje over tabellerne:** søgefelt, "x af y …" og *Nulstil filtre* findes nu også i Opgaver, Forsikring, Bil, Pension, Testamente, Helbred, Udlån, Gaver, Fejl og mangler og Lister. Skjuler søgningen og filtrene alle rækker, står der "Ingen … passer til filtrene" i stedet for en tom tabel.
- **Arkivér i stedet for at slette:** arbejdsordrer, opgaver, dokumenter, udlån og gaver kan arkiveres fra panelet. Gaver slettes ikke længere. Arkiverede poster forsvinder fra listerne, men bevares i arkivet og eksporten (migration 0028).
- **Én bekræftelsesdialog:** alle spørgsmål som "Arkivér …?", "Fjern bilaget …?" og "Gendan fra backup?" vises i appens egen dialog i stedet for browserens grå boks.
- **Ens faner:** fanen med dokumenter hedder *Bilag* overalt (også på policer), *Oplysninger* er første fane på policer, biler og bygningsdele, og *Bilag* er sidste fane.
- **Ens ordvalg:** *Annullér* med accent, *Nulstil filtre* overalt, tidslinjen på Overblik har *visninger* som tabellerne (ikke "layout"), og ellipsen står uden mellemrum (*Arkivér…*, *Brug…*).
- **Virksomhedstyper:** ny liste under *Lister › Virksomhedstyper*, hvor typerne (Butik, Håndværker, Forsikringsselskab, Andet …) kan rettes, omdøbes og udvides. Feltet *Type* på en virksomhed bruger listen (migration 0028).
- **Statuslinjen** står fast nederst i vinduet, 50 px høj som i Office, med version, visning, papirretning, udskrift og zoom. Linjen "PPM · … Udskrevet … af …" vises kun på papir og i *Sidelayout*.
- **Dokumenter:** rullelisterne (kategori, filtype, importperiode og GDPR) er erstattet af kolonnerne *Kategori*, *Filtype*, *Importeret* og *GDPR* med samme kolonnefilter som resten af appen, og der er en ny kolonne *Komponent*. *Importkø (uden kobling)* er bevaret. Alt, der lægges i arkivets mappe `indbakke`, kommer i importkøen, og knappen *Åbn indbakken i Stifinder* åbner mappen.
- **Arbejdsordrer:** ny kolonne *Komponent* (komponenten, arbejdsordren gælder).
- **Opgaver:** ny kolonne *Opgavetype* (fx *Udløb af reklamationsret*, *Garanti udløber*, *Forsikring fornyes*, *Fra skabelon*, *Egen opgave*), søgning og samme filtre og gemte visninger som de andre tabeller. En opgave kan arkiveres fra panelet.

## 0.3.0 – 03.12.2026

Ændringerne fra 03.12.2026. Installere bygget den dag viste stadig 0.2.2.

- **Visninger i tabellerne, som i SharePoint:** knappen med kolonneikonet i tabellens øverste højre hjørne viser, skjuler og flytter kolonner. Træk i en kolonneoverskrift for at flytte den, og i dens højre kant for at ændre bredden (dobbeltklik giver automatisk bredde). *Gem som ny visning* gemmer kolonnerne, bredderne, sorteringen og filtrene under et navn, og visningen kan vælges igen fra samme knap. Visningerne gemmes pr. bruger og pr. tabel i arkivet, og den sidst valgte åbner næste gang. Ændringer i kolonnerne, der ikke er gemt, huskes på denne computer.
- **Husstand som ejer og adresse på husstande:** under *Ejere* på en genstand eller komponent kan en hel husstand vælges i stedet for eller sammen med personer. Husstanden vises i genstandslisten, og filteret *Ejer* kan vælge den. Husstande har fået feltet *Adresse* under *Lister › Husstande* (migration 0027).
- **Statuslinje med zoom, version og udskrift:** nederst i vinduet er der nu en statuslinje som i Office. Til venstre står programversionen. Til højre kan hele brugerfladen zoomes fra 50 til 200 % med skyderen, knapperne − og +, procentmenuen, Ctrl + / Ctrl − / Ctrl 0 eller Ctrl + musehjul. Zoomniveauet huskes på computeren.
- **Udskriv alle visninger:** *Udskriv* i statuslinjen (eller Ctrl+P) udskriver den visning, der er åben, eller dialogen, hvis en er åben. Menuen, statuslinjen og knapper udelades, tabeller udskrives i fuld længde med overskrifterne gentaget på hver side, og hver side får et hoved med modul, dato og bruger og sidetal nederst. Vælg *Stående* eller *Liggende* papir, og slå *Sidelayout* til for at se indholdet som et A4-ark, før det udskrives.
- **Virksomheder i stedet for kontakter:** *Lister › Kontakter* hedder nu *Lister › Virksomheder* og har felterne *Adresse* og *CVR-nummer* (8 cifre). En person kan knyttes til en eller flere virksomheder i personformularen, og begge lister viser koblingen i en kolonne. Under *Økonomi › Posteringer* er der to nye kolonner, *Debitor* (den, der betaler) og *Kreditor* (den, der modtager), hvor man vælger en virksomhed eller en person. Kolonnerne kan sorteres og filtreres som de andre (migration 0026).
- **Fortryd sletning med Ctrl+Z:** når noget slettes eller arkiveres (en genstand, et bilag, en henvendelse, et layout …), viser programmet en besked med *Fortryd*. Ctrl+Z (Cmd+Z på Mac) fortryder den seneste sletning, også flere i træk. Alt, der skete ved sletningen, kommer tilbage: koblinger, bilag, komponenter, ikoner og opgaver eller arbejdsordrer, der blev frakoblet. I et tekstfelt virker Ctrl+Z som normalt på teksten.
- **Åbn originalt dokument og Vis i Stifinder:** i *Dokumenter* (detaljen for det valgte dokument) og under *Bilag* på genstande, komponenter og andre poster kan dokumentet åbnes i det program, Windows bruger til filtypen, eller vises markeret i Stifinder. Knapperne findes også, når et bilag eller foto er åbnet i forhåndsvisning. Kun dokumenttyper (PDF, billeder, mails, CSV/TXT) kan åbnes; programmer og scripts afvises, også inde i arkivet.
- **Ens navne på alle dokumenter:** hvert dokument får et fast nummer (`D00042`) og et arkivnavn som `20261114_D00042_Inventar-Kvittering_Opvaskemaskine-Bosch.pdf`: dato, nummer, område og type ud fra første kobling og en kort beskrivelse. Navnet skrives uden æ, ø og å (`ae`, `oe`, `aa`) og forkortes efter faste regler. `-P` (personoplysninger) eller `-F` (følsomme oplysninger) efter nummeret viser GDPR-markeringen, og `-F`-navne røber intet ud over område og type. Navnet bruges i dokumentlisten og forhåndsvisningen, når indbakken flytter filer til `importeret/`, ved download til telefonen og i den nye knap *Eksportér dokumenter*, som kopierer alt til `eksport/dokumenter/<Område>/`. Nummeret kan søges frem med Ctrl+K. Filerne i `bilag/` beholder deres navne (migration 0024).
- **Pension og testamente under Økonomi:** fanen *Pension* samler pensionsordninger (fx fra PensionsInfo) med depotværdi, indbetaling, forventet udbetaling og dækninger, med summer samlet og pr. person. Fanen *Testamente* holder styr på testamenter, ægtepagter og fremtidsfuldmagter: hvor originalen ligger, hvem der er advokat og bobestyrer, og hvornår det skal gennemgås. Begge kan få bilag (migration 0021).
- **Note på posteringer:** knappen *Note* under *Økonomi › Posteringer* tilføjer, retter eller fjerner en note. Noten vises under teksten, og søgefeltet finder også posteringer på noten.
- **Fødselsdato på personer:** feltet *Fødselsdato* på personen (migration 0015). Fødselsåret udfyldes ud fra datoen, og *Lister › Personer* og *Indstillinger* viser datoen med alder.
- **Kontaktoplysninger og billeder på personer:** *Telefon*, *E-mail* og *Adresse* i personformularen (migration 0016). Personens detalje har *Vælg billede* / *Skift billede* / *Fjern billede*, og *Lister › Personer* viser billedet og telefon/e-mail.
- **Ikoner med farve i listerne:** giv en post sit eget ikon (66 at vælge imellem) og en farve (9 færdige eller en egen) under *Ikon i listen* i formularen. Ikonet vises i rækken i stedet for standardikonet og fotoet, i Bolig og inventar (genstande, komponenter, bygningsdele, husdyr), Bil, Forsikring, Udlån og alle lister under *Lister*, som nu også har ikoner.
- **Udseende:** vælg lyst eller mørkt tema, eller følg Windows, under *Indstillinger › Udseende*. Accentfarven og modulernes farver kan ændres for hvert tema, og tekst og ikoner på farverne tilpasser sig, så de kan læses. Valget gemmes pr. bruger.
- **Tidslinje på Overblik:** øverst på overblikket er der en stor tidslinje, der kombinerer søjler, kurver, områder, trapper og markører for begivenheder i samme graf, med venstre og højre akse, når enhederne er forskellige. Vælg periode (3 mdr. til 5 år, I år, og op til 12 mdr. frem), opdeling (uge, måned, kvartal) og konti. Træk hen over grafen for at zoome, brug piletasterne eller musen for at se værdierne, og vis tallene som tabel. Under *Tilpas* trækkes dataelementer (udgifter, indtægter, netto, kategorier, budget, indkøb, kørte km, opgaver og alle slags begivenheder) ind i tidslinjen, og for hver serie vælges visning, farve, akse, løbende total, stiplet og blød kurve. Layouts gemmes med navn, kan vælges pr. bruger og kommer med i backup.
- **Selvrisiko og dækningsloft på forsikringer:** selvrisiko pr. skade og samlet selvrisiko pr. periode (fx 1.000 kr. om året på tandforsikringen), maks. dækning pr. skade og pr. periode og underpunkter med deres egen selvrisiko (dyrere, billigere eller gratis). Fanen *Selvrisiko og dækning* viser, hvor meget der er brugt og tilbage (migration 0018).
- **Fornyelsesdato er valgfri:** en police uden fornyelsesdato står ikke længere under "Mangler oplysninger".
- Rettet: *Ny skadesag* kunne ikke gemmes uden at vælge status.
- **Diagnoser under Helbred:** ny fane *Diagnoser* med diagnose, kode (fx ICD-10), dato, hvem der stillede den, noter og status (*Aktiv* eller *Ophørt*). Aktive diagnoser står først, og private helbredsdata gælder også her (migration 0019).
- **Kommunikation:** nyt menupunkt med sager mod kommune, skole, PPR, bank, arbejdsplads, virksomheder m.fl. Hver sag har kategori, status, instans, sagsnummer, næste frist, flere kontakter med rolle, en log over breve, mails, opkald og møder med bilag, og kan gøres privat. Frister og henvendelser vises i kalender, tidslinje og på Overblik (migration 0020).
- **Kontakter i flere niveauer:** en kontakt kan ligge under en anden, fx en sagsbehandler under kommunen, med rolle eller stilling. *Lister › Kontakter* viser træet, og rullelister viser stien.
- **BBR på boligen:** *Bolig og inventar › Boliger og rum* har afsnittet BBR med BFE-nummer, matrikel, kommune og grundareal, og en liste over bygningerne (hus, garage, carport …) med opførelsesår, arealer, tag, ydervæg, varme, vand, afløb og antal rum. Summen af arealerne og opmærksomhedspunkter for vedligehold (fx asbest, PCB, oliefyr, egen boring) vises (migration 0022).
- **Fejl og mangler på komponenter:** ny fane *Fejl og mangler* på genstande med genstandens og komponenternes fejl: alvor, status, fundet- og udbedringsdato, arbejdsordre, reklamation og forsikringsskade, plus fotos og bilag. "Fejl …" på hver komponent, et mærke med åbne fejl og *Opret arbejdsordre* direkte fra fejlen (migration 0023).

## 0.2.2 – 30.11.2026

- **Arbejdsordrer på komponenter:** "Arbejdsordre …" på hver komponent, fanen *Arbejdsordrer* på genstanden viser også komponenternes (mærket "på Hotend"), og komponenter vises som "Printer › Hotend", når en arbejdsordre får et mål og i arbejdsordrelisten.
- **Dokumenter:** sortér ved at klikke på kolonneoverskrifterne (titel, størrelse, kilde, importeret, koblinger), og filtrér på kobling (fx genstand, bil, ingen), filtype og importperiode. Listen viser antal og har "Nulstil filtre".
- **Posteringer:** kategorilisten viser udgiftskategorier først for negative beløb og indtægtskategorier først for positive (resten under "Andre", fx til refusioner), som "Overkategori › Underkategori". Ny kolonne *Type* (Indtægt, Udgift, Overførsel), sortering på alle kolonner, filtre på type og kategori og summer for indtægter og udgifter.
- **Arbejdsordrer:** sortér ved at klikke på kolonneoverskrifterne (titel, mål, status, registreret, pris). Nye filtre: den konkrete genstand, bolig, bygningsdel eller bil, når et mål er valgt, "Intet bestemt mål" og med eller uden pris. Listen viser antal og har "Nulstil filtre".
- Rettet: en besked (toast) kunne forsøge at forsvinde, efter at vinduet var lukket.
- **Kategorier med samme navn:** underkategorier vises med hele stien, fx "Bil › Service" og "Ejendomsudgifter › Service", i faste udgifter, posteringer, kategoriforslag, regler, *Lister › Økonomikategorier* og alle kategorivælgere.
- Rettet: en kategori kan ikke længere lægges under sig selv eller sine egne underkategorier, og *Overblik* hænger ikke, hvis et ældre arkiv allerede har sådan en løkke.

## 0.2.1 – 30.11.2026

- **Husstande:** opret interne og eksterne husstande under *Lister › Husstande*, og vælg personens husstand (migration 0014).
- **Betalingskanaler:** Betalingsservice, MobilePay, PayPal, kort m.fl. under den konto, de trækker fra (*Økonomi › Konti*), valgt på faste udgifter med kolonnen *Betaling*.
- **Faste udgifter:** sortér ved at klikke på kolonneoverskrifterne, søg og filtrér på kategori, prioritet og betaling.
- **Forsikring:** husdyr vælges som knapper på policen.
- **Renter:** rente pr. måned, betalt og tilbage i renter på hvert lån, før eller efter rentefradrag (procenten kan rettes).

## 0.2.0 – 30.11.2026

Samler alt siden 0.1.0. De seneste ændringer:

- **Træk og slip i træet** virker i Windows-appen (pointer-events i stedet for HTML-træk, som WebView2 ikke sender videre). Feltet "Slip her …" svæver nederst, så rækkerne ikke flytter sig under musen.
- **Shift-klik** vælger alt fra den åbne genstand til den, der klikkes på, i liste og træ.
- **Arkivér med årsag:** givet væk, givet til, solgt (pris), smidt ud, andet eller *Slet helt*. Fanen *Arkiv* med søgning og *Gendan* (migration 0013).
- **Økonomi:** posteringer med *Fra*/*Til* (seneste 12 måneder som standard), "+ Ny konto…" ved import, budget med beløb pr. måned direkte i tabellen og underkategorier i overkategoriens budget, og lån under faste udgifter.
- **Dialoger** lukker ikke længere, hvis man skriver et mellemrum, mens siden bagved opdateres.

Tidligere i 0.x: komponenter og trævisning, reklamationsret og garanti med automatisk afslutning, multiselect, personer uden for husstanden og gaver, telefonen på det lokale netværk, kalender, tidslinje, udlån og meget mere – se `docs/STATUS.md`.
