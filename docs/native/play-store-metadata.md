# Play-oppføringen: tekst, Data safety og erklæringene

Alt eieren limer inn i Play Console for Android-appen, samlet ett sted (#2561).
iOS-motstykket er [`app-store-metadata.md`](app-store-metadata.md), og byggeveien står i
[`play-store-release.md`](play-store-release.md). Reglene er hentet fra Googles egne
hjelpesider, lest 2026-10-18. Lenken står ved hvert avsnitt. Der Google ikke viser
ordlyden i skjemaet, står det, og orkestratoren sjekker i konsollen før eieren svarer.

**Samme regel som iOS:** vi lover bare det Android-appen gjør. Android har varsler
(#2758): spilleren slår dem på fra kortet på Hjem eller under «Varsler og tema», og serveren sender gjennom
Googles varseltjeneste. Aldri
pengeoppgjør. Startkontingenten og premiebordet står i beskrivelsen under «FOR
ARRANGØREN» (#2561, G2), uten ord som lokker med premier. Cup følger regelen i
`app-store-metadata.md`. Ligaen står i beskrivelsen fra bygg 9: appen viser ligaen
du er med i og starter runden (avsnittet «LIGA»), og fra bygg 15 kan du melde deg på en
liga som er åpen for påmelding. Appen oppretter 15 formater, scramble-familien med. Sluttspill er ikke åpnet for
noen og nevnes ikke (regelen står i `app-store-metadata.md`). Målestokken er bygg 1.2.0 (15), `1fc9a089d`
(23.11.2026), samme som for iOS.

## Oppføringen (Main store listing)

Grensene er 30 tegn for navnet, 80 for kort beskrivelse og 4000 for full beskrivelse
(<https://support.google.com/googleplay/android-developer/answer/9859152>).

| Felt | Hvor i Play Console | Verdi |
|---|---|---|
| App name | Main store listing | `Tørny – golfturneringer` (23 tegn, samme som i App Store) |
| Kategori | Store settings | Sports |
| Kontakt-e-post | Store settings | `personvern@tornygolf.no` |
| Nettsted | Store settings | `https://tornygolf.no` |
| Personvern-URL | Policy → App content → Privacy policy | `https://tornygolf.no/legal/privacy` |

### Kort beskrivelse (maks 80 tegn)

```text
Sett opp golfturneringen, tast slag hull for hull og følg tavla underveis.
```

74 tegn.

### Full beskrivelse (maks 4000 tegn)

Samme tekst som i App Store.

```text
Tørny er turneringen i lomma.

Sett opp runden på et par minutter: velg bane og tee, velg format, sett opp spillerne og trykk start. Så taster du slag hull for hull mens dere går, og tavla oppdaterer seg underveis.

Handicapet regnes etter WHS, slik at alle spiller på like vilkår. Ingen sitter med kalkulator på hull 3.

Ryker dekningen ute på banen, går det fint: slagene blir liggende på telefonen og sendes av seg selv når nettet er tilbake.

FORMATER DU KAN SPILLE
- Slagspill, Stableford og Modifisert Stableford
- Matchplay
- Best ball, Greensome og Patsome
- Texas scramble, Florida scramble, Ambrose og Shamble
- Wolf, Skins, Bingo Bango Bongo og Nassau

FINN EN RUNDE
Terminlista viser turneringene denne helga og i klubben din. Er det ledig plass, melder du deg på, alene eller med laget ditt. Er runden full, kan du be om plass.

SIDETURNERINGER
Slå på lengste drive og nærmest pinnen på hullene dere velger, så har dere noe å krangle om i klubbhuset etterpå.

FOR ARRANGØREN
Lag kompisrunden eller klubbturneringen i appen. Du kan sette en startkontingent med Vipps-nummer eller betalingslenke, se hvem som har betalt og minne resten på det. Betalingen går rett til deg, utenfor appen. Premiene dere spiller om, legger du inn på premiebordet.

LIGA
Er du med i en liga som arrangøren har satt opp på tornygolf.no, finner du den i appen. Der ser du sesongtabellen, den åpne runden og hvem som har spilt, og du starter runden rett derfra. Er ligaen åpen for påmelding, melder du deg på i appen. Slår du på varsler, får du beskjed når en runde åpner og når fristen nærmer seg. I en simulatorliga godkjenner du kortet til en annen i ligaen som markør.

CUP
Sett opp en lagkamp mot kompisene rett i appen. Du velger bane, format og spillere, fordeler lagene og får et forslag til kamper, eller lar kapteinene ta ut laget sitt i hemmelighet. Så spiller dere, og når cupen er ferdig, ser alle hvilket lag som vant.

FØR OG UNDER RUNDEN
Legg runden inn i kalenderen med ett trykk. Slå på varsler hvis du vil vite når du blir invitert, når et scorekort venter på deg og når resultatet er klart. Innboksen samler det som venter på deg. Har arrangøren slått på live-følging, kan du dele lenka, så kan de hjemme følge tavla mens dere spiller.

NÅR RUNDEN ER FERDIG
Du leverer kortet ditt, arrangøren avslutter runden, og resultatet er klart for alle som var med. Resultatkortet kan du dele med gjengen.

I romjula får du Kavalkaden, en oppsummering av golfåret ditt som du kan dele med gjengen. En språkmodell skriver teksten, og navnet ditt er bare med hvis du har sagt ja til det.

Tørny er laget for norske runder og norske baner. Du bruker den samme kontoen på tornygolf.no.
```

2679 tegn, målt med `len()` (grensen er 4000).

Hva som med vilje ikke står der, og hvorfor, står i `app-store-metadata.md` («Hva som
med vilje IKKE står der»). Det gjelder Android også.

### Versjonsnotat (Release notes) for produksjonsslippet

```text
Første versjon av Tørny på Google Play.
```

## Data safety

Definisjonene er Googles
(<https://support.google.com/googleplay/android-developer/answer/10787469>):

- **Samle inn:** «'Collect' means transmitting data from your app off a user's device.»
  Det som bare behandles på telefonen, skal ikke oppgis.
- **Dele:** «transferring user data collected from your app to a third party». Unntaket
  vi bruker: «Transferring user data to a 'service provider' that processes it on
  behalf of the developer. 'Service provider' means an entity that processes user data
  on behalf of the developer and based on the developer's instructions.»
  Tjenesteleverandørene våre er Supabase (database og innlogging), Vercel (serveren),
  Resend (e-post) og Anthropic (AI-tekstene, se personvernerklæringen). Ingen av dem
  bruker dataene til noe eget, så vi **deler ikke** data. Google leverer varslene og ser
  teksten i dem. Personvernerklæringen kaller Google mottaker, som Apple. I skjemaet
  regner vi tjenesten som tjenesteleverandør etter sitatet over.
  ASSUMPTION: det svaret er vår lesning av Googles definisjon, så orkestratoren sjekker
  ordlyden i konsollen før det limes inn.
- **Valgfritt:** bare når alle brukere kan la være å gi dataene («You can declare that
  your app collects certain data optionally only if all users … can either optionally
  provide information, opt-out, or opt-in»).

Svarene øverst i skjemaet:

| Spørsmål | Svar |
|---|---|
| Does your app collect or share any of the required user data types? | Yes |
| Is all of the user data collected by your app encrypted in transit? | Yes. Appen snakker bare med `https://` (Supabase og `https://tornygolf.no`; beviset krever begge adressene i bundelen). |
| Which of the following methods of account creation does your app support? | Kryss av for **Username and other authentication**. Brukernavnet er e-postadressen, og «other authentication» er engangskoden på e-post (`native/app/src/screens/Login.tsx`). Passordinnloggingen finnes bare for review-kontoene, og ingen kan lage en konto med passord. Valgene er lest fra tredjepartsveiledninger for skjemaet (Googles egen side lister dem ikke). Sjekkes i konsollen av orkestratoren. |
| Delete account URL | `https://tornygolf.no/legal/slett-konto` (#2561 PR A). I appen: «Profil» → «Personvern og konto» → «Slett konto». |

Én rad per datatype som hakes av:

| Datatype (Google) | Hva det er hos oss, og kilden | Delt? | Påkrevd eller valgfri | Formål |
|---|---|---|---|---|
| Personal info → Name | Navnet og kallenavnet i profilen, som medspillerne ser på tavla (`CompleteProfile.tsx`; `EditProfile.tsx`, feltet `edit-profile-nickname`). Google: «How a user refers to themselves, such as their first or last name, or nickname.» | Nei | Påkrevd | App functionality, Account management |
| Personal info → Email address | Adressen kontoen logger inn med (`native/app/src/screens/Login.tsx`). | Nei | Påkrevd | App functionality, Account management |
| Personal info → Phone number | Vipps-nummeret arrangøren legger inn som betalingsmåte for startkontingenten (`FeeAndPrizes.tsx`, feltet `create-payment-link`; `wizardPayload.ts`, `payment_link`). Feltet er fritekst, og et telefonnummer er bruken det er laget for. Spillerne i runden ser nummeret på kontingentkortet (`PaymentCard.tsx`), og i en runde som er åpen for påmelding ser alle som har påmeldingslenka det også, uten innlogging (nettsiden). Vi oppgir den som en tolkning: for mye heller enn for lite. | Nei | Valgfri (kontingent og nummer settes bare hvis arrangøren vil) | App functionality |
| Personal info → User IDs | Konto-id-en radene i databasen henger på (Supabase Auth). | Nei | Påkrevd | App functionality, Account management |
| Personal info → Other info | Kjønn (herre eller dame) og spillerklasse (junior, voksen eller senior) fra «Rediger profil» (`EditProfile.tsx`). De velger tee for spilleren (`lib/games/joinTeeGenders.ts`). Google: «Any other personal information such as date of birth, gender identity, veteran status, etc.» | Nei | Valgfri (kjønn kan stå tomt, `lib/users/profileInput.ts:128-139`, og spillerklassen står som voksen til spilleren velger noe annet) | App functionality |
| Contacts | Vennelista, e-postadressene spilleren taster for å legge til eller invitere en venn (`native/app/src/data/friends.ts`), adressene arrangøren inviterer inn i en runde (`OrganiserSection.tsx`, `inviteToGame`), og adressen arrangøren sender resultatet til en gjest på (`guestResult.ts`). Google regner «social graph information like usernames» som kontakter. Appen leser aldri kontaktene på telefonen. | Nei | Valgfri (venner og invitasjoner er ikke nødvendig for å spille) | App functionality |
| Location → Approximate location | Fra første appbygg etter #2464 del 3: telefonens omtrentlige posisjon, én gang per bane, når spilleren trykker «Fortsett» på kortet «Står du på <bane>?» i en runde og sier ja når telefonen spør (`CoursePositionAsk.tsx` → `app/api/courses/[id]/position-report`). Lagres avrundet til 2 desimaler (rundt 1 km) i `course_position_reports` og brukes til å bekrefte banens sted, så været stemmer. Andre spillere ser den ikke. Bare `ACCESS_COARSE_LOCATION`; `ACCESS_FINE_LOCATION` og `ACCESS_BACKGROUND_LOCATION` står i `blockedPermissions`. | Nei | Valgfri | App functionality |
| Device or other IDs | Varsel-tokenet fra Google, som `turnOnPush` lagrer i `fcm_tokens` sammen med konto-id-en og Android-versjonen («Tørny-appen Android …», `userAgent()`), bare når spilleren slår på varsler. Appen har ingen reklame-id. | Nei | Valgfri | App functionality |
| Messages → Other in-app messages | Grunnen en makker eller arrangøren skriver når et scorekort sendes tilbake, som spilleren ser på spillsiden (`Approve.tsx`, `GameHome.tsx:268`). Fra bygg 15 også den valgfrie hilsenen til arrangøren i en påmelding (`RoundInvite.tsx`). Google: «Any other types of messages. For example, instant messages or chat content.» | Nei | Valgfri (grunnen kan stå tom) | App functionality |
| App activity → App interactions | At spilleren delte et kort fra Kavalkaden, hvilket kort og hvilket år, og når (`ShareKavalkadeCardButton.tsx` → `kavalkade_shares`). Vi bruker det bare til å telle hvor mange spillere som har delt. Fra første bygg etter #3044 også når et spørreskjema om en liga først var åpent hos spilleren, så det ikke åpner seg to ganger. Google: «Information about how a user interacts with the app». | Nei | Valgfri (bare når spilleren deler, eller åpner et spørreskjema) | Analytics, App functionality |
| App activity → Other user-generated content | Slagene, rundene, resultatene, spillnavnene og handicapet spilleren oppgir. Fra bygg 15 også premie- og sponsorteksten på premiebordet (`FeeAndPrizes.tsx`, `PrizeTable.tsx`), lagnavnet kapteinen skriver (`TeamSignupForm.tsx`, `CreateCup.tsx`) og hilsenen i en påmelding (`RoundInvite.tsx`). Fra første bygg etter #3044 også svarene på spørreskjemaet om en liga (`LeagueSurvey.tsx`), med fire valgfrie tekstfelt. Også teksten i en rapport om en spiller eller en runde (`app/api/reports/route.ts`). | Nei | Påkrevd | App functionality, Analytics |
| Financial info → Purchase history | At arrangøren har krysset av for at en spiller har betalt startkontingenten (`game_players.paid_at`; `native/app/src/data/payments.ts`, `PaymentStatus.tsx`). Betalingen skjer hos Vipps eller arrangørens egen lenke, og appen ser den aldri. Vi oppgir avkrysningen likevel, som en tolkning. | Nei | Valgfri (bare når arrangøren bruker kontingent) | App functionality |

Grunnen når et kort sendes tilbake står under «Other in-app messages» her, men under
«Other User Content» hos Apple, fordi Apples meldingstype gjelder e-post og SMS. Begge
oppgir den samme teksten (se `app-store-metadata.md`).

Dette hakes **ikke** av, og her er grunnen:

- **Location → Precise location.** Appen ber bare om omtrentlig posisjon (raden over),
  aldri nøyaktig og aldri i bakgrunnen. «Vis på kart» åpner kartappen med banens navn.
- **IP-adressen.** Serveren lagrer den i inntil 3 dager som nøkkel i tellere som stopper
  misbruk (`lib/admin/rateLimit.ts`), og Supabase lagrer den sammen med innloggingen til
  spilleren logger ut. Den brukes ikke til sted, analyse eller til å kjenne igjen telefonen.
- **Calendar.** «Legg til i kalender» åpner telefonens eget skjema for ny hendelse
  (`native/app/src/lib/addToCalendar.ts`), og `READ_CALENDAR` og `WRITE_CALENDAR` står i
  `blockedPermissions`. Hendelsen blir på telefonen.
- **Biometri (fingeravtrykk).** Låsen på appen (#2841, `AppLockGate.tsx`) spør telefonen
  om fingeren passer og får bare et ja eller nei tilbake, aldri fingeravtrykket. Googles
  «'Collect' means transmitting data from your app off a user's device» treffer ikke:
  ingenting forlater telefonen, og valget ligger på telefonen. Pluginen legger til
  `USE_BIOMETRIC` og `USE_FINGERPRINT`, som er normale tillatelser uten spørsmål og
  ikke en datatype i skjemaet.
  Appvelgeren: fra Android 13 (API 33) ber appen systemet la være å ta bilde til
  appvelgeren mens låsen er på (`Activity.setRecentsScreenshotEnabled(false)`,
  `native/app/modules/recents-screenshot`); det rører verken skjermbilder eller
  skjermopptak og er ikke noe som sendes fra telefonen. Under Android 13 finnes ikke
  metoden, og appvelgeren viser innholdet som før.
- **Photos and videos.** Bildet av bag-taggen eller Kavalkaden lages på telefonen og gis
  til telefonens delingsark (`native/app/src/lib/shareImage.ts`). Det lastes ikke opp til
  oss. For Kavalkade-kort lagrer vi bare at det ble delt (raden App interactions).
- **App info and performance.** Appen har ingen krasj- eller analyse-SDK. Vi teller
  delte Kavalkade-kort, og vi lagrer når et spørreskjema om en liga først ble åpnet (raden
  App interactions).
- **Messages → Emails og SMS or MMS.** Appen leser verken e-post eller SMS. Meldingene
  i appen er grunnen når et kort sendes tilbake og hilsenen i en påmelding (raden Other in-app messages).
- **Health and fitness, Audio, Files and docs, Web browsing.** Ingen. **Financial info** har bare raden Purchase history over: appen har ingen kortnummer, kontonummer eller kreditt, og Vipps-nummeret står under Phone number.

## Innholdsvurdering (IARC)

Klikkstien: Policy → App content → Content rating → Start → e-post
(`personvern@tornygolf.no`) → kategori → spørreskjemaet
(<https://support.google.com/googleplay/android-developer/answer/188189>). For Norge
gjelder PEGI (<https://support.google.com/googleplay/android-developer/answer/9859655>).
Google viser ikke ordlyden i spørreskjemaet på noen side jeg fant, så svarene står etter
tema. Orkestratoren sjekker spørsmålene i konsollen og svarer etter det skjemaet faktisk
spør om.

| Tema | Svar | Hvorfor |
|---|---|---|
| Kategori | **All Other App Types** | IARC skiller mellom spill, apper for sosialt eller kommunikasjon, og alle andre apper (Epic Games' gjennomgang av IARC-skjemaet, <https://dev.epicgames.com/documentation/fortnite/rating-screen-in-fortnite>). Tørny er et verktøy for golfrunder. Den korte grunnen når et kort sendes tilbake, gjør ikke appen til en app for kommunikasjon. Sjekkes i konsollen av orkestratoren. |
| Vold, seksuelt innhold, banning, rusmidler | Nei | Ingenting av det finnes i appen. |
| Pengespill med ekte penger | Nei | Appen har ingen innsats, og pengeoppgjøret mellom spillerne er skjult (`SHOW_SETTLEMENT_IN_APP = false` i `lib/launchRules.ts`). Fra #2749 viser appen startkontingenten til et ekte arrangement, arrangørens betalingslenke eller Vipps-nummer, og premiebordet; betalingen skjer utenfor appen, og svaret er fortsatt Nei. Vurderingen mot Googles «Real-Money Gambling, Games, and Contests» står i `app-store-metadata.md`, «Kontingent og premiebord mot butikkreglene». |
| Simulert pengespill | Nei | De seks formatene som ellers kan spilles om penger (Skins, Wolf, Bingo Bango Bongo, Nines, Acey Deucey og Nassau, `lib/scoring/settlement.ts`), er måter å telle poeng på, og i appen er det ingen innsats. Samme svar som for Apple (`app-store-metadata.md`, «Aldersgrense (Apple)»). |
| Kan brukerne samhandle eller dele innhold med hverandre? | **Ja** | Spillerne ser hverandres navn, slag og resultater i felles runder, kan legge til venner, en makker eller arrangøren kan sende et kort tilbake med en grunn i fritekst (`Approve.tsx`), og påmeldingen har en valgfri hilsen til arrangøren på 200 tegn. Terminlista viser rundenavn og klubbnavn til alle innloggede spillere. Appen har ingen chat ut over det. Google Plays regel om brukerskapt innhold (#3019): spillerne godtar vilkårene én gang før de bruker appen («Før første utslag»), et ordfilter stopper stygge ord i navn, rundenavn, premier, baner, cuper og lag, og appen har «Rapporter eller blokker» på vennesiden og startbilletten, og «Rapporter runden» på påmeldingen. Rapportene går straks på e-post til admin, som ser på dem innen 24 timer. |
| Deler appen brukerens posisjon? | Nei | Fra #2464 del 3 leser appen omtrentlig posisjon én gang per bane når spilleren sier ja, men andre spillere ser den aldri. Den brukes bare til banens sted. |
| Digitale kjøp | Nei | Appen har ingen kjøp. |
| Ubegrenset tilgang til internett | Nei | Appen har ingen nettleser. Lenker åpnes i nettleseren, utenfor appen. |

Google regner ut aldersgrensen fra svarene.

## Målgruppe og innhold

| Erklæring | Svar | Kilde |
|---|---|---|
| Target audience | **13 and over**: eierens valg, ifølge statuskommentaren «Status Play, 29.10» på #2561 (ikke lest på nytt i konsollen 30.10). Opprinnelig anbefaling var 18+. | Velger du en aldersgruppe under 13, gjelder familieprogrammets regler (<https://support.google.com/googleplay/android-developer/answer/9867159>). |
| Ads | **No, my app does not contain ads** | <https://support.google.com/googleplay/android-developer/answer/9859455> |
| Advertising ID | Nei, appen bruker ikke reklame-id | Appen har ingen reklame. |
| News app | Nei | Kategorien er Sports, og appen kaller seg ikke nyheter (<https://support.google.com/googleplay/android-developer/answer/10523915>). |
| Health apps | «My app doesn't provide any health features» | Skjemaet er påkrevd for alle apper, også testspor (<https://support.google.com/googleplay/android-developer/answer/14738291>). |
| Financial features | «My app doesn't provide any financial features» | Påkrevd for alle apper (<https://support.google.com/googleplay/android-developer/answer/13849271>). Lista lest på nytt 2026-11-27, se under. |
| Government app | Nei | Ingen. |

**Financial features, lest 2026-11-27.** Siden lister banking og lån, betalinger og overføringer
(«Mobile payments and digital wallets», «Money transfer and wire services»), kjøpsavtaler,
handel og fond (krypto, aksjer, «Crowdfunding and chit funds») og støttetjenester (kredittovervåking,
økonomisk rådgivning, forsikring, «Other»). Siden sier ingenting om apper som viser en
betalingslenke eller et Vipps-nummer for en betaling utenfor appen. Erklæringen står fordi
Tørny verken har lommebok, overføring, lån eller handel: arrangøren legger inn et nummer
eller en lenke, spilleren betaler hos Vipps eller arrangøren, og appen tar ingen penger,
ingen andel og kjenner ikke betalingen. Avkrysningen «betalt» er en liste. Passer ingen
kategori, og det gjør ingen, står svaret. VERIFICATION GAP: Googles egne sider
«Financial Services policy» (9876821) og «Payments policy» (10281818), som erklæringen lenker til, er ikke lest.
Orkestratoren leser dem før svaret limes inn, og passer en kategori der, står den i stedet.

## App-tilgang (App access)

Velg «All or some functionality in my app is restricted» og legg inn instruksjonene
under. Adressen og passordet står i feltene i Play Console, aldri i denne fila. Google
krever innlogging som kan brukes igjen og omgår engangskoden, som virker til enhver tid
og hvor som helst, og at instruksjonene er på engelsk
(<https://support.google.com/googleplay/android-developer/answer/15748846>). Inngangen
er den samme som for Apple (langtrykket på tittelen), men Google har sin egen
review-konto med egen adresse, eget passord og egne demo-runder
(`app-store-review-konto.md`).

Teksten under står i Play Console under **Appinnhold → Påloggingsinformasjon** («Google Play review account»), lest 30.10 (#2561) og endret 28.11 (#3019): vilkårene etter innlogging, og hvor revieweren rapporterer og blokkerer demo-spilleren Sam Parker. **Eieren limer den nye teksten inn i Play Console før innsending.** Feltet tar høyst 500 tegn (denne er 490). En setning om kontingent og premier, for eksempel «Entry fees and prizes are paid and handed out by organisers outside the app.» (76 tegn), gir 567 tegn og får ikke plass. Forklaringen står i stedet i linja under premiebordet i appen og i `app-store-metadata.md`. Brukernavn og passord står i feltene over, i Play Console (**se Play Console**), og skal aldri inn her.

```text
Sign-in normally uses an emailed one-time code. For review: press and hold the title "Tørny" for 2 seconds, then use "Logg inn med passord" with the user name and password above. Accept the terms ("Jeg godtar") and answer the AI question ("Nei takk" = No). Demo rounds and a league are on home. Report or block: Profil > Venner > Sam Parker > "Rapporter eller blokker". Account deletion: Profil > Personvern og konto > Slett konto (stop before the final button). Norwegian app, Norway only.
```

«Til enhver tid» betyr at kontoen må virke gjennom hele det lukkede sporet, ikke bare
ved én innsending. Derfor har Google sin egen review-konto, adskilt fra Apple-kontoen
som Apple-revieweren får slette. Orkestratoren kjører
`scripts/provision-review-account.mjs --env prod --store google` før sporet sendes til
vurdering, og sjekker at innloggingen virker etter hver vurdering
(`app-store-review-konto.md` §Reset).

## Land

Bare Norge, både i testsporene og i produksjon (Testing / Production → Countries /
regions).

## Skjermbilder og feature-grafikk

Kravene (<https://support.google.com/googleplay/android-developer/answer/9866151>):

| Ressurs | Krav |
|---|---|
| Skjermbilder | Opptil 8 per enhetstype. JPEG eller 24-bit PNG uten alfakanal. Hver side mellom 320 og 3840 px, og den lange siden kan ikke være mer enn dobbelt så lang som den korte. For at Google skal kunne anbefale appen: minst fire bilder på minst 1080 px, 9:16 i portrett (minst 1080 × 1920). |
| Feature-grafikk | Påkrevd. 1024 × 500 px, JPEG eller 24-bit PNG uten alfakanal. |
| App-ikon | 512 × 512 px, 32-bit PNG med alfakanal, maks 1024 KB. |

**Pass på høyden.** Et skjermbilde rett fra en moderne Android-telefon er rundt 20:9
(for eksempel 1080 × 2400). Da er den lange siden mer enn dobbelt så lang som den korte,
og Play avviser bildet. Ta bildene i 9:16 (1080 × 1920), for eksempel på en emulator med
den skjermstørrelsen, eller beskjær dem dit.

Bildene ble tatt i del E7 av #2561, etter at tavlekjeden og PR C var merget. Alt ligger
i [`native/assets/store/`](../../native/assets/store/), og README-en der har
alt-tekstene og forteller hvordan bildene ble laget:

| Ressurs | Fil | Format |
|---|---|---|
| Telefonskjermbilder | `native/assets/store/android-1080x1920/01-hjem.png` … `08-lagtavla.png` | 8 bilder, 1080 × 1920 (9:16), PNG uten alfakanal |
| Feature-grafikk | `native/assets/store/play-feature-graphic-1024x500.png` | 1024 × 500, PNG uten alfakanal |
| App-ikon | `native/assets/play-store-icon.png` | 512 × 512, PNG med alfakanal, 25 KB |

Skjermbildene er tatt i Android-emulatoren med skjermen satt til 1080 × 1920, så de
oppfyller kravet til anbefaling uten beskjæring. De viser de samme åtte skjermene som
iOS-settet: hjem, hullet, tavla, utslaget, runden er ferdig, godkjenning, resultat og
lagtavla. Ingen kroner, ingen e-postadresse og bare oppdiktede spillere. Statuslinja er
ren (Androids demomodus, klokka 15:41).

Feature-grafikken er ordmerket fra `wordmark-master.svg` i lin på skogsgrønn flis, med
slagordet «Fyr opp golfturneringen på et par minutter» (`docs/style-and-brand.md`). Den
oppfyller kravene til format, og har ingen enhet og ingen påstander om rangering eller pris.
Google anbefaler i tillegg å unngå merkevare som ligner app-ikonet, og å vise hva appen gjør.
Grafikken bruker ordmerket, ikke ikonet, men på samme grønne flate, og den viser ingen skjerm
fra appen. Eieren avgjør om den heller skal vise et utsnitt av appen. Den lages på nytt med
`node native/assets/store/generate-feature-graphic.mjs`. Ikonet lages av
`native/assets/generate-icons.mjs` fra `icon-master-full-bleed.svg`.

## Posisjon fra #2464 del 3: steg før innsendingen

Gjelder det første appbygget med kortet «Står du på <bane>?». Eieren gjør dette i Google Play Console:

1. Åpne Tørny i Play Console.
2. Velg «App content» i menyen til venstre (under «Policy and programs»).
3. Trykk «Manage» ved «Data safety».
4. Gå til «Data types», og kryss av for «Approximate location» under «Location». La «Precise location» stå tom.
5. Trykk «Next», og åpne «Approximate location».
6. Velg «Collected», ikke «Shared».
7. Velg «Users can choose whether this data is collected» (valgfri).
8. Velg «App functionality» som formål, og trykk «Save».
9. Trykk «Next» til siste side, og trykk «Submit».
