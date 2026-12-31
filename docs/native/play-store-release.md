# Runbook: Play-slipp av native-appen (#2560)

Native-appen i `native/app/` skal inn i Google Play under pakken `no.tornygolf.app`, den samme
pakken som den gamle TWA-en (Bubblewrap-skallet, nå slettet) brukte. Denne runboken dekker veien fra kode til en
signert AAB: forutsetningene, byggeskriptet, bevis-steget og tilbake til dev. Den slutter med
spike-funnene fra første Android-bygg. Opplasting, lukket test og Play-oppføringen hører til
#2561. Teksten, Data safety og erklæringene eieren limer inn i Play Console, står i
[`play-store-metadata.md`](play-store-metadata.md).

Kontrakten ligger som kommentar på [#2560](https://github.com/jdlarssen/golf-app/issues/2560).
iOS-motstykket er `app-store-release.md`. Variantene (dev og butikk) er de samme der, og
tabellen «To varianter, én `app.json`» gjelder også Android.

## Forutsetninger (én gang per Mac)

- **Android SDK** i `~/Library/Android/sdk` (eller `ANDROID_HOME`), med `cmdline-tools/latest`
  og `build-tools` som har `aapt2`. Skriptet trenger disse SDK-pakkene, og stopper før Gradle
  hvis en mangler:
  - `ndk;27.1.12297006`: React Native låser akkurat denne versjonen i
    `native/app/node_modules/react-native/gradle/libs.versions.toml` (`ndkVersion`). 2,4 GB på
    disk.
  - `build-tools;36.0.0`: samme katalog (`buildTools`).
  - `build-tools;35.0.0`: Android Gradle-pluginens standard for biblioteker som ikke setter sin
    egen versjon (AGP 8.12.0). 186 MB.

  Installer det som mangler med `sdkmanager`. Skriptet skriver ut hele kommandoen.
  **Gradle laster ikke ned noe selv, verken i dev- eller butikkbygget.** Config-pluginen
  `withNoSdkDownload.js` står i `app.json` og skriver `android.builder.sdkDownload=false` i
  `android/gradle.properties` ved hver prebuild. Mangler en pakke, stopper bygget og loggen sier
  hvilken. Butikkskriptet stopper før Gradle hvis linja mangler. Uten den henter Android
  Gradle-pluginen pakken uten å spørre så lenge lisensen er godtatt. Det skjedde med
  `build-tools;35.0.0` i første debug-bygg 13.10.
- **JDK 17 eller 21.** React Native anbefaler 17 («You may encounter problems using higher JDK
  versions»), og Gradle 9.3 fra prebuild-malen kjører på 17–25. Skriptet tar 17 hvis den finnes,
  ellers 21, og bryr seg ikke om hvilken JDK som er standard på Mac-en (her 25). Merk at
  `/usr/libexec/java_home -v 17` svarer med standard-JDK-en når 17 mangler. Derfor sjekker
  skriptet versjonen den får.
- **Node 22.** Skriptet bytter selv når nvm finnes.
- **Opplastingsnøkkelen** `~/.torny-native/android-upload.keystore` (alias `torny-upload`) og
  passordet i nøkkelringen. Se «Nøkler og hemmeligheter» nederst i denne runboken: samme nøkkel som
  den gamle TWA-en, og keystore-passordet er også nøkkelpassordet (PKCS12).
- **Repo-rotas `.env.local`** med `NEXT_PUBLIC_SUPABASE_URL` (prod) og
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Kjør fra hovedutsjekken, eller pek på fila med
  `TORNY_ENV_FILE=/sti/til/.env.local`.
- **Firebase-fila** `~/.torny-native/google-services.json` (#2758), med appene
  `no.tornygolf.app` og `no.tornygolf.dev` (prosjektet `torny-4588d`). Repoet er offentlig, så
  den ligger utenfor. Skriptet stopper hvis fila mangler eller ikke har butikkpakken. Et
  dev-bygg med varsler trenger `TORNY_GOOGLE_SERVICES_FILE` satt til samme fil før prebuild.

## Bygg

```bash
cd <repo-rota>
(cd native/app && npm ci)                  # før hvert bygg: de låste pakkene
native/app/scripts/store-build-android.sh
```

`npm ci` hører til hvert bygg, for en `git pull` henter ny låsefil, men ikke nye pakker. Bruk
ikke `npm install`: den kan endre låsefila, og da stopper sjekken for rent tre.

Skriptet stopper ved første feil, og gjør dette i rekkefølge:

1. **Verktøy og rent tre:** ingen lokale endringer i sporede filer, JDK 17 eller 21, Node 22,
   pakkene i `native/app/node_modules` mot `package-lock.json` (`packages-check.js`), og
   SDK-pakkene over.
2. **Prod-verdiene** fra `.env.local`, med samme regler som iOS-skriptet: hel prod-vert,
   anon-nøkkelen må finnes, ingen `.env.production*` i `native/app/`, `EXPO_NO_DOTENV=1`.
   Skriptet skriver vert og nøkkel-lengde, aldri nøkkelen.
3. **Oppløst config** (`npx expo config --type prebuild`): pakken må være `no.tornygolf.app`.
   Navn, versjon og versionCode skrives ut.
4. **Duplikat-vakt:** finnes `~/.torny-native/dist/TornyNative-<versjon>-<versionCode>.aab`
   alt, stopper skriptet. Bump `STORE_ANDROID_VERSION_CODE` i `native/app/app.config.ts`
   først, for Play Console avviser en versionCode den har sett.
5. **Nøkkelen:** keystore-fila må finnes. Passordet hentes med
   `security find-generic-password -a torny -s torny-android-upload-keystore -w` rett inn i en
   variabel. Det står aldri i argv, i en fil eller i loggen.
6. **`expo prebuild --platform android`** regenererer `android/`. Config-pluginen
   `withUploadSigning.js` (bare i butikk-varianten) legger inn en `release`-signering som leser
   `TORNY_ANDROID_KEYSTORE`, `TORNY_ANDROID_KEY_ALIAS` og `TORNY_ANDROID_KEYSTORE_PASSWORD` fra
   miljøet når Gradle kjører. Malens `signingConfig signingConfigs.debug` i `release` byttes
   ut. Mangler en av variablene når release bygges, stopper Gradle og navngir den. Skriptet
   sjekker at pluginen er med i `android/app/build.gradle` før det går videre.
7. **`./gradlew :app:bundleRelease`** med nøkkelvariablene satt bare for Gradle-prosessen, og
   `--no-daemon`, så ingen Gradle-prosess blir liggende igjen med passordet. Alle fire ABI-ene
   (`armeabi-v7a`, `arm64-v8a`, `x86`, `x86_64`) bygges. Hele loggen går til
   `….android.gradle.log`, og ved feil vises de siste 60 linjene.
8. **Bevis-steget** (under). Én FAIL stopper skriptet.

Alt havner i `~/.torny-native/dist/`: `TornyNative-<versjon>-<versionCode>.aab` og sidefilene
`….android.gradle.log`, `….android.commit` (byggecommiten) og `….android.bevis.txt`.
Sidefilene har `.android.` i navnet fordi iOS-arkivet med samme versjon og build bruker
`TornyNative-<versjon>-<build>.commit` og `.bevis.txt`. Uten det ville et Android-bygg
overskrevet `.commit`-fila git-merket for iOS-opplastingen leses fra.

## Bevis-steget

```bash
native/app/scripts/store-build-proof-android.sh ~/.torny-native/dist/TornyNative-1.1.0-3.aab
```

Kan kjøres på nytt på en AAB uten å bygge. Uten bevis-fil som andre argument skriver det til
`TornyNative-<versjon>-<versionCode>.android.bevis.txt` ved siden av AAB-en. Exit-kodene er de
samme som i iOS-beviset: 0 betyr alt PASS, 1 minst én FAIL, 2 feil bruk eller et verktøy som mangler, og 3 at skriptet stoppet før
slutten, så bevis-fila er ufullstendig.

| Kilde | Regel |
|---|---|
| `base/assets/index.android.bundle` (Hermes) | Alle bundel-reglene fra iOS-beviset, fra samme fil (`bundle-proof.sh`): begge strengtabellene og æ/ø/å-vakta, prod-adressen og `https://tornygolf.no` kreves, staging-adressen, `localhost:3111` og LAN er forbudt, loopback (`127.0.0.1`, `[::1]`, `localhost`) er bare lov som supabase-js sin bare literal (høyst så mange som pakken forklarer, uten skjema eller port), anon-nøkkelen fra miljøet må finnes, ingen verdi fra appens `.env`-filer, og `http://` må stå på lista over kjente bibliotek-strenger (`localhost` har loopback-regelen). Begrunnelsen står i tabellen i `app-store-release.md`. |
| Manifestet (`base/manifest/AndroidManifest.xml`, protobuf) | `aapt2` fra build-tools leser det etter at skriptet har pakket manifestet og `resources.pb` om til en proto-APK. Ingen bundletool. **KREV** pakke `no.tornygolf.app`, en versionCode (tallet skrives ut) og `targetSdkVersion` ≥ 36. **FORBY** `android:debuggable="true"`. App Links (#2627, #2748): et `autoVerify`-intent-filter for `tornygolf.no` og `www.tornygolf.no` er lov **bare** for stiene i `STORE_APP_LINK_PATH_PREFIXES` (`pathPrefix` `/venner/legg-til/`, `/liga/bli-med/`, `/invitasjon/`, `/runde/`, `/pamelding/` og `/cup/bli-med/`, også under `/en`), og alle må finnes på begge vertene. En annen sti, et filter uten sti, en annen vert, et annet underdomene eller en vert som er en ressursreferanse (`@string/…`, kan ikke leses her) gir FAIL. Fail-closed: bare en debuggable-verdi som er tydelig usann eller ikke satt, gir PASS, og et `autoVerify` som ikke er tydelig `false`, regnes som på. Det er motstykket til iOS-regelen om associated domains. App Links-regelen står i `applinks-proof.sh` og testes uten AAB (`applinks-proof.test.js`). |
| Tillatelsene | Hele `uses-permission`-lista skrives ut som informasjon. **FAIL** når en tillatelse fra `expo.android.blockedPermissions` i `native/app/app.json` står i manifestet (lista leses derfra, den kopieres ikke inn i skriptet). En `app.json` uten lista, eller et manifest som ikke ble lest, gir også FAIL. |
| `.so`-filene (16 KB-sider) | Hver `.so` under `base/lib/arm64-v8a/` og `base/lib/x86_64/` må ha LOAD-justering ≥ 16384. FAIL lister filene som ikke har det. En av de to mappene uten `.so` er FAIL. 32-bit (`armeabi-v7a`, `x86`) skrives ut som informasjon, for 16 KB-kravet gjelder bare 64-bit. |
| Signaturen | AAB-en er signert, og `jarsigner -verify` godtar den. Nøyaktig én signerer, med samme SHA-256 som opplastingsnøkkelen. Avtrykket leses fra `app/.well-known/assetlinks.json/route.ts` (linja etter `// Upload key`), ikke kopiert inn i skriptet. Ikke nøyaktig ett avtrykk der gir FAIL. Debug-nøkkelen eller en annen nøkkel gir også FAIL. |

`android-proof.py` ved siden av skriptet leser manifest-utdataene fra `aapt2` og LOAD-
justeringen i ELF-filene. Selve reglene står i skallskriptet.

**Minsteversjonen** (`lib/app/minVersion.ts`, vist av `/api/app/min-version`, #2619) har et eget tall for Android:
`minVersionCode`. Det heves bare når en serverendring knekker eldre bygg, og aldri forbi en `versionCode` som
ikke er publisert i Play ennå. Alle bygg under tallet får en oppdateringsdialog de ikke kan lukke. En test
(`native/app/src/lib/minVersionGuard.test.ts`) holder tallet på eller under `STORE_ANDROID_VERSION_CODE`. Den
fanger ikke en `versionCode` som ikke er publisert ennå, så det sjekkes for hånd før tallet heves.

## Varsler: beviset på selve bygget (#2758)

`store-fcm-proof-android.sh` installerer AAB-en på emulatoren, stopper på innloggingen, og
sender et ekte varsel med `lib/notifications/push/fcm.ts`. Det nekter å kjøre mot alt annet enn
en emulator. Tokenet skrives aldri ut. Tell `fcm_tokens` i prod før og etter: tallet skal være det
samme, siden ingen logger inn.

```bash
native/app/scripts/store-fcm-proof-android.sh --aab ~/.torny-native/dist/<fil>.aab
native/app/scripts/store-fcm-proof-android.sh --aab ~/.torny-native/dist/<fil>.aab --key throwaway
native/app/scripts/store-fcm-proof-android.sh --apk native/app/android/app/build/outputs/apk/debug/app-debug.apk --package no.tornygolf.dev
```

Skriptet krever `npm ci` i repo-rota (for TypeScript), og AAB-en krever `npm ci` i `native/app`, også
i en ren utsjekk. Skriptet leser bare AAB-en og lager APK-ene i en midlertidig mappe, så fila er
uendret etterpå og kan lastes opp. Bygg 18 ble gjort slik.

De tre kjøringene er signeringsmålingen. Play signerer om appen med sin egen nøkkel, og
`--key throwaway` etterligner det med en nøkkel Firebase aldri har sett. Består den, spiller
avtrykket ingen rolle, heller ikke Plays.

Målt 02.11.2026 på `torny_api36`. Butikkbyggene er `TornyNative-1.2.0-11.aab` fra commit `9afef68a0`:

| Bygg | Nøkkel | Token uten innlogging | Bakgrunn | Lukket | Trykk | Sum |
|---|---|---|---|---|---|---|
| Dev | Debug-nøkkelen | Ja | Vist | Vist | Innloggingen | 7 PASS, 0 FAIL |
| Butikk | Opplastingsnøkkelen (SHA-1 `21:E8:4A:49…`) | Ja | Vist | Vist | Innloggingen | 7 PASS, 0 FAIL |
| Butikk | Engangsnøkkel (SHA-1 `4F:0B:C5:55…`) | Ja | Vist | Vist | Innloggingen | 7 PASS, 0 FAIL |

Alle sendinger fikk status 200. Avtrykket stoppet altså ingenting, så Firebase trenger ingen
SHA-1 for varslene. `fcm_tokens` i prod var 0 før og 0 etter kjøringen med opplastingsnøkkelen.

**Trykket på Android** (målt 02.11.2026 på `torny_api36`, API 36): både med appen lukket og i
bakgrunnen er `trigger` bare `{ channelId: null, type: 'push' }`, og `url` ligger i
`content.data`. **Tillatelsen:** første nei gir `canAskAgain: true`, andre nei `false`. Slått
av i Innstillinger etter ja gir `canAskAgain: true`. Etter `pm revoke` og
`clear-permission-flags` svarer Expo fortsatt `false`, fordi modulen husker at den har spurt.
En ny installasjon simuleres derfor med `pm clear`, som også gir et nytt FCM-token.

## Etter bygget: tilbake til dev

`android/` er nå butikk-varianten, med pakken `no.tornygolf.app` og signeringspluginen. Før
neste dev-bygg:

```bash
cd native/app
npx expo prebuild --platform android --no-install
npx expo run:android
```

Dev-varianten har pakken `no.tornygolf.dev`, så den står ved siden av butikk-appen på
telefonen, og den signeres med debug-nøkkelen som før. Den får også
`android.builder.sdkDownload=false`, så `expo run:android` stopper og navngir en SDK-pakke som
mangler i stedet for å laste den ned.

## Lenkene (App Links)

Fra #2627 og #2748 har butikkvarianten et intent-filter med `autoVerify` for venne-lenka
(`/venner/legg-til/<kode>`), ligalenka (`/liga/bli-med/<kode>`), invitasjonsmailen
(`/invitasjon/<token>`) og e-postene om en runde (`/runde/<id>`), også under `/en`, på
`tornygolf.no` og `www.tornygolf.no`. Android åpner appen fra lenka bare når
`app/.well-known/assetlinks.json/route.ts` har SHA-256 for nøkkelen appen er
signert med. Play signerer appen om med sin egen nøkkel (Play App Signing). Begge avtrykkene
står i ruta fra 30.10 (#2561): opplastingsnøkkelen under `// Upload key` (beviset leser linja
etter den og krever nøyaktig ett avtrykk, så bytt den ikke ut) og Play-nøkkelen under
`// Play app signing key`. Avtrykket står i Play Console under **Test and release → App
integrity → App signing key certificate → SHA-256**. Etter deploy kontrolleres lenka live
(se «Nøkler og hemmeligheter»); til den er verifisert, åpner Android 12 og nyere lenkene
i nettleseren, som før.
Android 7–11 spør i stedet om lenka skal åpnes i appen eller i nettleseren.

**`www` må svare før bygget går ut.** Android 7–11 godkjenner lenkene bare når alle vertene i
filteret er i orden. `https://www.tornygolf.no/.well-known/assetlinks.json` må derfor svare 200
med JSON, ikke 308. Det krever at `www`-domenet i Vercel står på «serve production» (kommentaren
i `proxy.ts`); proxyen sender fortsatt alle vanlige sider videre til `tornygolf.no`.

## Når bygget er ute: «Versjon … er klar» (#2975)

Arket «Versjon … er klar» følger `android.latestVersionCode` i `lib/app/latestBuild.ts`.
Regelen står i `app-store-release.md` §«Når bygget er ute».

1. Vent til Play har publisert bygget i lukket testing (Alpha). Ikke hev tallet når bump-PR-en
   merges: Google-gjennomgangen kan ta dager.
2. Hev `android.latestVersionCode` til den nye `versionCode` i en egen PR, med `latestVersion`.
   Nyhetene (`android.notes`) er de samme som i Play-utgivelsen, høyst 500 tegn.
3. Etter deployen: åpne `https://tornygolf.no/api/app/min-version` og sjekk tallet.

«Oppdater» åpner Play-oppføringen. Den viser testsporet for testerne og produksjon for alle
andre, så Android-lenka trenger ingen endring ved lanseringen.

## Søknad om produksjonstilgang (#3041)

Kontoen er en personlig utviklerkonto opprettet etter 13.11.2023. Da stenger Google
produksjonssporet til søknaden er godkjent. Kravet: minst 12 testere som har vært påmeldt i
lukket testing («Lukket testing – Alpha») uten opphold i de siste 14 dagene. Testere som melder
seg av før dag 14 og inn igjen, teller bare med sammenhengende dager. Kilden er Googles
hjelpeartikkel
<https://support.google.com/googleplay/android-developer/answer/14151465>, lest 01.12.2026.
iOS-motstykket er klikklista i `app-store-release.md` §«Klikkliste: send versjonen til App
Review». Review-kontoen må virke gjennom hele vurderingen (`app-store-review-konto.md` §Reset).

### Les testertallet

1. Åpne Play Console → Tørny → Dashboard (oversikten).
2. Finn sjekklista om produksjonstilgang («Apply for production» er knappen når kravet er
   oppfylt). Les antall registrerte testere og dag nummer i 14-dagersperioden.
3. Skriv begge tallene og datoen i saken, uten navn. Teksten på linjene i konsollen kan avvike
   fra denne oppskriften. Skriv hva du ser, ordrett.
4. Er tallet under 12 eller dagen under 14, stopp her. Skriv datoen kravet blir oppfylt: dagen
   den tolvte testeren fikk 14 sammenhengende dager. Søk ikke før.

### Søk

1. Dashboard → **Apply for production**. Skjemaet har tre deler, hver med **Next**. Den siste
   har **Apply**. Forlater du siden før **Next** eller **Apply**, mister du det du har skrevet.
   Lim derfor inn fra denne fila, del for del.
2. Del 1, «About your closed test»: hvor lett det var å rekruttere testere (et valg), hvordan
   testerne brukte appen, og tilbakemeldingene med hvordan de ble samlet inn.
3. Del 2, «About your app/game»: målgruppe, verdien appen gir, og forventet antall installasjoner
   det første året (et valg). Svarene vises ikke offentlig.
4. Del 3, «About your production readiness»: hva som ble endret etter testen, og hvordan du
   avgjorde at appen er klar.
5. Eieren leser teksten og trykker **Apply**, eller sier ja i økta rett før. Skriv ordlyden av
   jaet og datoen i saken.
6. Les statusen etterpå og skriv den med dato. Google svarer på e-post, vanligvis innen sju dager.
   Ber Google om mer testing, skriv begrunnelsen i saken og kjør 14 dager til.

**VERIFICATION GAP:** hjelpeartikkelen beskriver spørsmålene i prosa, uten ordlyd og uten
tegngrenser. Les de ordrette spørsmålene og grensene i konsollen første gang, skriv datoen du
leste dem, og kort ned svarene under hvis et felt er for lite. Valgene (hvor lett det var å
rekruttere, installasjonsintervallet) velger eieren selv ut fra tallene.

### Svarutkast

Utkastene er på engelsk, fordi Google leser dem. Eieren godkjenner teksten før den sendes.
Ingen testernavn og ingen e-postadresser. Tall settes inn fra saken, aldri fra hukommelsen.
Sjekk påstandene mot saken før du sender. «Played real rounds for the full period» stemmer først
når testertallet er lest og dagene er telt. «Sign-in and scoring work on the final build» stemmer
først etter at inngangen er prøvd på innsendingsbygget. Skjemaet spør også om testerne brukte alle
funksjonene og om bruken lignet på ekte bruk. Legg til det eieren vet, ikke mer.

**Del 1: hvordan testerne ble rekruttert og brukte appen.**

```text
I found testers through a Google group and through friends who play golf with me. They used the app to run a winter league: they signed in, joined rounds, entered strokes hole by hole, handed in scorecards and followed the league table. I collected what they found during the test and fixed it before applying.
```

**Del 2: målgruppe og verdi.**

```text
The app is for golfers in Norway who play or organise rounds, friendly tournaments and leagues, from four friends up to a club of about 150 players. It scores rounds with handicap in many formats, such as stroke play, stableford, match play and scramble. Organisers handle sign-up, flights and a live leaderboard in the app. Players enter strokes on the course, also with a weak signal, and the scores sync when the phone is online again.
```

**Del 3: endringer etter testen, og hvorfor appen er klar.**

```text
Based on the test I changed: [Eieren setter inn de konkrete rettingene fra #3042 her, én linje per rettelse, i klartekst. Ikke send før denne linja er byttet ut.] I think the app is ready for production because the testers played real rounds with it for the full period, the problems they found are fixed, and sign-in and scoring work on the final build. The review account described under App access works at any time.
```

Kjør `humanizer:humanizer` på teksten hvis utkastene endres. Sjekk at fila ikke har e-post:
`git grep -n -E "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+" -- docs/native/play-store-release.md` skal bare gi
kjente adresser (`personvern@tornygolf.no`).

## Nettsiden samme dag

Bryteren for lanseringsdagen (#2562) står i `app-store-release.md` §«Nettsiden samme dag». Med
`on` er appen i begge butikkene. Da viser «Hent appen» Google Play-merket på Android og begge
merkene på PC. Demoknappene heter «Hent appen» og går rett til butikken på telefon (til
`/demo` på PC), og `/demo` peker til appen i stedet for å kjøre demorunden.

Fram til `on` får Android-brukere testversjonen (#3164) når `APP_TEST_ANDROID_GROUP_URL` er
satt: testgruppa, og så `https://play.google.com/apps/testing/no.tornygolf.app`. Med `on`
forsvinner den av seg selv.

1. Åpne `https://play.google.com/store/apps/details?id=no.tornygolf.app` (står i
   `lib/app/storeLinks.ts`) i en nettleser. Viser den ikke Tørny, venter du.
2. Eieren setter `NEXT_PUBLIC_APP_LAUNCH` til `on` i Vercel (Production), og prod deployes på
   nytt.
3. Sjekk i prod, på Android og på PC: de samme stedene som for `ios` (også hjem-banneret,
   «Hvorfor Tørny» og guiden), og i tillegg:
   - demoknappen på forsiden og på «Hvorfor Tørny»: heter «Hent appen» og går til Google
     Play på Android, til `/demo` på PC;
   - `/demo`: begge merkene, ingen demorunde;
   - «Hvorfor Tørny»: lenka under «Hent appen» heter «Eller kom i gang her på nettet».
4. Tilbake: sett `ios` igjen (eller `off`) og deploy på nytt.

## Paritet

Matrisen bor i én kommentar på #1954:
[Paritetsmatrisen N8 v2](https://github.com/jdlarssen/golf-app/issues/1954#issuecomment-6254489176).
Android-kolonnen (Del B, emulatoren `torny_api36` mot staging) prøver det som er
plattformavhengig: tilbaketasten, kant-til-kant, tastaturet, dialogene, ekte flymodus,
forgrunn og bakgrunn, utlogging med tom cache og slett konto. Tallene for stableford og
greensome skal stemme med både nettsiden og iOS-kolonnen.

Android-kolonnen ble kjørt 19.10.2026. Appen var dev-varianten, Debug-APK-en som ble installert
14.10 kl. 08:37. Etter den har bare `e852a0a43` (versjonsnumrene for butikkbygget) endret noe
native i `native/app`. `7aa35b50a` (HTTP-cachen) og `9f74deba8` (de blokkerte tillatelsene) ble
skrevet før bygget, og oppførselen viser at de er med: `cache/http-cache` fantes ikke etter bruk,
og manifestet ber ikke om de blokkerte tillatelsene. Hvilken commit APK-en ble bygget fra, er ikke
registrert, så beviset er indirekte. JS-en var fra `origin/main` aea0f30c5, altså etter #2609
med A1–A4, pluss rettingene under. Tallene var like med nettsiden og iOS-kolonnen. Tre avvik
fra nettsiden ble rettet i samme PR (#2614), med tester som var røde først:

- **B1 — tastaturet dekket feltet.** Appen tegner kant til kant på alle Android-versjoner
  (Expo SDK 57), og da krymper ikke vinduet når tastaturet kommer opp. E-postfeltet for
  invitasjoner på startbilletten lå under tastaturet. `KeyboardInset` i `App.tsx` krymper
  roten med det tastaturet faktisk dekker, og det gjelder alle skjermene. Arkene i en
  `Modal` hadde allerede `KeyboardAvoidingView`. Samme feil fantes på iOS (startbilletten og
  veiviseren). Den er rettet i samme PR, med RNs egen måling på rullefeltet.
- **B2 — «Lever scorekort» på et låst hull.** Et ferdig spill eller et levert kort viste
  knappen under «Føringen er låst». Nettsiden sender begge til spillsiden. Appen viser det
  låste hullet uten knappen (eierens valg 19.10).
- **B3 — et spill du ikke kan se.** Et slettet spill, eller et RLS skjuler, ga «Fikk ikke tak i
  spillet. Sjekk nettet og prøv igjen.». Spillsiden sier nå at spillet ikke finnes
  (eierens valg 19.10). Nettsiden svarer 404.

Rettingene B1–B3 er med i `main` 8d02c7334, som har versionCode 5 og er kilden til
iPhone-kandidaten 1.2.0 (5). AAB-en med versionCode 5 er ikke bygget ennå. Butikk-AAB-en som
prøves på eierens Android-telefon (Del C), står med versjon og build i matrisen. Ekte avslutning fra en
Android-telefon tas i den lukkede testen i januar (eierens svar 18.10).

## Feilsøking

- **«SDK-pakker mangler»:** kjør `sdkmanager`-kommandoen skriptet skriver ut. Nye versjoner
  kommer når React Native eller Android Gradle-pluginen bumpes.
- **Gradle stopper med «Failed to find …» eller «not installed»:** en SDK-pakke skriptet ikke
  kjenner, mangler. Installer den med `sdkmanager` og kjør igjen. Det er
  `android.builder.sdkDownload=false` som gjør at bygget stopper i stedet for å laste ned.
- **Gradle går tom for minne etter at `~/.gradle/caches` er slettet:** da bygges alt på nytt, og det
  krever mer. Lag `~/.gradle/gradle.properties` med linja
  `org.gradle.jvmargs=-Xmx3072m -XX:MaxMetaspaceSize=1536m`, bygg, og slett fila etterpå.
- **«Release-bygget stoppet: TORNY_ANDROID_… mangler i miljøet»:** Gradle ble kjørt uten
  skriptet. Bygg med skriptet.
- **«android/gradle.properties har ikke android.builder.sdkDownload=false»:** prebuild la ikke
  inn linja. Står `./scripts/withNoSdkDownload.js` i `plugins` i `app.json`?
- **«Signeringspluginen er ikke i android/app/build.gradle»:** `app.config.ts` la ikke til
  pluginen. Er `APP_VARIANT=store` satt? Står `./scripts/withUploadSigning.js` i `plugins` for
  butikk-varianten?
- **«withUploadSigning (#2560): fant ikke …» under prebuild:** Expo har endret malen for
  `android/app/build.gradle`. Les den nye malen og rett ankrene i pluginen.
- **Emulatoren vil ikke starte («Not enough space to create userdata partition»):** sett
  `disk.dataPartition.size=3G` i `~/.android/avd/<navn>.avd/config.ini`.
- **Installer aldri butikk-AAB-en på en emulator eller telefon.** Den peker på prod. Bruk
  dev-bygget mot staging til alt som skal prøves. Eneste unntak er
  `store-fcm-proof-android.sh` (#2758), som bare kjører mot en emulator, stopper på
  innloggingen og aldri logger inn.

## Spike-funn (13.10.2026)

Første Android-bygg, kjørt 13.10.2026. Dev-varianten (debug) kjørte på en emulator (Pixel 7-profil,
API 36, arm64, Google APIs) logget inn som testbrukeren Ola Kompis mot staging. Butikk-varianten
ble bygget som release-AAB med en kast-nøkkel og målt med beviset. Referansen er dev-appen i
iOS-simulatoren (iPhone 16e, iOS 26.5) med samme bruker og samme staging-data. Skjermbildene og
sammenligningen ligger på bevissiden i PR-en. Rettingene hører til oppfølgeren på #2560.

| # | Punkt | Hvordan målt | Resultat | Forslag til oppfølgeren |
|---|---|---|---|---|
| 1 | Kant-til-kant (targetSdk 36) | Skjermbilder av Login, Home, Hole og Resultater i lys og mørk, sammenlignet med iOS. Innfelt fra `adb shell dumpsys window`: navigasjonslinja er 63 px (24 dp). | **OK.** Statuslinja er gjennomsiktig, og innholdet starter under den på alle fire skjermene. Navigasjonslinja dekker ingen knapper. To ting er felles med iOS, ikke Android-feil: på Home ruller innholdet inn under klokka, og «Opprett spill» slutter 20 dp/pt fra bunnen, inne i navigasjonslinja (Android) og hjemindikatoren (iOS). På Login står innholdet 8–17 dp lavere enn på iOS: innfeltet øverst er høyere på Pixel 7-profilen enn på iPhone 16e, og linjeboksene i punkt 3 kommer i tillegg. Innfeltet er forventet plattformoppførsel. | Vurder én felles retting for begge plattformene: bunnmarg med `insets.bottom` på Home, og en bakgrunn bak statuslinja når innholdet ruller under. |
| 2 | Tilbaketasten og prediktiv tilbake | `adb shell input keyevent KEYCODE_BACK` og kant-sveip, med `dumpsys activity` etter hvert steg. Manifestet har `android:enableOnBackInvokedCallback="false"`. Dialogen fra `AccountSettings.tsx`: emulatoren i flymodus, ett slag tastet på Hole, så «Logg ut». Appdataene ble tømt (`pm clear`) før nettet kom tilbake, og staging har fortsatt ingen rad for slaget. | **OK.** Resultater → Hole → Home → hjemskjermen. Arket «Annet» på Hole lukkes og blir stående på Hole. Kant-sveip fra Hole lander på Home. Dialogen «Slag som ikke er sendt» blir stående etter tilbaketasten, kant-sveip og trykk utenfor (`cancelable: false` virker). «Avbryt» lukker den, og «Logg ut» kan trykkes igjen. | Ingen. Dialogen har Androids systemstil (se under). |
| 3 | Fraunces-snittene | Glyfbånd målt i skjermbildene, omregnet til dp/pt: «8» på Hole, «Par 4», «God kveld, Ola» og etiketten over. | **RETTET** (PR #2581): `frauncesLine`/`interLine` har en Android-gren målt på emulatoren, og `includeFontPadding` er av, også i de delte `ui`-stilene. «HULL» → «8» og datoen → hilsenen står innenfor 1 dp av artboardet. Før: **BREKKER (designavvik, 1,3–2,4 dp).** Ingen klipping, og glyfene er like store på begge plattformene («8»: 69,3 dp mot 69,3 pt). Avstanden mellom linjene er større på Android: «HULL» → «8» er 13,0 dp mot 11,7 pt, datoen → «God kveld» 9,9 mot 8,6, og «Par 4» → «Indeks» 14,1 mot 11,7. Det passer med at Android legger til `includeFontPadding` og bruker win-målet (1,47), mens `frauncesLine` er målt for iOS. | Android-gren i `frauncesLine`/`interLine` (`includeFontPadding: false` og Androids egne mål), målt mot artboardet som i #2385. |
| 4 | Deling med view-shot | «Del bag-taggen» i profilen. Logcat viser `act=android.intent.action.CHOOSER`. | **OK for bag-taggen**: Androids delingsark åpner med bildet av taggen. **UKJENT for «Del kortet» i Kavalkaden**: Kavalkaden trenger web-adressen, og dev-miljøet har ingen `EXPO_PUBLIC_WEB_BASE_URL` (LogBox: «[kavalkade] status feilet no-web-base-url»). Begge bruker `shareImage`. | Prøv «Del kortet» med en web-adresse satt, f.eks. mot webben lokalt på staging. |
| 5 | Kalender | «Legg til i kalender» på startbilletten til et planlagt spill. Logcat og `dumpsys package`. | **OK.** Appen sender `ACTION_INSERT` (`content://com.android.calendar/…`), og Google Kalender tar den. Ingen tillatelsesdialog, og pakken har ingen kalendertillatelser (`blockedPermissions` virker). Selve hendelsen vises ikke på emulatoren, for Google Kalender krever en Google-konto først. | Se hendelsesvinduet på en ekte telefon med Google-konto. |
| 6 | Datovelger | Opprett spill → «Bane og tid» → «Tee-off». | **RETTET** (PR #2581): «Tee-off» er to rader på Android, «Dato» og «Klokkeslett» (eierens valg 14.10), hver med sin dialog. Klokkeslettet er i 24 t. Den andre delen av tidspunktet står, og Avbryt endrer ingenting. Før: **BREKKER.** Android viser bare en datodialog, så klokkeslett kan ikke velges. Etter OK kommer «Render Error: Cannot read property 'dismiss' of undefined» (`DateTimePickerAndroid.android.js:149`), og etter «Dismiss» er hele appen hvit. `CourseStep.tsx` bruker `mode="datetime"` og `display="inline"`, og biblioteket støtter dem bare på iOS. | Android-gren: `DateTimePickerAndroid.open` med `mode: 'date'` og så `mode: 'time'`, eller to felt. |
| 7 | 16 KB-sider | Beviset (`store-build-proof-android.sh`) mot butikk-AAB-en. | **OK.** `arm64-v8a`: 21 av 21 `.so` har LOAD-justering ≥ 16384. `x86_64`: 21 av 21. 32-bit (informasjon): 12 av 21 `.so` i både `armeabi-v7a` og `x86` er 4096-justert. Det er ventet, for kravet gjelder bare 64-bit. | Ingen. |
| 8 | HTTP-diskcache | Innlogget, spill åpnet, så utlogget. `adb shell run-as no.tornygolf.dev ls` på `cache/`. Bare mapper og antall, og URL-ene telt per sti-prefiks. | **RETTET** (PR #2581): `no-url-cache` har en Android-del som setter en `OkHttpClientProvider`-fabrikk uten cache og sletter `cache/http-cache` fra eldre bygg ved oppstart. Etter utlogging finnes ingen `http-cache`. Før: **BREKKER.** `cache/http-cache` er OkHttp-cachen til React Native. Innlogget hadde den 26 svar, 25 av dem fra staging `/rest/v1` og 1 fra `/storage/v1`. Etter utlogging lå 27 svar (55 filer) der fortsatt. Det er samme funn som #1973 på iOS. `no-url-cache` finnes bare for iOS. | Android-delen av `no-url-cache`: slå av OkHttp-cachen (egen `OkHttpClientFactory` uten `Cache`), eller tøm `cache/http-cache` ved utlogging. |
| 9 | Varseltillatelsene | Beviset skriver hele `uses-permission`-lista fra butikk-AAB-en. Kildene er lest i bibliotekenes egne manifest. | **RETTET** (PR #2581): `blockedPermissions` blokkerer varsel-, merke-, FCM-, `SYSTEM_ALERT_WINDOW`- og lagringstillatelsene, og beviset har en FAIL-regel. Butikk-AAB-en ber om 7 tillatelser. Før: **BREKKER (butikk-klarhet).** `expo-notifications` legger til `POST_NOTIFICATIONS` og `RECEIVE_BOOT_COMPLETED`. Via sine avhengigheter kommer Firebase Messaging 25.0.1 (`com.google.android.c2dm.permission.RECEIVE`, `WAKE_LOCK`) og ShortcutBadger 1.1.22 (16 badge-tillatelser for Samsung, HTC, Sony, Apex, Solid, Huawei, OPPO, Everything Me og `READ_APP_BADGE`). Malen legger i tillegg inn `SYSTEM_ALERT_WINDOW`, `VIBRATE` og `READ/WRITE_EXTERNAL_STORAGE` (maxSdk 32). `expo-network` gir `ACCESS_NETWORK_STATE` og `ACCESS_WIFI_STATE`, og `expo-application` gir `BIND_GET_INSTALL_REFERRER_SERVICE`. Varsler er av på Android ved lansering, men Play viser tillatelsene i oppføringen. | `blockedPermissions` for varsel- og badge-tillatelsene og `SYSTEM_ALERT_WINDOW`, og en FAIL-regel i beviset (kontrakten, O5). |
| 10 | Varselbryteren skjult | Skjermbilde av «Varsler og tema» i lys og mørk. | **OK.** Bare «Tema» (Lys, Mørk, Følg telefonen) vises, ingen varsel-del. Overskriften heter fortsatt «Varsler». | Vurder overskriften «Tema» på Android. |

Andre funn under spiken:

- **Build-tools 35.0.0 ble lastet ned av Gradle** i første debug-bygg, uten å spørre (186 MB, fra
  Googles SDK). Byggeskriptet sjekker nå pakkene, og prebuild skriver
  `android.builder.sdkDownload=false` for begge variantene (se «Forutsetninger»).
- **Resultater-headeren følger plattformen.** Android viser venstrejustert tittel med «←» og
  skyggelinje, iOS sentrert tittel med rund tilbakeknapp. Det er react-native-screens sin standard.
  Skal Android se ut som iOS, trengs `headerTitleAlign: 'center'` og egen tilbakeknapp.
- **Dialogene har Androids systemstil.** «Slag som ikke er sendt» viser knappene «AVBRYT» og
  «LOGG UT LIKEVEL» i store bokstaver og plattformens farge, ikke Tørnys. iOS viser sin egen
  systemdialog. Det er `Alert.alert` på begge.
- **«→» i knappene** faller tilbake til systemskriften på begge plattformene, men ser ulik ut:
  tynn Roboto-pil på Android og SF-pil på iOS («Fortsett på hull 1 →»).
- **Mørk modus** følger telefonen på Android, selv om prebuild advarer om at
  `userInterfaceStyle` trenger `expo-system-ui`. Alle fire skjermene skifter tema med
  `adb shell cmd uimode night yes`.

## Nøkler og hemmeligheter (repoet er PUBLIC)

Flyttet hit fra den slettede `android-twa.md` (TWA-skallet i `native/android/` er borte).

- **Upload-keystore:** `~/.torny-native/android-upload.keystore`, alias `torny-upload`. Aldri inn i repoet.
- **Passord:** macOS-nøkkelringen: `security find-generic-password -a torny -s torny-android-upload-keystore -w`.
  Keystore- og nøkkelpassord er identiske (PKCS12).
- **Backup:** eieren har kopi av keystore-fila og passordet i passordhåndtereren. Mistes upload-nøkkelen,
  kan den resettes i Play Console (Play App Signing eier release-nøkkelen).
- Googles **app-signing-nøkkel** (den butikk-installasjoner er signert med) ligger hos Google:
  Play Console → Test and release → App integrity.
- **assetlinks.json:** `app/.well-known/assetlinks.json/route.ts` må ha SHA-256 fra både upload-nøkkelen
  (`keytool -list -keystore ~/.torny-native/android-upload.keystore -alias torny-upload -v`) og Google-nøkkelen.
  Verifiser live etter deploy:
  `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://tornygolf.no&relation=delegate_permission/common.handle_all_urls`
