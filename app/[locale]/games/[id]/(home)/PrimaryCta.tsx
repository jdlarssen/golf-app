import { useTranslations } from 'next-intl';
import { Skeleton } from '@/components/ui/Skeleton';
import { LinkButton } from '@/components/ui/Button';
import { firstHoleForRange, holeNumbersForRange } from '@/lib/games/holeScope';
import { nextUnfilledHole } from '@/lib/games/nextHole';
import { holesLockedByTeam } from '@/lib/games/teamDelivered';
import type { StartType } from '@/lib/games/startType';
import { findSegmentSibling } from '@/lib/games/segmentSibling';
import { afterFrontNine, frontNineNotBegun, type SegmentSibling } from '@/lib/games/segmentSiblingRules';
import { segmentCards } from '@/lib/games/segmentCards';
import { getAdminClient } from '@/lib/supabase/admin';
import { scoredHoleNumbers, scoreOwnerUserIds } from '@/lib/games/scoreOwner';
import { loadFlightDeliveryCards } from '@/lib/games/loadFlightDelivery';
import { computePrimaryCtaState, type PrimaryCtaState } from '@/lib/games/primaryCtaState';
import { cardModeOf, type GameMode, type GameModeConfig } from '@/lib/scoring/modes/types';
import { halfForRange, rangeForSegment, type HoleRange } from '@/lib/scoring/holeSegment';
import { getGameContext } from './gameContext';

/** The other half of a split cup day, and the hole to open there. */
type SiblingTarget = {
  gameId: string;
  gameMode: GameMode;
  holeNumber: number;
  mySubmittedAt: string | null;
  /** #3174: no hole is left there, so the button goes to its delivery. */
  deliver?: true;
  /** #3174: this game can be delivered now too, so the delivery stands under the button. */
  deliverHere?: true;
};

export async function PrimaryCtaSection({
  gameId,
  currentUserId,
  submittedAt,
  approvedAt,
  requirePeerApproval,
  holeRange,
  startType,
  tournamentId,
  gameMode,
  modeConfig,
  teamScoreOwnerId,
  formerTeamRowOwnerIds,
  myTeam,
  leagueFlight,
  isRoundCard,
}: {
  gameId: string;
  currentUserId: string;
  submittedAt: string | null;
  approvedAt: string | null;
  requirePeerApproval: boolean;
  /**
   * #2712: the game is a league flight. A delivered card there waits for the
   * marker (the app's ticket says the same), who in a simulator league is
   * usually outside the flight.
   */
  leagueFlight: boolean;
  /** #3174: the scorecard a cup group keeps for its matches. */
  isRoundCard: boolean;
  /** #1441: limits «all holes filled» + the next-hole scan to the game's segment. */
  holeRange: HoleRange;
  /** A shotgun round continues on the group's own start, not on hole 1. */
  startType: StartType;
  /**
   * #1441 (owner-QA finding B): non-null only for cup matches. Only used to
   * look up the front9 ⇄ back9 sibling so a finished front9 host's CTA can
   * continue into hole 10 instead of dead-ending on the static "submitted"
   * message. Callers only ever render this section for HOST games (the
   * derived-game branch on game-home is a separate, earlier branch), so no
   * extra `sourceGameId` check is needed here.
   */
  tournamentId: string | null;
  /** #1624: needed to resolve whose scores rows complete the round. */
  gameMode: GameMode;
  /** A round card (#3174) says here which holes the team shares. */
  modeConfig: GameModeConfig;
  /**
   * #1624: the captain owning the team's shared rows (lex-min, #1538), null
   * when the viewer has no team or the mode never collapses. Computed by the
   * caller from the already-loaded gwp.players — no extra fetch here.
   */
  teamScoreOwnerId: string | null;
  /**
   * Teammates who may hold holes from when they owned the team's row
   * (`formerTeamRowOwnerIds`): a captain who deleted the account mid-round
   * (#2067), and on a round card the teammate after an undone withdrawal
   * (#3174). They are fetched and folded onto `teamScoreOwnerId`.
   */
  formerTeamRowOwnerIds: readonly string[];
  /** #3174: everyone on the viewer's team, empty without one: a teammate's delivery locks the shared holes. */
  myTeam: Parameters<typeof holesLockedByTeam>[2];
}) {
  const { supabase } = await getGameContext();
  const cardMode = cardModeOf(gameMode, modeConfig);

  // #1624: in the team-collapsed modes (scramble family, alternate-shot
  // matchplay, patsome from hole 7) the captain owns the team's scores rows —
  // a non-captain has none of their own, so counting `eq(user_id, me)` never
  // reached ready_to_submit. Same figure as the hole page (#1577/PR #1625):
  // fetch both ids' rows, then keep only the row the per-hole owner rule
  // points at — the captain's row counts only where the mode collapses
  // (patsome's 4BBB half does not).
  const { data: filledRows } = await supabase
    .from('scores')
    .select('hole_number, user_id')
    .eq('game_id', gameId)
    .in(
      'user_id',
      scoreOwnerUserIds(cardMode, currentUserId, teamScoreOwnerId, formerTeamRowOwnerIds),
    )
    .not('strokes', 'is', null);
  const filledHoles = scoredHoleNumbers(
    (filledRows ?? []).map((r) => ({
      holeNumber: r.hole_number,
      userId: r.user_id,
    })),
    cardMode,
    currentUserId,
    teamScoreOwnerId,
    formerTeamRowOwnerIds,
  );
  const strokesCount = filledHoles.length;

  // Issue #164: «Fortsett runden»-knappen skal peke på første tomme hull,
  // ikke hardkodet hull 1. #1441: scanner segmentets hull-numre i stedet for
  // en hardkodet 1..18-løkke — på et back9-spill ville 1..18 startet på hull
  // 1, som ligger utenfor spillets scope. Ved full runde havner vi i
  // ready_to_submit-state og denne verdien brukes ikke (CTA-en routes til
  // /submit i stedet).
  // The shared rule (`nextUnfilledHole`) also walks a shotgun round in the
  // order the group plays it, as the app does.
  const segmentHoles = holeNumbersForRange(holeRange);
  const locked = holesLockedByTeam(cardMode, segmentHoles, myTeam);
  const openHole = nextUnfilledHole(holeRange, new Set(filledHoles), startType, locked);

  const state = computePrimaryCtaState({
    strokesCount,
    totalHoles: segmentHoles.length,
    nothingLeft: openHole === null,
    submittedAt,
    approvedAt,
    requirePeerApproval,
  });

  // #1441 (owner-QA finding B) + #1466 §2: a front9 host otherwise dead-ends
  // here — either the static "waiting for approval"/"approved" message once
  // submitted, or a deliver-CTA that shouldn't exist in broModus. When the
  // player has a back9 sibling, resolve it so the CTA can continue into hole 10
  // instead. The other direction has its own look-up below (#3174). #1466
  // extends the lookup to 'ready_to_submit' too — in broModus (sibling
  // undelivered) that state shows the bridge as the PRIMARY action instead of
  // «Se over og lever».
  const siblingMatch =
    tournamentId != null &&
    halfForRange(holeRange) === 'front9' &&
    (state === 'submitted_pending_approval' ||
      state === 'submitted_approved' ||
      state === 'ready_to_submit')
      ? await findSegmentSibling(currentUserId, {
          gameId,
          holeRange,
          sourceGameId: null,
          tournamentId,
        })
      : null;
  const sibling = siblingMatch
    ? await backNineTarget(siblingMatch, currentUserId, holeRange)
    : state === 'ready_to_submit'
      ? await frontNineTarget(gameId, currentUserId, holeRange, tournamentId)
      : null;

  // #2200: my own card is delivered, but I kept score for flightmates whose
  // cards are still open. Before my own delivery the lever-side offers them,
  // so the read only runs once I have delivered.
  const flightCardCount =
    state === 'submitted_pending_approval' || state === 'submitted_approved'
      ? await countFlightCards(gameId, currentUserId, gameMode, modeConfig, holeRange, tournamentId, isRoundCard)
      : 0;

  return (
    <PrimaryCta
      gameId={gameId}
      state={state}
      strokesCount={strokesCount}
      totalHoles={segmentHoles.length}
      nextHole={openHole ?? segmentHoles[0]}
      sibling={sibling}
      flightCardCount={flightCardCount}
      pendingMessage={leagueFlight ? 'ctaSubmittedPendingMarker' : 'ctaSubmittedPendingApproval'}
    />
  );
}

/**
 * My holes in the other half of a split cup day, while it is undelivered. Null
 * when the read fails: the button is then the one for a round nobody knows.
 */
async function siblingHoles(match: SegmentSibling, userId: string): Promise<ReadonlySet<number> | null> {
  try {
    const cards = await segmentCards(getAdminClient(), [{ id: match.gameId, game_mode: match.gameMode }]);
    const card = cards.get(userId);
    return card ? new Set(card.filled.keys()) : null;
  } catch (err) {
    console.error('[PrimaryCta] the other half of the day read failed', err);
    return null;
  }
}

/** Where a full card for holes 1–9 goes on (`afterFrontNine`). With 10–18 delivered: a link to hole 10. */
async function backNineTarget(match: SegmentSibling, userId: string, holeRange: HoleRange): Promise<SiblingTarget> {
  const filled = match.mySubmittedAt == null ? await siblingHoles(match, userId) : null;
  return {
    gameId: match.gameId,
    gameMode: match.gameMode,
    holeNumber: firstHoleForRange(rangeForSegment('back9')),
    mySubmittedAt: match.mySubmittedAt,
    ...afterFrontNine(holeRange, match, filled),
  };
}

/**
 * #3174: holes 10–18 of a split cup day are full, and I have not begun the game
 * with 1–9: the button goes to hole 1 there, with the delivery under it. Null
 * otherwise, and then the button is the delivery.
 */
async function frontNineTarget(
  gameId: string,
  userId: string,
  holeRange: HoleRange,
  tournamentId: string | null,
): Promise<SiblingTarget | null> {
  if (tournamentId == null || halfForRange(holeRange) !== 'back9') return null;
  const match = await findSegmentSibling(userId, { gameId, holeRange, sourceGameId: null, tournamentId });
  if (match == null || match.mySubmittedAt != null) return null;
  if (!frontNineNotBegun(holeRange, match, await siblingHoles(match, userId))) return null;
  return {
    gameId: match.gameId,
    gameMode: match.gameMode,
    holeNumber: firstHoleForRange(rangeForSegment('front9')),
    mySubmittedAt: null,
    deliverHere: true,
  };
}

/**
 * How many flightmates' cards I can still deliver (#2200). A failed read shows
 * no button rather than breaking game home: my own card is delivered, and the
 * lever-side reads the same list again.
 */
async function countFlightCards(
  gameId: string,
  userId: string,
  gameMode: GameMode,
  modeConfig: GameModeConfig,
  holeRange: HoleRange,
  tournamentId: string | null,
  isRoundCard: boolean,
): Promise<number> {
  try {
    const cards = await loadFlightDeliveryCards(gameId, userId, {
      game_mode: gameMode,
      mode_config: modeConfig,
      hole_from: holeRange.from,
      hole_to: holeRange.to,
      tournament_id: tournamentId,
      // Derived games never render this section (see the prop doc above).
      source_game_id: null,
      is_round_card: isRoundCard,
    });
    return cards.length;
  } catch (err) {
    console.error('[PrimaryCta] flight cards read failed', err);
    return 0;
  }
}

export function PrimaryCtaSkeleton() {
  return <Skeleton className="h-12 w-full rounded-full" />;
}

function PrimaryCta({
  gameId,
  state,
  strokesCount,
  totalHoles,
  nextHole,
  sibling,
  flightCardCount,
  pendingMessage,
}: {
  gameId: string;
  state: PrimaryCtaState;
  strokesCount: number;
  /** #1441: holes in the game's scope — 9 for front9/back9, 18 for 'full'. */
  totalHoles: number;
  nextHole: number;
  /** #1441 (owner-QA finding B) + #1466 §2: resolved back9 sibling, set for a
   *  submitted OR ready-to-submit front9 host. `mySubmittedAt` gates broModus:
   *  when null the ready_to_submit state shows the bridge as the primary CTA.
   *  #3174: or the front9 sibling, for a full back9 host with holes 1–9 not begun.
   *  Null everywhere else — see `PrimaryCtaSection`. */
  sibling: SiblingTarget | null;
  /** #2200: flightmates' cards I kept and can still deliver. 0 = no button. */
  flightCardCount: number;
  /** #2712: the line under a delivered card that waits for approval. */
  pendingMessage: 'ctaSubmittedPendingApproval' | 'ctaSubmittedPendingMarker';
}) {
  const t = useTranslations('game.home');
  // #2200: the next thing to do once my own card is in.
  const flightCta =
    flightCardCount > 0 ? (
      <LinkButton href={`/games/${gameId}/submit`} full data-testid="deliver-flight-cta">
        {t('ctaDeliverFlight', { count: flightCardCount })}
      </LinkButton>
    ) : null;
  const tModes = useTranslations('modes');
  const toSibling = sibling && {
    href: sibling.deliver ? `/games/${sibling.gameId}/submit` : `/games/${sibling.gameId}/holes/${sibling.holeNumber}`,
    label: sibling.deliver
      ? t('ctaReviewAndSubmit')
      : t('ctaContinueToSibling', {
          hole: sibling.holeNumber,
          format: tModes(sibling.gameMode as Parameters<typeof tModes>[0]),
        }),
  };
  const subtext =
    state === 'in_progress' || state === 'ready_to_submit'
      ? t('ctaHolesFilled', { count: strokesCount, total: totalHoles })
      : null;

  if (state === 'not_started') {
    return (
      <LinkButton href={`/games/${gameId}/holes/${nextHole}`} full>
        {t('ctaStartRound')}
      </LinkButton>
    );
  }

  if (state === 'in_progress') {
    return (
      <div className="space-y-1.5">
        <LinkButton href={`/games/${gameId}/holes/${nextHole}`} full>
          {t('ctaContinueRound')}
        </LinkButton>
        {subtext && (
          <p className="text-center text-xs text-muted tabular-nums">
            {subtext}
          </p>
        )}
      </div>
    );
  }

  if (state === 'ready_to_submit') {
    // #1466 §2 (broModus): a front9 host whose back9 sibling is undelivered
    // never delivers here — the whole round is delivered once, on the back9
    // host. Show the bridge to hole 10 as the PRIMARY action instead of «Se
    // over og lever». Self-heals: once the sibling is delivered (mySubmittedAt
    // set — e.g. the front9 card was rejected after the cascade), broModus is
    // false and the deliver-CTA returns.
    if (toSibling && sibling.mySubmittedAt == null) {
      return (
        <div className="space-y-1.5">
          <LinkButton href={toSibling.href} full>
            {toSibling.label}
          </LinkButton>
          {sibling.deliverHere && (
            <LinkButton href={`/games/${gameId}/submit`} variant="secondary" full>
              {t('ctaReviewAndSubmit')}
            </LinkButton>
          )}
          {subtext && (
            <p className="text-center text-xs text-muted tabular-nums">
              {subtext}
            </p>
          )}
        </div>
      );
    }
    return (
      <div className="space-y-1.5">
        <LinkButton href={`/games/${gameId}/submit`} full>
          {t('ctaReviewAndSubmit')}
        </LinkButton>
        {subtext && (
          <p className="text-center text-xs text-muted tabular-nums">
            {subtext}
          </p>
        )}
      </div>
    );
  }

  if (state === 'submitted_pending_approval') {
    return (
      <div className="space-y-1.5">
        {flightCta}
        <div className="rounded-2xl border border-border px-4 py-3 text-sm text-muted text-center">
          {t(pendingMessage)}
        </div>
        {toSibling && (
          <LinkButton
            href={toSibling.href}
            variant="secondary"
            full
          >
            {toSibling.label}
          </LinkButton>
        )}
      </div>
    );
  }

  // submitted_approved
  return (
    <div className="space-y-1.5">
      {flightCta}
      <div className="rounded-2xl border border-border px-4 py-3 text-sm text-muted text-center">
        {t('ctaSubmittedApproved')}
      </div>
      {toSibling && (
        <LinkButton
          href={toSibling.href}
          variant="secondary"
          full
        >
          {toSibling.label}
        </LinkButton>
      )}
    </div>
  );
}
