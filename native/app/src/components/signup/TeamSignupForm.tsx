// native/app/src/components/signup/TeamSignupForm.tsx
// #2840: lagskjemaet i appen. Du er kapteinen og velger vennene som skal være med.
//
// Tegningen v3.1, flate 1 (bevissiden til PR-en, lys og natt), er fasiten:
//  - Lagnavnet er overskriften, med forslaget fra ruta («Martins lag»). Et trykk gjør
//    det til et felt med teller. Er navnet for kort eller for langt, står feilen
//    under, og «Ferdig» gjør ingenting. Regelen er `validateTeamName`, den samme
//    nettsiden bruker (`lib/games/teamName.ts`).
//  - Oppstillingen: du med kapteinsmerket, så de ledige plassene. Vennene du trykker
//    på, fyller plassene fra venstre, og et trykk på en venn i oppstillingen tar
//    vennen ut (`lib/teamLineup.ts`).
//  - Søket og «Legg til venn» ved siden av, alltid, også når laget er fullt, når søket
//    ikke treffer og når lista er lang (eieren: «legg til en venn må alltid være
//    mulig»). Knappen åpner arket med QR-koden og delelenka.
//  - Én liste med vennene. Venner som alt er i runden, er bleke og kan ikke velges.
//    Er laget fullt, blir resten bleke.
//  - Knappen nederst teller ned, «Velg 3 til», og blir «Meld på <lagnavn>».
//  - Bevegelsen: skiva glir fra raden opp til plassen på et kvart sekund, og telefonen
//    gir et lite dunk når den lander. Med redusert bevegelse står den der med en gang.
//
// Bare venner kan være på laget (kontrakt v3, endring 1). Vennene kommer fra
// `/api/friends`, og hvem som alt er i runden fra påmeldingsvisningen. Ruta sjekker
// begge deler på nytt, så skjemaet er ikke porten.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Keyboard,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollView,
} from 'react-native';
import { Tap } from '../Tap';
import type { AppRoundInviteView, AppTeamSignupForm } from '../../../../../lib/games/appRoundInviteView';
import { TEAM_NAME_MAX } from '../../../../../lib/games/registration';
import { validateTeamName } from '../../../../../lib/games/teamName';
import { containsBlockedWord } from '../../../../../lib/moderation/blockedWords';
import { pickerRows } from '../../../../../lib/league/pickerRows';
import { nameInitials } from '../../../../../lib/names/initials';
import { registerTeam, type TeamSignupResult } from '../../data/roundInvite';
import { landingTap } from '../../lib/haptics';
import { ROUND_START_TEXT, showAllLine } from '../../lib/leagueCopy';
import { ROUND_INVITE_TEXT } from '../../lib/roundInviteCopy';
import {
  emptySlots,
  openSlotCount,
  pickedIds,
  placeInSlots,
  removeFromSlots,
  type TeamSlots,
} from '../../lib/teamLineup';
import {
  TEAM_SIGNUP_TEXT,
  type TeamSignupFailureWithText,
  describeTeamNameError,
  describeTeamSignupFailure,
  firstName,
  friendTeamLine,
  isRetryableTeamFailure,
  nameCounter,
  noHitLine,
  pickMoreLabel,
  removeFromTeamLabel,
  submitTeamLabel,
  takenFriendLine,
  teamFormMeta,
} from '../../lib/teamSignupCopy';
import { useReadAloud } from '../../lib/useReadAloud';
import { useStackedText } from '../../lib/useStackedText';
import { useFixedBar } from '../FixedBar';
import { KEYBOARD_SCROLL_PROPS, SearchScrollView, useBottomInsetUnlessKeyboard } from '../KeyboardInset';
import { RowEnd } from '../LineText';
import { PickerMore } from '../PickerSearch';
import { BlyantIcon } from '../icons/Icons';
import { CTA_TEXT_CAP, FONTS, PILL, TAP, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../../theme';
import {
  AddFriendSheet,
  FriendRow,
  FriendSearchBar,
  FriendsStatus,
  NoFriends,
  friendListStyle,
  useFriends,
} from './FriendPicker';
import { Dock, DockButton, Lineup, LineupCell, TeamDisc, teamStyles, useOwnName } from './TeamParts';

/** Glidet fra raden til plassen: et kvart sekund (tegningen). */
const GLIDE_MS = 250;
/** Måles ikke skivene innen dette, lander vennen uten glid. */
const MEASURE_TIMEOUT_MS = 100;

/** Laget som ble sendt, til «Laget er sendt til arrangøren». */
export type SentTeam = {
  teamName: string;
  rows: { userId: string; name: string; result: Extract<TeamSignupResult, { status: 'team_registered' }>['slotResults'][number] }[];
};

type Box = { x: number; y: number; width: number; height: number };
type Flight = { id: string; index: number; dx: number; dy: number; left: number; top: number };

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (alive) setReduced(value);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

/** Hvor en skive står i vinduet, eller `null` når den ikke kan måles. */
function measure(node: View | null | undefined): Promise<Box | null> {
  return new Promise((resolve) => {
    if (!node || typeof node.measureInWindow !== 'function') {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => resolve(null), MEASURE_TIMEOUT_MS);
    node.measureInWindow((x, y, width, height) => {
      clearTimeout(timer);
      resolve(width > 0 && height > 0 ? { x, y, width, height } : null);
    });
  });
}

export function TeamSignupForm({
  shortId,
  view,
  form,
  onRegistered,
  onStale,
}: {
  shortId: string;
  view: Pick<AppRoundInviteView, 'round' | 'seats'>;
  form: AppTeamSignupForm;
  /** Laget er sendt. Ruta har svart `team_registered`. */
  onRegistered: (joinEffect: 'instant' | 'approval', sent: SentTeam) => void;
  /** Runden er ikke lenger slik skjemaet tror: spør på nytt (`game_full` gir `true`). */
  onStale: (afterFull: boolean) => void;
}) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  const bottomInset = useBottomInsetUnlessKeyboard();
  const reducedMotion = useReducedMotion();
  const self = useOwnName();

  const [teamName, setTeamName] = useState(form.suggestedName);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(form.suggestedName);
  const [slots, setSlots] = useState<TeamSlots>(() => emptySlots(form.teamSize));
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const { friends, reload: reloadFriends, retry: retryFriends } = useFriends();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // Et nytt objekt hver gang: samme avslag to ganger på rad er også nytt for siden.
  const [error, setError] = useState<{ reason: TeamSignupFailureWithText } | null>(null);
  const scroll = useRef<ScrollView>(null);
  const bar = useFixedBar(scroll, error);
  useReadAloud(error ? describeTeamSignupFailure(error.reason) : null);
  const barFixed = bar.fixed;
  const [flight, setFlight] = useState<Flight | null>(null);
  const sending = useRef(false);
  const alive = useRef(true);
  const flightToken = useRef(0);
  // Ikke en ref: verdien leses i render (interpolasjonene under).
  const [progress] = useState(() => new Animated.Value(1));
  const rootRef = useRef<View>(null);
  const slotRefs = useRef<(View | null)[]>([]);
  const rowDiscRefs = useRef(new Map<string, View | null>());

  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const unavailable = useMemo(() => new Set(form.unavailableFriendIds), [form.unavailableFriendIds]);
  const friendList = useMemo(() => (friends.state === 'ready' ? friends.friends : []), [friends]);
  const friendsById = useMemo(() => new Map(friendList.map((f) => [f.id, f])), [friendList]);
  const open = openSlotCount(slots);
  const picked = useMemo(() => new Set(pickedIds(slots)), [slots]);
  const nameError = editing ? validateTeamName(draft) : null;

  const rows = useMemo(
    () =>
      pickerRows(
        friendList.map((friend) => ({ userId: friend.id, friend })),
        { query, showAll, nameOf: (row) => row.friend.name, keepIds: picked },
      ),
    [friendList, picked, query, showAll],
  );

  const land = useCallback(() => {
    setFlight(null);
    landingTap();
  }, []);

  const pick = useCallback(
    (friendId: string) => {
      const placed = placeInSlots(slots, friendId);
      if (!placed) return;
      setSlots(placed.slots);
      setError(null);
      const token = ++flightToken.current;
      if (reducedMotion) {
        landingTap();
        return;
      }
      void Promise.all([
        measure(rootRef.current),
        measure(rowDiscRefs.current.get(friendId)),
        measure(slotRefs.current[placed.index]),
      ]).then(([root, from, to]) => {
        if (!alive.current || token !== flightToken.current) return;
        if (!root || !from || !to) {
          landingTap();
          return;
        }
        progress.stopAnimation();
        progress.setValue(0);
        setFlight({
          id: friendId,
          index: placed.index,
          dx: from.x + from.width / 2 - (to.x + to.width / 2),
          dy: from.y + from.height / 2 - (to.y + to.height / 2),
          left: to.x - root.x,
          top: to.y - root.y,
        });
        Animated.timing(progress, {
          toValue: 1,
          duration: GLIDE_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start(() => {
          if (alive.current && token === flightToken.current) land();
        });
      });
    },
    [land, progress, reducedMotion, slots],
  );

  const unpick = useCallback((friendId: string) => {
    setSlots((current) => removeFromSlots(current, friendId));
    setFlight((current) => (current?.id === friendId ? null : current));
    setError(null);
  }, []);

  const finishEditing = useCallback(() => {
    if (validateTeamName(draft) !== null) return;
    setTeamName(draft.trim());
    setEditing(false);
  }, [draft]);

  const closeSheet = useCallback(() => {
    setSheetOpen(false);
    reloadFriends();
  }, [reloadFriends]);

  const submit = useCallback(async () => {
    if (sending.current || open > 0) return;
    // The room under a held search goes with the keyboard: go to the end of the page without it.
    if (!barFixed) Keyboard.dismiss();
    // The name field may still be open: send what is typed, not the name from
    // before. An invalid draft stops here, and the field already says why.
    let name = teamName;
    if (editing) {
      if (validateTeamName(draft) !== null) return;
      name = draft.trim();
      setTeamName(name);
      setEditing(false);
    }
    // #3019: ordfilteret før sendingen. Linja står der sendingens feil står, og er
    // tegning 14 sin form («Lagnavnet har et ord …»), som databasens nei.
    if (containsBlockedWord(name)) {
      setError({ reason: 'blocked_word' });
      return;
    }
    sending.current = true;
    setBusy(true);
    setError(null);
    const memberIds = pickedIds(slots);
    const result = await registerTeam(shortId, name, memberIds);
    sending.current = false;
    if (!alive.current) return;
    setBusy(false);
    if (result.ok) {
      if (result.status !== 'team_registered') return;
      onRegistered(result.joinEffect, {
        teamName: name,
        rows: result.slotResults.map((slot) => ({
          userId: slot.userId,
          name: slot.name ?? friendsById.get(slot.userId)?.name ?? '',
          result: slot,
        })),
      });
      return;
    }
    switch (result.reason) {
      case 'game_full':
        // Står skjemaet også etter ny henting (tellingen feilet, eller en plass
        // ble ledig igjen), skal trykket ikke ende i ingenting.
        setError({ reason: 'game_full' });
        onStale(true);
        return;
      case 'game_locked':
      case 'signup_closed':
      case 'not_found':
        onStale(false);
        return;
      default:
        setError({ reason: result.reason });
    }
  }, [barFixed, draft, editing, friendsById, onRegistered, onStale, open, shortId, slots, teamName]);

  const retryable = error !== null && isRetryableTeamFailure(error.reason);
  const selfLabel = nameInitials(self.name);

  const dock = (
    <Dock bottomInset={bottomInset} onLayout={bar.onBarLayout}>
      {error ? (
        <Text style={[styles.dockError, { color: colors.danger }]} testID="team-form-error">
          {describeTeamSignupFailure(error.reason)}
        </Text>
      ) : null}
      {open > 0 ? (
        <DockButton label={pickMoreLabel(open)} variant="wait" testID="team-form-submit" />
      ) : (
        <DockButton
          label={busy ? TEAM_SIGNUP_TEXT.submitting : retryable ? ROUND_INVITE_TEXT.retry : submitTeamLabel(teamName)}
          variant="primary"
          busy={busy}
          onPress={() => void submit()}
          testID="team-form-submit"
        />
      )}
    </Dock>
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]} ref={rootRef} testID="team-form" onLayout={bar.onAreaLayout}>
      <SearchScrollView
        ref={scroll}
        {...KEYBOARD_SCROLL_PROPS}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        testID="team-form-scroll"
      >
        {editing ? (
          <>
            <View style={[styles.edit, stacked && styles.editStacked, { backgroundColor: colors.surface2 }]}>
              <TextInput
                maxFontSizeMultiplier={TITLE_TEXT_CAP}
                value={draft}
                onChangeText={setDraft}
                autoFocus
                accessibilityLabel={TEAM_SIGNUP_TEXT.nameField}
                returnKeyType="done"
                onSubmitEditing={finishEditing}
                // Leaving the field keeps a valid name, also without «Ferdig».
                onBlur={finishEditing}
                selectionColor={colors.primary}
                style={[styles.editInput, stacked ? null : styles.editInputBeside, { color: colors.text }]}
                testID="team-form-name-input"
              />
              <RowEnd gap={8}>
                <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={[styles.counter, { color: colors.muted }]} testID="team-form-name-count">
                  {nameCounter(draft.trim().length, TEAM_NAME_MAX)}
                </Text>
                <Tap
                  accessibilityRole="button"
                  accessibilityState={{ disabled: nameError !== null }}
                  onPress={finishEditing}
                  style={[styles.done, { backgroundColor: colors.primary }]}
                  testID="team-form-name-done"
                >
                  <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={[styles.doneText, { color: colors.onPrimary }]}>{TEAM_SIGNUP_TEXT.done}</Text>
                </Tap>
              </RowEnd>
            </View>
            {nameError ? (
              <Text style={[styles.error, { color: colors.danger }]} testID="team-form-name-error">
                {describeTeamNameError(nameError)}
              </Text>
            ) : null}
          </>
        ) : (
          <Tap
            accessibilityRole="button"
            accessibilityLabel={`${teamName}. ${TEAM_SIGNUP_TEXT.editName}`}
            onPress={() => {
              setDraft(teamName);
              setEditing(true);
            }}
            style={styles.name}
            testID="team-form-name"
          >
            <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[teamStyles.heading, styles.nameText, { color: colors.text }]} accessibilityRole="header">
              {teamName}
            </Text>
            <BlyantIcon color={colors.muted} />
          </Tap>
        )}
        <Text
          style={[teamStyles.meta, styles.meta, editing ? styles.metaAfterEdit : null, { color: colors.muted }]}
          testID="team-form-meta"
        >
          {teamFormMeta(view)}
        </Text>

        <Lineup testID="team-form-lineup">
          {[
            <LineupCell key="self" name={TEAM_SIGNUP_TEXT.you} accessibilityLabel={TEAM_SIGNUP_TEXT.selfCaptain} testID="team-form-self">
              <TeamDisc kind="me" label={selfLabel} size="lg" captain ground={colors.bg} />
            </LineupCell>,
            ...slots.map((id, index) => {
              const friend = id ? friendsById.get(id) : undefined;
              if (!id) {
                return (
                  <LineupCell key={`slot-${index}`} name={TEAM_SIGNUP_TEXT.free} muted accessibilityLabel={TEAM_SIGNUP_TEXT.freeSlot} testID={`team-form-slot-${index}`}>
                    <TeamDisc kind="empty" label="+" size="lg" ground={colors.bg} ref={(node) => { slotRefs.current[index] = node; }} />
                  </LineupCell>
                );
              }
              const name = friend?.name ?? '';
              return (
                <LineupCell
                  key={`slot-${index}`}
                  name={firstName(name)}
                  onPress={() => unpick(id)}
                  accessibilityLabel={removeFromTeamLabel(name)}
                  testID={`team-form-slot-${index}`}
                >
                  <View style={flight?.index === index ? styles.hidden : null}>
                    <TeamDisc kind="other" label={nameInitials(name)} size="lg" ground={colors.bg} ref={(node) => { slotRefs.current[index] = node; }} />
                  </View>
                </LineupCell>
              );
            }),
          ]}
        </Lineup>

        {editing ? null : friends.state === 'ready' && friends.friends.length === 0 ? (
          <NoFriends onAddFriend={() => setSheetOpen(true)} idPrefix="team-form" />
        ) : (
          <>
            <FriendSearchBar query={query} onQuery={setQuery} onAddFriend={() => setSheetOpen(true)} idPrefix="team-form" />

            {friends.state !== 'ready' ? (
              <FriendsStatus friends={friends} onRetry={retryFriends} idPrefix="team-form" />
            ) : rows.total === 0 ? (
              <Text style={[friendListStyle.emptyLine, { color: colors.muted }]} testID="team-form-no-hit">
                {noHitLine(query)}
              </Text>
            ) : (
              <>
                <View style={[friendListStyle.list, { backgroundColor: colors.surface }]} testID="team-form-friends">
                  {rows.rows.map(({ friend }) => {
                    const selected = picked.has(friend.id);
                    const taken = unavailable.has(friend.id);
                    return (
                      <FriendRow
                        key={friend.id}
                        friend={friend}
                        line={taken ? takenFriendLine(friend.id, form.inRoundFriendIds) : friendTeamLine(friend)}
                        selected={selected}
                        disabled={taken || (!selected && open === 0)}
                        onPress={() => (selected ? unpick(friend.id) : pick(friend.id))}
                        idPrefix="team-form"
                        discRef={(node) => {
                          rowDiscRefs.current.set(friend.id, node);
                        }}
                      />
                    );
                  })}
                </View>
                {rows.canExpand ? (
                  <View style={friendListStyle.more}>
                    <PickerMore
                      label={showAll ? ROUND_START_TEXT.showFewer : showAllLine(rows.total)}
                      expanded={showAll}
                      onPress={() => setShowAll((value) => !value)}
                      testID="team-form-show-all"
                    />
                  </View>
                ) : null}
              </>
            )}
          </>
        )}
        {bar.fixed ? null : dock}
      </SearchScrollView>

      {bar.fixed ? dock : null}

      {flight ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.flight,
            {
              left: flight.left,
              top: flight.top,
              transform: [
                { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [flight.dx, 0] }) },
                { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [flight.dy, 0] }) },
                { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [40 / 60, 1] }) },
              ],
            },
          ]}
          testID="team-form-flight"
        >
          <TeamDisc
            kind="other"
            label={nameInitials(friendsById.get(flight.id)?.name ?? '')}
            size="lg"
            selected
            ground={colors.bg}
          />
        </Animated.View>
      ) : null}

      <AddFriendSheet
        visible={sheetOpen}
        friendCode={friends.state === 'ready' ? friends.friendCode : null}
        onClose={closeSheet}
      />
    </View>
  );
}

const EDIT_LINE = fraunces(500, 24, 28.8);

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingBottom: 20 },
  // `.tname`: 6 over, 20 fra kanten, 8 mellom navnet og blyanten, minst 44 høy.
  name: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: TAP, paddingTop: 6, paddingHorizontal: 20 },
  nameText: { flexShrink: 1 },
  meta: { paddingTop: 2, paddingHorizontal: 20 },
  metaAfterEdit: { paddingTop: 8 },
  // `.edit`: 6 over, 16 fra kanten, 4/6/4/14 inni, 14 i hjørnene, minst 56 høy.
  edit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 56,
    marginTop: 6,
    marginHorizontal: 16,
    paddingVertical: 4,
    paddingLeft: 14,
    paddingRight: 6,
    borderRadius: 14,
  },
  // Med stor skrift: feltet på egen linje, telleren og «Ferdig» under (#3044).
  editStacked: { flexDirection: 'column', alignItems: 'stretch', paddingVertical: 8 },
  editInputBeside: { flex: 1 },
  editInput: { fontSize: 24, fontFamily: EDIT_LINE.fontFamily, paddingVertical: 0 },
  counter: { fontSize: 13, fontFamily: FONTS.sans, fontVariant: ['tabular-nums'] },
  done: { minHeight: TAP, paddingVertical: 8, paddingHorizontal: 14, borderRadius: PILL, justifyContent: 'center' },
  doneText: { fontSize: 14, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  error: { ...interLine(13, 16, { multiline: true }), fontFamily: FONTS.sans, paddingTop: 6, paddingHorizontal: 20 },
  dockError: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
  hidden: { opacity: 0 },
  flight: { position: 'absolute', width: 60, height: 60 },
});
