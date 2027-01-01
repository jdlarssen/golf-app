
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { SmartLink } from '@/components/ui/SmartLink';
import { LinkButton } from '@/components/ui/Button';

export type ClubCupRow = {
  id: string;
  name: string;
  status: string;
  /** Cup-ens delbare bli-med-kode (`tournaments.short_id`, NOT NULL siden 0162). */
  short_id: string;
  /** Har jeg allerede en `tournament_participants`-rad i denne cupen? */
  joined: boolean;
};

/**
 * «Klubbens cuper»-seksjonen på klubb-detaljsiden (#524, #480 Fase 2).
 *
 * Speiler ClubLeaguesSection: alle medlemmer ser lista (RLS «tournaments select
 * scoped» slipper medlemmer til klubb-scopede cuper). «Ny cup» vises kun for
 * klubb-eier/-admin og kun når klubben ikke er frossen; «Styr» fører til den
 * dedikerte klubb-flaten (ingen admin-chrome).
 *
 * Cup status labels come from gameStatus.* — the same words as every other
 * game, cup and league status chip (#2491).
 *
 * #1491: for a cup still in `draft` the row also carries the signup affordance —
 * membership IS the invitation, so no member should have to be handed the share
 * link by hand. Both states (not signed up / signed up) point at
 * `/cup/bli-med/[shortId]`, which owns every rejection state and the withdraw
 * action; this row is just the door, it decides nothing.
 */
export function ClubCupsSection({
  cups,
  clubId,
  canCreate,
  canManage,
}: {
  cups: ClubCupRow[];
  clubId: string;
  /** Owner/admin and club not frozen → may set up a new cup. */
  canCreate: boolean;
  /** Owner/admin → may manage existing cups (generate/start/finish), even frozen. */
  canManage: boolean;
}) {
  const t = useTranslations('klubb.cups');
  const tStatus = useTranslations('gameStatus');

  // #1135: samme som ClubLeaguesSection — skjul den døde overskriften for
  // vanlige medlemmer i en klubb uten cuper. Admin (ikke frossen) beholder
  // tomtekst + «Ny cup».
  if (cups.length === 0 && !canCreate) return null;

  return (
    <section className="mb-8" data-testid="club-cups-section">
      <h2 className="mb-3 font-sans text-xs font-semibold text-muted">
        {t('heading')}
      </h2>
      {cups.length > 0 ? (
        <div className="space-y-2">
          {cups.map((cup) => (
            <Card key={cup.id} className="p-4">
              <div className="flex flex-wrap items-center gap-x-3">
                <SmartLink
                  href={`/cup/${cup.id}`}
                  className="flex min-h-[44px] min-w-0 items-center font-sans text-[15px] font-medium text-text hover:underline"
                >
                  <span className="min-w-0 break-words">{cup.name}</span>
                </SmartLink>
                <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
                  <span className="rounded-full border border-border px-2.5 py-0.5 font-sans text-xs text-muted">
                    {tStatus(cup.status as Parameters<typeof tStatus>[0])}
                  </span>
                  {cup.status === 'draft' && (
                    <SmartLink
                      href={`/cup/bli-med/${cup.short_id}`}
                      className={
                        cup.joined
                          ? 'min-h-[44px] flex items-center font-sans text-xs text-muted hover:underline'
                          : 'min-h-[44px] flex items-center font-sans text-xs font-medium text-primary hover:underline'
                      }
                    >
                      {cup.joined ? t('joinedMarker') : t('joinLink')}
                    </SmartLink>
                  )}
                  {canManage && (
                    <SmartLink
                      href={`/klubber/${clubId}/cup/${cup.id}`}
                      className="min-h-[44px] flex items-center font-sans text-xs text-primary hover:underline"
                    >
                      {t('manageLink')}
                    </SmartLink>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <p className="font-sans text-sm text-muted">{t('empty')}</p>
      )}
      {canCreate && (
        <div className="mt-3">
          <LinkButton href={`/klubber/${clubId}/cup/ny`} full>
            {t('newButton')}
          </LinkButton>
        </div>
      )}
    </section>
  );
}
