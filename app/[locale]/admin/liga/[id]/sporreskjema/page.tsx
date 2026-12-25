import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { AppLocale } from '@/i18n/routing';
import { AdminShell } from '@/components/ui/AdminShell';
import { Banner } from '@/components/ui/Banner';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { TopBar } from '@/components/ui/TopBar';
import { requireAdmin } from '@/lib/admin/auth';
import { loadAdminSurvey, type AdminSurvey } from '@/lib/league/leagueSurveyStore';
import { LEAGUE_SURVEY, SURVEY_MIN_ANSWERS, SURVEY_OPEN_DAYS } from '@/lib/league/survey';
import { buildSurveyResults } from '@/lib/league/surveyResults';
import { getAdminClient } from '@/lib/supabase/admin';
import { getServerClient } from '@/lib/supabase/server';
import { first } from '@/lib/url/searchParams';
import { isUuid } from '@/lib/url/isUuid';
import { finishLeagueSurveySendAction, remindLeagueSurveyAction, sendLeagueSurveyAction } from './actions';
import { SurveyResults } from './SurveyResults';

/** The actions here tell every player in the league. `SENDING_LEASE_MS` must stay longer. */
export const maxDuration = 60;

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<'notice' | 'count' | 'mails' | 'error', string | string[] | undefined>>;
type T = Awaited<ReturnType<typeof getTranslations<'adminLeagueSurvey'>>>;

/**
 * Refusals that may no longer be true when the page is read again. Each shows
 * for as long as the stored state still says so; the others only tell what the
 * tap did.
 */
const STILL_TRUE: Record<string, (view: AdminSurvey) => boolean> = {
  not_finished: ({ canSend }) => !canSend,
  too_few: ({ enoughPlayers }) => !enoughPlayers,
  not_open: ({ survey }) => !survey?.isOpen,
  already_sent: ({ survey }) => survey !== null && !isWaiting(survey),
  first_unsent: ({ survey }) => survey !== null && survey.waiting.invites > 0,
  no_recipients: ({ survey }) => survey !== null && !isWaiting(survey) && !survey.canRemind,
  nothing_landed: ({ survey }) => survey !== null && isWaiting(survey),
};
const isWaiting = ({ waiting }: NonNullable<AdminSurvey['survey']>) => waiting.invites + waiting.reminders > 0;

/** What the last tap did, from the codes `actions.ts` puts in the URL. */
function Outcome({ params, t }: { params: Awaited<SearchParams>; t: T }) {
  const notice = first(params.notice);
  const error = first(params.error);
  const count = Number(first(params.count));
  const mails = Number(first(params.mails));
  const text =
    (notice === 'sent' || notice === 'finished' || notice === 'reminded') && Number.isInteger(count) && Number.isInteger(mails)
      ? t(`notices.${notice}`, { count, mails })
      : error && t.has(`errors.${error}` as Parameters<T>[0])
        ? t(`errors.${error}` as Parameters<T>[0])
        : null;
  if (text === null) return null;
  return (
    <div className="mb-4">
      <Banner tone={notice ? 'success' : 'error'} testId="survey-outcome">
        {text}
      </Banner>
    </div>
  );
}

/** Before it is sent: who gets it, the button, and the questions. */
function BeforeSending({ leagueId, view, t, tSurvey }: {
  leagueId: string;
  view: AdminSurvey;
  t: T;
  tSurvey: Awaited<ReturnType<typeof getTranslations<'leagueSurvey'>>>;
}) {
  const count = view.recipients;
  const blocked = !view.canSend ? 'notFinished' : !view.enoughPlayers ? 'tooFew' : null;
  return (
    <>
      <Card className="mb-7">
        {blocked ? (
          <p className="text-[15px] leading-normal text-muted" data-testid="survey-blocked">
            {t(blocked, { min: SURVEY_MIN_ANSWERS })}
          </p>
        ) : (
          <form action={sendLeagueSurveyAction}>
            <input type="hidden" name="league_id" value={leagueId} />
            <p className="mb-4 text-[15px] leading-normal text-text">
              {t('sendBody', { count, days: SURVEY_OPEN_DAYS })}
            </p>
            <SubmitButton className="w-full" pendingLabel={t('sending')} data-testid="survey-send">
              {t('sendButton', { count })}
            </SubmitButton>
          </form>
        )}
      </Card>
      <h2 className="mb-3 font-sans text-xs font-semibold text-muted">{t('questionsHeading')}</h2>
      <Card className="px-5 py-2 sm:px-5 sm:py-2">
        <ol className="divide-y divide-border">
          {LEAGUE_SURVEY.questions.map((q) => (
            <li key={q.key} className="flex gap-3 py-3 text-sm text-text">
              <span className="flex-1">{tSurvey(`questions.${q.key}`)}</span>
              <span className="whitespace-nowrap text-[13px] leading-5 text-muted">
                {q.kind === 'scale' ? `${q.min}–${q.max}` : t(`kinds.${q.kind}`)}
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </>
  );
}

/** After: how many have answered, the deadline, the rest of a send that stopped, and the one reminder. */
function AfterSending({ leagueId, view, survey, t }: {
  leagueId: string;
  view: AdminSurvey;
  survey: NonNullable<AdminSurvey['survey']>;
  t: T;
}) {
  const { closesAt, isOpen, remindedAt, isSending, canRemind, waiting } = survey;
  return (
    <Card className="mb-7">
      <h2 className="font-serif text-2xl font-medium leading-[1.3] tracking-tight text-text" data-testid="survey-answered">
        {t('answered', { answered: view.answered, total: view.recipients })}
      </h2>
      <p className="mt-1 text-sm text-muted">
        {t(isOpen ? 'openUntil' : 'closedOn', { closesAt: Date.parse(closesAt) })}
      </p>
      {/* «soon» has its own word on when to reload; one at a time. */}
      {view.held && !(isSending && view.held === 'soon') && (
        <p className="mt-3 text-sm leading-normal text-text" data-testid="survey-held">
          {t(`held.${view.held}`, { closesAt: Date.parse(closesAt), min: SURVEY_MIN_ANSWERS })}
        </p>
      )}
      {isSending && (
        <p className="mt-3 text-sm leading-normal text-text" data-testid="survey-sending">
          {t('sendingNow')}
        </p>
      )}
      {isWaiting(survey) && (
        <form action={finishLeagueSurveySendAction} className="mt-4" data-testid="survey-waiting">
          <input type="hidden" name="league_id" value={leagueId} />
          {(['invites', 'reminders'] as const).map(
            (lacks) =>
              waiting[lacks] > 0 && (
                <p key={lacks} className="mb-3 text-sm leading-normal text-text">
                  {t(`waiting.${lacks}`, { count: waiting[lacks] })}
                </p>
              ),
          )}
          <SubmitButton className="w-full" pendingLabel={t('sending')} data-testid="survey-finish">
            {t('finishButton')}
          </SubmitButton>
        </form>
      )}
      {canRemind && (
        <form action={remindLeagueSurveyAction} className="mt-4">
          <input type="hidden" name="league_id" value={leagueId} />
          <SubmitButton variant="secondary" className="w-full" pendingLabel={t('sending')} data-testid="survey-remind">
            {t('remindButton')}
          </SubmitButton>
          <p className="mt-2.5 text-[13px] leading-normal text-muted">{t('remindHelp')}</p>
        </form>
      )}
      {remindedAt !== null && !isSending && (
        <p className="mt-1 text-sm text-muted" data-testid="survey-reminded">
          {t('remindedOn', { sentAt: Date.parse(remindedAt) })}
        </p>
      )}
    </Card>
  );
}

/**
 * /admin/liga/[id]/sporreskjema (#3044): the global admin sends the
 * questionnaire to a league's players, reminds once, and reads the answers per
 * question a minute after it closed, when at least three others than a global
 * admin have answered. Never who answered what: no answer is stored with a
 * player.
 */
export default async function AdminLeagueSurveyPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id: leagueId } = await params;
  await requireAdmin(await getServerClient());
  if (!isUuid(leagueId)) notFound();
  const view = await loadAdminSurvey(getAdminClient(), leagueId);
  if (!view) notFound();
  const [t, tSurvey, locale, outcome] = await Promise.all([
    getTranslations('adminLeagueSurvey'),
    getTranslations('leagueSurvey'),
    getLocale() as Promise<AppLocale>,
    searchParams,
  ]);

  // While a send is under way the card says so, and nothing else speaks about sending.
  const showOutcome = !view.survey?.isSending && (STILL_TRUE[first(outcome.error) ?? '']?.(view) ?? true);

  return (
    <AdminShell>
      <TopBar backHref={`/admin/liga/${leagueId}`} kicker={view.leagueName} kickerOneLine />
      <PageHeader title={t('pageTitle')} />
      {showOutcome && <Outcome params={outcome} t={t} />}
      {view.survey ? (
        <>
          <AfterSending leagueId={leagueId} view={view} survey={view.survey} t={t} />
          {view.held === null && (
            <>
              <h2 className="mb-3 font-sans text-xs font-semibold text-muted">{t('answersHeading')}</h2>
              <SurveyResults results={buildSurveyResults(view.answers)} t={t} tSurvey={tSurvey} locale={locale} />
            </>
          )}
        </>
      ) : (
        <BeforeSending leagueId={leagueId} view={view} t={t} tSurvey={tSurvey} />
      )}
    </AdminShell>
  );
}
