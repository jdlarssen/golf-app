/**
 * The questionnaire to a league's players (#3044): the questions, what an
 * answer may hold, and what a player meets. Pure and free of `@/` imports, so
 * the native app reads the same file.
 *
 * The words live in `messages/*.json` under `leagueSurvey` (the app keeps a
 * copy that a test holds equal). Here are only keys, scales and options.
 *
 * There is one set, and the answers are read with it. `league_surveys.question_set`
 * keeps which set a league was asked. Before the questions change: give the new
 * set its own `id`, and make `buildSurveyResults` read with the league's set.
 */

type Base = { key: string; required?: true };
export type SurveyScaleQuestion = Base & {
  kind: 'scale';
  min: number;
  max: number;
  /** An answer outside the scale: «Har ikke gjort det». */
  optOut?: 'not_done';
};
export type SurveyChoiceQuestion = Base & { kind: 'choice'; options: readonly string[] };
export type SurveyTextQuestion = Base & { kind: 'text' };
export type SurveyQuestion = SurveyScaleQuestion | SurveyChoiceQuestion | SurveyTextQuestion;

const YES_MAYBE_NO = ['yes', 'maybe', 'no'] as const;

const QUESTIONS = [
  { key: 'league_satisfaction', kind: 'scale', min: 1, max: 5, required: true },
  { key: 'league_best', kind: 'text' },
  { key: 'league_better', kind: 'text' },
  { key: 'scoring_ease', kind: 'scale', min: 1, max: 5 },
  { key: 'marker_ease', kind: 'scale', min: 1, max: 5, optOut: 'not_done' },
  { key: 'table_value', kind: 'scale', min: 1, max: 5 },
  { key: 'annoyances', kind: 'text' },
  { key: 'use_outdoors', kind: 'choice', options: YES_MAYBE_NO },
  { key: 'use_again', kind: 'text' },
  { key: 'next_winter', kind: 'choice', options: YES_MAYBE_NO },
  { key: 'recommend', kind: 'scale', min: 0, max: 10 },
  { key: 'platform', kind: 'choice', options: ['ios', 'android', 'web'] },
] as const satisfies readonly SurveyQuestion[];

export type SurveyQuestionKey = (typeof QUESTIONS)[number]['key'];

export const LEAGUE_SURVEY: {
  id: string;
  questions: ReadonlyArray<SurveyQuestion & { key: SurveyQuestionKey }>;
} = { id: 'league-v1', questions: QUESTIONS };

/** What one answer is reckoned to take: a tap, or a line of text. An estimate, not a measurement. */
const SECONDS_PER_ANSWER = { scale: 10, choice: 10, text: 25 } as const satisfies Record<SurveyQuestion['kind'], number>;

/**
 * Whole minutes left when question `index` (from 0) comes up; 0 is «under a
 * minute». It follows the question, never a clock: someone who takes their
 * time over a text is never told that time is up (the owner's choice 25.12).
 */
export function surveyMinutesLeft(index: number): number {
  const seconds = QUESTIONS.slice(index).reduce((sum, q) => sum + SECONDS_PER_ANSWER[q.kind], 0);
  return Math.round(seconds / 60);
}

/** «Det tar omtrent 3 minutter»: on the card, in the notice, in the mail and over question 1. */
export const SURVEY_MINUTES = surveyMinutesLeft(0);

/**
 * Answers cannot be changed once sent, so sending takes a press of its own. A
 * press this soon after the last question came up was meant for «Neste».
 */
export const SURVEY_SEND_AFTER_MS = 600;

/** Longest free text, in characters as an input counts them. */
export const SURVEY_TEXT_MAX = 1000;

/** How long it stands open. It closes 23:59 in Oslo on the last day. */
export const SURVEY_OPEN_DAYS = 14;

/** The questionnaire is sent once the league is over. The page and the sender both ask here. */
export const canSendSurvey = (leagueStatus: string): boolean => leagueStatus === 'finished';

/**
 * With fewer answers than this it is too easy to see who wrote what. A global
 * admin reads the answers, so their own never counts towards it.
 */
export const SURVEY_MIN_ANSWERS = 3;

/** An answer sent right before the deadline is in the base by then, whichever clock closed it. */
export const SURVEY_SETTLE_MS = 60 * 1000;

/**
 * Why the admin does not get the answers yet, `null` when they are shown.
 * `answered` is without the global admins' own. The players are promised this
 * before they answer (`leagueSurvey.privacy`).
 */
export function surveyAnswersHeld(
  closesAt: string,
  answered: number,
  now: number,
): 'open' | 'soon' | 'few' | null {
  const closedFor = now - Date.parse(closesAt);
  if (closedFor < 0) return 'open';
  if (closedFor < SURVEY_SETTLE_MS) return 'soon';
  return answered < SURVEY_MIN_ANSWERS ? 'few' : null;
}

export type SurveyAnswers = Partial<Record<SurveyQuestionKey, number | string>>;

export type ParsedSurveyAnswers =
  | { ok: true; answers: SurveyAnswers }
  | { ok: false; error: 'invalid' | 'required_missing' };

/** NUL and half a surrogate pair: Postgres refuses both in `jsonb`. */
const UNSTORABLE = /[\u0000\ud800-\udfff]/gu;

/** The stored value, `null` for an empty text, `undefined` for one that is not allowed. */
function parseValue(question: SurveyQuestion, value: unknown): number | string | null | undefined {
  switch (question.kind) {
    case 'scale': {
      if (question.optOut !== undefined && value === question.optOut) return value;
      const inScale =
        typeof value === 'number' && Number.isInteger(value) && value >= question.min && value <= question.max;
      return inScale ? value : undefined;
    }
    case 'choice':
      return typeof value === 'string' && question.options.includes(value) ? value : undefined;
    case 'text': {
      if (typeof value !== 'string') return undefined;
      const text = value.replace(UNSTORABLE, '').trim();
      if (text.length > SURVEY_TEXT_MAX) return undefined;
      return text === '' ? null : text;
    }
  }
}

/**
 * What a player sent, checked against the questions. An unknown key or a value
 * outside its question refuses the whole form: only our own forms send it.
 */
export function parseSurveyAnswers(raw: unknown): ParsedSurveyAnswers {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'invalid' };
  const answers: SurveyAnswers = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    const question = LEAGUE_SURVEY.questions.find((q) => q.key === key);
    const parsed = question && parseValue(question, value);
    if (!question || parsed === undefined) return { ok: false, error: 'invalid' };
    if (parsed !== null) answers[question.key] = parsed;
  }
  const missing = LEAGUE_SURVEY.questions.some((q) => q.required && answers[q.key] === undefined);
  return missing ? { ok: false, error: 'required_missing' } : { ok: true, answers };
}

export type SurveyState = 'open' | 'answered' | 'closed';

/**
 * What a player in the league meets. `null`: nothing has been sent. Whoever has
 * answered sees the receipt also after the deadline. `submit_league_survey`
 * (0277) decides in the same order.
 */
export function surveyStateFor(
  survey: { closes_at: string } | null,
  answered: boolean,
  now: number,
): SurveyState | null {
  if (!survey) return null;
  if (answered) return 'answered';
  return Date.parse(survey.closes_at) > now ? 'open' : 'closed';
}

/** Two questionnaires never open by themselves within this long. */
export const SURVEY_OPENING_PAUSE_MS = 24 * 60 * 60 * 1000;

/** A player's first notice about a questionnaire. `shown_at`: they have had it open. */
export type SurveyInvite = { league_id: string; closes_at: string; shown_at?: string | null };

/**
 * The leagues whose questionnaire may still open by itself for a player, the
 * nearest deadline first. Once per league, also when it has two first notices.
 */
export function surveysToOpen(invites: readonly SurveyInvite[], now: number): string[] {
  const shown = new Map(invites.flatMap((i) => (i.shown_at ? [[i.league_id, Date.parse(i.shown_at)] as const] : [])));
  if ([...shown.values()].some((at) => now - at < SURVEY_OPENING_PAUSE_MS)) return [];
  const left = invites
    .filter((i) => !shown.has(i.league_id) && Date.parse(i.closes_at) > now)
    .sort((a, b) => Date.parse(a.closes_at) - Date.parse(b.closes_at));
  return [...new Set(left.map((i) => i.league_id))];
}
