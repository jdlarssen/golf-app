// native/app/src/screens/CreateCourse.tsx
// #2757: «Ny bane». Arrangøren som ikke finner banen i veiviseren, legger den inn
// her: navn, hull med par og indeks, og minst én tee med slope og CR.
//
// **Egen skjerm, ikke et understeg.** Veiviseren står montert under med alt du har
// valgt. Lagret bane går tilbake dit med `backTo`, og skjemaet er borte fra
// tilbake-veien (`docs/user-flows.md` §Tilbake, regel 3). Pil, sveip og
// Android-tilbake lukker skjemaet uten spørsmål, som `EditProfile`. Mens lagringen
// pågår, gjør tilbake ingenting, som publiseringen i veiviseren.
//
// **Fra banesiden** (#3101, `returnTo: 'Courses'`): en lagret bane fører tilbake
// til banesiden i Klubbhuset, der den står i lista. Det samme gjør «Bruk denne»: banen finnes
// alt, og den står i søket der.
//
// **«Rett banen»** (#3101 PR 2, `courseId`): samme skjema, fylt ut med banen.
// Overskriften og knappen sier om endringen lagres med en gang eller blir et
// forslag til admin (`courseEditMode`, bare for ordene). Ruta avgjør selv
// (`saveCourseChange`). Svaret fører tilbake til banesiden med kvitteringen.
// Appen skriver aldri selv til banetabellene.
//
// **Skjermen kjenner ingen regel.** Knappen spør `courseDraftProblem`, og den spør
// den samme parseren som nettets serveraksjon bruker (`courseDraft.ts`).
//
// **Lagring krever nett**, som publiseringen av en runde. Et påbegynt skjema
// overlever ikke at appen lukkes.
import { usePreventRemove } from '@react-navigation/native';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Keyboard, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Tap } from '../components/Tap';
import { HoleGrid } from '../components/course/HoleGrid';
import { SimilarCoursesPanel } from '../components/course/SimilarCoursesPanel';
import { TeeTable } from '../components/course/TeeTable';
import { Field } from '../components/create/primitives';
import { KEYBOARD_SCROLL_PROPS, useBottomInsetUnlessKeyboard, SearchScrollView } from '../components/KeyboardInset';
import { fetchCourseForChange, saveCourseChange, type CourseForChange } from '../data/courseChange';
import { createCourse } from '../data/createCourse';
import { isDeviceOnline } from '../data/syncTriggers';
import { backTo } from '../lib/backTo';
import { useLeaveWhenFocused } from '../lib/useLeaveWhenFocused';
import {
  COURSE_CHANGE_TEXT,
  COURSE_TEXT,
  describeCourseChangeFailure,
  describeCourseProblem,
  describeCourseSaveFailure,
} from '../lib/courseCopy';
import { formatDayMonth } from '../lib/display';
import { FILTER_FIELDS, firstBlockedWordLine } from '../lib/moderationCopy';
import {
  courseDraftFromLayout,
  courseDraftProblem,
  emptyCourseDraft,
  parseCourseDraft,
  type CourseDraft,
} from '../lib/courseDraft';
import type { ParsedCourseForm } from '../../../../lib/courses/parseCourseForm';
import { useSession } from '../session';
import type { ScreenProps } from '../navigation';
import { useTheme } from '../theme';
import { NoticeText } from '../components/NoticeText';

export function CreateCourse({ navigation, route }: ScreenProps<'CreateCourse'>) {
  const { courseId } = route.params;
  if (courseId) return <ChangeCourse navigation={navigation} route={route} courseId={courseId} />;
  return <CourseFormScreen navigation={navigation} route={route} initial={emptyCourseDraft(route.params.name ?? '')} />;
}

/** Hva lagringen svarte: videre (skjemaet lukkes), eller linja under knappen. */
type SubmitResult = { ok: true; leave: () => void } | { ok: false; message: string };

/** «Rett banen»: banen lastes først, så står skjemaet med den. */
function ChangeCourse({
  navigation,
  route,
  courseId,
}: ScreenProps<'CreateCourse'> & { courseId: string }) {
  const { colors, ui } = useTheme();
  const { userId } = useSession();
  const [loaded, setLoaded] = useState<CourseForChange | null | 'failed' | 'loading'>('loading');
  // Økes av «Prøv igjen», så lesingen går en gang til.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    fetchCourseForChange(courseId, userId).then(
      (course) => {
        if (!cancelled) setLoaded(course);
      },
      (err: unknown) => {
        console.error('[CreateCourse] lesingen av banen feilet', err);
        if (!cancelled) setLoaded('failed');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [courseId, userId, attempt]);
  const retry = () => {
    setLoaded('loading');
    setAttempt((n) => n + 1);
  };

  // «Bane» til vi vet måten, så toppen aldri sier «Ny bane» om en bane som finnes.
  const mode = typeof loaded === 'object' && loaded !== null ? loaded.mode : null;
  useEffect(() => {
    navigation.setOptions({
      title:
        mode === 'direct'
          ? COURSE_CHANGE_TEXT.directHeading
          : mode === 'propose'
            ? COURSE_CHANGE_TEXT.proposeHeading
            : COURSE_CHANGE_TEXT.kicker,
    });
  }, [mode, navigation]);

  if (loaded === 'loading') {
    return (
      <View style={ui.centered} testID="course-change-loading">
        <ActivityIndicator color={colors.primary} />
        <Text style={ui.muted}>{COURSE_CHANGE_TEXT.loading}</Text>
      </View>
    );
  }
  if (loaded === 'failed' || loaded === null) {
    return (
      <View style={[ui.centered, styles.failed]} testID="course-change-load-failed">
        <Text style={ui.error}>{loaded === null ? COURSE_CHANGE_TEXT.notFound : COURSE_CHANGE_TEXT.loadFailed}</Text>
        {loaded === 'failed' ? (
          <Tap style={ui.button} accessibilityRole="button" onPress={retry} testID="course-change-retry">
            <Text style={ui.buttonText}>{COURSE_CHANGE_TEXT.retry}</Text>
          </Tap>
        ) : null}
      </View>
    );
  }

  const direct = loaded.mode === 'direct';
  const submit = async (parsed: ParsedCourseForm): Promise<SubmitResult> => {
    const result = await saveCourseChange(courseId, parsed, loaded.loadedAt);
    if (!result.ok) return { ok: false, message: describeCourseChangeFailure(result.reason) };
    const notice = result.mode === 'saved' ? 'course_saved' : 'course_proposed';
    return { ok: true, leave: () => backTo(navigation, 'Courses', { notice, courseName: parsed.name }) };
  };
  return (
    <CourseFormScreen
      navigation={navigation}
      route={route}
      initial={courseDraftFromLayout(loaded.layout)}
      submit={submit}
      intro={
        <>
          <Text style={ui.muted} testID={`course-change-subtitle-${loaded.mode}`}>
            {loaded.asAdmin
              ? COURSE_CHANGE_TEXT.adminSubtitle
              : direct
                ? COURSE_CHANGE_TEXT.directSubtitle(loaded.layout.name)
                : loaded.reason === 'fixed'
                  ? COURSE_CHANGE_TEXT.proposeSubtitle
                  : COURSE_CHANGE_TEXT.proposeSubtitleNotYours}
          </Text>
          {loaded.pendingSince ? (
            <View
              style={[styles.pending, { backgroundColor: colors.surface, borderColor: colors.border }]}
              testID="course-change-pending"
            >
              <Text style={ui.muted}>
                {COURSE_CHANGE_TEXT.pending(formatDayMonth(loaded.pendingSince) ?? '')}
              </Text>
            </View>
          ) : null}
        </>
      }
      saveLabel={direct ? COURSE_CHANGE_TEXT.saveLabel : COURSE_CHANGE_TEXT.sendLabel}
      savingLabel={direct ? COURSE_TEXT.saving : COURSE_CHANGE_TEXT.sending}
    />
  );
}

/**
 * Selve skjemaet. Uten `submit` er det «Ny bane» (`createCourse`, tilbake til
 * veiviseren eller banesiden); med `submit` er det «Rett banen».
 */
function CourseFormScreen({
  navigation,
  route,
  initial,
  submit,
  intro,
  saveLabel = COURSE_TEXT.save,
  savingLabel = COURSE_TEXT.saving,
}: ScreenProps<'CreateCourse'> & {
  initial: CourseDraft;
  submit?: (parsed: ParsedCourseForm) => Promise<SubmitResult>;
  intro?: ReactNode;
  saveLabel?: string;
  savingLabel?: string;
}) {
  const { colors, ui } = useTheme();
  const bottomInset = useBottomInsetUnlessKeyboard();
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const fromCourses = route.params.returnTo === 'Courses';
  const leave = (courseId: string) =>
    fromCourses ? backTo(navigation, 'Courses') : backTo(navigation, 'CreateGame', { createdCourseId: courseId });

  const scroll = useRef<ScrollView>(null);

  const problem = useMemo(() => courseDraftProblem(draft), [draft]);
  const blocked = problem !== null || busy;

  // Svaret skal lande på skjermen det ble sendt fra. Var skjemaet lukket, ville
  // `backTo` truffet veiviseren, som da gikk ett steg tilbake av seg selv, og den
  // lagrede banen ble ikke valgt. Settes rett før `backTo`, så sperra slipper den
  // gjennom, samme mønster som `EndGame.tsx`.
  const leavingRef = useRef(false);
  // `busy` is drawn one render late; the ref stops a second tap before that.
  const saving = useRef(false);
  const leaveWhenFocused = useLeaveWhenFocused(navigation);
  usePreventRemove(busy, ({ data }) => {
    if (leavingRef.current) navigation.dispatch(data.action);
  });

  async function create(parsed: ParsedCourseForm): Promise<SubmitResult> {
    const result = await createCourse(parsed);
    if (!result.ok) return { ok: false, message: describeCourseSaveFailure(result.code) };
    // A screen opened on top (a push notification) stays in front; the
    // wizard gets the course when this screen is in front again.
    return { ok: true, leave: () => leave(result.courseId) };
  }

  async function save() {
    // Svaret står under knappen, der tastaturet ville dekket det.
    Keyboard.dismiss();
    // Dobbelttrykk-låsen står først: kallet er ikke idempotent.
    if (blocked || saving.current) return;
    // #3019: ordfilteret før skrivingen, med feltets navn (tegning 14). Tee-ene
    // fra fargechipsene har faste navn; bare «+ Annen» kan bære et ord herfra.
    const blockedLine = firstBlockedWordLine([
      { field: FILTER_FIELDS.course, value: draft.name },
      ...draft.tees.map((tee) => ({ field: FILTER_FIELDS.tee, value: tee.name })),
    ]);
    if (blockedLine) {
      setFailure(blockedLine);
      return;
    }
    if (!isDeviceOnline()) {
      setFailure(describeCourseSaveFailure('network'));
      return;
    }
    saving.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const parsed = parseCourseDraft(draft);
      const result = await (submit ?? create)(parsed);
      if (result.ok) {
        leaveWhenFocused(() => {
          leavingRef.current = true;
          result.leave();
        });
        return;
      }
      setFailure(result.message);
    } catch {
      setFailure(describeCourseSaveFailure('db'));
    } finally {
      saving.current = false;
    }
    // Bevisst utenfor `finally`: på suksess er skjermen borte.
    setBusy(false);
  }

  // Feilen står under knappen, og knappen kan stå helt nederst på skjermen. Uten
  // dette ser et trykk på «Lagre bane» ut som om ingenting skjedde.
  useEffect(() => {
    if (failure) scroll.current?.scrollToEnd();
  }, [failure]);

  return (
    <SearchScrollView
      ref={scroll}
      {...KEYBOARD_SCROLL_PROPS}
      // Et trykk på par eller «Lagre bane» skal virke med tastaturet oppe.
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[ui.scroll, { paddingBottom: 20 + bottomInset }]}
      testID="create-course-screen"
    >
      {intro ?? <Text style={ui.muted}>{COURSE_TEXT.subtitle}</Text>}

      <Field label={COURSE_TEXT.nameLabel}>
        <TextInput
          testID="course-name"
          style={ui.input}
          value={draft.name}
          onChangeText={(name) => setDraft((prev) => ({ ...prev, name }))}
          placeholder={COURSE_TEXT.namePlaceholder}
          placeholderTextColor={colors.muted}
          autoCapitalize="words"
          autoCorrect={false}
        />
      </Field>

      {/* «Finnes banen alt?» hører til en ny bane; en bane du retter, finnes. */}
      {submit ? null : <SimilarCoursesPanel query={draft.name} onUse={leave} />}

      <HoleGrid draft={draft} onChange={setDraft} />

      <TeeTable
        tees={draft.tees}
        nine={draft.holeCount === 9}
        onTees={(tees) => setDraft((prev) => ({ ...prev, tees }))}
      />

      <Tap
        testID="course-save"
        accessibilityRole="button"
        accessibilityState={{ disabled: blocked }}
        disabled={blocked}
        style={[ui.button, styles.save, blocked && styles.dimmed]}
        onPress={() => void save()}
      >
        <Text style={ui.buttonText}>{busy ? savingLabel : saveLabel}</Text>
      </Tap>

      {problem ? (
        <Text style={[ui.muted, styles.status]} testID="course-save-status">
          {describeCourseProblem(problem)}
        </Text>
      ) : null}
      {failure ? (
        <NoticeText style={[ui.error, styles.status]} testID="course-save-error">
          {failure}
        </NoticeText>
      ) : null}
    </SearchScrollView>
  );
}

const styles = StyleSheet.create({
  save: { marginTop: 24 },
  dimmed: { opacity: 0.5 },
  status: { marginTop: 8, textAlign: 'center' },
  failed: { gap: 12 },
  pending: { borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, marginTop: 8 },
});
