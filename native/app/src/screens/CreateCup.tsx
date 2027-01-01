// #2752: veiviseren for en cup, det nettets `CupSetup`, `CupPlanForm`, `SideAwardsPanel`
// og Spillere-rommet gir: navn og lag, bane og oppsett, sidepoeng, og spillerne. Hvert
// steg lagres på serveren før neste, så et utkast kan fortsettes fra cup-rommet. Da
// hopper veiviseren over navn og lag, som nettet ikke lar deg endre.
//
// Reglene er serverens (`lib/cup/setupCore.ts`, `parseCupDraftForm`, `parseCupPlanForm`,
// `isValidSideAward`), så skjermen sjekker ingenting selv og viser nettets setning for
// hver kode. Alt krever nett.
import { usePreventRemove } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { Tap } from '../components/Tap';
import type { AppCupSetupView, CupSetupPlanBody } from '../../../../lib/cup/appCupSetupView';
import type { CupSessionFormat } from '../../../../lib/cup/cupTemplates';
import type { SideAwardConfigInput } from '../../../../lib/cup/sideAwardRows';
import { CourseStep } from '../components/create/CourseStep';
import { Chips, Field, SelectRow } from '../components/create/primitives';
import { useTypedGuest } from '../components/create/useTypedGuest';
import { CupPlayersBody } from '../components/cup/CupPlayersBody';
import { KEYBOARD_SCROLL_PROPS, SearchScrollView, useBottomInsetUnlessKeyboard } from '../components/KeyboardInset';
import { fetchCourses, newGameId, type CourseOption } from '../data/createGame';
import { fetchOwnProfile } from '../data/profile';
import { createCup, fetchCupSetup, saveCupPlan, saveCupSideAwards } from '../data/cupSetup';
import { backTo, openOrReturn } from '../lib/backTo';
import {
  AWARD_KINDS,
  AWARD_SETUP_TEXT,
  DETAILS_TEXT,
  PLAN_TEXT,
  PLAYERS_TEXT,
  SETUP_APP_TEXT,
  awardFailureText,
  detailsFailureText,
  planFailureText,
  setupLoadFailureText,
} from '../lib/cupSetupCopy';
import { sideAwardKind } from '../lib/cupManageCopy';
import { FILTER_FIELDS, firstBlockedWordLine } from '../lib/moderationCopy';
import { formatMessage } from '../lib/kavalkadeCopy';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useOnReturn } from '../lib/useOnReturn';
import { useReadAloud } from '../lib/useReadAloud';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { FONTS, interLine, TAP, useTheme, TITLE_TEXT_CAP } from '../theme';

type Step = 'details' | 'plan' | 'awards' | 'players';

const NEW_STEPS: readonly Step[] = ['details', 'plan', 'awards', 'players'];
const CONTINUE_STEPS: readonly Step[] = ['plan', 'awards', 'players'];
const AWARDS_STEPS: readonly Step[] = ['awards'];

const STEP_TITLE: Record<Step, string> = {
  details: SETUP_APP_TEXT.stepDetails,
  plan: SETUP_APP_TEXT.stepPlan,
  awards: SETUP_APP_TEXT.stepAwards,
  players: SETUP_APP_TEXT.stepPlayers,
};

/** En rad i sidepoengene, som tekst til den sendes. `count` er vinnere, eller maks per lag for GIR. */
type AwardRow = { key: string; kind: 'ctp' | 'ld' | 'gir'; hole: string; points: string; count: string };

/** Hva en ny cup starter med. Hva dere spiller, velges i `RoundSetupFlow` (#3174). */
const ROUND_PRESET = 'fourball-singler';

const asNumber = (text: string) => Number(text.trim().replace(',', '.'));
const pointsText = (value: number) => String(value).replace('.', ',');

function toRow(award: SideAwardConfigInput, index: number): AwardRow {
  return {
    key: `lagret-${index}`,
    kind: award.kind,
    hole: String(award.holeNumber),
    points: pointsText(award.points),
    count: String(award.kind === 'gir' ? award.maxPerTeam : award.winnerCount),
  };
}

function toAward(row: AwardRow): SideAwardConfigInput {
  const base = { holeNumber: asNumber(row.hole), points: asNumber(row.points) };
  return row.kind === 'gir'
    ? { kind: 'gir', ...base, maxPerTeam: asNumber(row.count) }
    : { kind: row.kind, ...base, winnerCount: asNumber(row.count) };
}

/** Det en ny cup viser i steget «Bane og oppsett» før noe er valgt. */
const NEW_PLAN: CupSetupPlanBody = {
  courseId: '',
  teeBoxId: '',
  teeOffAt: null,
  presetId: ROUND_PRESET,
  customSessions: null,
  strategy: 'handicap',
  bestBallAllowancePct: null,
};

/** Svarene der serveren likevel kan ha lagret. Alt annet er et nei. */
const MAYBE_SAVED = ['network', 'load_failed', 'save_failed', 'plan_save_failed', 'plan_matches_not_updated'];

/** Ett steg som tekst, så det kan sammenlignes. Samme rekkefølge uansett hvor det kom fra. */
const planKey = (plan: CupSetupPlanBody) =>
  JSON.stringify([plan.courseId, plan.teeBoxId, plan.teeOffAt, plan.presetId, plan.customSessions, plan.strategy, plan.bestBallAllowancePct]);
const awardsKey = (rows: readonly AwardRow[]) => JSON.stringify(rows.map((row) => JSON.stringify(toAward(row))).sort());

/** Stegene slik serveren har dem. `plan: null` er en cup uten lagret plan. */
function serverKeys(view: AppCupSetupView): { plan: string | null; awards: string } {
  const { plan } = view;
  return {
    plan:
      plan &&
      planKey({
        ...plan,
        courseId: plan.courseId ?? '',
        teeBoxId: plan.teeBoxId ?? '',
        teeOffAt: plan.teeOffAt && new Date(plan.teeOffAt).toISOString(),
        bestBallAllowancePct: plan.presetId === 'splittet-cup-dag' ? plan.bestBallAllowancePct : null,
      }),
    awards: awardsKey(view.sideAwards.map(toRow)),
  };
}

/** Neste hele time, minst en time fram, som i «Nytt spill». */
function defaultTeeOff(): Date {
  const at = new Date(Date.now() + 60 * 60 * 1000);
  at.setMinutes(0, 0, 0);
  at.setHours(at.getHours() + 1);
  return at;
}

export function CreateCup({ route, navigation }: ScreenProps<'CreateCup'>) {
  const { colors, ui } = useTheme();
  const bottomInset = useBottomInsetUnlessKeyboard();
  const { userId } = useSession();
  // Fastsatt ved start: en ny cup får `cupId` underveis, og fortsetter da ikke noe utkast.
  const [continuing] = useState(route.params?.cupId ?? null);
  // #3174: bare sidepoengene, åpnet fra oppsettet av runden.
  const [awardsOnly] = useState(continuing !== null && route.params?.only === 'awards');
  const steps = awardsOnly ? AWARDS_STEPS : continuing ? CONTINUE_STEPS : NEW_STEPS;

  // #3174: id-en den nye cupen får, lik ved hvert forsøk. Kommer svaret på det første trykket
  // aldri fram, gir det neste den samme cupen.
  const [newCupId] = useState(newGameId);
  const [cupId, setCupId] = useState<string | null>(continuing);
  const [step, setStep] = useState<Step>(steps[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useReadAloud(error);
  const [loadFailure, setLoadFailure] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<AppCupSetupView | null>(null);

  const [name, setName] = useState('');
  const [team1, setTeam1] = useState('');
  const [team2, setTeam2] = useState('');
  const [winPoints, setWinPoints] = useState('');
  const [tiePoints, setTiePoints] = useState('');

  // Bare for lenka til tee-editoren i banevalget, som er for administratorer. Lesingen
  // kan feile: å skjule en knapp er en bedre feil enn å love en låst dør.
  const [isAdmin, setIsAdmin] = useState(false);
  const [courses, setCourses] = useState<CourseOption[] | null>(null);
  const [coursesFailed, setCoursesFailed] = useState(false);
  const [courseId, setCourseId] = useState<string | null>(null);
  const [teeBoxId, setTeeBoxId] = useState<string | null>(null);
  const [teeOffEnabled, setTeeOffEnabled] = useState(false);
  const [teeOff, setTeeOff] = useState<Date>(defaultTeeOff);
  const [presetId, setPresetId] = useState<string>(ROUND_PRESET);
  const [customSessions, setCustomSessions] = useState<CupSessionFormat[] | null>(null);
  const [strategy, setStrategy] = useState<'handicap' | 'random'>('handicap');
  /** Bare nettets oppsett bruker den. Den sendes tilbake som den ble lest. */
  const [bestBall, setBestBall] = useState<number | null>(null);

  const [awards, setAwards] = useState<AwardRow[]>([]);
  const nextKey = useRef(0);

  const stepIndex = steps.indexOf(step);
  const leaving = useRef(false);
  // Knappen er deaktivert først når `busy` er tegnet. Refen stopper trykk nummer to før det.
  const sending = useRef(false);

  const typedGuest = useTypedGuest();
  const finish = () => {
    // #3174: en gjest som er skrevet, men ikke lagt til, stopper ved feltet.
    if (!typedGuest.settle()) return;
    leaving.current = true;
    if (cupId) backTo(navigation, 'Cup', { cupId });
  };

  // Tilbake går ett steg, som i «Nytt spill». Fra første steg forlater du veiviseren. Navn og
  // lag er ikke et steg å gå tilbake til: cupen finnes da, og «Neste» der ville laget en til.
  // Derfra går tilbake til cupen, der utkastet står.
  const locked = loaded !== null && loaded.status !== 'draft';
  usePreventRemove(!locked && (stepIndex > 0 || busy), ({ data }) => {
    if (leaving.current) {
      navigation.dispatch(data.action);
      return;
    }
    if (busy) return;
    const previous = steps[stepIndex - 1];
    if (previous === 'details') {
      finish();
      return;
    }
    setError(null);
    setStep(previous);
    // Lista tegnes på nytt når du kommer tilbake, og da hører ikke kvitteringen hjemme der.
    navigation.setParams({ notice: undefined });
  });

  const loadCourses = useCallback(() => {
    setCoursesFailed(false);
    fetchCourses()
      .then(setCourses)
      .catch(() => setCoursesFailed(true));
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchCourses()
      .then((value) => {
        if (!cancelled) setCourses(value);
      })
      .catch(() => {
        if (!cancelled) setCoursesFailed(true);
      });
    fetchOwnProfile(userId)
      .then((profile) => {
        if (!cancelled) setIsAdmin(profile.isAdmin);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const plan: CupSetupPlanBody = {
    courseId: courseId ?? '',
    teeBoxId: teeBoxId ?? '',
    teeOffAt: teeOffEnabled ? teeOff.toISOString() : null,
    presetId,
    customSessions,
    strategy,
    bestBallAllowancePct: presetId === 'splittet-cup-dag' ? bestBall : null,
  };
  const now = { plan: planKey(plan), awards: awardsKey(awards) };
  const shown = useRef(now);
  useEffect(() => {
    shown.current = now;
  });
  // Det serveren hadde da steget ble lest eller lagret. Er steget likt, er det urørt.
  const server = useRef<ReturnType<typeof serverKeys>>({ plan: null, awards: awardsKey([]) });

  // Det som er sendt uten et godt svar. Serveren kan ha det, og da er det ikke en annens endring.
  const unsure = useRef<{ plan: string[]; awards: string[] }>({ plan: [], awards: [] });

  /** Tar inn det serveren har, i stegene som er urørt. `changed` tas inn uansett. */
  const takeIn = useCallback((view: AppCupSetupView, changed?: 'plan' | 'awards') => {
    const next = serverKeys(view);
    const was = server.current;
    if (changed === 'plan' || (unsure.current.plan.length === 0 && shown.current.plan === (was.plan ?? planKey(NEW_PLAN)))) {
      if (view.plan) {
        setCourseId(view.plan.courseId);
        setTeeBoxId(view.plan.teeBoxId);
        setTeeOffEnabled(view.plan.teeOffAt !== null);
        if (view.plan.teeOffAt) setTeeOff(new Date(view.plan.teeOffAt));
        setPresetId(view.plan.presetId);
        setCustomSessions(view.plan.customSessions);
        setStrategy(view.plan.strategy);
        setBestBall(view.plan.bestBallAllowancePct);
      }
      server.current = { ...server.current, plan: next.plan };
    }
    if (changed === 'awards' || (unsure.current.awards.length === 0 && shown.current.awards === was.awards)) {
      if (shown.current.awards !== next.awards) setAwards(view.sideAwards.map(toRow));
      server.current = { ...server.current, awards: next.awards };
    }
  }, []);

  const latest = useLatestLoad();
  const loadSetup = useCallback(async () => {
    if (!continuing || sending.current) return;
    const token = latest.begin();
    const result = await fetchCupSetup(continuing);
    if (!latest.isCurrent(token)) return;
    if (!result.ok) {
      setLoadFailure(result.reason);
      return;
    }
    setLoadFailure(null);
    setLoaded(result.view);
    takeIn(result.view);
  }, [continuing, latest, takeIn]);
  useOnReturn(loadSetup);

  /** Lagrer ett steg. Gir setningen som stopper det, eller `null`. Et urørt steg sendes ikke. */
  const saveStep = async (id: string, part: 'plan' | 'awards'): Promise<string | null> => {
    // Banen kan være slettet etter at planen ble lagret. Da er det serveren som sier det.
    const sent = unsure.current[part];
    if (sent.length === 0 && now[part] === server.current[part] && (part === 'awards' || (courseId && teeBoxId))) return null;
    const failureText = part === 'plan' ? planFailureText : awardFailureText;
    // Serveren skriver over hele steget, så det leses rett før.
    latest.begin();
    const read = await fetchCupSetup(id);
    if (!read.ok) return failureText(read.reason);
    const theirs = serverKeys(read.view)[part];
    if (theirs !== server.current[part] && theirs !== now[part] && !sent.some((key) => key === theirs)) {
      takeIn(read.view, part);
      unsure.current[part] = [];
      return formatMessage(SETUP_APP_TEXT.changed, { button: awardsOnly ? SETUP_APP_TEXT.save : SETUP_APP_TEXT.next });
    }
    unsure.current[part] = [...sent, now[part]];
    const result = part === 'plan' ? await saveCupPlan(id, plan) : await saveCupSideAwards(id, awards.map(toAward));
    if (!result.ok) {
      if (!MAYBE_SAVED.includes(result.reason)) unsure.current[part] = sent;
      return failureText(result.reason);
    }
    unsure.current[part] = [];
    server.current = { ...server.current, [part]: now[part] };
    // Tidshjulet kan stoppe etter trykket. Da står du her med den nye tiden. Resten er låst imens.
    return shown.current[part] === now[part] ? null : SETUP_APP_TEXT.teeOffMoved;
  };

  const submit = async () => {
    if (sending.current) return;
    // #3019: ordfilteret før skrivingen, med feltets navn (tegning 14). Navnene
    // skrives bare på det første steget.
    const blocked =
      step === 'details'
        ? firstBlockedWordLine([
            { field: FILTER_FIELDS.cup, value: name },
            { field: FILTER_FIELDS.team, value: team1 },
            { field: FILTER_FIELDS.team, value: team2 },
          ])
        : null;
    if (blocked) {
      setError(blocked);
      return;
    }
    sending.current = true;
    setBusy(true);
    setError(null);
    if (step === 'details') {
      const result = await createCup({ id: newCupId, name, team1Name: team1, team2Name: team2, winPoints: winPoints.replace(',', '.'), tiePoints: tiePoints.replace(',', '.') });
      if (result.ok) {
        setCupId(result.id);
        navigation.setParams({ cupId: result.id });
        setStep('plan');
      } else {
        setError(detailsFailureText(result.reason));
      }
    } else if (cupId && (step === 'plan' || step === 'awards')) {
      const stopped = await saveStep(cupId, step);
      if (stopped !== null) {
        setError(stopped);
      } else if (awardsOnly) {
        leaving.current = true;
        backTo(navigation, 'CupGenerate', { cupId });
        return;
      } else {
        setStep(step === 'plan' ? 'awards' : 'players');
      }
    }
    sending.current = false;
    setBusy(false);
  };

  if (continuing && loaded === null && loadFailure === null) {
    return (
      <View style={ui.centered} testID="create-cup-loading">
        <ActivityIndicator color={colors.primary} />
        <Text style={ui.muted}>{SETUP_APP_TEXT.loading}</Text>
      </View>
    );
  }
  if (continuing && loaded === null) {
    const final = loadFailure === 'not_found' || loadFailure === 'not_manager';
    return (
      <View style={ui.centered} testID="create-cup-failed">
        <Text style={[styles.failure, { color: final ? colors.text : colors.danger }]}>
          {setupLoadFailureText(loadFailure ?? 'load_failed')}
        </Text>
        {final ? null : (
          <Tap
            onPress={() => void loadSetup()}
            accessibilityRole="button"
            style={[styles.retry, { borderColor: colors.primary }]}
            testID="create-cup-retry"
          >
            <Text style={[styles.retryText, { color: colors.primary }]}>{SETUP_APP_TEXT.retry}</Text>
          </Tap>
        )}
      </View>
    );
  }
  if (locked) {
    return (
      <View style={ui.centered} testID="create-cup-locked">
        <Text style={[styles.failure, { color: colors.text }]}>{SETUP_APP_TEXT.locked}</Text>
      </View>
    );
  }

  // Mens steget lagres, står det fast: en endring ville ikke blitt med.
  const touchable = busy ? 'none' : 'auto';
  const setAward = (key: string, patch: Partial<AwardRow>) =>
    setAwards((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  return (
    // Nøkkelen: «Neste» står nederst, og neste steg skal åpne øverst.
    <SearchScrollView
      key={step}
      {...KEYBOARD_SCROLL_PROPS}
      contentContainerStyle={[ui.scroll, { paddingBottom: 20 + bottomInset }]}
      testID="create-cup-screen"
    >
      {loaded ? <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={ui.title} testID="create-cup-name">{loaded.name}</Text> : null}
      <Text style={ui.sectionTitle} testID="create-cup-progress">
        {awardsOnly
          ? STEP_TITLE.awards
          : formatMessage(SETUP_APP_TEXT.step, { n: stepIndex + 1, total: steps.length, title: STEP_TITLE[step] })}
      </Text>

      {step === 'details' ? (
        <View pointerEvents={touchable} testID="create-cup-details">
          <Field label={DETAILS_TEXT.name}>
            <TextInput
              editable={!busy}
              style={ui.input}
              value={name}
              onChangeText={setName}
              placeholder={DETAILS_TEXT.namePlaceholder}
              placeholderTextColor={colors.muted}
              maxLength={80}
              testID="create-cup-name-input"
            />
          </Field>
          <View style={styles.pair}>
            <View style={styles.half}>
              <Field label={DETAILS_TEXT.team1}>
                <TextInput
                  editable={!busy}
                  style={ui.input}
                  value={team1}
                  onChangeText={setTeam1}
                  placeholder={DETAILS_TEXT.team1Placeholder}
                  placeholderTextColor={colors.muted}
                  maxLength={40}
                  testID="create-cup-team1"
                />
              </Field>
            </View>
            <View style={styles.half}>
              <Field label={DETAILS_TEXT.team2}>
                <TextInput
                  editable={!busy}
                  style={ui.input}
                  value={team2}
                  onChangeText={setTeam2}
                  placeholder={DETAILS_TEXT.team2Placeholder}
                  placeholderTextColor={colors.muted}
                  maxLength={40}
                  testID="create-cup-team2"
                />
              </Field>
            </View>
          </View>
          <Text style={ui.sectionTitle}>{DETAILS_TEXT.pointsHeading}</Text>
          <Text style={ui.muted}>{DETAILS_TEXT.pointsHint}</Text>
          <View style={styles.pair}>
            <View style={styles.half}>
              <Field label={DETAILS_TEXT.win}>
                <TextInput
                  editable={!busy}
                  style={ui.input}
                  value={winPoints}
                  onChangeText={setWinPoints}
                  placeholder="1"
                  placeholderTextColor={colors.muted}
                  keyboardType="decimal-pad"
                  testID="create-cup-win"
                />
              </Field>
            </View>
            <View style={styles.half}>
              <Field label={DETAILS_TEXT.tie}>
                <TextInput
                  editable={!busy}
                  style={ui.input}
                  value={tiePoints}
                  onChangeText={setTiePoints}
                  placeholder="0,5"
                  placeholderTextColor={colors.muted}
                  keyboardType="decimal-pad"
                  testID="create-cup-tie"
                />
              </Field>
            </View>
          </View>
        </View>
      ) : null}

      {step === 'plan' ? (
        <View pointerEvents={touchable} testID="create-cup-plan">
          <CourseStep
            courses={courses}
            failed={coursesFailed}
            courseId={courseId}
            teeBoxId={teeBoxId}
            teeOff={teeOff}
            onCourse={(id) => {
              setCourseId(id);
              // Teene hører til banen, så en tee fra forrige bane er en fremmed rad.
              setTeeBoxId(null);
            }}
            onTee={setTeeBoxId}
            onTeeOff={setTeeOff}
            onRetry={loadCourses}
            isAdmin={isAdmin}
            optionalTeeOff={{
              enabled: teeOffEnabled,
              onEnabled: setTeeOffEnabled,
              label: PLAN_TEXT.teeOffLabel,
              hint: PLAN_TEXT.teeOffHint,
            }}
          />
          <Text style={ui.sectionTitle}>{PLAN_TEXT.formatHeading}</Text>
          {customSessions ? (
            <>
              <SelectRow
                title={PLAN_TEXT.roundName}
                subtitle={PLAN_TEXT.roundDescription}
                selected={presetId !== 'tilpasset'}
                onPress={() => {
                  setPresetId(ROUND_PRESET);
                  setCustomSessions(null);
                }}
                testID="create-cup-preset-round"
              />
              <SelectRow
                title={PLAN_TEXT.customName}
                subtitle={PLAN_TEXT.customDescription}
                selected={presetId === 'tilpasset'}
                onPress={() => setPresetId('tilpasset')}
                testID="create-cup-preset-tilpasset"
              />
            </>
          ) : (
            <Text style={ui.muted} testID="create-cup-format">
              {PLAN_TEXT.roundDescription}
            </Text>
          )}
          <Text style={ui.sectionTitle}>{PLAN_TEXT.strategyHeading}</Text>
          <SelectRow
            title={PLAN_TEXT.strategyHandicap}
            subtitle={PLAN_TEXT.strategyHandicapDescription}
            selected={strategy === 'handicap'}
            onPress={() => setStrategy('handicap')}
            testID="create-cup-strategy-handicap"
          />
          <SelectRow
            title={PLAN_TEXT.strategyRandom}
            subtitle={PLAN_TEXT.strategyRandomDescription}
            selected={strategy === 'random'}
            onPress={() => setStrategy('random')}
            testID="create-cup-strategy-random"
          />
        </View>
      ) : null}

      {step === 'awards' ? (
        <View pointerEvents={touchable} testID="create-cup-awards">
          <Text style={ui.muted}>{AWARD_SETUP_TEXT.hint}</Text>
          {awards.length === 0 ? (
            <Text style={[ui.muted, styles.gapTop]} testID="create-cup-awards-empty">
              {AWARD_SETUP_TEXT.empty}
            </Text>
          ) : null}
          {awards.map((row) => (
            <View
              key={row.key}
              style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
              testID={`create-cup-award-${row.key}`}
            >
              <Field label={AWARD_SETUP_TEXT.kind} first>
                <Chips
                  options={AWARD_KINDS.map((kind) => ({
                    value: kind,
                    label: sideAwardKind(kind),
                    testID: `create-cup-award-kind-${kind}-${row.key}`,
                  }))}
                  value={row.kind}
                  onChange={(kind) => setAward(row.key, { kind })}
                  testID={`create-cup-award-kind-${row.key}`}
                />
              </Field>
              <Field label={AWARD_SETUP_TEXT.hole}>
                <TextInput
                  editable={!busy}
                  style={ui.input}
                  value={row.hole}
                  onChangeText={(hole) => setAward(row.key, { hole: hole.replace(/\D/g, '') })}
                  keyboardType="number-pad"
                  maxLength={2}
                  testID={`create-cup-award-hole-${row.key}`}
                />
              </Field>
              <Field label={AWARD_SETUP_TEXT.points}>
                <TextInput
                  editable={!busy}
                  style={ui.input}
                  value={row.points}
                  onChangeText={(points) => setAward(row.key, { points })}
                  keyboardType="decimal-pad"
                  testID={`create-cup-award-points-${row.key}`}
                />
              </Field>
              <Field label={AWARD_SETUP_TEXT.winners}>
                <TextInput
                  editable={!busy}
                  style={ui.input}
                  value={row.count}
                  onChangeText={(count) => setAward(row.key, { count: count.replace(/\D/g, '') })}
                  keyboardType="number-pad"
                  maxLength={2}
                  testID={`create-cup-award-count-${row.key}`}
                />
              </Field>
              <Tap
                accessibilityRole="button"
                onPress={() => setAwards((rows) => rows.filter((other) => other.key !== row.key))}
                style={styles.link}
                testID={`create-cup-award-remove-${row.key}`}
              >
                <Text style={[styles.linkText, { color: colors.primary }]}>{SETUP_APP_TEXT.removeRow}</Text>
              </Tap>
            </View>
          ))}
          <Tap
            accessibilityRole="button"
            onPress={() => {
              const key = `ny-${nextKey.current++}`;
              setAwards((rows) => [...rows, { key, kind: 'ctp', hole: '', points: '1', count: '1' }]);
            }}
            style={styles.link}
            testID="create-cup-award-add"
          >
            <Text style={[styles.linkText, { color: colors.primary }]}>{AWARD_SETUP_TEXT.addRow}</Text>
          </Tap>
          <Text style={ui.muted}>{AWARD_SETUP_TEXT.winnersHelp}</Text>
        </View>
      ) : null}

      {step === 'players' && cupId ? (
        <CupPlayersBody
          cupId={cupId}
          typedGuest={typedGuest}
          notice={route.params?.notice === 'participant_removed' ? PLAYERS_TEXT.removed : null}
          onRemove={(player, cupName) => {
            navigation.setParams({ notice: undefined });
            openOrReturn(navigation, 'CupRemovePlayer', {
              cupId,
              userId: player.userId,
              name: player.name,
              cupName,
              captain: player.isCaptain,
              guest: player.isGuest,
              returnTo: 'CreateCup',
            });
          }}
        />
      ) : null}

      {error ? (
        <Text style={[styles.error, { color: colors.danger }]} testID="create-cup-error">
          {error}
        </Text>
      ) : null}

      <View style={styles.actions}>
        {step === 'players' ? (
          <Tap accessibilityRole="button" style={ui.button} onPress={finish} testID="create-cup-done">
            <Text style={ui.buttonText}>{SETUP_APP_TEXT.done}</Text>
          </Tap>
        ) : (
          <Tap
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy }}
            disabled={busy}
            style={[ui.button, busy ? styles.dimmed : null]}
            onPress={() => void submit()}
            testID="create-cup-next"
          >
            <Text style={ui.buttonText}>{busy ? SETUP_APP_TEXT.saving : awardsOnly ? SETUP_APP_TEXT.save : SETUP_APP_TEXT.next}</Text>
          </Tap>
        )}
      </View>
    </SearchScrollView>
  );
}

const styles = StyleSheet.create({
  gapTop: { marginTop: 8 },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1, minWidth: 0 },
  card: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 4, marginTop: 10 },
  link: { minHeight: TAP, justifyContent: 'center' },
  linkText: { fontSize: 13, fontFamily: FONTS.sansMedium, textDecorationLine: 'underline' },
  error: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans, paddingTop: 8 },
  actions: { paddingTop: 14, gap: 8 },
  dimmed: { opacity: 0.6 },
  failure: { ...interLine(15, 21, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
  retry: { minHeight: TAP, justifyContent: 'center', paddingHorizontal: 20, borderWidth: 1, borderRadius: 22 },
  retryText: { fontSize: 15, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
