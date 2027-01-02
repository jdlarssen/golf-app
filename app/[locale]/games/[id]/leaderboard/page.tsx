import type { SupabaseClient } from '@supabase/supabase-js';
import { getLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { after } from 'next/server';
import {
  parseMode,
  type LeaderboardMode,
} from '@/lib/leaderboard';
import { parseLeaderboardNavContext } from '@/lib/leaderboard/navContext';
import { offersRematch } from '@/lib/games/rematch';
import { rematchHref } from '@/lib/wizard/lastRoundOffer';
import {
  getGameWithPlayers,
} from '@/lib/games/getGameWithPlayers';
import { nonPlayerGameDoor, organiserFollowsLiveBoard } from '@/lib/games/nonPlayerGameDoor';
import { SpectatePoller } from '@/app/[locale]/spectate/[token]/SpectatePoller';
import { markReadOnVisit, settleOnVisit } from '@/lib/notifications/markRead';
import {
  getLeaderboardContext,
} from './leaderboardContext';
import { renderLeaderboardContent } from './leaderboardContent';
import { LeaderboardRealtime } from './LeaderboardRealtime';
import { RevansjeCtaProvider } from './RevansjeCta';
import { MyScorecardCtaProvider } from './MyScorecardCta';
import { SponsorStrip } from '@/components/SponsorStrip';
import { isGroupScorecard } from '@/lib/games/groupScorecard';
import { localizeGameName } from '@/lib/games/autoGameName';
import type { AppLocale } from '@/i18n/routing';
import { GroupCardWithoutCup } from './GroupCardWithoutCup';
import { safeParsePrizes } from '@/lib/games/prizes';
import type { Database } from '@/lib/database.types';

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{
  mode?: string | string[];
  return?: string | string[];
  n?: string | string[];
  from?: string | string[];
}>;

/**
 * Who gets the «Mitt scorekort» CTA (#1289) on a finished game.
 *
 * #1895: a withdrawn participant gets the CTA too — the scorecard page renders
 * their frozen card read-only.
 */
function myScorecardAccess(
  status: string,
  players: ReadonlyArray<{ user_id: string; withdrawn_at: string | null }>,
  userId: string | null | undefined,
): { showMyScorecard: boolean } {
  const me = players.find((p) => p.user_id === userId);
  return { showMyScorecard: status === 'finished' && me != null };
}

async function readIsAdmin(supabase: SupabaseClient<Database>, userId: string) {
  const { data, error } = await supabase
    .from('users')
    .select('is_admin')
    .eq('id', userId)
    .maybeSingle<{ is_admin: boolean }>();
  return { isAdmin: data?.is_admin === true, error };
}

export default async function LeaderboardPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const mode: LeaderboardMode = parseMode(sp.mode);

  // Back-navigation context, parsed and validated once per request (#1517):
  //   - `?from=`: explicit back-destination. Entry-points that want the
  //     chevron to land somewhere other than the game-home pass it here.
  //     Issue #117: replaces a referrer-heuristic that was unreliable in
  //     iOS PWA standalone (cf. v1.8.3/v1.8.4 history).
  //   - `?return=hole&n=N`: points the back-arrow at a specific hole on the
  //     round screen (used by the leaderboard icon in the hole-skjerm header).
  // `from` wins over the `?return=hole`-fallback when both are present, since
  // callers that pass `from` know exactly where they want to go. The whole
  // context travels onward into every leaderboard-internal link.
  const navContext = parseLeaderboardNavContext(sp);
  const defaultBackHref =
    navContext.returnTo === 'hole' && navContext.holeNumber !== null
      ? `/games/${id}/holes/${navContext.holeNumber}`
      : `/games/${id}`;

  const locale = await getLocale();
  const { supabase, userId } = await getLeaderboardContext();
  if (!userId) redirect({ href: '/login', locale });

  // An open board runs all of this again for the strokes, so a call here is paid
  // by every open board. `page.calls.test.tsx` counts them.
  const gwp = await getGameWithPlayers(id);

  // Opening the board marks the game's `game_finished` varsel read. A round in
  // play has none (a reopened one keeps it until the round ends), so there only
  // the rows that wait are checked. Registered before the draft and door gates
  // (#2201): after() also runs when they redirect.
  after(() =>
    gwp?.game.status === 'active'
      ? settleOnVisit({ userId, surface: 'gameLeaderboard', entityId: id })
      : markReadOnVisit({ userId, surface: 'gameLeaderboard', entityId: id }),
  );

  if (!gwp) notFound();
  const game = gwp.game;

  // Draft games have no leaderboard view — bounce to game home.
  if (game.status === 'draft') {
    redirect({ href: `/games/${id}`, locale });
  }

  const isParticipant = gwp.players.some((p) => p.user_id === userId);
  // The admin right opens the board only for someone who does not play.
  const { isAdmin, error: adminError } = isParticipant
    ? { isAdmin: false, error: null }
    : await readIsAdmin(supabase, userId);
  const isCreator = game.created_by === userId;
  // Non-admin, non-participants may open FINISHED games — cup-matchkortene
  // lenker hele cup-publikummet hit (#1456/#1468). Under spill er leaderboardet
  // for deltakere og (#2202, eierens valg C) arrangøren som ikke spiller.
  // `nonPlayerGameDoor` (flaten `board`) er regelens hjem.
  //
  // ⚠️ DENNE GATEN ER HÅNDHEVELSEN (#1542). RLS er den IKKE: policyen
  // `scores select gating per mode` krever deltakelse i det enkelte spillet også
  // etter finish, så resultat-dataene leses med service-role via
  // `getResultReadClient`. Slakkes betingelsen under, utvides samtidig hvem som
  // ser ferdige scorekort — det finnes ingen andre lås bak denne.
  // #2202 (eierens valg C): arrangøren som ikke spiller, slipper inn mens
  // runden pågår (`nonPlayerGameDoor`, flaten `board`) og leser slagene med
  // service-role på samme vilkår (`organiserFollowsLiveBoard`). Før start går
  // hen til arrangørvisningen. Alle andre får fortsatt 404.
  if (!isAdmin && !isParticipant) {
    const door = nonPlayerGameDoor({
      gameId: id,
      isAdmin: false,
      isCreator,
      surface: 'board',
      status: game.status,
    });
    if (door.kind === 'redirect') redirect({ href: door.href, locale });
    if (door.kind !== 'board') {
      // Without an answer this may be an admin, so it is not a 404 (#1441).
      if (adminError) throw adminError;
      notFound();
    }
  }
  // #3174: a cup group's scorecard decides nothing, so it has no board of its
  // own: as stroke play it would crown the lowest score. The matches do, and
  // they stand on the cup page. The app does the same (`Leaderboard.tsx`).
  if (isGroupScorecard(game)) {
    if (game.tournament_id) redirect({ href: `/cup/${game.tournament_id}`, locale });
    return (
      <GroupCardWithoutCup
        gameName={localizeGameName(game.name, null, locale as AppLocale)}
        finished={game.status === 'finished'}
        backHref={navContext.from ?? (isParticipant || isAdmin || isCreator ? defaultBackHref : '/')}
        scorecardHref={isParticipant ? `/games/${id}/scorecard` : null}
      />
    );
  }
  // Realtime on `scores` follows RLS, so a non-playing organiser gets no
  // events; the board refreshes on a timer for them, like an embed (#2202).
  const organiserPolls =
    !isParticipant &&
    organiserFollowsLiveBoard({ status: game.status, createdBy: game.created_by, viewerId: userId });

  // Ikke-deltakere har ingen adgang til game-home — default-returen går Hjem
  // i stedet, så tilbake-pilen aldri er en død flate (#752). Eksplisitt
  // `?from=` (cup-flatene sender den) vinner uansett. #2202: oppretteren har
  // arrangørvisningen der, så tilbake-pilen går til spillet.
  const backHref =
    navContext.from ?? (isParticipant || isAdmin || isCreator ? defaultBackHref : '/');

  // No inner Suspense boundary here: the route-level loading.tsx
  // (LeaderboardSkeleton) covers the whole wait. An inner boundary would
  // only swap one skeleton for another mid-wait (#539).
  const content = await renderLeaderboardContent({
    gameId: id,
    game,
    mode,
    backHref,
    navContext,
    supabase,
    includeReactions: true,
    viewerUserId: userId,
    // #1488 (K11): non-participants can open finished-game leaderboards, but the
    // reaction write is RLS-gated to participants — mount the provider inert so
    // their taps do nothing instead of failing silently.
    reactionsDisabled: !isParticipant,
  });

  // #1020: «Revansje?» in the leaderboard footer area. Same gate as the
  // game-home button (#1007) — finished, standalone (not cup/liga) — plus a
  // participant requirement: the `?fra=` loader ignores the param for
  // non-participants, so the CTA must never promise them a prefill. The
  // spectate route renders the same content without this provider, so the
  // CTA cannot leak there.
  const showRevansje =
    offersRematch(game) && gwp.players.some((p) => p.user_id === userId);

  // #1289: «Mitt scorekort» — every finished-game entry point (Hjem,
  // Spill-arkiv, Historikk) lands on this leaderboard, so it must offer the
  // path onward to the viewer's own scorecard (e.g. hole-by-hole strokes for
  // Golfbox). Unlike Revansje there is NO standalone gate — cup/liga rounds
  // have scorecards too. Withdrawn viewers get it as well (#1895): the
  // scorecard page renders their frozen card read-only instead of bouncing
  // them to game-home, so the CTA is no longer a dead end for them.
  const { showMyScorecard } = myScorecardAccess(
    game.status,
    gwp.players,
    userId,
  );

  // #1051: sponsorstripe på live-tavla (self-hider uten sponsor).
  const withSponsors = (
    <>
      {organiserPolls && <SpectatePoller live />}
      {/* #3174: a derived match has no strokes of its own. The board's own
          listeners follow this game; this one hears the strokes on the card. */}
      {game.source_game_id !== null && (
        <LeaderboardRealtime gameId={game.source_game_id} active={game.status === 'active'} />
      )}
      <SponsorStrip prizes={safeParsePrizes(game.prizes)} />
      {content}
    </>
  );
  const withScorecardCta = showMyScorecard ? (
    <MyScorecardCtaProvider href={`/games/${id}/scorecard`}>
      {withSponsors}
    </MyScorecardCtaProvider>
  ) : (
    withSponsors
  );
  if (!showRevansje) return withScorecardCta;
  return (
    <RevansjeCtaProvider href={rematchHref(id)}>
      {withScorecardCta}
    </RevansjeCtaProvider>
  );
}
