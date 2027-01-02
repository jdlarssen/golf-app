import { useTranslations } from 'next-intl';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';

/**
 * #3044: what stands in the form's place: the receipt, that an earlier answer
 * is the one that counts (`already`), or that the questionnaire has closed. Who
 * has answered can go on to a game of their own.
 */
export function SurveyDone({
  state,
  leagueId,
  leagueName,
  closesAt,
}: {
  state: 'answered' | 'already' | 'closed';
  leagueId: string;
  leagueName?: string;
  closesAt: number;
}) {
  const t = useTranslations('leagueSurvey');
  const closed = state === 'closed';
  return (
    <>
      <PageHeader title={t('title')} subtitle={leagueName} />
      <Card data-testid={closed ? 'survey-closed' : 'survey-receipt'}>
        <h2 className="font-serif text-2xl font-medium leading-[1.3] tracking-tight text-text">
          {t(closed ? 'closed.title' : 'receipt.title')}
        </h2>
        <p className="mt-2 text-[15px] leading-normal text-muted">
          {closed ? t('closed.body', { closesAt }) : t(state === 'already' ? 'receipt.already' : 'receipt.body')}
        </p>
        <LinkButton href={`/liga/${leagueId}`} className="mt-5 w-full">
          {t('toLeague')}
        </LinkButton>
        {!closed && (
          <LinkButton href="/opprett-spill" variant="outline" className="mt-3 w-full">
            {t('createGame')}
          </LinkButton>
        )}
      </Card>
    </>
  );
}
