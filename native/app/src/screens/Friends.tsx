// native/app/src/screens/Friends.tsx
// #2256: «Venner» i appen, etter designet (Venner-forslag): heltekortet «Få
// med gjengen» med delelenka og e-postfeltet, forespørslene til deg, folk du
// har spilt med som kort i en rad, vennene dine (sist spilt først) og til
// slutt det du har sendt og venter svar på.
//
// Alt går gjennom `/api/friends/*` (`data/friends.ts`), som kjører den samme
// kjernen som webben. Etter hver handling hentes lista på nytt, så skjermen
// viser det som faktisk står i basen og ikke det den trodde den gjorde.
//
// **Tallene i underlinjene** (runder sammen, sist spilt, handicap) kommer fra
// ruta. Mangler de (`stats: null`), står radene med navnet alene.
//
// **Uten nett** står en linje om at venner krever tilkobling, med «Prøv
// igjen». Handlingene legges aldri i en kø.
//
// **Alle radene åpner vennesiden** (#2381, `FriendPage`): en venn, navnet i en
// forespørsel, et forslag og en sendt forespørsel. Knappene til høyre er
// søsken av trykkflaten, så «Godta», ✕, «+ Legg til» og «Trekk tilbake» gjør
// det de gjorde og åpner ikke siden. «Fjern venn» bor på siden. Kommer du
// tilbake derfra, hentes lista på nytt, så en godtatt eller fjernet venn står
// riktig uten at du drar for å oppdatere.
//
// **Delingen** åpner telefonens delearke med lenka (`Share.share`, ingen ny
// modul). Adressen bygges med `webUrl`, så butikkbygget deler tornygolf.no.
//
// Toppen er designets: «PROFIL» i navigatorens header (`kickerHeader`), og
// «Venner» stort med undertittelen øverst i innholdet (`PageTitle`).
//
// **Profil v2: identisk med designlerretet.** Seksjonsetikettene er
// kicker-stilen (12 pt, semibold), med 18 pt over og 8 under. Kremen i
// heltekortet er den varme (`onStrongWarm`), den stiplede ringen er tegnet
// (iOS stipler en `border` grovere enn nettleseren), og tallene i
// underlinjene har vanlige, ikke faste, sifferbredder.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import Svg, { Circle } from 'react-native-svg';
import {
  ActivityIndicator,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { EdgeFadeScrollView } from '../components/EdgeFadeScrollView';
import { Tap } from '../components/Tap';
import {
  addFriendByEmail,
  fetchFriends,
  removeFriend,
  respondToFriendRequest,
  sendFriendRequest,
  type FriendActionResult,
  type FriendPerson,
  type FriendsData,
} from '../data/friends';
import type { WebApiFailure } from '../data/webApi';
import {
  FRIENDS_TEXT,
  addByEmailLine,
  friendRowA11yLabel,
  friendStatusLine,
  friendSubline,
  friendsFailureLine,
  friendsSectionTitle,
  friendsSubtitle,
  incomingSubline,
  openPersonA11yLabel,
  personActionA11yLabel,
  roundsSubline,
  type StatusLine,
} from '../lib/friendsCopy';
import { describeWebLinkFailure, friendLinkPath, webUrl } from '../lib/webLink';
import { PageTitle } from '../components/PageTitle';
import { Avatar, Pill, RowsCard, type AvatarTone } from '../components/friends/FriendParts';
import { ChevronIcon } from '../components/icons/Icons';
import { KEYBOARD_SCROLL_PROPS, KEYBOARD_TAP_PROPS, useBottomInsetUnlessKeyboard } from '../components/KeyboardInset';
import type { ScreenProps } from '../navigation';
import type { FriendPageRelation } from './FriendPage';
import { DISC_TEXT_CAP, FONTS, fraunces, interLine, TAP, useTheme } from '../theme';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import { useOnResume } from '../lib/useOnResume';
import { LineText, RowEnd, useWrappingRow } from '../components/LineText';

type LoadState =
  | { state: 'loading' }
  | { state: 'ready'; data: FriendsData }
  | { state: 'failed'; reason: WebApiFailure | 'load_failed' };

function toLoadState(result: Awaited<ReturnType<typeof fetchFriends>>): LoadState {
  return result.ok ? { state: 'ready', data: result.data } : { state: 'failed', reason: result.reason };
}

export function Friends({ navigation, route }: ScreenProps<'Friends'>) {
  const { ui, colors } = useTheme();
  const wrap = useWrappingRow();
  const bottomInset = useBottomInsetUnlessKeyboard();
  const selfInitials = route.params?.selfInitials ?? null;
  // #2201: nye venner er lest når du har åpnet vennelista. #2759: en forespørsel
  // står til den er besvart.
  useMarkVisitRead('friends');
  const [load, setLoad] = useState<LoadState>({ state: 'loading' });
  const [line, setLine] = useState<StatusLine | null>(null);
  // Nøkkelen til handlingen som er i gang. Alle knappene står stille til den
  // er ferdig, så et dobbelt trykk aldri sender to forespørsler.
  const [busy, setBusy] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [emailOpen, setEmailOpen] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);

  // Første henting bor i effekten, med avbrudd hvis skjermen lukkes først.
  // Etter en handling og ved «Prøv igjen» hentes lista med `reload`.
  const latest = useLatestLoad();
  useEffect(() => {
    let cancelled = false;
    const token = latest.begin();
    void fetchFriends().then((result) => {
      if (!cancelled && latest.isCurrent(token)) setLoad(toLoadState(result));
    });
    return () => {
      cancelled = true;
    };
  }, [latest]);

  // Feiler hentingen etter en handling, står lista og svarlinja som de var:
  // handlingen gikk gjennom, bare oppfriskingen uteble. Feilvisningen er for
  // når det ikke finnes noen liste å vise.
  const reload = useCallback(async () => {
    const token = latest.begin();
    const next = toLoadState(await fetchFriends());
    if (!latest.isCurrent(token)) return;
    setLoad((prev) => (next.state === 'failed' && prev.state === 'ready' ? prev : next));
  }, [latest]);

  // #2381: tilbake fra vennesiden henter lista på nytt (godta og fjern skjer
  // der). Første visning hentes alt i effekten over.
  const focusedBefore = useRef(false);
  const acting = useRef(false);
  useOnResume(reload);
  useFocusEffect(
    useCallback(() => {
      if (!focusedBefore.current) {
        focusedBefore.current = true;
        return;
      }
      void reload();
    }, [reload]),
  );

  /** Vennesiden for en i lista. `hcp` bare for venner, som lista har det. */
  const openPerson = useCallback(
    (person: FriendPerson, relation: FriendPageRelation, hcp: number | null = null) => {
      // `push`, ikke `openOrReturn`: siden gjelder én person, og `userId` er
      // ikke blant nøklene `backTo` kjenner en skjerm igjen på.
      navigation.push('FriendPage', {
        userId: person.id,
        name: person.name,
        hcp,
        from: 'friends',
        relation,
        selfInitials,
      });
    },
    [navigation, selfInitials],
  );

  /** Kjør én handling, vis svarlinja og hent lista på nytt. */
  const run = useCallback(
    async <S extends string>(
      key: string,
      action: () => Promise<FriendActionResult<S>>,
      lineFor: (status: S) => StatusLine | null,
      onStatus?: (status: S) => void,
    ) => {
      // `busy` is drawn one render late; the ref stops a second tap before that.
      if (acting.current) return;
      acting.current = true;
      setBusy(key);
      setLine(null);
      setShareNote(null);
      let result: FriendActionResult<S>;
      try {
        result = await action();
      } finally {
        acting.current = false;
        setBusy(null);
      }
      if (!result.ok) {
        setLine({ text: friendsFailureLine(result.reason), tone: 'error' });
        return;
      }
      onStatus?.(result.status);
      setLine(lineFor(result.status));
      await reload();
    },
    [reload],
  );

  const onAddByEmail = useCallback(() => {
    // Retur-tasten på tastaturet er ikke en knapp og låses ikke av `disabled`.
    if (busy !== null) return;
    const address = email.trim().toLowerCase();
    void run('email', () => addFriendByEmail(address), addByEmailLine, (status) => {
      if (status === 'requested') setEmail('');
    });
  }, [busy, email, run]);

  const onShare = useCallback(async (code: string) => {
    setShareNote(null);
    const target = webUrl(friendLinkPath(code));
    if (!target.ok) {
      setShareNote(describeWebLinkFailure(target.reason));
      return;
    }
    try {
      await Share.share({ message: target.url });
    } catch (err: unknown) {
      console.error('[Friends] deling feilet', err);
    }
  }, []);

  if (load.state === 'loading') {
    return (
      <View style={ui.centered} testID="friends-loading">
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (load.state === 'failed') {
    return (
      <ScrollView
        {...KEYBOARD_SCROLL_PROPS}
        // #1954 D3: luften under innholdet står over systemlinja, og ikke mens tastaturet er oppe (useBottomInsetUnlessKeyboard).
        contentContainerStyle={[ui.scroll, { paddingBottom: 20 + bottomInset }]}
        testID="friends-screen"
      >
        <Text style={ui.body} testID="friends-load-error">
          {load.reason === 'offline' ? FRIENDS_TEXT.offline : FRIENDS_TEXT.loadFailed}
        </Text>
        <Tap
          accessibilityRole="button"
          style={ui.buttonSecondary}
          onPress={() => {
            setLoad({ state: 'loading' });
            void reload();
          }}
          testID="friends-retry"
        >
          <Text style={ui.buttonSecondaryText}>{FRIENDS_TEXT.retry}</Text>
        </Tap>
      </ScrollView>
    );
  }

  const { friends, incoming, outgoing, suggestions, friendCode } = load.data;
  const locked = busy !== null;
  const now = new Date();
  // Serveren setter vennene etter siste runde når den har tallene. Designet
  // viser «Sist spilt først» ved etiketten uansett antall venner (Profil v2,
  // orkestratoren 30.09), men bare når tallene finnes, så linja ikke lover en
  // rekkefølge lista ikke har.
  const sortedByLastPlayed = friends.some((f) => f.stats?.lastPlayedAt);

  return (
    <>
      <ScrollView
        {...KEYBOARD_SCROLL_PROPS}
        contentContainerStyle={[ui.scroll, styles.scroll, { paddingBottom: 32 + bottomInset }]}
        keyboardShouldPersistTaps="handled"
        testID="friends-screen"
      >
        <PageTitle
          title={FRIENDS_TEXT.heading}
          subtitle={friendsSubtitle(friends.length)}
          subtitleTestID="friends-subtitle"
        />

        {line ? (
          line.tone === 'error' ? (
            <Text style={[ui.error, styles.inset]} testID="friends-status">
              {line.text}
            </Text>
          ) : (
            <View style={ui.banner}>
              <Text style={ui.body} testID="friends-status">
                {line.text}
              </Text>
            </View>
          )
        ) : null}

        <View style={[styles.hero, { backgroundColor: colors.surfaceStrong }]} testID="friends-hero">
          <View style={styles.heroTop}>
            {/* Pynt: deg og en ledig plass. Skjermleseren leser tittelen. */}
            <View
              style={styles.heroAvatars}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {selfInitials ? (
                // Kremen er 30 pt; ringen i kortets farge ligger utenfor den,
                // som designets `box-shadow`, og synes ikke. Ringen er en egen
                // flate bak kremen: med `border` tegner iOS kremen under
                // kanten, og den lyser gjennom som en tynn ring.
                <View style={[styles.heroSelfRing, { backgroundColor: colors.surfaceStrong }]}>
                  <View style={[styles.heroSelf, { backgroundColor: colors.onStrongWarm }]}>
                    <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.heroAvatarText, { color: colors.surfaceStrong }]}>
                      {selfInitials}
                    </Text>
                  </View>
                </View>
              ) : null}
              <View style={[styles.heroPlus, selfInitials ? styles.heroPlusOverlap : null]}>
                <Svg width={HERO_AVATAR} height={HERO_AVATAR} style={StyleSheet.absoluteFill}>
                  <Circle
                    cx={HERO_AVATAR / 2}
                    cy={HERO_AVATAR / 2}
                    r={(HERO_AVATAR - 1.5) / 2}
                    fill={colors.surfaceStrong}
                    stroke={colors.onStrongWarm}
                    strokeOpacity={0.7}
                    strokeWidth={1.5}
                    strokeDasharray={HERO_DASH}
                  />
                </Svg>
                <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.heroPlusText, { color: colors.onStrongWarm }]}>+</Text>
              </View>
            </View>
            <View style={styles.flexText}>
              <Text accessibilityRole="header" style={[styles.heroTitle, { color: colors.onStrongWarm }]}>
                {FRIENDS_TEXT.heroTitle}
              </Text>
              <Text style={[styles.heroLine, { color: colors.onStrongWarm }]}>
                {friendCode ? FRIENDS_TEXT.shareLinkSubtitle : FRIENDS_TEXT.addByEmailSubtitle}
              </Text>
            </View>
          </View>
          <View style={[styles.heroButtons, wrap.row]} testID="friends-hero-buttons">
            {friendCode ? (
              <Pill
                tone="onStrongFilled"
                size="large"
                grow
                label={FRIENDS_TEXT.heroShareButton}
                onPress={() => void onShare(friendCode)}
                testID="friends-share-link"
              />
            ) : null}
            <Pill
              tone="onStrongOutline"
              size="large"
              smallText
              grow={!friendCode}
              label={FRIENDS_TEXT.heroEmailButton}
              expanded={emailOpen}
              onPress={() => setEmailOpen((open) => !open)}
              testID="friends-email-toggle"
            />
          </View>
          {shareNote ? (
            <Text style={[styles.heroLine, { color: colors.onStrongWarm }]} testID="friends-share-error">
              {shareNote}
            </Text>
          ) : null}
        </View>

        {emailOpen ? (
          <View style={[ui.card, styles.cardRound]} testID="friends-add-by-email">
            <Text style={ui.muted}>{FRIENDS_TEXT.addByEmailSubtitle}</Text>
            <Text style={ui.label}>{FRIENDS_TEXT.addEmailLabel}</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder={FRIENDS_TEXT.addEmailPlaceholder}
              placeholderTextColor={colors.muted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              textContentType="emailAddress"
              returnKeyType="send"
              onSubmitEditing={onAddByEmail}
              accessibilityLabel={FRIENDS_TEXT.addEmailLabel}
              style={ui.input}
              testID="friends-email-input"
            />
            <Pill
              label={FRIENDS_TEXT.addEmailButton}
              pendingLabel={FRIENDS_TEXT.addEmailPending}
              pending={busy === 'email'}
              disabled={locked}
              onPress={onAddByEmail}
              testID="friends-email-submit"
            />
          </View>
        ) : null}

        {incoming.length > 0 ? (
          <View style={styles.section} testID="friends-incoming">
            <Text style={[ui.kicker, styles.label, { color: colors.accentText }]}>
              {FRIENDS_TEXT.incomingSection}
            </Text>
            {incoming.map((r) => (
              <View
                key={r.requestId}
                style={[styles.requestCard, wrap.row, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <PersonLink
                  name={r.name}
                  tone="soft"
                  sub={incomingSubline(r.stats)}
                  disabled={locked}
                  onPress={() => openPerson(r, 'incoming')}
                  testID={`friends-open-${r.id}`}
                />
                <RowEnd>
                  <Pill
                    label={FRIENDS_TEXT.acceptLabel}
                    pendingLabel={FRIENDS_TEXT.acceptPending}
                    pending={busy === `accept:${r.requestId}`}
                    disabled={locked}
                    onPress={() =>
                      void run(`accept:${r.requestId}`, () => respondToFriendRequest(r.requestId, true), friendStatusLine)
                    }
                    accessibilityLabel={personActionA11yLabel(FRIENDS_TEXT.acceptLabel, r.name)}
                    testID={`friends-accept-${r.id}`}
                  />
                  <Tap
                    accessibilityRole="button"
                    accessibilityLabel={personActionA11yLabel(FRIENDS_TEXT.declineLabel, r.name)}
                    accessibilityState={{ disabled: locked, busy: busy === `decline:${r.requestId}` }}
                    disabled={locked}
                    onPress={() =>
                      void run(`decline:${r.requestId}`, () => respondToFriendRequest(r.requestId, false), friendStatusLine)
                    }
                    // Designet: 39 × 44, en stående pille; trykkflaten er 44 × 44.
                    hitSlop={DECLINE_HIT_SLOP}
                    style={[
                      styles.roundButton,
                      { borderColor: colors.border, backgroundColor: colors.surface },
                      locked && busy !== `decline:${r.requestId}` ? styles.dimmed : null,
                    ]}
                    testID={`friends-decline-${r.id}`}
                  >
                    {busy === `decline:${r.requestId}` ? (
                      <ActivityIndicator color={colors.muted} />
                    ) : (
                      <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.roundButtonText, { color: colors.muted }]}>✕</Text>
                    )}
                  </Tap>
                </RowEnd>
              </View>
            ))}
          </View>
        ) : null}

        {suggestions.length > 0 ? (
          <View style={styles.section} testID="friends-suggestions">
            <Text style={[ui.kicker, styles.label]}>{FRIENDS_TEXT.suggestionsSection}</Text>
            <EdgeFadeScrollView
              {...KEYBOARD_TAP_PROPS}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.suggestionRow}
              testID="friends-suggestion-row"
            >
              {suggestions.map((s) => {
                const sub = roundsSubline(s.stats);
                return (
                  <View
                    key={s.id}
                    style={[styles.suggestionCard, wrap.row && styles.suggestionCardWide, { backgroundColor: colors.surface, borderColor: colors.border }]}
                  >
                    <Tap
                      accessibilityRole="button"
                      accessibilityLabel={openPersonA11yLabel(s.name)}
                      disabled={locked}
                      onPress={() => openPerson(s, 'none')}
                      style={[styles.suggestionLink]}
                      testID={`friends-open-${s.id}`}
                    >
                      <Avatar name={s.name} tone="warm" />
                      <View>
                        <View style={styles.nameWithArrow}>
                          <LineText
                            style={[styles.suggestionName, styles.shrinkName, { color: colors.text }]}
                          >
                            {s.name || FRIENDS_TEXT.someoneFallback}
                          </LineText>
                          <OpenArrow />
                        </View>
                        {sub ? (
                          <LineText style={[styles.sub, { color: colors.muted }]}>
                            {sub}
                          </LineText>
                        ) : null}
                      </View>
                    </Tap>
                    {/* «+ Legg til» nederst, så knappene står på linje også når et kort ikke har underlinje. */}
                    <View style={styles.suggestionButton}>
                      <Pill
                        tone="outline"
                        label={`+ ${FRIENDS_TEXT.addEmailButton}`}
                        pendingLabel={FRIENDS_TEXT.addEmailPending}
                        pending={busy === `add:${s.id}`}
                        disabled={locked}
                        onPress={() => void run(`add:${s.id}`, () => sendFriendRequest(s.id), friendStatusLine)}
                        accessibilityLabel={personActionA11yLabel(FRIENDS_TEXT.addEmailButton, s.name)}
                        testID={`friends-add-${s.id}`}
                      />
                    </View>
                  </View>
                );
              })}
            </EdgeFadeScrollView>
          </View>
        ) : null}

        <View style={styles.section} testID="friends-list">
          <View style={[styles.sectionHead, styles.label]}>
            <Text style={ui.kicker}>{friendsSectionTitle(friends.length)}</Text>
            {sortedByLastPlayed ? (
              <Text style={[styles.sortNote, { color: colors.muted }]} testID="friends-sort-note">
                {FRIENDS_TEXT.sortedByLastPlayed}
              </Text>
            ) : null}
          </View>
          {friends.length === 0 ? (
            <Text style={[ui.muted, styles.inset]} testID="friends-empty">
              {FRIENDS_TEXT.noFriendsYet}
            </Text>
          ) : (
            <RowsCard>
              {friends.map((f) => {
                const sub = friendSubline(f, now);
                return (
                  <Tap
                    key={f.id}
                    accessibilityRole="button"
                    accessibilityLabel={friendRowA11yLabel(f.name, sub)}
                    disabled={locked}
                    onPress={() => openPerson(f, 'friend', f.hcp)}
                    style={[styles.personRow]}
                    testID={`friends-open-${f.id}`}
                  >
                    <Avatar name={f.name} tone="strong" />
                    <NameBlock name={f.name} sub={sub} />
                    <ChevronIcon direction="right" color={colors.primary} size={16} strokeWidth={2} />
                  </Tap>
                );
              })}
            </RowsCard>
          )}
        </View>

        {outgoing.length > 0 ? (
          <View style={styles.section} testID="friends-outgoing">
            <Text style={[ui.kicker, styles.label]}>{FRIENDS_TEXT.outgoingSection}</Text>
            <RowsCard>
              {outgoing.map((r) => (
                <View key={r.requestId} style={[styles.personRow, wrap.row]}>
                  <PersonLink
                    name={r.name}
                    tone="soft"
                    sub={roundsSubline(r.stats)}
                    disabled={locked}
                    onPress={() => openPerson(r, 'outgoing')}
                    testID={`friends-open-${r.id}`}
                  />
                  <Pill
                    tone="outline"
                    label={FRIENDS_TEXT.withdrawLabel}
                    pendingLabel={FRIENDS_TEXT.withdrawPending}
                    pending={busy === `withdraw:${r.id}`}
                    disabled={locked}
                    onPress={() => void run(`withdraw:${r.id}`, () => removeFriend(r.id), friendStatusLine)}
                    accessibilityLabel={personActionA11yLabel(FRIENDS_TEXT.withdrawLabel, r.name)}
                    testID={`friends-withdraw-${r.id}`}
                  />
                </View>
              ))}
            </RowsCard>
          </View>
        ) : null}
      </ScrollView>
    </>
  );
}

/** Pila etter navnet: raden åpner vennesiden (#2381). 14 pt i `primary`, som i designet. */
function OpenArrow() {
  const { colors } = useTheme();
  return <ChevronIcon direction="right" color={colors.primary} size={14} strokeWidth={2.2} />;
}

/**
 * Sirkelen og navnet i en forespørsel eller en sendt forespørsel, som én
 * trykkflate til vennesiden (#2381). Knappene til høyre står utenfor den.
 */
function PersonLink({
  name,
  tone,
  sub,
  disabled,
  onPress,
  testID,
}: {
  name: string;
  tone: AvatarTone;
  sub: string | null;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  const wrap = useWrappingRow();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={openPersonA11yLabel(name)}
      disabled={disabled}
      onPress={onPress}
      style={[styles.personLink, wrap.text]}
      testID={testID}
    >
      <Avatar name={name} tone={tone} />
      <NameBlock name={name} sub={sub} arrow />
    </Tap>
  );
}

/** Navnet og underlinja, med plass til knappene til høyre. */
function NameBlock({ name, sub, arrow = false }: { name: string; sub: string | null; arrow?: boolean }) {
  const { colors } = useTheme();
  const nameText = (
    <LineText style={[styles.name, arrow ? styles.shrinkName : null, { color: colors.text }]}>
      {name || FRIENDS_TEXT.someoneFallback}
    </LineText>
  );
  return (
    <View style={styles.flexText}>
      {arrow ? (
        <View style={styles.nameWithArrow}>
          {nameText}
          <OpenArrow />
        </View>
      ) : (
        nameText
      )}
      {sub ? (
        // To linjer, som designet: «Spilte med deg i …» bryter heller enn å kuttes.
        // Vanlige sifferbredder, som i designet.
        <Text style={[styles.sub, { color: colors.muted }]} numberOfLines={2}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

const HERO_AVATAR = 30;
/** Ringen rundt deg i heltekortet, utenfor kremen (designets `box-shadow`). */
const HERO_RING = 2;
/** Stiplene i «+»-ringen: 14 rundt, som nettleserens 1,5 pt `dashed`. */
const HERO_DASH = `${(Math.PI * (HERO_AVATAR - 1.5)) / 28} ${(Math.PI * (HERO_AVATAR - 1.5)) / 28}`;
const DECLINE_WIDTH = 39;
const DECLINE_HIT_SLOP = { left: (TAP - DECLINE_WIDTH) / 2, right: (TAP - DECLINE_WIDTH) / 2 };

const styles = StyleSheet.create({
  // Designet: tittelen 6 pt under topp-raden. Tittelen har nettleserens
  // linjeboks (#2385), så tallet er designets.
  scroll: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 32 },
  inset: { paddingHorizontal: 4 },
  // Seksjonsetiketten: 18 pt over (10 + gapet på 8), 8 under (seksjonens gap).
  label: { paddingHorizontal: 4, marginTop: 10 },
  section: { gap: 8 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  sortNote: { fontSize: 12, fontFamily: FONTS.sans },
  cardRound: { borderRadius: 16 },
  flexText: { flex: 1, minWidth: 0 },

  // 14 pt under undertittelen i designet: 6 + gapet på 8. Undertittelen har
  // nettleserens linjehøyde (#2385).
  hero: { borderRadius: 18, padding: 16, gap: 12, marginTop: 6 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroAvatars: { flexDirection: 'row' },
  // Ringen ligger utenfor de 30 pt, så boksen tar ikke mer plass enn kremen.
  heroSelfRing: {
    width: HERO_AVATAR + HERO_RING * 2,
    height: HERO_AVATAR + HERO_RING * 2,
    borderRadius: HERO_AVATAR / 2 + HERO_RING,
    margin: -HERO_RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroSelf: {
    width: HERO_AVATAR,
    height: HERO_AVATAR,
    borderRadius: HERO_AVATAR / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAvatarText: { fontSize: 10, fontFamily: FONTS.sansSemiBold },
  heroPlus: {
    width: HERO_AVATAR,
    height: HERO_AVATAR,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroPlusOverlap: { marginLeft: -6 },
  heroPlusText: { fontSize: 16, fontFamily: FONTS.sans },
  // Linjehøydene er nettleserens «normal» for størrelsene i designet
  // (Fraunces 18: 18 + 5 = 23).
  heroTitle: { ...fraunces(500, 18, 23) },
  // Teksten under brekker over to linjer, med nettleserens `normal` for Inter
  // 12 (15) mellom dem (#2385).
  heroLine: { ...interLine(12, 15, { multiline: true }), fontFamily: FONTS.sans, opacity: 0.85 },
  heroButtons: { flexDirection: 'row', gap: 8 },

  requestCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  roundButton: {
    width: DECLINE_WIDTH,
    height: TAP,
    borderRadius: TAP / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundButtonText: { fontSize: 16, fontFamily: FONTS.sans },

  suggestionRow: { gap: 10, paddingHorizontal: 0 },
  // Designet: 150 pt innhold + 2 × 12 luft + 2 × 1 kant.
  suggestionCard: {
    width: 176,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  // Med stor skrift er et navn på ti bokstaver 220 bredt.
  suggestionCardWide: { width: 268 },
  suggestionName: { fontSize: 14, fontFamily: FONTS.sansSemiBold },
  // #2381: sirkelen og navnet i forslagskortet er én trykkflate, med 8 som kortets gap.
  suggestionLink: { gap: 8 },
  suggestionButton: { marginTop: 'auto' },
  // Pila står rett etter navnet (4 imellom); et langt navn kuttes, pila blir.
  nameWithArrow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  shrinkName: { flexShrink: 1 },
  personLink: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },

  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  // Nettleserens linje for 15 pt Inter, med luften over navnet (målt).
  name: { fontSize: 15, lineHeight: 19.5, fontFamily: FONTS.sansSemiBold },
  sub: { fontSize: 12, lineHeight: 14.5, fontFamily: FONTS.sans },

  dimmed: { opacity: 0.5 },
});
