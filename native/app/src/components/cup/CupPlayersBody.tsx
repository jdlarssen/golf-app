// #2752: spillerlista i en cup, det nettets Spillere-rom gir: hvem som er påmeldt,
// lenka å dele og hvem du kan legge til. Samme liste i veiviseren og på skjermen
// `cup_signup` åpner. Kandidatene er serverens (`getCupCandidatePlayers`), og det er
// serveren som sjekker dem. En startet cup har en låst liste.
//
// #3174 (`11-gjester`): radene viser lag og gruppe, og et trykk åpner arket der begge
// endres. Under står skjemaet for en gjest uten konto. Etter en ny gjest viser siden
// kvitteringen, lista og «Legg til gjest», så neste gjest er ett trykk unna.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Share, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import type { AppCupEnrolled, AppCupParticipantsView, CupGuestBody } from '../../../../../lib/cup/appCupSetupView';
import { PICKER_VISIBLE_ROWS, pickerRows } from '../../../../../lib/league/pickerRows';
import { addCupGuest, addCupParticipant, fetchCupParticipants, setCupParticipantRole } from '../../data/cupSetup';
import { useLatestLoad } from '../../lib/useLatestLoad';
import { useOnResume } from '../../lib/useOnResume';
import { useReadAloud } from '../../lib/useReadAloud';
import {
  GUEST_TEXT,
  guestAddedLine,
  hcpLine,
  participantFailureText,
  PLAYERS_TEXT,
  playerCountLine,
  SETUP_APP_TEXT,
  setupLoadFailureText,
} from '../../lib/cupSetupCopy';
import { placeChangedText, playerLine, ROLE_TEXT } from '../../lib/cupLineupCopy';
import { cupJoinUrl } from '../../lib/cupJoinUrl';
import { ROUND_START_TEXT, showAllLine } from '../../lib/leagueCopy';
import { FONTS, interLine, TAP, useTheme } from '../../theme';
import { ChevronIcon } from '../icons/Icons';
import { PickerMore, PickerNoMatch, PickerSearchField } from '../PickerSearch';
import { useEarlierGuests } from '../create/EarlierGuests';
import type { TypedGuest } from '../create/useTypedGuest';
import { CupGuestForm } from './CupGuestForm';
import {
  CupPlayerSheet,
  placeChangedByOther,
  placeLostTeam,
  placeSeen,
  placeSentWithoutAnswer,
  placeToSave,
  type PlaceDraft,
} from './CupPlayerSheet';
import { OutlinedButton, SectionLabel, text } from './round/parts';

/** Telefonens delingsark med lenka. Å lukke arket er ikke en feil. */
function shareLink(url: string | null) {
  if (!url) return;
  Share.share({ message: url }).catch((err: unknown) => {
    console.error('[CupPlayers] deling feilet', err);
  });
}

export function CupPlayersBody({
  cupId,
  notice,
  typedGuest,
  onName,
  onRemove,
}: {
  cupId: string;
  /** Kvitteringen fra skjermen over, når en spiller nettopp er fjernet. */
  notice: string | null;
  /** Gjesten som er skrevet, men ikke lagt til. Siden eier den, så «Ferdig» kan stoppe. */
  typedGuest: TypedGuest;
  /** Navnet på cupen, når lista er hentet. */
  onName?: (cupName: string) => void;
  onRemove: (player: AppCupEnrolled, cupName: string) => void;
}) {
  const { colors, ui } = useTheme();
  const [view, setView] = useState<AppCupParticipantsView | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // `busy` er først låst når den er tegnet. Til da stopper dette det samme trykket en
  // gang til, men ikke et trykk på en annen spiller.
  const sending = useRef(new Set<string>());
  const [error, setError] = useState<string | null>(null);
  // Arket for en spiller, og neiet det fikk. Neiet står i arket, der valget er.
  const [openId, setOpenId] = useState<string | null>(null);
  const [place, setPlace] = useState<PlaceDraft>({});
  const [placeError, setPlaceError] = useState<string | null>(null);
  useReadAloud(placeError);
  // Etter en ny gjest er skjemaet foldet bort (`11-gjester`), til «Legg til gjest».
  const [formOpen, setFormOpen] = useState(true);
  const earlierGuests = useEarlierGuests(`${failure} ${formOpen}`);
  // Etter et eget trykk her gjelder det trykket, ikke kvitteringen du kom tilbake med.
  // `undefined`: ikke noe trykk ennå. `null`: trykket ga ingen kvittering.
  const [ownReceipt, setOwnReceipt] = useState<string | null | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);

  const latest = useLatestLoad();
  const shown = useRef(false);
  const load = useCallback(async (woke = false) => {
    const token = latest.begin();
    const result = await fetchCupParticipants(cupId);
    if (!latest.isCurrent(token)) return result;
    if (result.ok) {
      shown.current = true;
      setView(result.view);
      setFailure(null);
    } else {
      const gone = result.reason === 'not_found' || result.reason === 'not_manager';
      // Våknet telefonen uten nett, står lista og det arrangøren holder på å skrive.
      if (woke && shown.current && !gone) return result;
      if (gone) {
        shown.current = false;
        setView(null);
      }
      setFailure(result.reason);
    }
    return result;
  }, [cupId, latest]);

  // En lagring som er i gang, henter lista selv etterpå.
  useOnResume(useCallback(() => (busy === null ? load(true) : undefined), [busy, load]));
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const name = view?.name;
  useEffect(() => {
    if (name) onName?.(name);
  }, [name, onName]);

  if (view === null && failure === null) {
    return (
      <View style={styles.center} testID="cup-players-loading">
        <ActivityIndicator color={colors.primary} />
        <Text style={ui.muted}>{SETUP_APP_TEXT.loading}</Text>
      </View>
    );
  }
  if (view === null) {
    const final = failure === 'not_found' || failure === 'not_manager';
    return (
      <View style={styles.center} testID="cup-players-failed">
        <Text style={[styles.failure, { color: final ? colors.text : colors.danger }]}>
          {setupLoadFailureText(failure ?? 'load_failed')}
        </Text>
        {final ? null : <RetryButton onPress={() => void load()} />}
      </View>
    );
  }

  const stale = failure !== null;
  const draft = view.status === 'draft';
  const open = draft && !stale;
  // Bare en runde kan lages på nytt. I andre cuper legger «Sett opp matchene» til flere.
  const matchesMade = open && view.usesGroups && view.matchesMade;
  const url = cupJoinUrl(view.shortId);
  const addable = pickerRows(view.candidates, {
    query: search,
    showAll,
    nameOf: (candidate) => candidate.name,
  });
  const receipt = ownReceipt === undefined ? notice : ownReceipt;
  const teamName = (team: 1 | 2 | null) => (team === 1 ? view.team1Name : team === 2 ? view.team2Name : null);
  // Uten nett står arket og gjesteskjemaet, så valget og det som er skrevet, ikke blir borte.
  const selected = draft ? (view.participants.find((player) => player.userId === openId) ?? null) : null;
  // Et nei på lag og gruppe står i arket. Er arket borte, fordi cupen er startet eller spilleren er fjernet, står det øverst.
  const topError = error ?? (selected ? null : placeError);

  const add = async (userId: string) => {
    if (sending.current.has(userId)) return;
    sending.current.add(userId);
    setBusy(userId);
    setError(null);
    setOwnReceipt(null);
    const result = await addCupParticipant(cupId, userId);
    if (result.ok) {
      setOwnReceipt(PLAYERS_TEXT.added);
      // Den du søkte etter, er lagt til. Står søket igjen, står det at ingen heter det.
      setSearch('');
    } else {
      setError(participantFailureText(result.reason, view.cap ?? 0));
    }
    await load();
    sending.current.delete(userId);
    setBusy(null);
  };

  /** Leser lista, legger valgene oppå raden slik den er nå, og lagrer. Gir setningen når det ikke gikk. */
  const sendPlace = async (userId: string): Promise<string | null> => {
    const now = await load();
    if (!now.ok) return participantFailureText(now.reason, view.cap ?? 0);
    const player = now.view.participants.find((one) => one.userId === userId);
    if (now.view.status !== 'draft') return participantFailureText('not_draft', 0);
    if (!player) return participantFailureText('not_participant', 0);
    if (placeLostTeam(player, place)) {
      setPlace({});
      return ROLE_TEXT.teamGone;
    }
    if (placeChangedByOther(player, place)) {
      setPlace((was) => placeSeen(player, was));
      return placeChangedText(player, teamName(player.teamNumber), now.view.usesGroups === true);
    }
    const result = await setCupParticipantRole(cupId, userId, placeToSave(player, place, now.view.usesGroups === true));
    if (result.ok) setOpenId(null);
    else setPlace(placeSentWithoutAnswer);
    await load();
    return result.ok ? null : participantFailureText(result.reason, view.cap ?? 0);
  };

  const savePlace = async (userId: string) => {
    setBusy(userId);
    setError(null);
    setPlaceError(null);
    setOwnReceipt(null);
    setPlaceError(await sendPlace(userId));
    setBusy(null);
  };

  const addGuest = async (guest: CupGuestBody, more: boolean): Promise<string | null> => {
    setBusy(GUEST_BUSY);
    setError(null);
    setOwnReceipt(null);
    const result = await addCupGuest(cupId, guest);
    if (result.ok) {
      // Sto gjesten på lista alt, gjelder laget og gruppa der.
      const seat = result.seat ?? guest;
      const team = teamName(seat.teamNumber);
      if (team) setOwnReceipt(guestAddedLine(guest.name, team, seat.groupNumber));
      if (!more) setFormOpen(false);
    }
    // Også etter et nei: mistet telefonen svaret, står gjesten kanskje på lista.
    await load();
    setBusy(null);
    if (result.ok) return null;
    // `network`: svaret kom aldri, og gjesten kan være lagret.
    return participantFailureText(result.reason === 'network' ? 'guest_add_failed' : result.reason, view.cap ?? 0);
  };

  return (
    <View testID="cup-players">
      {failure !== null ? (
        <>
          <Note text={setupLoadFailureText(failure)} testID="cup-players-stale" />
          <RetryButton onPress={() => void load()} />
        </>
      ) : null}
      {view.status !== 'draft' ? <Note text={SETUP_APP_TEXT.listLocked} testID="cup-players-locked" /> : null}
      {matchesMade ? <Note text={SETUP_APP_TEXT.matchesMade} testID="cup-players-matches-made" /> : null}
      {receipt ? <Note text={receipt} testID="cup-players-notice" /> : null}
      {topError ? (
        <Text style={[styles.error, { color: colors.danger }]} testID="cup-players-error">
          {topError}
        </Text>
      ) : null}

      {view.participants.length === 0 ? (
        <Note text={PLAYERS_TEXT.empty} testID="cup-players-empty" />
      ) : (
        <View testID="cup-players-count">
          {/* Taket står først når det er nådd. Tegningen har bare antallet. */}
          <SectionLabel first={!receipt && !matchesMade}>
            {playerCountLine(view.participants.length, view.cap !== null && view.participants.length >= view.cap ? view.cap : null)}
          </SectionLabel>
        </View>
      )}
      <View style={styles.list}>
        {view.participants.map((player) => (
          <PlayerRow
            key={player.userId}
            player={player}
            teamName={teamName(player.teamNumber)}
            showGroup={view.usesGroups === true}
            onPress={
              open && busy === null
                ? () => {
                    // Et ark som åpnes mens tastaturet er oppe, løftes ikke over det.
                    Keyboard.dismiss();
                    setPlaceError(null);
                    setPlace({});
                    setOpenId(player.userId);
                  }
                : undefined
            }
          />
        ))}
      </View>

      {draft && formOpen ? (
        <CupGuestForm
          typed={typedGuest}
          members={view.participants}
          team1Name={view.team1Name}
          team2Name={view.team2Name}
          usesGroups={view.usesGroups === true}
          busy={busy !== null}
          locked={stale}
          earlierGuests={earlierGuests}
          onRetry={() => void load()}
          onAdd={addGuest}
        />
      ) : null}
      {open && !formOpen ? (
        <OutlinedButton
          label={GUEST_TEXT.add}
          disabled={busy !== null}
          onPress={() => {
            setOwnReceipt(null);
            setFormOpen(true);
          }}
          style={styles.again}
          testID="cup-guest-again"
        />
      ) : null}

      {open && url ? (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="cup-share">
          <Text style={[text.t18, { color: colors.text }]} accessibilityRole="header">
            {PLAYERS_TEXT.shareHeading}
          </Text>
          <Text style={[text.p13, styles.shareHelper, { color: colors.muted }]}>{PLAYERS_TEXT.shareHelper}</Text>
          <OutlinedButton label={SETUP_APP_TEXT.share} onPress={() => shareLink(url)} testID="cup-share-button" />
        </View>
      ) : null}

      {open ? (
        <>
          <SectionLabel>{PLAYERS_TEXT.addHeading}</SectionLabel>
          {view.candidates.length === 0 ? (
            <Note
              text={view.participants.length > 0 ? PLAYERS_TEXT.allAdded : PLAYERS_TEXT.emptyCandidates}
              testID="cup-players-no-candidates"
            />
          ) : null}
          {view.candidates.length > PICKER_VISIBLE_ROWS ? (
            <PickerSearchField
              value={search}
              onChange={setSearch}
              label={ROUND_START_TEXT.searchPlaceholder}
              placeholder={ROUND_START_TEXT.searchPlaceholder}
              testID="cup-players-search"
            />
          ) : null}
          {addable.rows.map((candidate) => (
            <View
              key={candidate.userId}
              style={[styles.row, styles.candidate, { backgroundColor: colors.surface, borderColor: colors.border }]}
              testID={`cup-candidate-${candidate.userId}`}
            >
              <View style={styles.text}>
                <Text style={[text.t15, { color: colors.text }]}>{candidate.name}</Text>
                <Text style={[text.p12, { color: colors.muted }]}>
                  {candidate.pending ? PLAYERS_TEXT.pendingBadge : hcpLine(candidate.hcpIndex)}
                </Text>
              </View>
              {candidate.pending ? null : (
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel={`${PLAYERS_TEXT.add}: ${candidate.name}`}
                  disabled={busy !== null}
                  onPress={() => void add(candidate.userId)}
                  style={styles.link}
                  testID={`cup-candidate-add-${candidate.userId}`}
                >
                  <Text style={[styles.linkText, { color: colors.primary }]}>{PLAYERS_TEXT.add}</Text>
                </Tap>
              )}
            </View>
          ))}
          {addable.searching && addable.total === 0 ? (
            <PickerNoMatch text={ROUND_START_TEXT.noMatch} testID="cup-players-no-match" />
          ) : null}
          {addable.canExpand ? (
            <PickerMore
              label={showAll ? ROUND_START_TEXT.showFewer : showAllLine(addable.total)}
              expanded={showAll}
              onPress={() => setShowAll((value) => !value)}
              testID="cup-players-show-all"
            />
          ) : null}
        </>
      ) : null}

      {selected ? (
        <CupPlayerSheet
          player={selected}
          draft={place}
          others={view.participants.filter((player) => player.userId !== selected.userId)}
          team1Name={view.team1Name}
          team2Name={view.team2Name}
          usesGroups={view.usesGroups === true}
          busy={busy !== null}
          error={placeError}
          onChange={(next) => {
            // Det som sendes, er valgt før trykket. Et valg nå ville blitt borte når arket lukkes.
            if (busy !== null) return;
            setPlace(next);
            setPlaceError(null);
          }}
          onSave={() => void savePlace(selected.userId)}
          onRemove={() => {
            setOpenId(null);
            setPlaceError(null);
            // Kvitteringen gjelder det du gjorde sist, og det er snart fjerningen.
            setOwnReceipt(undefined);
            setError(null);
            onRemove(selected, view.name);
          }}
          onClose={() => {
            setOpenId(null);
            setPlaceError(null);
          }}
        />
      ) : null}
    </View>
  );
}

/** Navnet, «Gjest», og «HCP 10,9 · Furu · gruppe 1». Et trykk åpner arket mens lista er åpen. */
function PlayerRow({
  player,
  teamName,
  showGroup,
  onPress,
}: {
  player: AppCupEnrolled;
  teamName: string | null;
  showGroup: boolean;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const line = playerLine(player, teamName, showGroup);
  return (
    <Tap
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[player.name, player.isGuest ? GUEST_TEXT.badge : null, line].filter(Boolean).join(', ')}
      disabled={!onPress}
      onPress={onPress}
      style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={`cup-player-${player.userId}`}
    >
      <View style={styles.text}>
        <View style={styles.nameRow}>
          <Text style={[text.t15, styles.shrink, { color: colors.text }]}>{player.name}</Text>
          {player.isGuest ? (
            <View style={[styles.tag, { borderColor: colors.border }]}>
              <Text style={[styles.tagText, { color: colors.muted }]}>{GUEST_TEXT.badge}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[text.p12, { color: colors.muted }]}>{line}</Text>
      </View>
      {onPress ? <ChevronIcon direction="right" color={colors.primary} size={16} strokeWidth={2} /> : null}
    </Tap>
  );
}

function RetryButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.retry, { borderColor: colors.primary }]}
      testID="cup-players-retry"
    >
      <Text style={[styles.retryText, { color: colors.primary }]}>{SETUP_APP_TEXT.retry}</Text>
    </Tap>
  );
}

function Note({ text: children, testID }: { text: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.note, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={testID}
    >
      <Text style={[text.p14, { color: colors.text }]}>{children}</Text>
    </View>
  );
}

/** `busy` mens gjesten lagres. Ingen spiller har denne id-en. */
const GUEST_BUSY = 'guest';

const styles = StyleSheet.create({
  center: { paddingVertical: 24, alignItems: 'center', gap: 10 },
  // `11-gjester`: `.info`, 10 pt under det som står over.
  note: { borderWidth: 1, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 12, marginTop: 10 },
  list: { gap: 8 },
  error: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans, paddingTop: 4 },
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  candidate: { marginBottom: 8 },
  text: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  shrink: { flexShrink: 1 },
  tag: { borderWidth: 1, borderRadius: 99, paddingVertical: 1, paddingHorizontal: 8 },
  tagText: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  again: { marginTop: 14 },
  link: { minHeight: TAP, justifyContent: 'center' },
  linkText: { fontSize: 13, fontFamily: FONTS.sansMedium, textDecorationLine: 'underline' },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 16 },
  shareHelper: { marginTop: 2, marginBottom: 12 },
  failure: { ...interLine(15, 21, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
  retry: { minHeight: TAP, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, borderWidth: 1, borderRadius: 22 },
  retryText: { fontSize: 15, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
