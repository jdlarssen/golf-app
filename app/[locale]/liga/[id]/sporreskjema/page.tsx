import { notFound } from 'next/navigation';
import { after } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { AppShell } from '@/components/ui/AppShell';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { TopBar } from '@/components/ui/TopBar';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { loadSurveyPage } from '@/lib/league/leagueSurveyStore';
import { markReadOnVisit } from '@/lib/notifications/markRead';
import { getAdminClient } from '@/lib/supabase/admin';
import { getServerClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/url/isUuid';
import { SurveyForm } from './SurveyForm';

type Params = Promise<{ id: string }>;

async function viewerId(): Promise<string | null> {
  const verified = await getProxyVerifiedUserId();
  if (verified) return verified;
  const {
    data: { user },
  } = await (await getServerClient()).auth.getUser();
  return user?.id ?? null;
}

/**
 * /liga/[id]/sporreskjema — the questionnaire to a league's players (#3044):
 * the form while it is open, the receipt once answered, and a word when it has
 * closed. «Not found» for everyone who is not in the league, and for a league
 * nothing has been sent to.
 */
export default async function LeagueSurveyPage({ params }: { params: Params }) {
  const { id: leagueId } = await params;
  if (!isUuid(leagueId)) notFound();
  const userId = await viewerId();
  if (!userId) notFound();
  after(() => markReadOnVisit({ userId, surface: 'leagueSurvey', entityId: leagueId }));

  const survey = await loadSurveyPage(getAdminClient(), leagueId, userId);
  if (!survey) notFound();
  if (survey.state === 'open') {
    return (
      <AppShell>
        <TopBar backHref={`/liga/${leagueId}`} kicker={survey.leagueName} kickerOneLine />
        <SurveyForm leagueId={leagueId} playerId={userId} />
      </AppShell>
    );
  }

  const [t, tLiga] = await Promise.all([getTranslations('leagueSurvey'), getTranslations('liga.player')]);
  const answered = survey.state === 'answered';
  return (
    <AppShell>
      <TopBar backHref={`/liga/${leagueId}`} kicker={tLiga('kicker')} />
      <PageHeader title={t('title')} subtitle={survey.leagueName} />
      <Card data-testid={answered ? 'survey-receipt' : 'survey-closed'}>
        <h2 className="font-serif text-2xl font-medium leading-[1.3] tracking-tight text-text">
          {t(answered ? 'receipt.title' : 'closed.title')}
        </h2>
        <p className="mt-2 text-[15px] leading-normal text-muted">
          {answered ? t('receipt.body') : t('closed.body', { closesAt: Date.parse(survey.closesAt) })}
        </p>
        <LinkButton href={`/liga/${leagueId}`} className="mt-5 w-full">
          {t('toLeague')}
        </LinkButton>
      </Card>
    </AppShell>
  );
}
