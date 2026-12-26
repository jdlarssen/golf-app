// Native app-rota: sesjonen, login-porten og font-lasting — ingenting annet.
//
// N1 (#1818) beviste delt hjerne + OTP mot staging, N2 (#1823) datalaget, og
// N3 (#1825) satte spillerflatene på en react-navigation-stack. Rota har derfor
// bare to tilstander igjen: uten sesjon vises Login, med sesjon vises stacken.
// Alt navigasjonen trenger å vite om HVEM som er logget inn går gjennom
// `SessionProvider`.
//
// #1830: Fraunces/Inter lastes med `useFonts`, og splashen står til BÅDE
// fontene og sesjons-sjekken er ferdig — ingen font-hopp og ingen
// spinner-blits ved kaldstart. Font-feil slipper appen videre på systemfonter
// (aldri heng på splash). Splashen venter også på de to valgene som bor på
// telefonen: sollys (#2252), så en hullside i sollys aldri blinker mørk ved
// åpning, og temaet (#2256: «Lys», «Mørk», «Følg telefonen»), så appen aldri
// blinker i feil drakt ved oppstart.
//
// #1942: eier-vakten. Sesjonen alene er ikke nok til å montere stacken — den
// lokale basen må tilhøre den som logget inn. Vakten (`data/localOwner.ts`)
// kjører i det sesjonen er kjent og FØR stacken, slik at `startSyncTriggers`
// (som Hjem starter) aldri rekker å draine forrige brukers kø under feil
// sesjon. Porten (`OwnerGate`) monteres på nytt per bruker via `key`, så
// «ikke sjekket» er startverdien hver gang — ingen effekt trenger å nullstille.
//
// #2841: låsen med Face ID. Valget bor på telefonen som sollys og tema, og splashen
// står til det er lest. Er det på og en innlogging lå på telefonen før start, står
// `AppLockGate` foran alt innhold til telefonen har sagt ja. Den spør bare ved
// kaldstart; en ny innlogging i en kjørende app låses ikke.
//
// #3044: hvem spilleren er, avgjøres i `data/startSession.ts`. En innlogging som
// ligger på telefonen, åpner appen også når den ikke er fornyet.
//
// #2627, #2748: venne-lenka, QR-koden på bag-taggen og ligalenka åpner appen.
// Lyttingen starter her, før innloggingen, så en lenke som kommer mens Login
// vises, venter til navigatoren er montert og åpner skjermen (`data/pendingAppLink.ts`).
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
// Per-vekt-subpath, ikke pakke-rota: index-fila require-er ALLE snitt og
// kursiver (~15 MB TTF-er inn i bundelen). Kun de fire Inter-snittene vi
// bruker skal med. Fraunces har ett snitt per størrelse (`src/fonts.ts`,
// #2385).
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { AiConsentGate } from './src/components/AiConsentGate';
import { AppLockGate } from './src/components/AppLockGate';
import { OwnerGate } from './src/components/OwnerGate';
import { ProfileGate } from './src/components/ProfileGate';
import { TermsGate } from './src/components/TermsGate';
import { listenForAppLinks } from './src/data/pendingAppLink';
import { ensurePushChannel } from './src/data/pushDevice';
import { watchSession, type StartSession } from './src/data/startSession';
import { FRAUNCES_FILES } from './src/fonts';
import { RootNavigator } from './src/navigation';
import { KeyboardInset } from './src/components/KeyboardInset';
import { NewVersionSheet } from './src/components/newVersion/NewVersionSheet';
import { Login } from './src/screens/Login';
import { applyStoredThemePreference } from './src/lib/themePreference';
import { useUpdateGuard } from './src/lib/useUpdateGuard';
import { NewVersionProvider } from './src/lib/useNewVersion';
import { SessionProvider } from './src/session';
import { getAppLock, loadAppLock } from './src/lib/appLock';
import { loadSunlight } from './src/lib/sunlight';
import { useTheme } from './src/theme';

SplashScreen.preventAutoHideAsync();

/**
 * Så lenge splashen venter på sollys (#2252) og tema (#2256) før den slippes
 * uansett. Låsevalget har ikke noe tak (#3044).
 */
const DISPLAY_CHOICES_TIMEOUT_MS = 1000;

export default function App() {
  const { colors, ui } = useTheme();
  // Null til startsvaret er her.
  const [session, setSession] = useState<StartSession | null>(null);
  const [displayChoicesLoaded, setDisplayChoicesLoaded] = useState(false);
  const [lockChoiceLoaded, setLockChoiceLoaded] = useState(false);
  const [fontsLoaded, fontsError] = useFonts({
    ...FRAUNCES_FILES,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  // #2627, #2748: lenker fra første bilde, også før noen er logget inn.
  useEffect(() => listenForAppLinks(), []);
  // #2758: kanalen for varsler på Android finnes fra oppstart, også før innlogging.
  useEffect(() => {
    void ensurePushChannel();
  }, []);

  // Startsvaret venter høyst 3 sekunder på nettet (#3044). Bare telefonens eget lager
  // kan holde det lenger.
  useEffect(() => watchSession(setSession), []);

  // Ingen av de tre kaster: en lesefeil gir sollys av, «Følg telefonen» og låsen av.
  // Svarer ikke lagrene for sollys og tema innen et sekund, slippes splashen likevel;
  // de kommer da på plass når lesingen blir ferdig.
  useEffect(() => {
    const timer = setTimeout(() => setDisplayChoicesLoaded(true), DISPLAY_CHOICES_TIMEOUT_MS);
    void Promise.allSettled([loadSunlight(), applyStoredThemePreference()]).finally(() => {
      clearTimeout(timer);
      setDisplayChoicesLoaded(true);
    });
    return () => clearTimeout(timer);
  }, []);
  // `startLocked` leses én gang når appen er klar, så splashen venter til låsevalget
  // er lest, uansett hvor lang tid det tar.
  useEffect(() => {
    void loadAppLock().finally(() => setLockChoiceLoaded(true));
  }, []);

  const ready =
    (fontsLoaded || fontsError != null) && session != null && displayChoicesLoaded && lockChoiceLoaded;

  useEffect(() => {
    if (ready) {
      SplashScreen.hideAsync();
    }
  }, [ready]);

  // #2619: ber spilleren oppdatere når bygget er under minstenivået. Venter på
  // splashen, og gjelder også før innlogging.
  useUpdateGuard(ready);

  if (!ready) {
    // Bak splashen — synlig kun hvis hideAsync taper et kappløp med render.
    return (
      <View style={ui.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return <ReadyApp {...session} />;
}

/**
 * Alt etter at splashen er klar. Egen komponent så `startLocked` leses én gang,
 * i det appen er klar: låsen gjelder en innlogging som lå på telefonen før start,
 * ikke en ny innlogging i en kjørende app. Den nullstilles når telefonen har sagt
 * ja, så en ny innlogging etter utlogging ikke låses. Avviser serveren innloggingen
 * mens låseskjermen står, kommer Login, og neste innlogging spør én gang.
 */
function ReadyApp({ player, storedBeforeStart }: StartSession) {
  const [startLocked, setStartLocked] = useState(() => storedBeforeStart && getAppLock());
  const onUnlocked = useCallback(() => setStartLocked(false), []);

  // #2216: innfellingen har ett hjem for hele appen. Login og «Fullfør
  // profilen» står utenfor navigatoren og trenger den også; navigatoren bruker
  // denne i stedet for sin egen. `initialWindowMetrics` gjør at første bilde
  // tegnes med en gang, uten å vente på målingen.
  //
  // #2975: «ny versjon er klar» står rundt alt, også innloggingen. Leverandøren
  // har samme plass i begge grenene, så den beholder svaret over en innlogging.
  // Arket er en `Modal`; med en sesjon står det innenfor låsen (#2841).
  if (!player) {
    return (
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <NewVersionProvider enabled>
          <NewVersionSheet />
          <KeyboardInset>
            <Login />
          </KeyboardInset>
        </NewVersionProvider>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <NewVersionProvider enabled>
        {/* #1954 Del B: edge to edge, Android no longer shrinks the window for the keyboard. */}
        <KeyboardInset>
          <AppLockGate startLocked={startLocked} onUnlocked={onUnlocked}>
            {/* #2975: arket står innenfor låsen. Låseskjermen monterer ikke barna,
                så arket kan aldri legge seg over «Lås opp». */}
            <NewVersionSheet />
            <OwnerGate key={player.userId} userId={player.userId}>
              <SessionProvider value={player}>
                {/* «auto» følger systemets lys/mørk (#1833): mørk tekst på lys app, lys
                    tekst på mørk. «dark» var en midlertidig sannhet mens skjermene bare
                    fantes i lys drakt. */}
                <StatusBar style="auto" />
                {/* #2216: steget for navn og handicap står foran stacken når
                    profilen ikke er fullført, samme regel som nettsidens `/`. */}
                <ProfileGate userId={player.userId}>
                  {/* #3019: vilkårene, én gang per versjon, etter profilen. */}
                  <TermsGate userId={player.userId}>
                    {/* #2561: spørsmålet om AI-tekster, én gang, etter vilkårene. */}
                    <AiConsentGate userId={player.userId}>
                      <RootNavigator />
                    </AiConsentGate>
                  </TermsGate>
                </ProfileGate>
              </SessionProvider>
            </OwnerGate>
          </AppLockGate>
        </KeyboardInset>
      </NewVersionProvider>
    </SafeAreaProvider>
  );
}
