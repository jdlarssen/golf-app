// #2752: registrering av sidepoeng, det nettets `SideAwardsPanel` gir etter runden.
// Vinner per plass, eller «Ingen kvalifiserte», og et tall per lag for GIR. Virker
// også etter at cupen er avsluttet, og da regner serveren vinneren på nytt. Alt
// krever nett, og reglene bor i kjernen (`lib/cup/sideAwardCore.ts`).
//
// #2283 (tegning V3): under hver kåring står det kampene har meldt inn, som tekst:
// valgene og tellerne står tomme til arrangøren selv fyller dem. Rapporten kommer
// med `fetchCupManage` (`sideReports`); en tjener som ikke har den, gir ingen bokser.
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Tap } from '../components/Tap';
import type { AppCupManageView, AppCupSideAward } from '../../../../lib/cup/appCupManageView';
import { girReportsFor, slotReportsFor, type CupGirReport, type CupSlotReports } from '../../../../lib/cup/cupSideReports';
import { PICKER_VISIBLE_ROWS, pickerRows } from '../../../../lib/league/pickerRows';
import { CupOption } from '../components/cup/CupOption';
import { GirReportsBox, SlotReportsBox } from '../components/cup/CupReportedBoxes';
import { KEYBOARD_SCROLL_PROPS, useBottomInsetUnlessKeyboard } from '../components/KeyboardInset';
import { PickerMore, PickerNoMatch, PickerSearchField } from '../components/PickerSearch';
import { fetchCupManage, registerGirCounts, registerSideAwardWinner } from '../data/cupManage';
import {
  FINISH_APP_TEXT,
  MANAGE_APP_TEXT,
  SIDE_AWARD_TEXT,
  manageLoadFailureText,
  sideAwardFailureText,
  sideAwardTitle,
} from '../lib/cupManageCopy';
import { formatMessage } from '../lib/kavalkadeCopy';
import { ROUND_START_TEXT, showAllLine } from '../lib/leagueCopy';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useOnReturn } from '../lib/useOnReturn';
import { useReadAloud } from '../lib/useReadAloud';
import type { ScreenProps } from '../navigation';
import { FONTS, fraunces, interLine, TAP, useTheme } from '../theme';

type Candidate = { userId: string; name: string; teamName: string };
type WinnerAward = Extract<AppCupSideAward, { kind: 'ctp' | 'ld' }>;
type GirAward = Extract<AppCupSideAward, { kind: 'gir' }>;
type AwardNow = { ok: true; award: AppCupSideAward | undefined } | { ok: false; reason: string };

/** «Ingen kvalifiserte». Kan aldri kollidere med en uuid, som på nettet. */
const NONE = 'none';

const winnerOf = (award: WinnerAward) => (award.noWinner ? NONE : (award.winnerUserId ?? ''));
const countText = (count: number | null) => (count === null ? '' : String(count));

/**
 * Det arrangøren har valgt eller skrevet, men ikke lagret. `known` er det serveren kan ha uten at
 * en annen har endret noe: verdien da valget ble gjort, og det du selv har sendt uten å få svar.
 */
type Draft = { value: string; known: string[] };
const draftOf = (was: Draft | null | undefined, value: string, stored: string): Draft => ({
  value,
  known: was?.known ?? [stored],
});
const sentWithoutAnswer = (was: Draft | null | undefined): Draft | null =>
  was ? { ...was, known: [...was.known, was.value] } : null;
/** Har en annen registrert noe annet enn det som står her? */
const changedByOther = (now: string, shown: string, draft: Draft | null | undefined) =>
  now !== shown && !(draft?.known ?? []).includes(now);

export function CupSideAwards({ route }: ScreenProps<'CupSideAwards'>) {
  const { colors, ui } = useTheme();
  const bottomInset = useBottomInsetUnlessKeyboard();
  const { cupId } = route.params;
  const [view, setView] = useState<AppCupManageView | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const latest = useLatestLoad();
  const load = useCallback(async () => {
    const token = latest.begin();
    const result = await fetchCupManage(cupId);
    if (!latest.isCurrent(token)) return;
    if (result.ok) {
      setView(result.view);
      setFailure(null);
    } else {
      if (result.reason === 'not_found' || result.reason === 'not_manager') setView(null);
      setFailure(result.reason);
    }
  }, [cupId, latest]);

  useOnReturn(load);

  /** Kåringen slik den står på serveren nå, lest rett før den skrives. */
  const readNow = async (awardId: string): Promise<AwardNow> => {
    const token = latest.begin();
    const result = await fetchCupManage(cupId);
    if (!result.ok) return { ok: false, reason: result.reason };
    if (latest.isCurrent(token)) {
      setView(result.view);
      setFailure(null);
    }
    return { ok: true, award: result.view.sideAwards.find((award) => award.id === awardId) };
  };

  /** Lagret på serveren: kortet viser det med en gang, også når hentingen etterpå feiler. */
  const onSaved = (award: AppCupSideAward) => {
    setView((was) => was && { ...was, sideAwards: was.sideAwards.map((old) => (old.id === award.id ? award : old)) });
    void load();
  };

  if (view === null && failure === null) {
    return (
      <View style={ui.centered} testID="cup-side-awards-loading">
        <ActivityIndicator color={colors.primary} />
        <Text style={ui.muted}>{MANAGE_APP_TEXT.loading}</Text>
      </View>
    );
  }
  if (view === null) {
    const final = failure === 'not_found' || failure === 'not_manager';
    return (
      <View style={ui.centered} testID="cup-side-awards-failed">
        <Text style={[styles.failure, { color: final ? colors.text : colors.danger }]}>
          {manageLoadFailureText(failure ?? 'load_failed')}
        </Text>
        {final ? null : (
          <Tap
            onPress={() => void load()}
            accessibilityRole="button"
            style={[styles.retry, { borderColor: colors.primary }]}
            testID="cup-side-awards-retry"
          >
            <Text style={[styles.retryText, { color: colors.primary }]}>{MANAGE_APP_TEXT.retry}</Text>
          </Tap>
        )}
      </View>
    );
  }

  const stale = failure !== null;
  const candidates: Candidate[] = view.players.map((player) => ({
    userId: player.userId,
    name: player.name,
    teamName: player.team === 1 ? view.team1Name : view.team2Name,
  }));

  return (
    <ScrollView
      {...KEYBOARD_SCROLL_PROPS}
      contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: bottomInset + 24 }]}
      testID="cup-side-awards-screen"
    >
      <View style={styles.head}>
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header" testID="cup-side-awards-name">
          {view.name}
        </Text>
      </View>

      {stale ? <Note text={FINISH_APP_TEXT.stale} testID="cup-side-awards-stale" /> : null}
      {view.status === 'finished' ? (
        <Note text={SIDE_AWARD_TEXT.finishedHint} testID="cup-side-awards-finished" />
      ) : null}
      {view.sideAwards.length === 0 ? <Note text={SIDE_AWARD_TEXT.empty} testID="cup-side-awards-empty" /> : null}

      {view.sideAwards.map((award) =>
        award.kind === 'gir' ? (
          <GirCard
            key={award.id}
            cupId={cupId}
            award={award}
            team1Name={view.team1Name}
            team2Name={view.team2Name}
            reports={girReportsFor(view.sideReports, award.holeNumber)}
            readNow={readNow}
            onSaved={onSaved}
          />
        ) : (
          <WinnerCard
            key={award.id}
            cupId={cupId}
            award={award}
            candidates={candidates}
            reports={slotReportsFor(view.sideReports, award.kind, award.holeNumber)}
            readNow={readNow}
            onSaved={onSaved}
          />
        ),
      )}
    </ScrollView>
  );
}

function WinnerCard({
  cupId,
  award,
  candidates,
  reports,
  readNow,
  onSaved,
}: {
  cupId: string;
  award: WinnerAward;
  candidates: readonly Candidate[];
  reports: CupSlotReports | 'failed' | null;
  readNow: (awardId: string) => Promise<AwardNow>;
  onSaved: (award: AppCupSideAward) => void;
}) {
  const { colors, ui } = useTheme();
  // Bare det arrangøren har valgt selv. Ellers følger kortet serveren.
  const [draft, setDraft] = useState<Draft | null>(null);
  const choice = draft?.value ?? winnerOf(award);
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  // `busy` is drawn one render late; the ref stops a second tap before that.
  const sending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  useReadAloud(error);
  /** Valget som ble lagret. Kvitteringen gjelder bare det. */
  const [saved, setSaved] = useState<string | null>(null);

  const rows = pickerRows(candidates, {
    query: search,
    showAll,
    nameOf: (candidate) => candidate.name,
    keepIds: new Set(choice && choice !== NONE ? [choice] : []),
  });

  const pick = (value: string) => {
    setDraft((was) => draftOf(was, value, winnerOf(award)));
    setSaved(null);
    setError(null);
  };

  const submit = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const now = await readNow(award.id);
      if (!now.ok) {
        setError(sideAwardFailureText(now.reason));
        return;
      }
      // Rettet av en annen imens: vis det nye, og lagre ikke før neste trykk.
      if (now.award && now.award.kind !== 'gir' && changedByOther(winnerOf(now.award), choice, draft)) {
        setDraft(null);
        // Under et søk vises bare treffene, og da kunne den andres vinner stått valgt uten å synes.
        setSearch('');
        setError(FINISH_APP_TEXT.awardChanged);
        return;
      }
      const result = await registerSideAwardWinner(cupId, award.id, choice === NONE ? null : choice);
      if (result.ok) {
        onSaved({ ...award, winnerUserId: choice === NONE ? null : choice, noWinner: choice === NONE });
        setDraft(null);
        setSaved(choice);
      } else {
        setDraft(sentWithoutAnswer);
        setError(sideAwardFailureText(result.reason));
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <View
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={`side-award-${award.id}`}
    >
      <Text style={[styles.cardTitle, { color: colors.text }]} accessibilityRole="header">
        {sideAwardTitle(award)}
      </Text>
      {candidates.length > PICKER_VISIBLE_ROWS ? (
        <PickerSearchField
          value={search}
          onChange={setSearch}
          label={ROUND_START_TEXT.searchPlaceholder}
          placeholder={ROUND_START_TEXT.searchPlaceholder}
          testID={`side-award-search-${award.id}`}
        />
      ) : null}
      {rows.rows.map((candidate) => (
        <CupOption
          key={candidate.userId}
          label={candidate.name}
          detail={candidate.teamName}
          selected={choice === candidate.userId}
          disabled={busy}
          onPress={() => pick(candidate.userId)}
          testID={`side-award-option-${award.id}-${candidate.userId}`}
        />
      ))}
      {rows.searching && rows.total === 0 ? (
        <PickerNoMatch text={ROUND_START_TEXT.noMatch} testID={`side-award-no-match-${award.id}`} />
      ) : null}
      {rows.canExpand ? (
        <PickerMore
          label={showAll ? ROUND_START_TEXT.showFewer : showAllLine(rows.total)}
          expanded={showAll}
          onPress={() => setShowAll((value) => !value)}
          testID={`side-award-show-all-${award.id}`}
        />
      ) : null}
      <CupOption
        label={SIDE_AWARD_TEXT.none}
        selected={choice === NONE}
        disabled={busy}
        onPress={() => pick(NONE)}
        testID={`side-award-option-${award.id}-none`}
      />
      {reports !== null ? <SlotReportsBox testKey={award.id} kind={award.kind} reports={reports} /> : null}
      <Tap
        accessibilityRole="button"
        disabled={!choice || busy}
        style={[ui.buttonSecondary, !choice ? styles.dimmed : null]}
        onPress={() => void submit()}
        testID={`side-award-register-${award.id}`}
      >
        <Text style={ui.buttonSecondaryText}>
          {busy ? SIDE_AWARD_TEXT.registerPending : SIDE_AWARD_TEXT.register}
        </Text>
      </Tap>
      {error ? (
        <Text style={[styles.small, { color: colors.danger }]} testID={`side-award-error-${award.id}`}>
          {error}
        </Text>
      ) : null}
      {saved !== null && saved === choice && !error ? (
        <Text style={[styles.small, { color: colors.primary }]} testID={`side-award-saved-${award.id}`}>
          {choice === NONE ? SIDE_AWARD_TEXT.registeredNone : SIDE_AWARD_TEXT.registered}
        </Text>
      ) : null}
    </View>
  );
}

const NO_COUNTS = { team1: null, team2: null };

function GirCard({
  cupId,
  award,
  team1Name,
  team2Name,
  reports,
  readNow,
  onSaved,
}: {
  cupId: string;
  award: GirAward;
  team1Name: string;
  team2Name: string;
  reports: CupGirReport | 'failed' | null;
  readNow: (awardId: string) => Promise<AwardNow>;
  onSaved: (award: AppCupSideAward) => void;
}) {
  const { colors, ui } = useTheme();
  // Bare tallene arrangøren har skrevet selv. Ellers følger feltene serveren.
  const [draft, setDraft] = useState<{ team1: Draft | null; team2: Draft | null }>(NO_COUNTS);
  const team1 = draft.team1?.value ?? countText(award.team1Count);
  const team2 = draft.team2?.value ?? countText(award.team2Count);
  const [busy, setBusy] = useState(false);
  // `busy` is drawn one render late; the ref stops a second tap before that.
  const sending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  useReadAloud(error);
  /** Tallene som ble lagret. Kvitteringen gjelder bare dem. */
  const [saved, setSaved] = useState<{ team1: string; team2: string } | null>(null);
  const filled = team1 !== '' && team2 !== '';

  const submit = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const now = await readNow(award.id);
      if (!now.ok) {
        setError(sideAwardFailureText(now.reason));
        return;
      }
      // Begge lagene skrives. Et tall en annen har rettet imens, vises først.
      if (now.award?.kind === 'gir') {
        const other1 = changedByOther(countText(now.award.team1Count), countText(Number(team1)), draft.team1);
        const other2 = changedByOther(countText(now.award.team2Count), countText(Number(team2)), draft.team2);
        if (other1 || other2) {
          setDraft((was) => ({ team1: other1 ? null : was.team1, team2: other2 ? null : was.team2 }));
          setError(FINISH_APP_TEXT.awardChanged);
          return;
        }
      }
      const result = await registerGirCounts(cupId, award.id, Number(team1), Number(team2));
      if (result.ok) {
        onSaved({ ...award, team1Count: Number(team1), team2Count: Number(team2) });
        setDraft(NO_COUNTS);
        setSaved({ team1: countText(Number(team1)), team2: countText(Number(team2)) });
      } else {
        // «06» er lagret som 6.
        const sent = (one: Draft | null) => sentWithoutAnswer(one && { ...one, value: countText(Number(one.value)) });
        setDraft((was) => ({ team1: sent(was.team1), team2: sent(was.team2) }));
        setError(sideAwardFailureText(result.reason, award.maxPerTeam));
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const field = (team: 1 | 2, name: string, value: string) => {
    const key = team === 1 ? 'team1' : 'team2';
    const stored = countText(team === 1 ? award.team1Count : award.team2Count);
    const label = formatMessage(SIDE_AWARD_TEXT.girCount, { team: name });
    return (
      <View style={styles.girField}>
        <Text style={[styles.girLabel, { color: colors.muted }]}>{label}</Text>
        <View style={styles.girRow}>
          <TextInput
            value={value}
            onChangeText={(next) => {
              setDraft((was) => ({ ...was, [key]: draftOf(was[key], next.replace(/\D/g, ''), stored) }));
              setSaved(null);
              setError(null);
            }}
            editable={!busy}
            keyboardType="number-pad"
            accessibilityLabel={label}
            maxLength={3}
            style={[styles.girInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]}
            testID={`gir-count-${team}-${award.id}`}
          />
          <Text style={[styles.girOf, { color: colors.muted }]}>
            {formatMessage(FINISH_APP_TEXT.girOfMax, { max: award.maxPerTeam })}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <View
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={`side-award-${award.id}`}
    >
      <Text style={[styles.cardTitle, { color: colors.text }]} accessibilityRole="header">
        {sideAwardTitle(award)}
      </Text>
      {field(1, team1Name, team1)}
      {field(2, team2Name, team2)}
      {reports !== null ? (
        <GirReportsBox testKey={award.id} reports={reports} team1Name={team1Name} team2Name={team2Name} />
      ) : null}
      <Tap
        accessibilityRole="button"
        disabled={!filled || busy}
        style={[ui.buttonSecondary, !filled ? styles.dimmed : null]}
        onPress={() => void submit()}
        testID={`side-award-register-${award.id}`}
      >
        <Text style={ui.buttonSecondaryText}>
          {busy ? SIDE_AWARD_TEXT.registerPending : SIDE_AWARD_TEXT.register}
        </Text>
      </Tap>
      {error ? (
        <Text style={[styles.small, { color: colors.danger }]} testID={`side-award-error-${award.id}`}>
          {error}
        </Text>
      ) : null}
      {saved?.team1 === team1 && saved.team2 === team2 && !error ? (
        <Text style={[styles.small, { color: colors.primary }]} testID={`side-award-saved-${award.id}`}>
          {SIDE_AWARD_TEXT.girRegistered}
        </Text>
      ) : null}
    </View>
  );
}

function Note({ text, testID }: { text: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.note, { backgroundColor: colors.surface, borderColor: colors.border }]} testID={testID}>
      <Text style={[styles.noteText, { color: colors.muted }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 16 },
  head: { paddingTop: 10, gap: 6, paddingBottom: 8 },
  title: { ...fraunces(500, 26, 30, { multiline: true }) },
  note: { borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, marginTop: 4, marginBottom: 8 },
  noteText: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  card: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 8, marginTop: 8 },
  cardTitle: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  small: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sans },
  dimmed: { opacity: 0.45 },
  girField: { gap: 4 },
  girLabel: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  girRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  girInput: {
    minHeight: TAP,
    width: 72,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 16,
    fontFamily: FONTS.sans,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  girOf: { ...interLine(13, 18), fontFamily: FONTS.sans },
  failure: { ...interLine(15, 21, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
  retry: { minHeight: TAP, justifyContent: 'center', paddingHorizontal: 20, borderWidth: 1, borderRadius: 22 },
  retryText: { fontSize: 15, fontFamily: FONTS.sansSemiBold },
});
