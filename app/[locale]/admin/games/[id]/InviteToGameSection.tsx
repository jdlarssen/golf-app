import { getTranslations } from 'next-intl/server';
import { MiniRibbon } from '@/components/ui/MiniRibbon';
import { Banner } from '@/components/ui/Banner';
import { InviteToGameClient } from './InviteToGameClient';
import { inviteRefusalTexts } from '@/lib/games/rosterErrorCodes';
import type { GameStatus } from '@/lib/games/status';
import { isRosterFull, organizerPlayerCap } from '@/lib/games/teamFormatLimits';
import type { GuestInRound } from '@/components/games/useTypedGuest';
import { myEarlierGuestsOrNull } from '@/lib/games/myGuests';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { getAdminClient } from '@/lib/supabase/admin';

type CandidateRow = {
  id: string;
  name: string | null;
  nickname: string | null;
  email: string;
  hcp_index: number | string;
};

type Props = {
  gameId: string;
  status: GameStatus;
  gameMode: string;
  modeConfig: { team_size?: number } | null;
  /** Every roster row, withdrawn included — they stay out of the picker. */
  inRound: GuestInRound[];
  /** Players not withdrawn: what counts against the format cap (#2059). */
  activePlayerCount: number;
};

/**
 * Server-component wrapper for «Inviter spillere»-card-en på
 * `/admin/games/[id]`. Henter eligible registered users (de som har
 * fullført profil og IKKE allerede er på rosteren), beregner mode-aware
 * full-banner, og delegerer interaktivitet til klient-komponenten.
 *
 * Rendres KUN for draft + scheduled — active/finished low-er rosteret,
 * så call-siten i page.tsx mounter denne kun for draft/scheduled.
 */
export async function InviteToGameSection({
  gameId,
  status,
  gameMode,
  modeConfig,
  inRound,
  activePlayerCount,
}: Props) {
  if (status === 'active' || status === 'finished') return null;

  const t = await getTranslations('admin.game.invite');
  const tCta = await getTranslations('admin.game.cta');
  const tRefusal = await getTranslations('game.players.errorMessages');

  // Hent alle ferdig-profilerte registrerte brukere. Filtrer ut nåværende
  // roster i-app (enklere typer enn å bygge en ekskluderings-where i SQL).
  // Limit 200 — kompis-skala skal aldri treffe taket, klubb-skala
  // (#199 self-registrering) kan trenge bedre paginering senere.
  // #2207: rendered only from the admin game page, after its requireAdmin gate.
  const { data: rawCandidates, error } = await getAdminClient()
    .from('users')
    .select('id, name, nickname, email, hcp_index')
    .not('profile_completed_at', 'is', null)
    // #1012: anonymiserte kontoer skal ikke dukke opp som invitér-kandidater.
    .is('deleted_at', null)
    // #3174: a guest is added from the guest form under the list.
    .eq('is_guest', false)
    .order('name', { ascending: true })
    .limit(200)
    .returns<CandidateRow[]>();
  const exclude = new Set(inRound.map((p) => p.id));
  const candidates = (rawCandidates ?? []).filter((c) => !exclude.has(c.id));

  if (error) {
    console.error('[InviteToGameSection] candidate fetch failed', error);
    return null;
  }

  // #3174: the admin's own guests, over «Legg til gjest».
  const adminId = await getProxyVerifiedUserId();
  const earlierGuests = adminId ? await myEarlierGuestsOrNull(adminId) : [];

  // Same cap as the signup link and the add actions (#2059).
  const cap = organizerPlayerCap(gameMode, modeConfig);
  const isFull = isRosterFull(cap, activePlayerCount);

  return (
    <section className="mt-1.5">
      <MiniRibbon>{t('sectionLabel')}</MiniRibbon>
      <div
        className="overflow-hidden rounded-xl border border-border bg-surface"
        style={{ boxShadow: '0 1px 2px rgba(26, 46, 31, 0.03)' }}
      >
        <div className="space-y-4 px-3.5 pb-3.5 pt-3.5">
          {isFull && cap !== null && (
            <Banner tone="info" testId="invite-game-full-banner">
              {tCta('gameFullBanner', {
                current: activePlayerCount,
                max: cap,
              })}
            </Banner>
          )}
          <InviteToGameClient
            gameId={gameId}
            candidates={candidates.map((c) => ({
              id: c.id,
              name: c.name,
              nickname: c.nickname,
              email: c.email,
              hcpIndex: Number(c.hcp_index),
            }))}
            disabled={isFull}
            earlierGuests={earlierGuests}
            inRound={inRound}
            inviteReasons={inviteRefusalTexts(tRefusal, cap)}
          />
        </div>
      </div>
    </section>
  );
}
