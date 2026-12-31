# App Store-slipp av native-appen (N8, #1954) — runbook

Native-appen i `native/app/` erstatter Capacitor-skallet under samme App Store-oppføring
(«Tørny – golfturneringer», bundle `no.tornygolf.app`, team `8C8WCW67J9`). Denne runboken
dekker veien fra kode til «Ready for Sale»: butikk-varianten, byggeskriptet, bevis-steget,
bump-regelen, TestFlight → App Review → slipp, og hva du gjør når noe går galt.

Kontrakten (spec, eiervalg, paritetsmatrise) ligger som kommentar på
[#1954](https://github.com/jdlarssen/golf-app/issues/1954). Review-kontoen og notatet til
Apple: `app-store-review-konto.md`. Dev-appen og alt under utvikling: `app-spike.md`.
Android-bygget (signert AAB, bevis og spike-funn): `play-store-release.md`. Søknaden om
produksjonstilgang hos Google: `play-store-release.md` §«Søknad om produksjonstilgang».

## To varianter, én `app.json`

| | dev (ingen `APP_VARIANT`) | `APP_VARIANT=store` |
|---|---|---|
| Navn | Tørny Dev | Tørny |
| Bundle-id / Android-pakke | `no.tornygolf.dev` / `no.tornygolf.dev` | `no.tornygolf.app` / `no.tornygolf.app` |
| Versjon (build) | 1.0.0 | `STORE_VERSION` (`STORE_IOS_BUILD_NUMBER`) i `app.config.ts` — se bump-regelen |
| Supabase | staging, fra `native/app/.env.local` | prod, fra repo-rotas `.env.local` — kun via skriptet |
| Web | `http://localhost:<port>` under staging-verify | `https://tornygolf.no`, nøyaktig |
| `ITSAppUsesNonExemptEncryption` | — | `false` (som skallet) |
| Associated domains | — | `applinks:tornygolf.no` og `applinks:www.tornygolf.no`, men AASA-fila slipper bare lenkene appen har en skjerm for gjennom (`APP_LINK_PATH_PREFIXES`, #2627, #2748). Alle andre lenker åpnes i Safari, der sesjonen finnes |
| På telefonen | står ved siden av butikk-appen | erstatter skallet (samme id) |

`native/app/app.config.ts` legger varianten over `app.json`; `app.json` er dev-fasiten og
røres ikke. Uten variant er resultatet bit-identisk med `app.json` — det er låst i
`native/app/app.config.test.ts` (snapshot av begge varianter).

**Fail-closed begge veier, før prebuild.** Configen kaster med norsk melding:

- `store` uten prod-verten, en anon-nøkkel og nøyaktig `https://tornygolf.no` → stopp, og
  meldingen lister hver verdi som mangler eller er feil.
- uten `store`, med prod-verten → «Dev-bygg mot prod er ikke lov». Eierens telefonbygg kan
  aldri peke på prod ved et uhell.

**Prod-verdiene ligger aldri i en `.env`-fil under `native/app/`.** `@expo/env` laster
`.env.production.local` for ethvert Release-bygg — også eierens dev-bygg mot staging.
Skriptet eksporterer verdiene i skall-miljøet for akkurat den kjøringen (skall-miljøet
vinner over `.env`-filene), og nekter å kjøre hvis en `.env.production*` finnes. Det setter
også `EXPO_NO_DOTENV=1`, så ingen `.env`-fil i `native/app/` leses under butikkbygget, heller
ikke dev-verdiene i `.env.local` (#2208). Og configen stopper et butikkbygg der en dev-nøkkel
(`DEV_ONLY_PUBLIC_ENV_KEYS` i `app.config.ts`) er satt; meldingen navngir nøkkelen, aldri
verdien.

## Forutsetninger (én gang per Mac)

- Xcode 26.4+ (SDK 57-kravet) med Apple-ID-en innlogget (Settings → Accounts), team
  `8C8WCW67J9`. Signering og opplasting er automatisk (`-allowProvisioningUpdates`).
  **Fra april 2027 holder ikke Xcode 26:** apper som lastes opp, må være bygget med iOS 27
  SDK eller nyere, altså Xcode 27
  ([Apple, Submitting](https://developer.apple.com/app-store/submitting/), lest 31.12.2026;
  siden oppgir ingen dag i april). Vi har ikke prøvd om React Native 0.86 og Expo SDK 57 lar
  seg bygge med Xcode 27. Ta et prøvebygg i mars med `--no-upload`, før fristen.
- Node 22 (`source ~/.nvm/nvm.sh && nvm use 22`) og CocoaPods. Skriptet bytter til Node 22
  selv når nvm finnes.
- `~/.torny-native/dist/ExportOptions.plist` — `method: app-store-connect`,
  `destination: upload`, `teamID: 8C8WCW67J9`. Lages av eieren en gang (filen ligger utenfor repoet).
- Repo-rotas `.env.local` (gitignorert) med `NEXT_PUBLIC_SUPABASE_URL` (prod) og
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Kjør fra hovedutsjekken — worktrees har ikke fila. Eller
  pek på den: `TORNY_ENV_FILE=/sti/til/.env.local`.
- **Skallet på eierens telefon:** åpne det med nett én gang (Dexie-køen tømmes) FØR
  TestFlight-bygget installeres. Samme bundle-id erstatter skallet, og uleverte slag i
  WKWebView-lageret ville gått tapt.

## Bygg og last opp

```bash
cd <repo-rota>
(cd native/app && npm ci)                          # før hvert bygg: de låste pakkene
native/app/scripts/store-build-ios.sh              # arkiver → bevis → last opp
native/app/scripts/store-build-ios.sh --no-upload  # kandidat-sjekk: arkiver + bevis, ingen opplasting
native/app/scripts/store-build-ios.sh --upload-only ~/.torny-native/dist/TornyNative-1.1.0-2.xcarchive
                                                   # veien videre etter --no-upload: bevis + opplasting av SAMME arkiv
```

`npm ci` hører til hvert bygg, for en `git pull` henter ny låsefil, men ikke nye pakker. Bruk
ikke `npm install`: den kan endre låsefila, og da stopper sjekken for rent tre.

Skriptet stopper ved første feil, og gjør i rekkefølge:

1. **Verktøy og rent tre:** xcodebuild, pod, Node 22, `ExportOptions.plist` — og ingen lokale
   endringer i sporede filer (se «Merke per bygg»). `packages-check.js` sammenligner pakkene i
   `native/app/node_modules` med `package-lock.json`, og sier hva du skal kjøre når de er for
   gamle.
2. **Prod-verdiene** fra `.env.local`: verten må være prod-verten (hel vert, ikke delstreng);
   anon-nøkkelen må finnes. Skriver vert og nøkkel-lengde til skjermen — aldri nøkkelen.
3. **Eksporterer** `APP_VARIANT=store` + de tre `EXPO_PUBLIC_*` i skall-miljøet, setter
   `EXPO_NO_DOTENV=1` (ingen `.env`-fil i `native/app/` leses) og fjerner `CI` (`unset CI`),
   og løser opp configen med `npx expo config --type prebuild` — der kaster `app.config.ts`
   hvis noe er galt. Navn, versjon, build og bundle-id skrives ut.
4. **Duplikat-vakt:** finnes `~/.torny-native/dist/TornyNative-<versjon>-<build>.xcarchive`
   alt, stopper skriptet før kompilering og spør hva du vil: laste opp det arkivet
   (`--upload-only`) eller kompilere på nytt (bump først — App Store Connect avviser samme
   buildnummer to ganger).
5. **`expo prebuild --platform ios --no-install`** — regenererer `ios/` (standard i SDK 57;
   `--no-clean` er unntaket). App-navnet endrer scheme-navnet (`TrnyDev` → `Trny`), så
   dev-`ios/` gjenbrukes aldri. Så `pod install` med `LANG=en_US.UTF-8`.
6. **`xcodebuild archive`** (Release, `generic/platform=iOS`, `DEVELOPMENT_TEAM=8C8WCW67J9`).
   Xcodes «Bundle React Native code and images»-steg kjører Metro med `--reset-cache`, så
   det finnes ingen gammel bundle å arve. Expo slår av den tømmingen når `CI` er satt, og
   derfor fjerner skriptet `CI` i steg 3. Full logg i `…archive.log`; ved feil vises de
   siste 60 linjene. Rett før arkiveringen sjekkes sporede filer på nytt, og etter
   `ARCHIVE SUCCEEDED` skrives byggecommiten til `…commit`.
7. **Symbolfiler** (#1974): `store-build-dsyms.sh` legger dSYM-ene for `hermesvm`, `React` og
   `ReactNativeDependencies` inn i `<arkiv>/dSYMs/`. De tre kommer ferdigbygget fra Maven uten
   symbolfil. Da melder eksporten «Upload Symbols Failed», og krasj inne i motoren blir stående
   som rå adresser i Xcode Organizer og App Store Connect. Skriptet leser versjonene fra
   `native/app/node_modules/react-native`, henter Mavens dSYM-tarballer og velger den dSYM-en
   som har samme UUID som binæren i arkivet. Første kjøring henter ~570 MB til
   `~/.torny-native/cache/dsyms` (eller `TORNY_DSYM_CACHE`). Mappa kan slettes når som helst;
   da hentes filene på nytt ved neste bygg. Steget stopper aldri et bygg: mangler en symbolfil,
   blir det en `⚠`, og opplastingen går som før. «Ferdig»-boksen viser `Symbolfiler: 9/9`
   (appen og de åtte rammeverkene) eller hva som mangler. Skriptet kan også kjøres alene mot
   et arkiv, f.eks. et eldre et: `native/app/scripts/store-build-dsyms.sh <sti.xcarchive>`.
8. **Bevis-steget** (under) — én FAIL, og ingenting lastes opp.
9. **`xcodebuild -exportArchive`** med `ExportOptions.plist` → laster opp. Skriptet leter
   etter «Upload succeeded» i loggen; mangler frasen etter en grønn eksport, sjekk App Store
   Connect → TestFlight. Ligger bygget ikke der, last opp samme arkiv igjen med
   `--upload-only` — ikke bump.
10. **Merke** (#2019): etter «Upload succeeded» setter `store-build-tag.sh` git-taggen
    `native-ios/v<versjon>-<build>` på commiten i `…commit`. «Ferdig»-boksen viser den som
    `Merke:   native-ios/v1.1.0-3 → <sha>`. Se «Merke per bygg».

Alt havner i `~/.torny-native/dist/TornyNative-<versjon>-<build>.*`: `.xcarchive`,
`.archive.log`, `.commit` (byggecommiten), `.bevis.txt`, `.export.log`, `.export/`.

**Etter `--no-upload`:** når beviset er lest og kandidaten er god, laster du opp *samme*
arkiv — ingen ny kompilering, så bundelen som havner i App Store Connect er nøyaktig den
bevis-fila beskriver:

```bash
native/app/scripts/store-build-ios.sh --upload-only ~/.torny-native/dist/TornyNative-1.1.0-2.xcarchive
```

Kommandoen legger inn symbolfilene som mangler, kjører beviset på nytt (nøkkel-sjekken
inkludert når repo-rotas `.env.local` finnes, og sjekken av verdiene i `native/app/.env*`),
eksporterer og laster opp. Den trenger ikke Node
eller CocoaPods, men symbolsteget leser versjonene fra `native/app/node_modules`. Merket settes
her, fra `…commit`-fila arkivet fikk da det ble laget — ikke fra HEAD nå.

## Bevis-steget

```bash
native/app/scripts/store-build-proof.sh ~/.torny-native/dist/TornyNative-1.1.0-2.xcarchive
```

Kan kjøres på nytt på et eksisterende arkiv (eller en `.app`) uten å bygge. Skriver
`…bevis.txt` — **lim den inn i issue-kommentaren** (P3 i kontrakten), sammen med merket.
Kjører du beviset på nytt på et arkiv som allerede er lastet opp, gi en egen bevis-fil som
andre argument (`store-build-proof.sh <arkiv> <ny-fil>`). Uten den skrives
`<arkiv>.bevis.txt` over, og det er beviset for bygget som ble lastet opp.
Exit 0 = alt PASS. Exit 1 = minst én FAIL. Exit 2 = feil bruk eller et verktøy mangler.
Exit 3 = skriptet stoppet før slutten, og bevis-fila er ufullstendig. Alt annet enn 0
stopper opplastingen.

| Kilde | Regel |
|---|---|
| `main.jsbundle` (Hermes, begge strengtabellene) | Hermes lagrer strenger i to tabeller: ren ASCII, og UTF-16LE for alle strenger med minst ett tegn utenfor ASCII (`ø`, `·`, emoji). `strings` på macOS leser bare den første, så `native/app/scripts/hermes-strings.py` leser UTF-16LE-tabellen fra råbytene (begge byte-justeringer, uten å tolke Hermes-headeren). Begge dumpene havner i én fil, én streng per linje, og **alle reglene under gjelder begge tabellene** (#1983). Bevis-fila viser hvor mye som ble lest: `strengtabeller lest: ASCII <n> linjer · UTF-16LE <m> strenger`. |
| | **KREV** at UTF-16LE-dumpen har minst én streng der `æ`, `ø` eller `å` står inntil en liten ASCII-bokstav (et ord som «før» eller «på»). Null treff betyr at leseren er ødelagt eller at Hermes har byttet format, og da feiler beviset i stedet for å gi grønt på en tom tabell. Et `ø` alene holder ikke, fordi det også dukker opp i binærstøy. |
| | **KREV** `https://glofubopddkjhymcbaph.supabase.co` og `https://tornygolf.no`. |
| | **FORBY** `://snwmueecmfqqdurxedxv` (staging-adressen fra miljøet) og `localhost:3111`. Ett *bart* treff på staging-ref-en er forventet — `src/lib/stagingGate.ts` har verten som literal (gaten for utvikler-raden); to eller flere bare treff feiler også. |
| | **Loopback-literalene** `127.0.0.1`, `[::1]` og `localhost`: @supabase/supabase-js har dem som bare strenger (standardmålene for trace-propagering, `getDefaultPropagationTargets`). Så mange *bare* treff som pakken som er installert forklarer, er lov: 1 når funksjonen i `native/app/node_modules/@supabase/supabase-js/dist/index.cjs` (React Native-inngangen) har literalen, ellers 0. Funksjonen leses til `}` på samme innrykk; finnes ikke slutten (en minifisert fil), er det 0. **FORBY** literalene som adresse: skjema (`://`), bruker (`@`), URL-koding foran (`%2F`, `%40`, `%3A`), port etter (`:<siffer>`, `%3A<siffer>`), `%5B::1%5D`, og for `localhost` også `.` (underdomene), `/` og `:` foran, uansett store og små bokstaver. Hermes kan lagre den bare literalen inne i en slik streng, så adresseformen gir FAIL selv når antallet bare treff er innenfor taket. **FORBY** også flere bare treff enn pakken forklarer (#2561). Unntatt er de kjente `localhost`-formene med `http://` foran: Metros `localhost:8081/assets/` og auth-js sin `localhost:9999` (avgrenset, ikke `:99999`). En bokstav eller et siffer inntil en literal er en nabo-streng, ikke en vert. Naboen i den pakkede tabellen varierer: i 1.1.0 (3) sto literalen inne i «draft-2020-127.0.0.15.2.0.0», og den gamle regelen bommet; i 1.2.0 (4) sto den alene og ga FAIL. Havner den rett etter en streng som slutter på `://`, blir det FAIL uten lekkasje: les konteksten. |
| | **FORBY** hele adresser `192.168.x.x` og `10.0.x.x` (fire oktetter med ikke-siffer på begge sider), IPv6-literaler med skjema (`://[…]`) og `.local:` som ren tekst. Hermes pakker strengtabellen uten skilletegn, så en adresse kan ligge inntil tall fra en nabo-streng; derfor kreves adresseformen. |
| | Anon-nøkkelen: står `EXPO_PUBLIC_SUPABASE_ANON_KEY` i miljøet (byggeskriptet setter den; `--upload-only` leser den fra `.env.local`), må nøyaktig den verdien finnes i bundelen. Bare lengden skrives ut, aldri nøkkelen. |
| | **FORBY** verdier fra appens egne `.env`-filer (#2208): hver `EXPO_PUBLIC_*`-verdi i `native/app/.env*` (eller i mappa `TORNY_APP_ENV_DIR` peker på) må ha 0 treff i bundelen. Verdier beviset krever (prod-adressen, web-adressen, anon-nøkkelen fra miljøet) og verdier under 12 tegn hoppes over med en linje om det. Bare fil, nøkkel, lengde og antall treff skrives ut, aldri verdien. Uten `.env`-filer blir det én linje om det, ingen FAIL. |
| | `http://`: hvert treff må stå på lista over kjente bibliotek-strenger i skriptet (zod sin JSON-Schema-URL, Metros `localhost:8081/` (React Natives `getDevServer`-fallback; det som følger er nabo-strengen), SVG-navnerommet `www.w3.org/2000/svg` fra qrcode, auth-js sin `localhost:9999`, phoenix sin bare `http://`). `localhost` har sin egen regel (raden over). Alt annet → FAIL med kontekst. Phoenix-literalen har ingen vert selv, så det som følger i den pakkede tabellen er nabo-strengen; den godtas når halen ikke er en vert (et ord uten punktum, kolon eller skråstrek, eller en annen URL-literal). |
| `Info.plist` | `CFBundleIdentifier = no.tornygolf.app`, versjon og build satt, `ITSAppUsesNonExemptEncryption = false`, og norsk språk: `CFBundleDevelopmentRegion = nb` og `nb` i `CFBundleLocalizations` (#2561). |
| Entitlements (`codesign -d --entitlements`) | **KREV** `aps-environment` = `development` eller `production`, fordi appen har varsler på iOS (#2561). Verdien skrives i bevis-fila. Arkivet kreves ikke å ha `production`: pluginen skriver `development` når `mode` ikke er satt, og beviset kjører på arkivet før eksporten. Om det opplastede bygget har `production`, vises i en lokal eksport (se «Varsler (push) fra appen»). **KREV** `com.apple.developer.associated-domains` = nøyaktig `applinks:tornygolf.no` og `applinks:www.tornygolf.no` (#2627, #2748, se «Lenkene som åpner appen»). Et annet domene, flere verdier, én av dem alene eller ingen verdi gir FAIL. Reglene står i `entitlements-proof.sh` og testes uten arkiv (`entitlements-proof.test.js`). |
| Personvern (`Info.plist`, `PrivacyInfo.xcprivacy`) | **KREV** `NSPhotoLibraryAddUsageDescription` i Info.plist (uten teksten skjuler iOS lagre-handlingen i delearket; observert i simulatoren, ingen krasj) og `NSFaceIDUsageDescription` (låsen på appen, #2841; uten teksten krasjer appen første gang den spør om Face ID; `faceid_rules` i `privacy-proof.sh`), `NSLocationWhenInUseUsageDescription` og `NSMotionUsageDescription` (#3041; `expo-location` har kode for begge, og Apple kan stoppe opplastingen med ITMS-90683 når en av tekstene mangler; `location_rules`. Sett derfor aldri `motionUsagePermission` eller `remindersPermission` til `false` i `app.json`), og `NSPrivacyAccessedAPICategoryDiskSpace` med grunnkode i app-manifestet når binærene importerer disk-API-er: `statfs`/`fstatfs`, `statvfs`, `getattrlist`-familien, `NSFileSystemFreeSize`/`NSFileSystemSize` og `NSURLVolume*Capacity*` (#2561). Kallerne i dag er SQLite i `expo-sqlite` (`statfs`/`fstatfs` når databasen åpnes) og ExpoFileSystem (ledig plass). Apples required-reason-krav gjelder ([Describing use of required reason API](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api)), og ITMS-91053 kan komme som e-post etter opplasting; 1.1.0 (3) og 1.2.0 (5) kom gjennom uten, så regelen er forebygging. Alle binærene skannes (hovedfila og hvert rammeverk, navnet fra rammeverkets egen Info.plist); FAIL gir en binær som mangler, et rammeverk uten `CFBundleExecutable`, en `nm -u` som feiler og en tom `nm -u`-utskrift, og en skannefeil gjør DiskSpace påkrevd. Hvor mange binærer som ble skannet, står i PASS-linja. Begge nøklene settes i `app.json` (`ios.infoPlist`, `ios.privacyManifests`). Grunnkoden er `E174.1`, nærmeste godkjente grunn. Upstream `expo-file-system` oppgir både `E174.1` og `85F4.1`; appen tar bare `E174.1` fordi den ikke viser diskplass til brukeren. Expo skriver bare DiskSpace; FileTimestamp, UserDefaults og SystemBootTime kommer fra React Natives `pod install`-aggregering, styrt av `apple.privacyManifestAggregationEnabled` i Podfile.properties.json, som aldri må settes til `false`. Samme rad krever `CFBundleDevelopmentRegion` = `nb` og `nb` i `CFBundleLocalizations` (`app.json`): uten det står Info.plist på `en`, og delearket og tekstfeltene viser engelske systemtekster. Reglene står i `privacy-proof.sh` og testes uten arkiv (`privacy-proof.test.js`). |
| App-ikonet (#1975) | **Kilden:** `native/app/assets/icon.png` må ha samme sha256 som `native/assets/appstore-1024.png`, og aldri Expo-malens hash (den nevnes ved navn i FAIL-en). **Arkivet:** `Assets.car` må ha `App-Icon-1024x1024@1x.png`, og `.app`-en `AppIcon60x60@2x.png`. To regler fordi `Assets.car` er kompilert — kildens byte finnes ikke igjen der, så arkiv-regelen beviser bare at *et* ikon ble kompilert inn. **`--upload-only` leser dagens kilde**, ikke den arkivet ble bygget fra; i den vanlige kjeden (prebuild → archive → bevis) henger de sammen. |

Lista over kjente bibliotek-strenger ble seedet fra `expo export` av begge varianter
(2026-09-05, P2) og bekreftes mot det ekte arkivet i P3. Får du «UKJENT» på en `http://`-
eller `localhost`-streng: les konteksten. Er det en ny bibliotek-streng, legg den på lista
i `bundle-proof.sh` (bundel-reglene iOS- og Android-beviset deler, #2560) med kommentar om hvor den kommer fra. En UKJENT på formen
`http://<ord uten punktum, kolon eller skråstrek>` er phoenix-literalen med en ny nabo, ikke
en lekkasje. Er det en adresse vi eier, er bygget feil — ikke lista.

## Merke per bygg

Hvert opplastet bygg får git-taggen `native-ios/v<versjon>-<build>` på nøyaktig commiten det
ble kompilert fra (#2019). Bump-commiten er ikke byggecommiten — i #1954 var bumpen
`68f5d6cd` og bygget `fd3b850d` — så merket er det eneste i repoet som sier hvilken kode et
TestFlight-bygg kom fra. Merkene vises ikke på slipp-sida; finn dem med
`git ls-remote --tags origin 'refs/tags/native-ios/*'`.

- **Rent tre:** skriptet stopper hvis sporede filer har lokale endringer, både før prebuild og
  rett før arkivering. Usporede filer teller ikke (`native/app/ios/` er gitignorert).
- **Byggecommiten fanges ved arkivering** i `…commit`, ikke ved opplasting — `--upload-only`
  kan komme dager senere, med en annen HEAD.
- **Via GitHub-API-et, aldri `git push`.** Commiten må ligge på `main`, og `gh` må være
  innlogget (`gh auth login`).
- **Idempotent, og flyttes aldri.** Finnes merket på samme commit, er alt i orden. Står det på
  en annen commit, stopper skriptet: et nytt bygg får nytt buildnummer, og dermed nytt merke.
- **Feiler merket etter en vellykket opplasting,** sier skriptet det rett ut og gir kommandoen.
  Samme kommando merker et arkiv fra før #2019 (ingen `…commit`-fil):
  ```bash
  native/app/scripts/store-build-tag.sh 1.1.0 3 <commit>
  ```
- **Issue-kommentaren for et bygg** oppgir merket ved siden av `bevis.txt`.

**VERIFICATION GAP:** limet i `store-build-ios.sh` er ikke kjørt mot ekte Xcode og en ekte
opplasting — verken skrivingen av `…commit` etter arkivering, vakta rett før arkivering eller
merke-kallet etter «Upload succeeded». `--upload-only`-veien er prøvd med falsk `xcodebuild`
og `gh` på en kopi av det ekte `1.1.0 (3)`-arkivet. Første butikkbygg etter #2019 er beviset:
les «Merke:»-linja i «Ferdig»-boksen, og sjekk merket med `git ls-remote`.

## Bump-regelen

App Store Connect avviser et duplikat (versjon, build). Før hver ny opplasting:

- `STORE_IOS_BUILD_NUMBER` i `native/app/app.config.ts` +1 (og `STORE_ANDROID_VERSION_CODE`
  i takt — Android-oppfølgeren arver tallet).
- Ny `STORE_VERSION` når appen endrer seg for brukerne, og alltid når App Store Connect har
  godkjent den forrige: en godkjent versjon tar ikke nye bygg (`1.1.0` (3) ble godkjent, så
  neste er `1.2.0`, #2561). Hold den over skallets `1.0`.
- Buildnummeret er brukt opp først når bygget er lastet opp. Et kandidatarkiv som aldri er
  lastet opp, kan slettes (`rm -rf` på `.xcarchive`-en) og bygges på nytt, også fra main, med
  samme (versjon, build) (#2561).
- Skriptet nekter å kompilere hvis arkivet for (versjon, build) alt finnes. Skal det
  arkivet lastes opp, er veien `--upload-only <arkiv>` — ikke en bump.
- Et merke flyttes aldri: `native-ios/v1.1.0-3` peker for alltid på commiten bygg 3 kom fra.
  Nytt bygg = nytt buildnummer = nytt merke.

Den første kandidaten var `1.1.0 (2)` (historisk). Gjeldende versjon og build står i `native/app/app.config.ts`; sjekk der før du bumper.

**Minsteversjonen** (`lib/app/minVersion.ts`, vist av `/api/app/min-version`, #2619) heves bare
når en serverendring knekker eldre bygg, og aldri forbi et bygg som ikke ligger i butikken ennå:
alle bygg under tallet får en oppdateringsdialog de ikke kan lukke. Dialogen åpner de samme lenkene
som arket «ny versjon»: `NEW_VERSION_LINKS` i `lib/app/storeLinks.ts`, på iPhone TestFlight først og
så App Store. App-id-en (`6806675951`) står i samme fil (ikke i `app-store-metadata.md`).

## Etter bygget: tilbake til dev

`native/app/ios/` er nå butikk-varianten (workspace/scheme `Trny`, bundle
`no.tornygolf.app`). Før neste dev-bygg eller simulator-runde:

```bash
cd native/app && npx expo prebuild --platform ios --no-install
```

(uten `APP_VARIANT` i miljøet). `native/app/.env.local` med staging-verdiene er urørt av
butikkbygget: skriptet skriver aldri til den, og butikkbygget leser den heller ikke. Bare
beviset leser den, for å sjekke at ingen verdi derfra er med i bundelen.

## TestFlight → App Review → slipp

1. Bygget dukker opp i App Store Connect → TestFlight etter 5–30 min behandling. Intern
   tester = eieren. Installer over skallet (åpne skallet med nett først, se
   forutsetningene).
2. **Paritetsmatrisen** og **første ekte prod-avslutning (P5)** — se «Paritet» under. Aldri
   demo-runden, aldri en syntetisk runde.
3. **App Review-pakken (P6)** — kontrakten §5: revidert personvern-etikett (radene og
   grunnene står i `app-store-metadata.md`; fra #2561 med kontakter og varsel-tokenet),
   omskrevet beskrivelse (bare det appen kan), skjermbilder (kontrakten sa staging-data;
   1.2.0-bildene i `native/assets/store/` er tatt med en lokal fikstur med oppdiktede
   spillere, aldri fra prod), review-notatet
   i `app-store-review-konto.md`. Alt eieren limer inn — klikk-tabellen for personvern,
   undertittel, nøkkelord, promotekst, beskrivelse og skjermbilde-kravene — står i
   [`app-store-metadata.md`](app-store-metadata.md). Eieren re-provisjonerer review-kontoen FØR innsending og
   ETTER hver review (`app-store-review-konto.md` §Reset).
4. **Innsending = manuell utgivelse** («Manually release this version»). Eieren trykker
   «Release This Version» når det passer. Klikklista for selve innsendingen står under,
   i «Klikkliste: send versjonen til App Review».
5. **Etterkontroll (P7)** — kontrakten §6: installer fra App Store over TestFlight-bygget,
   OTP-innlogging, åpne et ferdig spill, en mail-lenke skal åpne Safari.
6. **Etter slippet** — første bygg etter «Release This Version» setter
   `NEW_VERSION_LINKS.ios` i `lib/app/storeLinks.ts` til bare `[APP_STORE_URL]`. Ellers åpner
   «Oppdater» i arket, på Profil og i oppdateringsdialogen TestFlight hos alle som fortsatt har
   TestFlight, også testerne som da har butikkversjonen. Prøv lenka på telefonen når App Store-sida er offentlig.

### Klikkliste: send versjonen til App Review

Gjør dette etter at bygget er behandlet i TestFlight (steg 1) og review-kontoen er
tilbakestilt (`app-store-review-konto.md` §Reset). Eieren sitter i App Store Connect. Stopper
et steg, skriv hva du ser i saken og vent på svar. Ikke gjett.

1. **Les statusen før noe annet.** App Store Connect → Tørny → App Store-fanen. Les statusen til
   versjon 1.1.0 (3) i sidemenyen under iOS App (14.10 sto den som «Ready for Distribution»,
   men tatt ut av salg). Åpne så Pricing and Availability og les appens tilgjengelighet. Den
   21.12.2026 var ingen land valgt: siden viste bare «Set Up Availability». Skriv begge i saken
   med dato. Står noe annet enn «1.1.0 er ute av salg», stopp og spør. Ikke slå
   salget på for å få det til å passe.
2. **Lag versjon 1.2.0** hvis den ikke finnes: «+» ved iOS App i sidemenyen, skriv `1.2.0`.
3. **Sjekk hvert felt mot `app-store-metadata.md`.** Tekst: undertittel, nøkkelord, promotekst,
   beskrivelse og «What's New». Så skjermbildene, App Privacy og aldersgrensen. Samme felt, samme
   rekkefølge som filen. Aldersgrensen har to nye spørsmål, «Shared Location» og «Dating and
   Relationships». Svaret er nei på begge, og Apples frist er 12.01.2027. Les at resultatet fortsatt
   er 13+. Avviker konsollen fra filen, skriv avviket i saken. Teksten i repoet er
   fasiten, men ingenting endres før eieren har sagt ja.
4. **Velg bygget.** Seksjonen Build → «+» → velg bygget fra TestFlight. Les at buildnummeret er
   det samme som i `native/app/app.config.ts`.
5. **App Review Information.** Slå på «Sign-in required». Legg inn adressen og passordet til
   Apple-kontoen fra nøkkelringen
   (`security find-generic-password -s torny-review-apple -w` for passordet). Lim inn Notes fra
   `app-store-review-konto.md` §«Notes-mal». Mål teksten først: `pbpaste | wc -c` skal gi
   under 4 000 byte. Adressen og passordet står aldri i saken eller i repoet.
6. **Version Release.** Velg «Manually release this version». Ikke «Automatically».
7. **Tilgjengeligheten er ikke satt, og hva vi gjør, avklares.** Den 21.12.2026 var ingen land
   valgt. Målet er bare Norge (`app-store-metadata.md`). Apple skriver: «Before submitting your app
   for review on the App Store, you must set its availability»
   (<https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/manage-availability-for-your-app-on-the-app-store>,
   lest 26.12.2026). Om et valgt land legger 1.1.0 ut igjen, er ikke kjent. Det avklares i App
   Store Connect 31.12. Ikke velg land før det er avklart. Appen skal ut 1. mars, etter at eieren
   har trykket «Release This Version».
8. **Send inn.** Trykk «Add for Review», så «Submit to App Review». Eieren trykker selv eller
   sier ja i økta rett før. Skriv ordlyden av jaet og datoen i saken.
9. **Les statusen etterpå.** Versjonen skal stå som «Waiting for Review». Skriv statusen med dato
   og klokkeslett i saken.
10. **Hev verken `minBuild` eller `latestBuild` for iPhone over det innsendte bygget mens Apple ser
    på appen.** Et høyere `latestBuild` gir kontrolløren arket om ny versjon.

Før innsendingen i desember: les <https://developer.apple.com/news/> og skriv i saken om Apple
har varslet stengte dager. App Review tar da lengre tid.

## Paritet

Matrisen bor i én kommentar på #1954, og den oppdateres på plass:
[Paritetsmatrisen N8 v2](https://github.com/jdlarssen/golf-app/issues/1954#issuecomment-6254489176).
Den sammenligner kjerneløkka i appen med det samme på nettsiden, rad for rad.

- **iOS-kolonnen (18.10.2026)** kjørte i dev-varianten mot `torny-staging`, med JS-en fra
  `origin/main` ed58f7e1d. Det er samme JS som i butikkandidaten **1.2.0 (4)**. Avvikene
  den fant, A1–A4 (A2 og A4 rettet, A1 og A3 bygget etter eierens svar), er i #2609. De ble
  prøvd på nytt i simulatoren på den nye JS-en (A1, A3, og A4 med fem tavler) og er med i
  **1.2.0 (5)**.
- **Android-kolonnen (19.10.2026, Del B)** fant B1: tastaturet dekket feltet du skriver i.
  Samme feil fantes på iOS, der e-postfeltet for invitasjon på startbilletten og
  handicap-andelen i veiviseren lå under tastaturet i simulatoren. Begge plattformene er
  rettet i #2614. Samme PR retter B2 (ingen «Lever scorekort» på et låst hull) og B3 (et spill
  du ikke kan se, sier at det ikke finnes). Alt er med i **1.2.0 (5)**.
- **Kandidaten 1.2.0 (5)** er bygget fra `main` 8d02c7334 (merket `native-ios/v1.2.0-5`) og
  lastet opp 20.10.2026. Den har A1–A4 (#2609), B1–B3 og tidstaket (#2614) og Android-restene
  (#2616). Beviset ga 26 PASS og 0 FAIL. Det er bygget som prøves i Del C.
- **Eierens telefon (Del C)** prøves på den nyeste TestFlight-kandidaten mot prod, og
  versjon og build står i matrisen ved siden av svarene. P5, første ekte avslutning fra
  appen, hører til der.
- Står en rad som villet avvik (kronene, AI-samtykket), skal butikkteksten
  ikke love det nettsiden gjør.

## Når bygget er ute: «Versjon … er klar» (#2975)

Appen viser et ark nederst, «Versjon 1.2.0 (15) er klar», når serveren kjenner et nyere bygg
enn det som kjører. Under arket står nyhetene som punkter. Etter «Senere» står en prikk på
profil-pillen og raden «Oppdater appen» på Profil til appen er oppdatert. Alt dette kommer fra
`lib/app/latestBuild.ts`, og `/api/app/min-version` viser det.

1. Er et bygg hos Apple til vurdering, vent til svaret er kommet (steg 10 i klikklista).
   Vent til bygget er ute hos gruppa «Vennegjengen» i TestFlight. Ikke hev tallet når
   bump-PR-en merges: da finnes ikke bygget hos testerne ennå.
2. Lag en egen PR som endrer `lib/app/latestBuild.ts`:
   - `ios.latestBuild` til det nye buildnummeret, og `latestVersion` til `STORE_VERSION`;
   - `ios.notes` til nyhetene i bygget, én linje per punkt. Bruk samme tekst som testerne
     får i TestFlight. Ta med linja «Åpne appen én gang med nett etter oppdateringen, før du går
     ut på banen.» Høyst 500 tegn til sammen, samme grense som Play.
   Android har sitt eget tall (`play-store-release.md`), så hev bare det som er ute.
3. Etter deployen: åpne `https://tornygolf.no/api/app/min-version` og sjekk tallet. Svaret kan
   caches i 5 minutter.

En test (`native/app/src/lib/latestBuildGuard.test.ts`) holder tallet på eller under
`STORE_IOS_BUILD_NUMBER` og nyhetene under 500 tegn. Den vet ikke om bygget er ute; det sjekker
du i steg 1.

«Oppdater» prøver `NEW_VERSION_LINKS.ios` i `lib/app/storeLinks.ts` i rekkefølge:
`[TESTFLIGHT_APP_URL, APP_STORE_URL]`. Innsendingsbygget går også til testerne i TestFlight, og
App Store-sida er ikke offentlig før 1. mars. Et rettebygg før det skal derfor åpne TestFlight.
Uten TestFlight kaster `openURL`, og App Store åpnes. Kostnaden: en spiller med TestFlight som
ikke er tester, havner i TestFlight. Det godtas. Hvert bygg tar med seg lenka det ble bygget med.

## Nettsiden samme dag

Før lansering tilbyr invitasjonsmailene og «Hent appen» testversjonen (#3164), styrt av to
variabler i Vercel (uten `NEXT_PUBLIC_`; lenkene skrives aldri i repoet):
`APP_TEST_IOS_URL` (den åpne TestFlight-lenka) og
`APP_TEST_ANDROID_GROUP_URL` (lenka til testgruppa). Hva lenkene må starte med, står i
`lib/app/testLinks.ts`. En endring virker
etter en ny deploy. Fjernes begge, er tilbudet av. Bryteren under overtar per plattform: med
`ios` viser iPhone App Store, med `on` viser Android Google Play. Gamle e-poster beholder
testlenkene, så la dem stå åpne noen uker etter lansering.

Nettsiden har en bryter for lanseringsdagen (#2562): `NEXT_PUBLIC_APP_LAUNCH`, med regelen i
`lib/app/appLaunch.ts`.

| Verdi | Nettsiden |
|---|---|
| `off` (eller usatt) | Som før. |
| `ios` | Appen er i App Store. Tekstene som sier at det ikke finnes noen app, byttes. «Hent appen» står på spillsiden før start, påmeldingskvitteringen og live-tavla, med App Store-merket. Android-telefoner får ikke kortet. Hjem-banneret blir «Hent Tørny-appen» på iPhone og iPad. Demoknappene står, og `/demo` får App Store-kortet over demoen på iPhone. |
| `on` | Begge butikkene (se `play-store-release.md`). |

`NEXT_PUBLIC_*` bakes inn ved bygg, så bryteren slås på med en ny deploy. Samme dag som eieren
trykker «Release This Version»:

1. Åpne `https://apps.apple.com/no/app/id6806675951` (står i `lib/app/storeLinks.ts`) i en
   nettleser. Viser den ikke Tørny, venter du. Lenka kan ikke prøves før oppføringen er
   offentlig.
2. Eieren setter `NEXT_PUBLIC_APP_LAUNCH` til `ios` i Vercel → Settings → Environment
   Variables, bare for Production (instruksen etter malen i `docs/collaboration.md`).
3. Ny deploy av prod: Deployments → siste prod-deploy → Redeploy.
4. Sjekk i prod, på iPhone og på PC:
   - forsiden: tillitslinja, FAQ-en, og `<title>` og FAQ-en i JSON-LD-en i kildekoden;
   - innloggingen fra en invitasjon: hintet under e-postfeltet;
   - spillsiden før start og påmeldingskvitteringen: kortet;
   - live-tavla: linja under tavla;
   - `/demo`: App Store-kortet over demoen på iPhone;
   - Hjem, innlogget på iPhone: banneret heter «Hent Tørny-appen»;
   - «Hvorfor Tørny»: svaret om å installere noe nevner App Store;
   - guiden (`/arranger-golfturnering`): avsnittet om påmelding sier ikke «Ingen app å laste
     ned».

   App Store-merket åpner oppføringen.
5. Tilbake: sett `off` og deploy på nytt. Bryteren endrer bare tekst og lenker, ingen data.

## Rollback

| Fase | Hva kan gå galt | Tilbake slik |
|---|---|---|
| Kandidat i TestFlight | Paritetsbrudd, prod-avslutning feiler | Ingen offentlig endring har skjedd. Fiks → bump → nytt bygg. Skallet (`1.0 (1)`) er slettet fra repoet; bygget i TestFlight utløper 28.11.2026. |
| Under review | Avvisning | «Developer Rejected» / fjern fra køen i App Store Connect; fiks; bump; nytt bygg. Ingenting er publisert. |
| Etter slipp | Kritisk feil i appen | (1) App Store Connect → Pricing and Availability → **Remove from Sale** (oppføringen bort, installerte apper virker). (2) Send en rettet native-versjon (build høyere enn den som er ute) — be om Expedited Review. (3) Alle har hele tiden nettsiden: «bruk tornygolf.no i nettleseren til vi har rettet» er den reelle nød-utgangen. |
| Rettebygg fra april 2027 | App Store Connect tar ikke imot et bygg laget med Xcode 26 | Bygg med Xcode 27 (iOS 27 SDK), se «Forutsetninger». Prøvebygget i mars skal ha vist at det går. |
| Data | — | Ingen DB-migrasjon i N8, ingen skjema-endring; appen skriver gjennom de samme kontraktene som web. Uleverte slag i appens kø: åpne appen med nett før du bytter tilbake — køen tømmer seg selv. |


## Feilsøking

- `pod install` kræsjer → `LANG=en_US.UTF-8` (skriptet setter det; gjør det selv om du
  kjører for hånd).
- Swift-interop-feil i `expo-modules-jsi` → Xcode er for gammel; SDK 57 krever 26.4+.
- Appen krasjer ved oppstart etter nye native moduler → `expo prebuild` + `pod install` på
  nytt; `expo export` fanger ikke dette.
- Beviset feiler på **prod-adressen mangler** eller **`://snwmueecmfqqdurxedxv`** → miljøet
  nådde ikke bundleren. Slett det feilede arkivet (`rm -rf ~/.torny-native/dist/TornyNative-<versjon>-<build>.xcarchive`,
  ellers stopper duplikat-vakten deg), sjekk at ingen `.env.production*` finnes i
  `native/app/`, og kjør skriptet igjen fra et rent skall. Samme buildnummer kan brukes — det
  ble aldri lastet opp.
- Beviset feiler på **en lokal `.env`-verdi er bakt inn** → en verdi fra `native/app/.env*`
  kom med i bundelen. Arkivet skal aldri lastes opp. Slett det
  (`rm -rf ~/.torny-native/dist/TornyNative-<versjon>-<build>.xcarchive`) og kjør skriptet
  igjen fra et rent skall uten eksportert `EXPO_PUBLIC_*` eller `CI`. Samme buildnummer kan
  brukes, for det ble aldri lastet opp.
- Beviset feiler på **UKJENT `http://…`** → se «Bevis-steget».
- **«⚠ … fant ingen dSYM med UUID …»** i symbolsteget → `node_modules` er ikke det arkivet ble
  bygget fra, typisk `--upload-only` på et eldre arkiv etter en React Native-oppgradering.
  Bygget kan likevel lastes opp, men krasj i motoren blir ikke oversatt.
- **«⚠ … ingen symbolfil lagt til (forventet UUID …)»** → nedlastingen fra Maven feilet, eller
  fila kom skadet fram (grunnen står sist i meldingen). Ingenting ødelagt blir liggende i
  mellomlagringen. Bygget kan likevel lastes opp, men da uten den symbolfila. Vil du ha den
  med, kjør `store-build-dsyms.sh` mot arkivet igjen før opplasting.
- **Duplikat-vakten stopper deg** → var det `--no-upload`-arkivet du ville laste opp? Da er
  det `--upload-only <arkiv>`, ikke en bump.
- **«Sporede filer har lokale endringer»** → commit eller forkast endringene (`git status`) og
  kjør igjen. Merket skal peke på koden som faktisk ble bygget.
- **«Opplastingen LYKTES — bare merket i git mangler»** → bygget ligger i App Store Connect;
  ikke last opp på nytt. Rett feilen (typisk `gh auth login`) og kjør kommandoen meldingen gir.
- **To feilede byggeforsøk → stopp** og skriv opp hva som skjedde (T8 i
  `docs/agent-discipline/core.md`). Ikke forsøk nummer tre på håp.

## Varsler (push) fra appen

Fra #2256 PR 4 kan appen få varsler på iPhone («Varsler på denne telefonen» under
«Varsler og tema»).

- **Pluginen** `expo-notifications` står i `app.json` for begge varianter. Den setter
  `aps-environment` selv, til `development` når `mode` ikke er satt (`app.json` setter den
  ikke). Ingen egen entitlement i `app.json`. Med automatisk signering er arkivet
  utviklingssignert og har `development`. Eksporten til App Store signerer om til
  `production`. Det er vist for 1.2.0 (5) (20.10.2026) med en lokal eksport av samme arkiv:
  en kopi av `ExportOptions.plist` med `destination` = `export` ga en `.ipa`, og
  `codesign -d --entitlements` på `.app`-en i den viste `aps-environment` = `production`
  (signert med Apple Distribution, profilen «iOS Team Store Provisioning Profile»). Den vanlige
  eksporten laster rett opp og legger ingen `.ipa` igjen. Beviset kjører på arkivet og krever
  derfor bare `development` eller `production` (se «Bevis-steget»).
- **Apple:** App-ID-en må ha «Push Notifications» slått på i Apple Developer
  (Identifiers). `no.tornygolf.app` har det fra skallet. `no.tornygolf.dev` må få det
  før varsler kan testes mot staging.
- **Tokenet** er det rå APNs-tokenet (`getDevicePushTokenAsync`), ikke Expos push-token.
  Det lagres i `apns_tokens` (`0166`) med spillerens egen klient, og en annen konto på
  samme telefon overtar det med `claim_apns_token` (`0167`). Telefonen husker tokenet
  sammen med kontoen i AsyncStorage (`torny-push-token`, `{ userId, token }`), og
  bryteren står på bare for den kontoen. Utloggingen sletter raden før sesjonen dør
  (med samme tak på ventetiden som drainen). Finner en ny innlogging et token for en
  annen konto, overtar og sletter den raden (`settlePushOwner`), så forrige konto ikke
  får varsler på telefonen.
- **Senderen** er den samme som for skallet (`lib/notifications/push/apns.ts`):
  `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID` og `APNS_PRIVATE_KEY` (Apple-nøkkelen
  `.p8` ligger i `~/.torny-native/apns/`, aldri i repoet). Prod bruker `APNS_BUNDLE_ID=no.tornygolf.app`, så butikkbygget
  treffer den uten endring. Staging trenger de samme variablene med
  `APNS_BUNDLE_ID=no.tornygolf.dev`. Nøkkelen (`.p8`) gjelder hele teamet og kan være den
  samme. Den ligger bare hos eieren og i Vercel, aldri i repoet.
- **Et eldre bygg** uten modulen viser ingen varsel-del (`canUsePush` i
  `native/app/src/data/pushDevice.ts`). Android går gjennom Google (`lib/notifications/push/fcm.ts`),
  og `FCM_SERVICE_ACCOUNT` må ligge i Vercel. Se `play-store-release.md`.

## Lenkene som åpner appen

Fra #2627 åpner QR-koden på bag-taggen og «Del lenken din» (`https://tornygolf.no/venner/legg-til/<kode>`)
appen på «Bli venn med …» når appen er installert. Fra #2748 gjør ligalenka, invitasjonsmailen,
e-postene om en runde, den delte påmeldingslenka og cup-lenka det samme. Alle andre lenker til
tornygolf.no åpnes fortsatt i Safari, fordi appen ikke kan bære en nett-sesjon fra en lenke.

- **Butikkvarianten** claimer domenene: `ios.associatedDomains` har `applinks:tornygolf.no` og
  `applinks:www.tornygolf.no` i `app.config.ts` (#2748: `www` er for knappen «Åpne i appen»).
  Dev-varianten har ingen associated domains. Der bevises skjermen med appens
  eget skjema: `xcrun simctl openurl booted "no.tornygolf.dev://venner/legg-til/<kode>"`.
- **AASA-fila** på nettet (`app/.well-known/apple-app-site-association/route.ts`) bestemmer
  stiene: `APP_LINK_PATH_PREFIXES` i `lib/appLinks/appLinkPaths.ts`, på norsk og under `/en`, og
  samme fil svarer på begge vertene. Det er den som holder alle andre lenker i Safari. Apple henter
  fila via sitt eget mellomlager, så en endring kan ta et døgn før den gjelder på telefonene.
- **Gamle bygg:** fila gjelder hvert installerte bygg som claimer domenet. Bygg 11 og eldre forstår
  bare venne-lenka og åpner på Hjem for de andre. Ny sti legges derfor i lista først når et bygg
  som leser den, er ute hos dem som har appen.
- **Apple:** App-ID-en `no.tornygolf.app` må ha «Associated Domains» slått på i Apple Developer
  (Certificates, Identifiers & Profiles → Identifiers → `no.tornygolf.app`). Skallet hadde
  `applinks:tornygolf.no`, så den står trolig på fra før. Automatisk signering slår den på selv
  ved arkivering når den mangler. Feiler arkiveringen med en melding om associated domains eller
  provisioning-profilen, er det denne avkrysningen.
- **Beviset** krever nøyaktig de to verdiene i arkivets entitlements (se tabellen
  over). Den ekte skanningen med kameraet prøves på en TestFlight-installasjon.

## Hva som ikke byttes

Nettsiden `tornygolf.no` består i sin helhet (døråpner: invitasjoner, `/spectate`,
banesider, self-reg, admin, cup, liga). Android/Play er urørt av N8 og får eget issue.
Supabase, Resend og Vercel endres ikke. Dev-appen `no.tornygolf.dev` mot staging er
uendret arbeidsflate. Hele lista: kontrakten §8.
