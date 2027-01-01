// native/app/src/screens/DeleteAccount.tsx
// Native #1876: bekreftelsesskjermen for konto-sletting.
//
// **Egen skjerm, husregelen.** Det som ikke kan angres får sin egen flate — samme
// valg som avslutt-runden (N6c) og som webbens `/profile/slett-konto`. Ingen
// modal, ingen bryter på en annen side: du må ha gått hit, lest hva som skjer, og
// trykket på en rød knapp.
//
// **Skjermen kjenner ingen regel.** Om kontoen kan slettes avgjøres av
// `getDeleteBlockReason` på serveren; her spør vi (`fetchDeleteStatus`) og viser
// svaret. Er svaret «blokkert», finnes slette-knappen ikke i det hele tatt — den
// er ikke grå, den er borte, akkurat som på web. En grå knapp ville sagt «prøv
// igjen senere» om noe som krever at du avslutter en runde først.
//
// **Rekkefølgen bak knappen bor i `data/account.ts`** (POST → wipe → lokal
// signOut), ikke her. Ved suksess gjør skjermen ingenting: sesjonen forsvinner,
// `App.tsx` bytter til Login, og denne skjermen unmountes med resten av stacken.
// Derfor står den i «Sletter …»-tilstand helt til den er borte — det er ikke en
// glemt opprydding, det er den siste sanne tilstanden den har.
//
// **Vei videre (#2216).** Sperres kontoen fordi du er eneste klubbeier eller
// arrangerer noe som ikke er avsluttet, sier teksten at du løser det på
// nettsiden. Da står det en knapp dit, både i banneret og under feilmeldingen
// etter et avvist forsøk (`deleteBlockWebLink`). En setning uten knapp er en
// blindvei (#1891).
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SearchScrollView } from '../components/KeyboardInset';
import { NoticeText } from '../components/NoticeText';
import { Tap } from '../components/Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebLinkButton } from '../components/WebLinkButton';
import { deleteAccount, fetchDeleteStatus, type AccountDeleteStatus } from '../data/account';
import { unsentAfterDrain } from '../data/logout';
import { isDeviceOnline } from '../data/syncTriggers';
import {
  ACCOUNT_TEXT,
  DISPLAY_NAME_FALLBACK,
  deleteBlockWebLink,
  describeDeleteBlock,
  describeDeleteFailure,
  unsentLostWarning,
  type AccountDeleteFailure,
} from '../lib/accountCopy';
import { useOnResume } from '../lib/useOnResume';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { supabase } from '../supabase';
import { FONTS, useTheme, TITLE_TEXT_CAP } from '../theme';

/** Spørsmålet kan ikke lukkes uten svar, som ved utlogging: ellers ble knappen stående av. */
function askAboutUnsent(unsent: number): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      ACCOUNT_TEXT.unsentTitle,
      unsentLostWarning(unsent),
      [
        { text: ACCOUNT_TEXT.cancelButton, style: 'cancel', onPress: () => resolve(false) },
        { text: ACCOUNT_TEXT.unsentConfirm, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: false },
    );
  });
}

export function DeleteAccount({ navigation }: ScreenProps<'DeleteAccount'>) {
  const { userId, email } = useSession();
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();

  const [status, setStatus] = useState<AccountDeleteStatus | null>(null);
  const [ownName, setOwnName] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // `pending` is drawn one render late; the ref stops a second tap before that.
  const deleting = useRef(false);
  // Koden, ikke bare setningen: et avslag du løser på nettsiden får en knapp
  // dit under setningen.
  const [notice, setNotice] = useState<AccountDeleteFailure | null>(null);
  // `attempt` teller «Prøv igjen»: hvert trykk spør serveren på nytt.
  const [attempt, setAttempt] = useState(0);

  // Status og navn hentes i parallell: navnet pynter på én setning, statusen
  // avgjør hva skjermen i det hele tatt er. Skjermen venter derfor bare på
  // statusen.
  useEffect(() => {
    let cancelled = false;
    fetchDeleteStatus()
      .then((result) => {
        if (cancelled) return;
        // Et avslag står til serveren har svart: uten nett vet vi ikke mer enn før.
        setStatus((before) => (result.ok || !before?.ok ? result : before));
        // Det samme avslaget, gitt da slettingen ble prøvd.
        if (result.ok) setNotice((before) => (before && deleteBlockWebLink(before) ? null : before));
      })
      .catch(() => {
        // Datamodulen svarer selv på alt den forutser. Et kast her er noe annet,
        // og skjermen skal si fra i stedet for å stå og spinne.
        if (!cancelled) setStatus({ ok: false, reason: 'status_failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // Et avslag løses på nettsiden, utenfor appen. Kommer spilleren tilbake, spør
  // skjermen på nytt, men bare mens den viser et avslag.
  const refused = (status?.ok === true && status.blocked !== null) || (notice !== null && deleteBlockWebLink(notice) !== null);
  useOnResume(
    useCallback(() => {
      if (refused && !deleting.current) setAttempt((n) => n + 1);
    }, [refused]),
  );

  useEffect(() => {
    let cancelled = false;
    void fetchOwnName(userId).then((name) => {
      if (!cancelled) setOwnName(name);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  /**
   * Trykket på den røde knappen.
   *
   * Ved suksess settes ingenting tilbake: kontoen er borte, den lokale basen er
   * tømt og utloggingen er på vei til å bytte ut hele stacken. Å nullstille
   * `pending` her ville gitt et halvt sekund med en fristende knapp til en konto
   * som ikke finnes lenger.
   */
  const confirm = useCallback(async () => {
    // On success the ref stays set, like `pending`: the account is gone.
    if (deleting.current) return;
    // Sletting krever nett: si det før spørsmålet om slagene, ikke etter.
    if (!isDeviceOnline()) {
      setNotice('offline');
      return;
    }
    deleting.current = true;
    setPending(true);
    setNotice(null);
    try {
      // Slettingen tømmer telefonen: send det som ligger her først, og spør
      // hvis noe blir igjen.
      const unsent = await unsentAfterDrain('kontosletting');
      // Gikk spilleren tilbake imens, er svaret nei. En slettet konto kan ikke
      // hentes tilbake, og spørsmålet skal ikke komme over en annen skjerm.
      if (!navigation.isFocused() || (unsent && !(await askAboutUnsent(unsent)))) {
        deleting.current = false;
        setPending(false);
        return;
      }
      const result = await deleteAccount();
      if (result.ok) return;
      setNotice(result.reason);
    } catch (err) {
      console.error('[DeleteAccount] sletting kastet', err);
      setNotice('delete_failed');
    }
    deleting.current = false;
    setPending(false);
  }, [navigation]);

  if (status === null) {
    return (
      <View style={ui.centered} testID="delete-account-loading">
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  // Serveren sa «blokkert»: da er svaret gitt, og siden er ferdig. Ingen knapp,
  // og ingen grunn til å ramse opp hva en sletting ville gjort.
  const blockText =
    status.ok && status.blocked ? describeDeleteBlock(status.blocked) : null;

  // Vi fikk ikke SPURT (uten nett, utløpt sesjon, feil i bygget). Det er noe
  // annet enn et nei: brukeren skal fortsatt kunne lese hva sletting innebærer
  // — kontrakten sier «les-og-vis fritt» — men knappen erstattes av grunnen til
  // at den ikke er der. Å skjule alt ville gjort en midlertidig nettfeil
  // uskillelig fra et avslag.
  const unreachableText = status.ok ? null : describeDeleteFailure(status.reason);

  if (blockText) {
    const blockLink = status.ok && status.blocked ? deleteBlockWebLink(status.blocked) : null;
    return (
      <ScrollView
        // #1954 D3: luften under innholdet står over systemlinja (navigasjonslinja på Android, hjemindikatoren på iPhone).
        contentContainerStyle={[ui.scroll, { paddingBottom: 20 + insets.bottom }]}
        testID="delete-account-screen"
      >
        <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={ui.title}>{ACCOUNT_TEXT.heading}</Text>
        <View style={ui.banner}>
          <Text style={ui.body} testID="delete-account-banner">
            {blockText}
          </Text>
          {blockLink ? (
            <WebLinkButton
              label={blockLink.label}
              path={blockLink.path}
              testID="delete-account-web-link"
            />
          ) : null}
        </View>
        <Tap
          style={ui.link}
          onPress={() => navigation.goBack()}
          testID="delete-account-back"
        >
          <Text style={ui.linkText}>{ACCOUNT_TEXT.backLabel}</Text>
        </Tap>
      </ScrollView>
    );
  }

  const noticeLink = notice ? deleteBlockWebLink(notice) : null;

  // Webbens kjede, tegn for tegn: eget navn, ellers e-posten, ellers literalen.
  const shownName = ownName || email?.trim() || DISPLAY_NAME_FALLBACK;

  return (
    <SearchScrollView
      contentContainerStyle={[ui.scroll, { paddingBottom: 20 + insets.bottom }]}
      testID="delete-account-screen"
    >
      <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={ui.title}>{ACCOUNT_TEXT.heading}</Text>

      <Text style={ui.sectionTitle}>{ACCOUNT_TEXT.deletedHeading}</Text>
      <View style={[ui.card, styles.cardRound]} testID="delete-account-deleted">
        {ACCOUNT_TEXT.deletedBullets.map((line) => (
          <Bullet key={line} text={line} />
        ))}
      </View>

      <Text style={ui.sectionTitle}>{ACCOUNT_TEXT.keptHeading}</Text>
      <View style={[ui.card, styles.cardRound]} testID="delete-account-kept">
        <Bullet text={ACCOUNT_TEXT.keptBullet} />
      </View>

      {/* Webbens `confirmParagraph` er én streng med <strong> rundt navnet.
          React Native har ingen HTML, så navnet er en egen <Text> mellom de to
          halvdelene — samme setning, samme uthevning. */}
      <Text style={[ui.body, styles.confirm]} testID="delete-account-confirm-text">
        {ACCOUNT_TEXT.confirmLead}
        <Text style={styles.name} testID="delete-account-name">
          {shownName}
        </Text>
        {ACCOUNT_TEXT.confirmTrail}
      </Text>

      {unreachableText ? (
        <View style={ui.banner}>
          <Text style={ui.body} testID="delete-account-unreachable">
            {unreachableText}
          </Text>
          <Tap
            style={ui.buttonSecondary}
            onPress={() => {
              setStatus(null);
              setAttempt((n) => n + 1);
            }}
            accessibilityRole="button"
            testID="delete-account-retry"
          >
            <Text style={ui.buttonSecondaryText}>{ACCOUNT_TEXT.retry}</Text>
          </Tap>
        </View>
      ) : (
        <Tap
          style={[ui.button, { backgroundColor: colors.danger }, pending && styles.buttonOff]}
          disabled={pending}
          accessibilityState={{ disabled: pending }}
          onPress={() => void confirm()}
          testID="delete-account-submit"
        >
          <Text style={ui.buttonText}>
            {pending ? ACCOUNT_TEXT.deletePending : ACCOUNT_TEXT.deleteButton}
          </Text>
        </Tap>
      )}

      <Tap
        style={ui.link}
        disabled={pending}
        onPress={() => navigation.goBack()}
        testID="delete-account-cancel"
      >
        <Text style={ui.linkText}>{ACCOUNT_TEXT.cancelButton}</Text>
      </Tap>

      {notice ? (
        <NoticeText style={ui.error} testID="delete-account-notice">
          {describeDeleteFailure(notice)}
        </NoticeText>
      ) : null}
      {noticeLink ? (
        <WebLinkButton
          label={noticeLink.label}
          path={noticeLink.path}
          testID="delete-account-notice-web-link"
        />
      ) : null}
    </SearchScrollView>
  );
}

/**
 * Navnet på egen rad i `users`, eller `null`.
 *
 * Lesningen bor her og ikke i `data/account.ts` fordi den ikke er en del av
 * slette-flyten: den pynter på én setning, og ingen annen flate trenger den.
 * RLS slipper selv-lesning gjennom, så anon-klienten holder.
 *
 * **Feiler den, blokkerer den ingenting.** Skjermen faller videre på e-posten og
 * til slutt på literalen — å nekte noen å slette kontoen sin fordi et navn ikke
 * lot seg hente, ville vært helt feil pris å ta.
 */
async function fetchOwnName(userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('users')
    .select('name')
    .eq('id', userId)
    .maybeSingle<{ name: string | null }>();

  if (error) {
    console.error('[DeleteAccount] navneoppslag feilet', error);
    return null;
  }
  return data?.name?.trim() || null;
}

/** Ett kulepunkt. Egen komponent fordi den trenger sitt eget tema-oppslag. */
function Bullet({ text }: { text: string }) {
  const { ui } = useTheme();
  return (
    <View style={styles.bulletRow}>
      <Text style={ui.body}>{'•'}</Text>
      <Text style={[ui.body, styles.bulletText]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // 16 som kortene og listene ellers i appen (#2709).
  cardRound: { borderRadius: 16 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  bulletText: { flex: 1 },
  confirm: { marginTop: 16 },
  // Halvfet som resten av appen, ikke fet (#2709).
  name: { fontFamily: FONTS.sansSemiBold },
  buttonOff: { opacity: 0.4 },
});
