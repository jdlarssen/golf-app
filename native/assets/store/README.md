# Butikkbildene for 1.2.0 (#2561, E7)

Bildene eieren laster opp i App Store Connect og Play Console. Kravene og tekstene står i
[`docs/native/app-store-metadata.md`](../../../docs/native/app-store-metadata.md) «Skjermbilder» og
[`docs/native/play-store-metadata.md`](../../../docs/native/play-store-metadata.md) «Skjermbilder og
feature-grafikk». Klikkstiene står under «Opplasting» nederst.

| Fil eller mappe | Hvor den lastes opp | Størrelse og format |
|---|---|---|
| `ios-6.9-1320x2868/` | App Store Connect, iPhone 6,9" («iPhone with Dynamic Island (large display)») | 8 bilder, 1320 × 2868, PNG uten alfakanal |
| `ios-6.3-1206x2622/` | App Store Connect, iPhone 6,3" («iPhone with Dynamic Island (medium display)», påkrevd) | 8 bilder, 1206 × 2622, PNG uten alfakanal |
| `android-1080x1920/` | Play Console, telefonskjermbilder | 8 bilder, 1080 × 1920 (9:16), PNG uten alfakanal |
| `play-feature-graphic-1024x500.png` | Play Console, feature-grafikk | 1024 × 500, PNG uten alfakanal |
| [`../play-store-icon.png`](../play-store-icon.png) | Play Console, app-ikon | 512 × 512, PNG med alfakanal (laget av `generate-icons.mjs`) |

Bildene lastes opp i rekkefølgen filnavnene har:

| Nr. | Skjerm | Alt-tekst (Play, maks 140 tegn) |
|---|---|---|
| 01 | Hjem | Hjem-siden med runden som pågår, neste start og forrige runde |
| 02 | Hullet | Hull 12 med slagene til flighten og tastaturet for neste spiller |
| 03 | Tavla | Tavla mens turneringen pågår, med alle tolv spillerne |
| 04 | Utslaget | Texas scramble: laget taster scoren og velger hvem sitt utslag de brukte |
| 05 | Runden er ferdig | Runden er ferdig: poeng, birdier, plassering og dagens beste hull |
| 06 | Godkjenning | Tre kort venter: godkjenn kortet til en makker, eller send det tilbake |
| 07 | Resultat | Sluttresultatet med alle tolv spillerne og vinneren øverst |
| 08 | Lagtavla | Lagtavla med seks lag og vinnerlaget øverst |
| Feature-grafikk | Ordmerket og slagordet | Tørny. Fyr opp golfturneringen på et par minutter |

## Slik ble de laget

- **Koden:** `02-hullet` og `04-utslaget` er tatt 17.12.2026 fra `5fc1f7c9c` (hullstripa viser «1–9» og
  «10–18» på én linje, `7e5528abd`). De seks andre (`01-hjem`, `03-tavla`, `05-runden-er-ferdig`,
  `06-godkjenning`, `07-resultat`, `08-lagtavla`) er tatt 21.12.2026 fra `e82e0a3f6`: koden bygg 18 er
  laget av (`native/app/src` er den samme som i `d10a0b369`). De er tatt på nytt fordi fanelinja
  «Hjem · Klubbhuset · Profil» nå står nederst (i 05 er scorekortet derfor kortet av før «Poeng»-raden,
  og knappen «Se over og lever scorekortet» står over fanelinja), og radene i 07 og 08 har pil. Ingen skjerm viser putter (`formatCapturesPutts` svarer `false`). Feature-grafikken er
  uendret. Alle seks er tatt i alle tre størrelser; 6,3"-bildene er laget av 6,9"-bildene. Android er
  tatt med `wm density 440`. Alle åtte er sammenlignet med de gamle, og 02 og 04 er uendret siden 17.12. De er
  tatt på nytt fordi appen har endret seg siden 18.10 (`69a2d2dae`, 520 commits i
  `native/app/src`): ingen poeng i radene og på knappene, ingen pil etter «Neste: Siv», pillen
  «Alt er lagret» og små bokstaver i etikettene. Appen kjørte som Debug-bygg med JavaScript fra
  Metro, i en egen iPhone 17 Pro Max-simulator (iOS 26.5) og i Android-emulatoren `torny_api36`
  (Pixel 7-profil, API 36) med skjermen satt til 1080 × 1920. Debug-appen er
  `~/Library/Developer/TornySim/TrnyDev.app`.
- **Dataene og proben:** en midlertidig probe bytter bare `native/app/src/supabase.ts` mot en lokal
  fikstur. Alt annet i appen er ekte: hjem-lista, spillhentingen, den lokale basen,
  poengutregningen og tavlene. Fiksturen lages av `gen_fixture.py` med 18 oppdiktede spillere og
  genererte id-er, fem runder (Høstpokalen, Sommeravslutningen, Lagkampen, Vårcupen og to til
  Hjem) og banen Byneset North (hull, par og indeks, lest fra staging 03.12.2026). Tee-navnet er
  «Gul». Klokka i appen er låst til søndag 18.10.2026 kl. 15.41, så Hjem viser «Søndag 18. oktober» og alle
  datoer stemmer. Ingenting skrives til staging eller prod, og ingen e-postadresse vises. Hele
  proben ligger som én patch-fil med oppskrift i [`probe/`](probe/README.md), så bildene kan tas
  på nytt etter siste app-endring.
- **Tilstandene:** hver skjerm er en ekte apptilstand, sett av den spilleren som har den. Tor er
  midt i runden (Hjem, hullet, tavla, resultatet og lagtavla). Eva er ferdig og har tre kort å
  godkjenne (runden er ferdig, godkjenning). Ari spiller Texas scramble (utslaget). Hull 12 er
  slik: Tor og Ida har tastet, arket står åpent for Kai, neste er Siv. På Android har fiksturen
  ett pågående spill mindre, så Hjem viser ikke «Flere runder i gang».
- **Statuslinja:** lik i alle bildene i en mappe. Klokka står på 15:41. iOS: full lading,
  `simctl status_bar`, fire mobilstreker og tre wifi-streker. Android: demomodus med wifi og
  fullt batteri uten ladeikon, uten varselikoner.
- **Etterbehandling:** alle bildene er flatet til RGB uten alfakanal. 6,3"-settet er det samme
  som 6,9"-settet, skalert likt i begge retninger (faktor 0,9142) og beskåret 1 px i bredden.
- **Android og 9:16:** skjermen er lavere enn en iPhone, og pillen «Alt er lagret» tar plass. Derfor
  skjuler arket flight-radene på hullet, utslag-valget (04) og det meste av tavla, resultatet og
  lagtavla. Se avvikene mot alt-tekstene i PR-en.
- **Feature-grafikken:** `node native/assets/store/generate-feature-graphic.mjs` lager den på nytt
  fra ordmerke-masteren. Skriptet feiler hvis størrelsen er feil, hvis bildet har alfakanal eller
  hvis Fraunces ikke lastet.

## Opplasting

Eieren laster opp, sammen med orkestratoren. Navnene på feltene sjekker orkestratoren i
konsollen først.

**App Store Connect** (versjon 1.2.0, «Prepare for Submission»): Apps → Tørny → 1.2.0 →
**Previews and Screenshots** → iPhone.

1. En ny versjon arver bildene fra forrige versjon, og grensen er 10 per felt. Slett derfor
   de gamle bildene fra 1.1.0 i hvert iPhone-felt først, også i 6,5"-feltet. Med 6,9"-bildene
   på plass skalerer Apple dem til 6,5" selv.
2. Dra de åtte bildene fra `ios-6.9-1320x2868/` inn i 6,9"-feltet, i rekkefølge 01 til 08.
3. Dra de åtte bildene fra `ios-6.3-1206x2622/` inn i 6,3"-feltet, i samme rekkefølge.
4. Trykk **Save**. Du skal se åtte bilder i hvert felt og ingen melding om feil størrelse.

**Play Console:** Tørny → Grow users → Store presence → **Main store listing** → Graphics.

1. App icon: `native/assets/play-store-icon.png`.
2. Feature graphic: `play-feature-graphic-1024x500.png`.
3. Phone screenshots: de åtte bildene fra `android-1080x1920/`, i rekkefølge 01 til 08.
   Ber konsollen om alt-tekst, bruk tabellen over.
4. Trykk **Save**. Du skal se «Saved», og meldingen om at grafikken mangler er borte.
