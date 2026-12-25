import { getTranslations } from 'next-intl/server';
import { Banner } from '@/components/ui/Banner';
import { LinkButton } from '@/components/ui/Button';

/**
 * Står i stedet for «Trekk meg»-knappen når kalleren er kaptein og noen på
 * laget har takket ja (#2358, eierens valg). Kjernen nekter uansett
 * (`captain_has_team`); denne sier det før trykket, og hva som må til.
 * #3192: den peker på lagsiden bare når kapteinen kan endre laget der.
 */
export async function CaptainHasTeamNotice({
  shortId,
  canEditTeam,
}: {
  shortId: string;
  canEditTeam: boolean;
}) {
  const t = await getTranslations('game.withdraw');
  return (
    <div className="space-y-3" data-testid="captain-has-team">
      <Banner tone="info">{t(canEditTeam ? 'captainHasTeamBody' : 'captainHasTeamClosedBody')}</Banner>
      {canEditTeam && (
        <LinkButton
          href={`/signup/${shortId}/team`}
          full
          data-testid="captain-has-team-link"
        >
          {t('captainHasTeamLink')}
        </LinkButton>
      )}
    </div>
  );
}
