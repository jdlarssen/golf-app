// #3199 (tegningen «Sett opp runde 2»): arrangøren velger når og hvor. Hvem som møtes,
// kommer fra runde 1, og serveren regner det ut på nytt før den lagrer
// (`lib/knockout/setUpRound2.ts`). Hvem som ikke kan bli med, sier den først der.
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerChangeEvent,
} from '@react-native-community/datetimepicker';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DEFAULT_TEE_INTERVAL_MINUTES, TEE_INTERVAL_CHOICES } from '../../../../lib/games/flightTeeTimes';
import { knockoutList } from '../../../../lib/knockout/listText';
import { ballTeeOffs } from '../../../../lib/knockout/roundPlan';
import type { KnockoutView } from '../../../../lib/knockout/view';
import { Card, OutlinedButton, PageHead, SectionLabel, text } from '../components/cup/round/parts';
import { ChevronIcon } from '../components/icons/Icons';
import { kickerHeader } from '../components/KickerHeader';
import { ChoiceSheet } from '../components/knockout/ChoiceSheet';
import { OtherPlayerSheet } from '../components/knockout/OtherPlayerSheet';
import { BallCard, KnockoutLoading, SubmitButton } from '../components/knockout/parts';
import { Tap } from '../components/Tap';
import { fetchCourses, type CourseOption } from '../data/createGame';
import { fetchBallCourse, setUpRound2 } from '../data/knockout';
import { backTo } from '../lib/backTo';
import { deviceTimeZone } from '../lib/deviceTimeZone';
import { formatStubClock, formatWeekdayDayMonth } from '../lib/homeDates';
import {
  KNOCKOUT_TEXT,
  knockoutLoadFailure,
  knockoutNames,
  knockoutWhen,
  ROUND_2_TEXT,
  round2Failure,
} from '../lib/knockoutCopy';
import { round2Draft, whatIsMissing, type Replacement } from '../lib/knockoutRound2';
import { miniCupT } from '../lib/miniCupCopy';
import { teeAvailability } from '../lib/teeChoice';
import { atTime, teeOffPassed } from '../lib/teeOffChoice';
import { openAndroidTeeOffDate, openAndroidTeeOffTime } from '../lib/teeOffPicker';
import { useKnockout } from '../lib/useKnockout';
import { useLeaveWhenFocused } from '../lib/useLeaveWhenFocused';
import type { ScreenProps } from '../navigation';
import { FONTS, useTheme } from '../theme';

export function KnockoutRound2({ route, navigation }: ScreenProps<'KnockoutRound2'>) {
  const { colors } = useTheme();
  const { knockoutId } = route.params;
  const { loaded, failure, reload } = useKnockout(knockoutId);

  const name = loaded?.knockout.name;
  useLayoutEffect(() => {
    if (name) navigation.setOptions(kickerHeader(name, KNOCKOUT_TEXT.setUpRound2));
  }, [navigation, name]);

  if (!loaded) {
    return <KnockoutLoading failure={failure && knockoutLoadFailure(failure)} onRetry={() => void reload()} />;
  }
  const { knockout, canManage } = loaded;
  if (!canManage || knockout.state !== 'round1_done') {
    const isSetUp = knockout.balls.some((ball) => ball.round === 2);
    return (
      <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.scroll}>
        <PageHead title={KNOCKOUT_TEXT.setUpRound2} sub={isSetUp ? ROUND_2_TEXT.isSetUp : ROUND_2_TEXT.notNow} />
      </ScrollView>
    );
  }
  return <Round2Form knockout={knockout} reload={reload} navigation={navigation} />;
}

type Open = 'day' | 'time' | 'interval' | 'course' | 'tee' | { player: string } | null;

function Round2Form({
  knockout,
  reload,
  navigation,
}: {
  knockout: KnockoutView;
  reload: () => Promise<void>;
  navigation: ScreenProps<'KnockoutRound2'>['navigation'];
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const isAndroid = Platform.OS === 'android';
  const [open, setOpen] = useState<Open>(null);
  const [day, setDay] = useState<Date | null>(null);
  const [time, setTime] = useState<Date | null>(null);
  const [intervalMinutes, setIntervalMinutes] = useState(DEFAULT_TEE_INTERVAL_MINUTES);
  const [courses, setCourses] = useState<CourseOption[] | null>(null);
  const [coursesFailed, setCoursesFailed] = useState(false);
  const [courseId, setCourseId] = useState<string | null>(null);
  const [teeBoxId, setTeeBoxId] = useState<string | null>(null);
  const [cannotGoOn, setCannotGoOn] = useState<ReadonlySet<string>>(new Set());
  const [replacements, setReplacements] = useState<Record<string, Replacement>>({});
  const [guests, setGuests] = useState<Replacement[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const leaveWhenFocused = useLeaveWhenFocused(navigation);

  const firstBall = knockout.balls[0];
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [list, played] = await Promise.all([
        fetchCourses().catch(() => null),
        fetchBallCourse(firstBall.gameId).catch(() => null),
      ]);
      if (cancelled) return;
      setCourses(list);
      setCoursesFailed(list === null);
      // Forslaget: banen og teen fra runde 1, når de fortsatt finnes. Et eget valg står.
      const course = list?.find(({ id }) => id === played?.courseId);
      const tee = course?.tees.find(({ id }) => id === played?.teeBoxId);
      setCourseId((own) => own ?? course?.id ?? null);
      setTeeBoxId((own) => own ?? tee?.id ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [firstBall.gameId, attempt]);

  const draft = useMemo(() => round2Draft(knockout, cannotGoOn, replacements), [knockout, cannotGoOn, replacements]);
  const nameOf = knockoutNames(draft.view);
  const course = courses?.find(({ id }) => id === courseId) ?? null;
  const tee = course?.tees.find(({ id }) => id === teeBoxId) ?? null;
  const teeOff = day && time ? atTime(day, time) : null;
  const missing = whatIsMissing({
    day: day !== null,
    time: time !== null,
    passed: teeOff !== null && teeOffPassed(teeOff),
    course: course !== null,
    tee: tee !== null,
    emptyBall: draft.openSeats.find(({ replacement }) => !replacement)?.ball ?? null,
  });

  const { rounds } = knockoutList(draft.view, { t: miniCupT, nameOf, viewerId: null, canManage: false, when: knockoutWhen });
  const balls = rounds.find(({ round }) => round === 2)?.balls ?? [];
  const teeOffs = teeOff ? ballTeeOffs(teeOff.toISOString(), intervalMinutes, balls.length) : [];

  const toggle = (row: 'day' | 'time') => setOpen(open === row ? null : row);
  // Hjulet og kalenderen viser alltid det som er valgt, så det første trykket velger forslaget.
  const openDay = () => {
    const value = day ?? suggestedDay(firstBall.teeOffAt);
    if (isAndroid) {
      openAndroidTeeOffDate({ value, minimumDate: new Date(), onPick: setDay, open: DateTimePickerAndroid.open });
      return;
    }
    setDay(value);
    toggle('day');
  };
  const openTime = () => {
    const value = time ?? suggestedTime(firstBall.teeOffAt);
    if (isAndroid) {
      openAndroidTeeOffTime({ value, onPick: setTime, open: DateTimePickerAndroid.open });
      return;
    }
    setTime(value);
    toggle('time');
  };

  const submit = async () => {
    if (sending.current || missing || !teeOff || !course || !tee || !draft.balls) return;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    setOpen(null);
    const answer = await setUpRound2(knockout.id, {
      balls: draft.balls,
      courseId: course.id,
      teeBoxId: tee.id,
      firstTeeOffAt: teeOff.toISOString(),
      intervalMinutes,
      timezone: deviceTimeZone(),
    });
    sending.current = false;
    setBusy(false);
    if (answer.ok) {
      const { guestOnlyBalls } = answer;
      leaveWhenFocused(() => backTo(navigation, 'Knockout', { knockoutId: knockout.id, guestOnlyBalls }));
      return;
    }
    setMessage(round2Failure(answer, nameOf));
    if (answer.reason === 'pick_another' || answer.reason === 'player_not_allowed') {
      const refused = new Set(answer.userIds);
      const fromRound1 = knockout.upcoming.flat().flatMap((seat) => ('userId' in seat && refused.has(seat.userId) ? seat.userId : []));
      setCannotGoOn((before) => new Set([...before, ...fromRound1]));
      // En erstatter serveren ikke tar imot, må ut av plassen igjen.
      setReplacements((before) => Object.fromEntries(Object.entries(before).filter(([, { id }]) => !refused.has(id))));
      return;
    }
    void reload();
  };

  const openSeat = typeof open === 'object' && open ? draft.openSeats.find(({ userId }) => userId === open.player) : undefined;
  const close = () => setOpen(null);

  return (
    <ScrollView
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]}
      testID="knockout-round2-screen"
    >
      <PageHead title={KNOCKOUT_TEXT.setUpRound2} sub={ROUND_2_TEXT.sub} />
      <SectionLabel first>{ROUND_2_TEXT.whenAndWhere}</SectionLabel>
      <Card>
        <ValueRow
          label={ROUND_2_TEXT.day}
          value={day && formatWeekdayDayMonth(day)}
          empty={ROUND_2_TEXT.chooseDay}
          expanded={open === 'day'}
          onPress={openDay}
          testID="knockout-round2-day"
        />
        {open === 'day' && day ? (
          <DateTimePicker
            testID="knockout-round2-calendar"
            value={day}
            mode="date"
            display="inline"
            minimumDate={new Date()}
            onValueChange={(_event: DateTimePickerChangeEvent, date: Date) => {
              setDay(date);
              setOpen(null);
            }}
            onDismiss={close}
          />
        ) : null}
        <ValueRow
          label={ROUND_2_TEXT.time}
          value={time && clockOf(time.toISOString())}
          empty={ROUND_2_TEXT.chooseTime}
          expanded={open === 'time'}
          onPress={openTime}
          testID="knockout-round2-time"
          ruled
        />
        {open === 'time' && time ? (
          <DateTimePicker
            testID="knockout-round2-wheel"
            value={time}
            mode="time"
            display="spinner"
            // 24-timers klokke uansett telefonens språk, som `TeeOffPicker`.
            locale="nb-NO"
            minuteInterval={1}
            onValueChange={(_event: DateTimePickerChangeEvent, value: Date) => setTime(value)}
            onDismiss={close}
          />
        ) : null}
        {balls.length > 1 ? (
          <ValueRow
            label={ROUND_2_TEXT.interval}
            value={ROUND_2_TEXT.minutes(intervalMinutes)}
            onPress={() => setOpen('interval')}
            testID="knockout-round2-interval"
            ruled
          />
        ) : null}
        <ValueRow
          label={ROUND_2_TEXT.course}
          value={course?.name ?? null}
          empty={ROUND_2_TEXT.chooseCourse}
          onPress={() => setOpen('course')}
          testID="knockout-round2-course"
          ruled
        />
        <ValueRow
          label={ROUND_2_TEXT.tee}
          value={tee?.name ?? null}
          empty={course ? ROUND_2_TEXT.chooseTee : ROUND_2_TEXT.chooseCourseFirst}
          disabled={!course}
          onPress={() => setOpen('tee')}
          testID="knockout-round2-tee"
          ruled
        />
      </Card>

      {balls.map((ball, i) => (
        <BallCard
          key={ball.key}
          ball={{ ...ball, time: teeOffs[i] ? formatStubClock(teeOffs[i]) : null }}
          below={(row) => {
            const seats = draft.openSeats.filter(({ matchKey }) => matchKey === row.key);
            return seats.length === 0
              ? null
              : seats.map((seat) => (
                  <OutlinedButton
                    key={seat.userId}
                    label={ROUND_2_TEXT.choosePlayer}
                    accessibilityLabel={`${ROUND_2_TEXT.choosePlayer}. ${row.label}`}
                    onPress={() => setOpen({ player: seat.userId })}
                    small
                    style={styles.other}
                    testID={`knockout-other-${seat.userId}`}
                  />
                ));
          }}
        />
      ))}

      <View style={styles.push}>
        {message ? (
          <Text accessibilityRole="alert" style={[text.p13, styles.note, { color: colors.danger }]} testID="knockout-round2-error">
            {message}
          </Text>
        ) : null}
        <Text style={[text.p13, styles.note, { color: colors.text }]} testID="knockout-round2-hint">
          {missing ?? ROUND_2_TEXT.locks}
        </Text>
        <SubmitButton
          label={busy ? ROUND_2_TEXT.submitting : KNOCKOUT_TEXT.setUpRound2}
          isReady={missing === null}
          busy={busy}
          onPress={() => void submit()}
          testID="knockout-round2-submit"
        />
      </View>

      {open === 'interval' ? (
        <ChoiceSheet
          title={ROUND_2_TEXT.interval}
          choices={TEE_INTERVAL_CHOICES.map((n) => ({ id: String(n), title: ROUND_2_TEXT.minutes(n) }))}
          selected={String(intervalMinutes)}
          onSelect={(id) => {
            setIntervalMinutes(TEE_INTERVAL_CHOICES.find((n) => String(n) === id) ?? intervalMinutes);
            close();
          }}
          onClose={close}
          testID="knockout-interval"
        />
      ) : null}
      {open === 'course' ? (
        <ChoiceSheet
          title={ROUND_2_TEXT.course}
          choices={courses?.filter(({ tees }) => tees.length > 0).map(({ id, name: title }) => ({ id, title })) ?? null}
          failed={coursesFailed}
          onRetry={() => {
            setCoursesFailed(false);
            setAttempt((n) => n + 1);
          }}
          selected={courseId}
          onSelect={(id) => {
            const tees = courses?.find((c) => c.id === id)?.tees ?? [];
            if (id !== courseId) setTeeBoxId(tees.length === 1 ? tees[0].id : null);
            setCourseId(id);
            close();
          }}
          search={ROUND_2_TEXT.searchCourse}
          onClose={close}
          testID="knockout-course"
        />
      ) : null}
      {open === 'tee' ? (
        <ChoiceSheet
          title={ROUND_2_TEXT.tee}
          choices={course?.tees.map(({ id, name: title }) => ({ id, title })) ?? null}
          selected={teeBoxId}
          onSelect={(id) => {
            setTeeBoxId(id);
            close();
          }}
          onClose={close}
          testID="knockout-tee"
        />
      ) : null}
      {openSeat ? (
        <OtherPlayerSheet
          seat={openSeat}
          taken={new Set([...draft.view.upcoming.flat().flatMap((seat) => ('userId' in seat ? seat.userId : [])), ...cannotGoOn])}
          guests={guests}
          teeAvailability={teeAvailability(tee)}
          nameOf={nameOf}
          onChoose={(player, isNewGuest) => {
            if (isNewGuest) setGuests((before) => [...before, player]);
            setReplacements((before) => ({ ...before, [openSeat.userId]: player }));
            setMessage(null);
            close();
          }}
          onClose={close}
        />
      ) : null}
    </ScrollView>
  );
}

const clockOf = (iso: string) => formatStubClock(iso)?.replace('kl. ', '') ?? null;

/** Dagen etter runde 1, men aldri før i dag. */
function suggestedDay(teeOffAt: string | null): Date {
  const next = teeOffAt ? new Date(teeOffAt) : new Date(0);
  next.setDate(next.getDate() + 1);
  return new Date(Math.max(next.getTime(), Date.now()));
}

/** Klokkeslettet fra runde 1, ellers ni. */
function suggestedTime(teeOffAt: string | null): Date {
  const time = teeOffAt ? new Date(teeOffAt) : new Date();
  if (!teeOffAt) time.setHours(9, 0, 0, 0);
  return time;
}

function ValueRow({
  label,
  value,
  empty = '',
  ruled = false,
  expanded,
  disabled = false,
  onPress,
  testID,
}: {
  label: string;
  value: string | null;
  /** Når ingenting er valgt. */
  empty?: string;
  ruled?: boolean;
  /** Raden åpner noe rett under seg. */
  expanded?: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value ?? empty}`}
      accessibilityState={{ expanded, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.row, ruled && { borderTopWidth: 1, borderTopColor: colors.divider }]}
      testID={testID}
    >
      <Text style={[text.p13, { color: colors.text }]}>{label}</Text>
      <Text style={[text.p13, styles.value, value ? styles.chosen : null, { color: value ? colors.text : colors.muted }]}>
        {value ?? empty}
      </Text>
      {disabled ? null : (
        <ChevronIcon direction={expanded ? 'down' : 'right'} color={colors.primary} size={16} strokeWidth={2} />
      )}
    </Tap>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 8 },
  row: { minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  value: { flexGrow: 1, flexShrink: 1, textAlign: 'right' },
  chosen: { fontFamily: FONTS.sansSemiBold },
  other: { marginTop: 6, minHeight: 44 },
  push: { marginTop: 'auto', paddingTop: 18 },
  note: { marginBottom: 8, textAlign: 'center' },
});
