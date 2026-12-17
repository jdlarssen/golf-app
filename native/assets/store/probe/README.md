# Proben for butikkbildene (#3041)

`store-probe.patch` er proben som tok de 24 butikkbildene 03.12.2026 fra `origin/main` `cb1694a44`.
Fila er ren tekst. Den er ikke kode, så appbygget, lint, typesjekk og testene leser den ikke.
Proben legges på arbeidskopien bare mens du tar bildene, og tas av igjen etterpå.

Bruk den når en avbildet skjerm er endret (siste endring før innsending er 14.12.2026) og ved senere
slipp. Hvilke bilder som finnes og hva de viser, står i [`../README.md`](../README.md).

## Hva patchen inneholder

| Fil | Hva den gjør |
|---|---|
| `native/app/src/__probe__/gen_fixture.py` | Lager `fixture.json`: 18 oppdiktede spillere, fem runder, banen Byneset North |
| `native/app/src/__probe__/fakeSupabase.ts` | Svarer fra fiksturen i stedet for `src/supabase.ts` |
| `native/app/src/__probe__/fakeClock.ts` | Låser klokka i appen til søndag 18.10.2026 kl. 15.41 |
| `native/app/src/__probe__/probeState.ts`, `ProbeApp.tsx` | Starter appen på riktig skjerm for riktig spiller, uten innlogging |
| `native/app/src/__probe__/drive.mjs` | Starter appen på nytt per bilde, venter på «klar» og tar skjermbildet |
| `native/app/metro.config.js`, `index.ts`, `src/navigation.tsx` | Kobler proben inn (tre små endringer) |

Ingenting skrives til staging eller prod. Ingen e-post og ingen ekte navn.

## Oppskrift (iPhone)

Bruk Node 22 og ha disken fri for minst 5 GB. Kjør simulator og emulator én om gangen.

1. Legg på proben fra rota av repoet:
   `git apply native/assets/store/probe/store-probe.patch`
2. Lag fiksturen: `python3 native/app/src/__probe__/gen_fixture.py`
   For Android bruker du `python3 native/app/src/__probe__/gen_fixture.py --android` (se under).
3. Lag en egen simulator og installer Debug-appen:
   ```
   UDID=$(xcrun simctl create "Torny-bilder" com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro-Max com.apple.CoreSimulator.SimRuntime.iOS-26-5)
   xcrun simctl boot $UDID
   xcrun simctl install $UDID ~/Library/Developer/TornySim/TrnyDev.app
   xcrun simctl status_bar $UDID override --time 15:41 --batteryState charging --batteryLevel 100 --cellularMode active --cellularBars 4 --wifiBars 3 --operatorName ""
   xcrun simctl ui $UDID appearance light
   ```
   Er `TrnyDev.app` for gammel (en ny native modul i `native/app/package.json`), bygger du den på nytt
   med `expo prebuild` og `xcodebuild` (se `docs/native/` om dev-bygget).
4. Start Metro fra `native/app` (i en egen Bash-økt, ikke med `&`):
   `LANG=en_US.UTF-8 CI=1 EXPO_NO_TELEMETRY=1 npx expo start --port 8090 --clear`
5. Ta bildene (rekkefølgen er fast, og Hjem tas sist):
   `node native/app/src/__probe__/drive.mjs ios $UDID <ut-mappe>`
   Du kan nevne enkelte scener til slutt, for eksempel `02-hullet 03-tavla`.
6. Se på alle åtte bildene før du går videre.
7. Etterbehandle (RGB uten alfakanal, og 6,3"-settet fra 6,9"-settet):
   ```python
   from PIL import Image
   im = Image.open('ios/01-hjem.png').convert('RGB')          # 1320 × 2868
   im.save('ios-6.9-1320x2868/01-hjem.png', optimize=True)
   im.resize((1207, 2622), Image.LANCZOS).crop((0, 0, 1206, 2622)).save('ios-6.3-1206x2622/01-hjem.png', optimize=True)
   ```
8. Rydd: `xcrun simctl delete $UDID`, stopp Metro, og ta proben av igjen:
   ```
   rm -f native/app/src/__probe__/fixture.json
   git apply -R native/assets/store/probe/store-probe.patch
   git status --short
   ```
   `git status` skal ikke vise noe under `native/app`.

## Oppskrift (Android)

1. Ta iPhone-bildene først, og steng simulatoren. Lag Android-fiksturen med `--android` (ett pågående
   spill mindre, så Hjem passer på 9:16). Start Metro på nytt med `--clear`, for fiksturen er en del av
   bundelen.
2. Start emulatoren uten vindu (egen Bash-økt):
   `~/Library/Android/sdk/emulator/emulator -avd torny_api36 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect`
   Vent til `adb shell getprop sys.boot_completed` gir `1`.
3. Sett opp (ADB = `~/Library/Android/sdk/platform-tools/adb`):
   ```
   $ADB shell pm clear no.tornygolf.dev
   $ADB reverse tcp:8090 tcp:8090; $ADB reverse tcp:8775 tcp:8775
   printf "<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map>\n    <string name=\"debug_http_host\">localhost:8090</string>\n</map>\n" > /tmp/prefs.xml
   $ADB push /tmp/prefs.xml /data/local/tmp/prefs.xml
   $ADB shell "run-as no.tornygolf.dev sh -c 'mkdir -p shared_prefs && cp /data/local/tmp/prefs.xml shared_prefs/no.tornygolf.dev_preferences.xml'"
   $ADB shell cmd uimode night no
   $ADB shell wm size 1080x1920
   $ADB shell wm density 440
   $ADB shell settings put system time_12_24 24
   $ADB shell settings put global sysui_demo_allowed 1
   ```
   Statuslinja (kjør rekkefølgen under én gang, med `exit` først; ellers dobles wifi-ikonet):
   ```
   demo() { $ADB shell am broadcast -a com.android.systemui.demo "$@" > /dev/null; sleep 0.5; }
   demo -e command exit; sleep 1; demo -e command enter
   demo -e command network -e wifi show -e level 4 -e fully true -e mobile hide
   demo -e command battery -e level 100 -e plugged false
   demo -e command clock -e hhmm 1541
   demo -e command notifications -e visible false
   ```
   Ta ett skjermbilde og se at det bare står klokka, ett
   wifi-ikon og batteriet.
4. `node native/app/src/__probe__/drive.mjs android <ut-mappe>`
5. Etterbehandle som over (1080 × 1920 er riktig størrelse, flat til RGB).
6. Rydd: `wm size reset`, `wm density reset`, `settings delete system time_12_24`,
   `settings put global sysui_demo_allowed 0`, `pm clear no.tornygolf.dev`, `adb emu kill`. Ta proben
   av som over.

## Feller

- **Metro i CI-modus ser ikke filendringer.** Etter hver endring i `fixture.json` eller proben:
  stopp Metro og start den på nytt med `--clear`.
- **Appen husker slagene i den lokale basen.** Etter en endring i fiksturen: `xcrun simctl uninstall`
  og `install` på iPhone, `pm clear` på Android. Ellers viser tavla gamle tall.
- **Hjem tas sist.** Heltekortet leser den lokale basen, og den fylles når hullskjermen åpnes.
- **Lagtavla (Texas) regner lag-handicap som 10 % av summen av banehandicapene i Vårcupen.**
  Netto er brutto minus lag-handicap. Endrer du slag eller handicap, sjekk plasseringene på bildet
  (Lag 1 skal vinne foran Lag 5 på «siste ni»).
- **Android bytter ikon etter at `wm density` endres.** Kjør demomodus-rekkefølgen på nytt.
- **Statuslinja skal være lik i alle bildene i en mappe.** Endre klokka eller batteriet bare her.
