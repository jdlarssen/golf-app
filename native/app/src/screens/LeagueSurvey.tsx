// native/app/src/screens/LeagueSurvey.tsx
// #3044: spørreskjemaet til ligaens deltakere, det nettets
// `/liga/[id]/sporreskjema` viser: ett spørsmål om gangen med fremdrift og
// anslag (eierens valg 25.12), kvitteringen når du har svart, og beskjed når
// skjemaet er stengt. Spørsmålene og anslaget er den delte `lib/league/survey.ts`,
// og serveren sier hvilken av de tre du møter (`data/leagueSurvey.ts`).
//
// Tilbake (`docs/user-flows.md` §Tilbake, regel 6): pila, sveipet og
// Android-tilbake går ett spørsmål tilbake, som «Tilbake» i skjemaet. På det
// første forlater du det. Kvitteringen bytter ut skjemaet på samme skjerm, så
// tilbake derfra er skjermen du kom fra: ligaen, eller Hjem når skjemaet åpnet
// seg selv.
//
// Åpnet skjemaet seg selv fra Hjem (`selfOpened`), står «Ikke nå» på hvert
// spørsmål og går rett til Hjem. Varselet blir da stående ulest til skjemaet er
// besvart eller stengt: spilleren ba ikke om å få se det.
//
// Svarene ligger bare på skjermen til de er sendt. Ingenting lagres på
// telefonen (kontrakten). Uten nett står de der, og «Send svarene» prøver igjen.
import { useFocusEffect, useNavigation, usePreventRemove } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { LEAGUE_SURVEY, SURVEY_SEND_AFTER_MS, SURVEY_TEXT_MAX, type SurveyAnswers } from '../../../../lib/league/survey';
import { kickerHeader } from '../components/KickerHeader';
import { KEYBOARD_SCROLL_PROPS, KEYBOARD_TAP_PROPS, useBottomInsetUnlessKeyboard } from '../components/KeyboardInset';
import { LeagueLoadFailed, LeagueLoading } from '../components/league/LeagueStates';
import { surveyHeading } from '../components/league/surveyHeading';
import { SurveyTiles } from '../components/league/SurveyTiles';
import { Tap } from '../components/Tap';
import type { LeagueLoadFailure } from '../data/league';
import { fetchLeagueSurvey, sendLeagueSurvey, type LeagueSurveyPage } from '../data/leagueSurvey';
import { backTo } from '../lib/backTo';
import { LEAGUE_TEXT } from '../lib/leagueCopy';
import {
  SURVEY_TEXT,
  describeSurveySendFailure,
  surveyClosedBody,
  surveyEstimate,
  surveyNotNowHint,
  surveyProgress,
  surveyTimeLeft,
} from '../lib/surveyCopy';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import type { ScreenProps } from '../navigation';
import { FONTS, interLine, useTheme, TITLE_TEXT_CAP } from '../theme';

const { questions } = LEAGUE_SURVEY;

export function LeagueSurvey(props: ScreenProps<'LeagueSurvey'>) {
  // Et varsel om en annen liga bytter bare parameteren på den åpne skjermen, som på ligasiden.
  return <SurveyRoom key={props.route.params.leagueId} {...props} />;
}

function SurveyRoom({ navigation, route }: ScreenProps<'LeagueSurvey'>) {
  const { leagueId, selfOpened = false } = route.params;
  const [survey, setSurvey] = useState<LeagueSurveyPage | null>(null);
  /** Et tidligere svar gjelder, og kvitteringen sier det. */
  const [already, setAlready] = useState(false);
  const seen = !selfOpened || (survey !== null && survey.state !== 'open');
  useMarkVisitRead('leagueSurvey', leagueId, seen);
  const [failure, setFailure] = useState<LeagueLoadFailure | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await fetchLeagueSurvey(leagueId);
    setLoading(false);
    if (!result.ok) {
      setFailure(result.reason);
      return;
    }
    setFailure(null);
    // Et svar som ble spurt om før innsendingen, åpner ikke skjemaet igjen.
    setSurvey((shown) => (shown?.state === 'answered' ? shown : result.survey));
  }, [leagueId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const kicker = survey?.state === 'open' ? survey.leagueName : LEAGUE_TEXT.kicker;
  useLayoutEffect(() => {
    navigation.setOptions(kickerHeader(kicker, SURVEY_TEXT.title));
  }, [navigation, kicker]);

  // Skjemaet står selv om en ny henting feiler: svarene ligger bare her.
  if (survey === null) {
    return failure === null ? (
      <LeagueLoading />
    ) : (
      <LeagueLoadFailed reason={failure} retrying={loading} onRetry={() => void load()} />
    );
  }
  if (survey.state === 'open') {
    return (
      <SurveyForm
        leagueId={leagueId}
        closesAt={survey.closesAt}
        onSaved={(alreadyAnswered) => {
          setAlready(alreadyAnswered);
          setSurvey({ ...survey, state: 'answered' });
        }}
        onNotNow={selfOpened ? () => backTo(navigation, 'Home') : undefined}
      />
    );
  }
  return (
    <SurveyDone
      survey={survey}
      already={already}
      onLeague={() => backTo(navigation, 'League', { leagueId })}
      onCreateGame={() => navigation.navigate('CreateGame')}
    />
  );
}

function SurveyForm({
  leagueId,
  closesAt,
  onSaved,
  onNotNow,
}: {
  leagueId: string;
  closesAt: string;
  onSaved: (alreadyAnswered: boolean) => void;
  /** «Ikke nå», bare når skjemaet åpnet seg selv. */
  onNotNow?: () => void;
}) {
  const navigation = useNavigation();
  const { colors, ui } = useTheme();
  const bottom = useBottomInsetUnlessKeyboard();
  const { width, fontScale } = useWindowDimensions();
  const narrow = width < NARROW;
  const stacked = fontScale > STACKED;
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<SurveyAnswers>({});
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // Knappen er deaktivert først når `sending` er tegnet. Refen stopper trykk nummer to før det.
  const inFlight = useRef(false);

  const question = questions[index]!;
  const answer = answers[question.key];
  const isLast = index === questions.length - 1;
  const heading = SURVEY_TEXT.questions[question.key];

  const back = () => {
    if (inFlight.current) return;
    setError(null);
    setIndex(index - 1);
  };
  // «Ikke nå» er også en fjerning. Refen slipper den gjennom, som i `CreateGame.tsx`.
  const leaving = useRef(false);
  usePreventRemove(index > 0, ({ data }) => {
    if (leaving.current) navigation.dispatch(data.action);
    else back();
  });
  const notNow = () => {
    if (inFlight.current) return;
    leaving.current = true;
    onNotNow?.();
  };

  // Et nytt spørsmål bytter ut det gamle på samme sted: start øverst, og la
  // skjermleseren lese det. Ikke på det første, som ingen har bedt om å flytte til.
  const scroll = useRef<ScrollView>(null);
  const headingRef = useRef<Text>(null);
  const shownIndex = useRef(index);
  const shownAt = useRef(0);
  useEffect(() => {
    if (shownIndex.current === index) return;
    shownIndex.current = index;
    shownAt.current = Date.now();
    scroll.current?.scrollTo({ y: 0, animated: false });
    if (headingRef.current) AccessibilityInfo.sendAccessibilityEvent(headingRef.current, 'focus');
  }, [index]);

  const showError = (text: string) => {
    setError(text);
    // Android leser den av `accessibilityLiveRegion`.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
  };

  const setAnswer = (value: number | string | undefined) => {
    if (inFlight.current) return;
    setAnswers({ ...answers, [question.key]: value });
    setError(null);
  };

  const send = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError(null);
    const result = await sendLeagueSurvey(leagueId, answers);
    inFlight.current = false;
    setSending(false);
    // Ble svarene ikke lagret, står de igjen, og skjermen sier hvorfor.
    if (result.ok) onSaved(result.alreadyAnswered);
    else showError(describeSurveySendFailure(result.reason));
  };

  const forward = () => {
    if (question.required && answer === undefined) showError(SURVEY_TEXT.errors.required);
    else if (isLast) {
      if (Date.now() - shownAt.current >= SURVEY_SEND_AFTER_MS) void send();
    } else {
      setError(null);
      setIndex(index + 1);
    }
  };

  return (
    <ScrollView
      ref={scroll}
      {...KEYBOARD_SCROLL_PROPS}
      {...KEYBOARD_TAP_PROPS}
      contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: bottom + 24 }]}
      testID="survey-form"
    >
      <View style={styles.progress}>
        <Text style={[styles.progressText, { color: colors.muted }]} testID="survey-progress">
          {surveyProgress(index, questions.length)}
        </Text>
        <Text style={[styles.progressText, { color: colors.text }]} testID="survey-minutes-left">
          {surveyTimeLeft(index)}
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: colors.border }]}>
        <View
          style={[
            styles.bar,
            { backgroundColor: colors.primary, width: `${((index + 1) / questions.length) * 100}%` },
          ]}
        />
      </View>

      {index === 0 ? (
        <>
          <Heading title={SURVEY_TEXT.title} subtitle={surveyEstimate()} />
          <View style={[styles.privacy, { backgroundColor: colors.primarySoft, borderColor: colors.youBorder }]}>
            <Text style={[styles.privacyText, { color: colors.successText }]} testID="survey-privacy">
              {SURVEY_TEXT.privacy}
            </Text>
          </View>
        </>
      ) : null}

      <View style={[styles.card, narrow ? styles.cardNarrow : null, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text
          ref={headingRef}
          maxFontSizeMultiplier={QUESTION_MAX_SCALE}
          style={[styles.question, { color: colors.text }]}
          accessibilityRole="header"
          testID="survey-question"
        >
          {heading}
        </Text>
        {question.required ? (
          <Text style={[styles.required, { color: colors.muted }]}>{SURVEY_TEXT.required}</Text>
        ) : null}
        <View style={styles.answer}>
          {question.kind === 'text' ? (
            <TextInput
              key={question.key}
              value={typeof answer === 'string' ? answer : ''}
              onChangeText={setAnswer}
              editable={!sending}
              multiline
              maxLength={SURVEY_TEXT_MAX}
              textAlignVertical="top"
              accessibilityLabel={heading}
              style={[
                styles.input,
                { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text },
              ]}
              testID="survey-text"
            />
          ) : (
            <>
              <SurveyTiles
                key={question.key}
                question={question}
                label={heading}
                value={answer}
                narrow={narrow}
                onChange={setAnswer}
              />
              {!question.required && answer !== undefined ? (
                <Tap
                  accessibilityRole="button"
                  onPress={() => setAnswer(undefined)}
                  style={styles.clear}
                  testID="survey-clear"
                >
                  <Text style={ui.linkText}>{SURVEY_TEXT.clear}</Text>
                </Tap>
              ) : null}
            </>
          )}
        </View>
      </View>

      {error ? (
        <View
          style={[styles.error, { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder }]}
          accessibilityLiveRegion="polite"
        >
          <Text style={[styles.errorText, { color: colors.danger }]} testID="survey-error">
            {error}
          </Text>
        </View>
      ) : null}
      {isLast ? <Text style={[styles.note, { color: colors.muted }]}>{SURVEY_TEXT.finalNote}</Text> : null}

      <View style={[styles.actions, stacked ? styles.stacked : null]}>
        {index > 0 ? (
          <Tap
            accessibilityRole="button"
            accessibilityState={{ disabled: sending }}
            disabled={sending}
            onPress={back}
            style={[ui.buttonSecondary, stacked ? styles.stackedAction : styles.action, { borderColor: colors.border }]}
            testID="survey-back"
          >
            <Text style={[ui.buttonSecondaryText, { color: colors.text }]}>{SURVEY_TEXT.back}</Text>
          </Tap>
        ) : null}
        <Tap
          accessibilityRole="button"
          accessibilityState={{ disabled: sending, busy: sending }}
          disabled={sending}
          onPress={forward}
          style={[ui.button, stacked ? styles.stackedAction : styles.action, sending ? styles.dimmed : null]}
          testID="survey-forward"
        >
          <Text style={ui.buttonText}>
            {!isLast ? SURVEY_TEXT.next : sending ? SURVEY_TEXT.submitting : SURVEY_TEXT.submit}
          </Text>
        </Tap>
      </View>
      {onNotNow ? (
        <Tap
          accessibilityRole="button"
          accessibilityState={{ disabled: sending }}
          disabled={sending}
          onPress={notNow}
          style={[styles.notNow, sending ? styles.dimmed : null]}
          testID="survey-not-now"
        >
          <Text style={[ui.buttonSecondaryText, { color: colors.text }]}>{SURVEY_TEXT.notNow.button}</Text>
        </Tap>
      ) : null}
      {onNotNow && index === 0 ? (
        <Text style={[styles.hint, { color: colors.muted }]} testID="survey-not-now-hint">
          {surveyNotNowHint(closesAt)}
        </Text>
      ) : null}
    </ScrollView>
  );
}

/** Kvitteringen, eller beskjeden om at fristen er ute. */
function SurveyDone({
  survey,
  already,
  onLeague,
  onCreateGame,
}: {
  survey: LeagueSurveyPage;
  already: boolean;
  onLeague: () => void;
  /** Står bare når du har svart. */
  onCreateGame: () => void;
}) {
  const { colors, ui } = useTheme();
  const bottom = useBottomInsetUnlessKeyboard();
  const answered = survey.state === 'answered';
  const receipt = already ? SURVEY_TEXT.receipt.already : SURVEY_TEXT.receipt.body;
  return (
    <ScrollView
      {...KEYBOARD_SCROLL_PROPS}
      contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: bottom + 24 }]}
      testID={answered ? 'survey-receipt' : 'survey-closed'}
    >
      <Heading title={SURVEY_TEXT.title} subtitle={survey.leagueName} />
      <View style={[styles.doneCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.doneTitle, { color: colors.text }]} accessibilityRole="header">
          {answered ? SURVEY_TEXT.receipt.title : SURVEY_TEXT.closed.title}
        </Text>
        <Text style={[styles.doneBody, { color: colors.muted }]}>
          {answered ? receipt : surveyClosedBody(survey.closesAt)}
        </Text>
        <Tap accessibilityRole="button" onPress={onLeague} style={[ui.button, styles.toLeague]} testID="survey-to-league">
          <Text maxFontSizeMultiplier={DONE_BUTTON_MAX_SCALE} style={ui.buttonText}>{SURVEY_TEXT.toLeague}</Text>
        </Tap>
        {answered ? (
          <Tap accessibilityRole="button" onPress={onCreateGame} style={[ui.buttonSecondary, styles.createGame]} testID="survey-create-game">
            <Text maxFontSizeMultiplier={DONE_BUTTON_MAX_SCALE} style={ui.buttonSecondaryText}>{SURVEY_TEXT.createGame}</Text>
          </Tap>
        ) : null}
      </View>
    </ScrollView>
  );
}

function Heading({ title, subtitle }: { title: string; subtitle: string }) {
  const { colors } = useTheme();
  return (
    <View>
      <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[styles.subtitle, { color: colors.muted }]}>{subtitle}</Text>
    </View>
  );
}

/** Smalere enn dette får kortet og de seks rutene mindre luft, så hver rute er minst 44 pt bred. */
const NARROW = 390;
/** Større skrift enn dette: knappene står under hverandre, så «svarene» ikke deles. */
const STACKED = 1.9;
/** Spørsmålet vokser hit. Større enn dette deles «oppsummeringen» på en telefon som er 360 bred. */
const QUESTION_MAX_SCALE = 2.2;
/**
 * Knappene i kvitteringen vokser hit, så «Opprett spill» står på én linje. Det er 94,7
 * bredt i 16 pt, og knappen har 214 inni på den smaleste telefonen (320). På to linjer
 * viste iPhone bare «Opprett sp» (sett på 402 med største skrift).
 */
const DONE_BUTTON_MAX_SCALE = 2.2;

// Linjeboksen har egne marger (`theme.ts`); tegningens luft legges oppå.
const SUBTITLE = interLine(14, 20, { multiline: true });
const REQUIRED = interLine(13, 19.5);
const NOTE = interLine(14, 20, { multiline: true });
const DONE_BODY = interLine(15, 22.5, { multiline: true });

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingTop: 8, paddingHorizontal: 20 },
  // Med stor tekst står de to under hverandre.
  progress: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, marginBottom: 8 },
  progressText: { ...interLine(13, 19.5), flexShrink: 1, fontFamily: FONTS.sansMedium, fontVariant: ['tabular-nums'] },
  track: { height: 4, borderRadius: 4, marginBottom: 24 },
  bar: { height: 4, borderRadius: 4 },
  // -.02em i tegningen: med den står tittelen på én linje.
  title: { ...surveyHeading(30, 37.5), letterSpacing: -0.6 },
  subtitle: { ...SUBTITLE, fontFamily: FONTS.sans, marginTop: 6 + SUBTITLE.marginTop },
  privacy: { borderRadius: 12, borderWidth: 1, paddingVertical: 12, paddingHorizontal: 16, marginVertical: 20 },
  privacyText: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansMedium },
  card: { borderRadius: 16, borderWidth: 1, padding: 20 },
  cardNarrow: { paddingHorizontal: 16 },
  question: { ...interLine(15, 21, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  required: { ...REQUIRED, fontFamily: FONTS.sans, marginTop: 2 + REQUIRED.marginTop },
  answer: { marginTop: 12 },
  input: {
    minHeight: 98,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: 16,
    lineHeight: 24,
    fontFamily: FONTS.sans,
  },
  // 44 pt høy, med 12 av kortets luft under seg, som på nettet.
  clear: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 4, marginBottom: -12 },
  error: { borderRadius: 12, borderWidth: 1, paddingVertical: 12, paddingHorizontal: 16, marginTop: 16 },
  errorText: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansMedium },
  note: { ...NOTE, fontFamily: FONTS.sans, marginTop: 20 + NOTE.marginTop },
  actions: { flexDirection: 'row', gap: 12, marginTop: 20 },
  action: { flex: 1, marginTop: 0 },
  stacked: { flexDirection: 'column' },
  stackedAction: { marginTop: 0 },
  dimmed: { opacity: 0.5 },
  notNow: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  hint: { ...NOTE, fontFamily: FONTS.sans, textAlign: 'center', marginTop: 8 + NOTE.marginTop },
  doneCard: { borderRadius: 16, borderWidth: 1, padding: 24, marginTop: 24 },
  doneTitle: { ...surveyHeading(24, 31.2), letterSpacing: -0.48 },
  doneBody: { ...DONE_BODY, fontFamily: FONTS.sans, marginTop: 8 + DONE_BODY.marginTop },
  toLeague: { marginTop: 20 },
  createGame: { marginTop: 12 },
});
