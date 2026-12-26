import { getTranslations } from 'next-intl/server';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { loadPlayerSurvey } from '@/lib/league/leagueSurveyStore';
import { LEAGUE_SURVEY, SURVEY_MINUTES } from '@/lib/league/survey';
import { getAdminClient } from '@/lib/supabase/admin';

/**
 * #3044: «Hva syntes du om ligaen?» at the top of the league page, for a player
 * who has not answered while the questionnaire is open. `playerId` is the viewer
 * when they are in the league. A failed read leaves the card out: the
 * league page never falls over for it.
 */
export async function LeagueSurveyCard({ leagueId, playerId }: { leagueId: string; playerId: string | undefined }) {
  if (!playerId) return null;
  const survey = await loadPlayerSurvey(getAdminClient(), leagueId, playerId).catch((err: unknown) => {
    console.error('[liga/[id]] survey read failed, the page goes without it', err);
    return null;
  });
  if (survey?.state !== 'open') return null;

  const t = await getTranslations('leagueSurvey');
  return (
    <section className="mb-8" data-testid="liga-survey-card">
      <Card className="px-5 py-5 sm:px-5 sm:py-5">
        <h2 className="font-serif text-xl font-medium leading-[1.3] tracking-tight text-text">{t('title')}</h2>
        <p className="mb-4 mt-1.5 text-sm text-muted">
          {t('card.body', {
            count: LEAGUE_SURVEY.questions.length,
            minutes: SURVEY_MINUTES,
            closesAt: Date.parse(survey.closesAt),
          })}
        </p>
        <LinkButton href={`/liga/${leagueId}/sporreskjema`} className="w-full">
          {t('card.button')}
        </LinkButton>
      </Card>
    </section>
  );
}
