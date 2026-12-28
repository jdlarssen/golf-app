'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TopBar } from '@/components/ui/TopBar';
import { useRouter } from '@/i18n/navigation';
import {
  LEAGUE_SURVEY,
  SURVEY_MINUTES,
  SURVEY_SEND_AFTER_MS,
  SURVEY_TEXT_MAX,
  surveyMinutesLeft,
} from '@/lib/league/survey';
import { submitLeagueSurveyAction } from './actions';
import { SurveyDone } from './SurveyDone';
import { SurveyTiles } from './SurveyTiles';
import { QUESTION_PARAM, useSurveyDraft } from './useSurveyDraft';

const { questions } = LEAGUE_SURVEY;

/**
 * Why the call never got an answer. A player who is signed out is stopped by
 * the sign-in gate (`proxy.ts`), before the action can say so. Asking for this
 * same page tells the two apart: the gate redirects, a lost connection throws.
 */
const whyNoAnswer = () =>
  fetch(window.location.href, { method: 'HEAD', redirect: 'manual' }).then(
    (page) => (page.type === 'opaqueredirect' ? 'signed_out' : 'failed') as 'signed_out' | 'failed',
    () => 'failed' as const,
  );

/**
 * #3044: the questionnaire, one question at a time (the owner's choice 25.12),
 * with how many questions and about how many minutes are left. `useSurveyDraft`
 * keeps the answers until they are sent, through «Tilbake», a reload and a
 * failed send. When they are saved, the page itself is read again and shows the
 * receipt.
 *
 * One that opened by itself (`selfOpened`) has «Ikke nå» on every question.
 */
export function SurveyForm({
  leagueId,
  leagueName,
  playerId,
  backHref,
  selfOpened,
  closesAt,
}: {
  leagueId: string;
  leagueName: string;
  playerId: string;
  backHref: string;
  selfOpened: boolean;
  closesAt: number;
}) {
  const t = useTranslations('leagueSurvey');
  const router = useRouter();
  const { index, answers, ...draft } = useSurveyDraft(leagueId, playerId);
  const [failure, setFailure] = useState<{
    index: number;
    kind: 'required' | 'failed' | 'signed_out' | 'closed' | 'not_participant';
  } | null>(null);
  const [already, setAlready] = useState(false);
  const [pending, startTransition] = useTransition();

  const question = questions[index]!;
  const answer = answers[question.key];
  // «Velg et svar» belongs to its question. That nothing was saved stands on
  // every question, also when the player has swiped back while it was sending.
  const error = failure && (failure.kind !== 'required' || failure.index === index) ? failure.kind : null;
  const isLast = index === questions.length - 1;
  const afterSignIn = `/liga/${leagueId}/sporreskjema?${selfOpened ? 'apnet=1&' : ''}${QUESTION_PARAM}=${index + 1}`;
  const headingId = `survey-question-${question.key}`;

  // A new question replaces the old one in place: start at its top, and let a
  // screen reader read it. Not on the first render, which nobody asked to move.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownIndex = useRef(index);
  const shownAt = useRef(0);
  useEffect(() => {
    if (shownIndex.current === index) return;
    shownIndex.current = index;
    shownAt.current = Date.now();
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [index]);

  // Next hides a page one leaves and shows it again as it was. «Du er logget ut»
  // is not true for a player who comes back from the sign-in; the others still are.
  useEffect(() => () => setFailure((now) => (now?.kind === 'signed_out' ? null : now)), []);

  function setAnswer(value: number | string | undefined) {
    draft.save({ ...answers, [question.key]: value });
    setFailure(null);
  }

  function send() {
    setFailure(null);
    startTransition(async () => {
      // A dropped connection rejects the call; the answers stay in the form.
      const result = await submitLeagueSurveyAction(leagueId, playerId, answers).catch(whyNoAnswer);
      if (result === 'saved' || result === 'already_answered') {
        // Not in the transition: the form must stand still before the history moves.
        draft.finish();
        startTransition(() => setAlready(result === 'already_answered'));
        return;
      }
      // Not saved: the answers stay, and the player is told why.
      const kind = result === 'invalid' || result === 'required_missing' ? 'failed' : result;
      // After an await an update falls outside the transition. Back inside it,
      // the message and the open button arrive together.
      startTransition(() => setFailure({ index, kind }));
    });
  }

  function forward() {
    if (question.required && answer === undefined) setFailure({ index, kind: 'required' });
    else if (isLast) {
      if (Date.now() - shownAt.current >= SURVEY_SEND_AFTER_MS) send();
    } else {
      setFailure(null);
      draft.forward();
    }
  }

  const topBar = (
    // The arrow leads nowhere while it is sending: a player who had left would
    // never hear that it failed. The menu at the bottom is the way out.
    <div
      className="contents"
      onClickCapture={(e) => {
        if (!pending) return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <TopBar backHref={backHref} kicker={leagueName} kickerOneLine />
    </div>
  );
  if (already) {
    return (
      <>
        {topBar}
        <SurveyDone state="already" leagueId={leagueId} closesAt={closesAt} />
      </>
    );
  }

  return (
    <div data-testid="survey-form">
      {topBar}
      <div className="mb-2 flex justify-between gap-3 text-[13px] font-medium tabular-nums">
        <span className="text-muted" data-testid="survey-progress">
          {t('progress', { current: index + 1, total: questions.length })}
        </span>
        <span className="text-text" data-testid="survey-minutes-left">
          {t('minutesLeft', { minutes: surveyMinutesLeft(index) })}
        </span>
      </div>
      <div aria-hidden className="mb-6 h-1 rounded bg-border">
        <div className="h-1 rounded bg-primary" style={{ width: `${((index + 1) / questions.length) * 100}%` }} />
      </div>

      {index === 0 ? (
        <>
          <h1 className="font-serif text-3xl font-medium leading-tight tracking-tight text-text">{t('title')}</h1>
          <p className="mt-1.5 text-sm text-muted">{t('estimate', { minutes: SURVEY_MINUTES })}</p>
          <p className="my-5 rounded-xl border border-success/40 bg-primary-soft px-4 py-3 text-sm font-medium text-success-text">
            {t('privacy')}
          </p>
        </>
      ) : (
        <h1 className="sr-only">{t('title')}</h1>
      )}

      <Card className="px-5 py-5 max-[390px]:px-4 sm:px-5 sm:py-5">
        <h2
          id={headingId}
          ref={headingRef}
          tabIndex={-1}
          className="font-sans text-[15px] font-semibold leading-[1.4] text-text"
        >
          {t(`questions.${question.key}`)}
        </h2>
        {question.required && <p className="mt-0.5 text-[13px] text-muted">{t('required')}</p>}
        <div className="mt-3">
          {question.kind === 'text' ? (
            <textarea
              key={question.key}
              aria-labelledby={headingId}
              rows={3}
              maxLength={SURVEY_TEXT_MAX}
              value={answer ?? ''}
              onChange={(e) => setAnswer(e.target.value)}
              // 16 px: iOS zooms in on a field with smaller text.
              className="block w-full resize-y rounded-xl border border-border bg-bg px-4 py-3 font-sans text-base leading-normal text-text focus:ring-2 focus:ring-primary/30"
            />
          ) : (
            <>
              <SurveyTiles
                key={question.key}
                question={question}
                labelledBy={headingId}
                value={answer}
                onChange={setAnswer}
              />
              {!question.required && answer !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    setAnswer(undefined);
                    // The button goes away with the answer.
                    headingRef.current?.focus({ preventScroll: true });
                  }}
                  className="-mb-3 mt-1 min-h-[44px] text-sm font-medium text-primary underline underline-offset-4"
                >
                  {t('clear')}
                </button>
              )}
            </>
          )}
        </div>
      </Card>

      {error && (
        <div className="mt-4">
          <Banner tone="error" testId="survey-error">
            {t(`errors.${error}`)}
          </Banner>
          {error === 'signed_out' && (
            <LinkButton href={`/login?${new URLSearchParams({ next: afterSignIn })}`} variant="secondary" className="mt-3 w-full">
              {t('signIn')}
            </LinkButton>
          )}
        </div>
      )}
      {isLast && <p className="mt-5 text-sm text-muted">{t('finalNote')}</p>}

      <div className="mt-5 flex gap-3">
        {index > 0 && (
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            disabled={pending}
            onClick={draft.back}
          >
            {t('back')}
          </Button>
        )}
        <Button
          type="button"
          className="flex-1"
          pending={pending}
          pendingLabel={t('submitting')}
          onClick={forward}
          data-testid="survey-forward"
        >
          {t(isLast ? 'submit' : 'next')}
        </Button>
      </div>
      {selfOpened && (
        // Off while it is sending, as the arrow is.
        <Button
          type="button"
          variant="ghost"
          className="mt-3 w-full"
          disabled={pending}
          onClick={() => router.replace('/')}
          data-testid="survey-not-now"
        >
          {t('notNow.button')}
        </Button>
      )}
      {selfOpened && index === 0 && (
        <p className="mt-2 text-center text-sm text-muted" data-testid="survey-not-now-hint">
          {t('notNow.hint', { closesAt })}
        </p>
      )}
    </div>
  );
}
