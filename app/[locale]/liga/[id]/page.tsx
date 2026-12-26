import { first } from '@/lib/url/searchParams';
import { isUuid } from '@/lib/url/isUuid';
import { notFound } from 'next/navigation';
import { after } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { getLocale } from 'next-intl/server';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Button';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { SmartLink } from '@/components/ui/SmartLink';
import { Banner } from '@/components/ui/Banner';
import { getLigaSnapshot } from '@/lib/league/getLigaSnapshot';
import { playerName } from '@/lib/names/playerName';
import { maybeAutoConfirmLeagueParticipation } from '@/lib/league/confirmLeagueParticipation';
import { leagueSelfServiceState } from '@/lib/league/selfService';
import { canOpenLeagueCards, canViewLeague } from '@/lib/league/canViewLeague';
import { joinClubLeague } from '@/lib/league/actions';
import type { LeagueStandingRow, LeagueStandingsByScoring, LeagueStatus } from '@/lib/league/types';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { markReadOnVisit } from '@/lib/notifications/markRead';
import { getServerClient } from '@/lib/supabase/server';
import { LeagueStandingsPanel } from '@/components/league/LeagueStandingsPanel';
import { RoundPlayedByList } from '@/components/league/RoundPlayedByList';
import { RoundSimSettingsCard } from '@/components/league/RoundSimSettingsCard';
import { MarkerQueueCard, type MarkerQueueRow } from '@/components/league/MarkerQueueCard';
import { markerQueues, type QueuedCard } from '@/lib/league/markerQueues';
import { LeagueSurveyCard } from '@/components/league/LeagueSurveyCard';
import { LeagueIntroSteps } from '@/components/league/LeagueIntroSteps';
import { ShareLinkField } from '@/components/ui/ShareLinkField';
import { GetTheApp } from '@/components/app/GetTheApp';
import { readTestLinks } from '@/lib/app/testLinks';
import { participantShareUrl } from '@/lib/league/joinCode';
import { roundPlayedBy } from '@/lib/league/roundPlayedBy';
import { isPointsBasedFormat } from '@/lib/league/flightFormat';
import { leagueTable, myRoundCell } from '@/lib/league/standingsFormat';
import { RoundMyResult } from '@/components/league/RoundMyResult';
import { tableRoundsNow } from '@/lib/league/tableRoundsNow';
import type { LeagueFormat, LeagueScoring, StandingsModel } from '@/lib/league/types';
import { leagueFormatLine } from '@/lib/league/leagueFormatLine';
import {
  formatShortDateWithYearLocale,
  formatShortOsloDateWithYearLocale,
} from '@/lib/i18n/format';
import type { AppLocale } from '@/i18n/routing';


type Params = Promise<{ id: string }>;
type SearchParams = Promise<{ error?: string | string[]; status?: string | string[] }>;

/** Determine window status relative to now. */
function windowStatus(
  opensAt: string,
  closesAt: string,
): 'open' | 'upcoming' | 'closed' {
  const now = Date.now();
  if (now < new Date(opensAt).getTime()) return 'upcoming';
  if (now > new Date(closesAt).getTime()) return 'closed';
  return 'open';
}

/**
 * Format an ISO date/timestamp string as a short locale-aware date.
 * For plain YYYY-MM-DD dates (season start/end), we parse as local time by
 * appending T12:00:00 (midday avoids any UTC-midnight edge near DST).
 * For timestamptz strings (round windows), we read them in Oslo wall-clock so a
 * boundary near midnight Oslo shows the right calendar date on a UTC server (#687).
 */
function fmtWindow(iso: string, locale: AppLocale): string {
  // Plain date: "2026-06-01" — no time component
  if (iso.length === 10) {
    return formatShortDateWithYearLocale(new Date(`${iso}T12:00:00`), locale);
  }
  return formatShortOsloDateWithYearLocale(iso, locale);
}

const WINDOW_CHIP_STYLES: Record<
  'open' | 'upcoming' | 'closed',
  React.CSSProperties
> = {
  open: {
    background: 'var(--score-under-bg)',
    color: 'var(--score-under-fg)',
  },
  upcoming: {
    background: 'var(--score-par-bg)',
    color: 'var(--score-par-fg)',
  },
  closed: {
    background: 'var(--score-over2-bg)',
    color: 'var(--score-over2-fg)',
  },
};

/** #2980: the season table's rows on the league's own axis (`leagueTable`), or none. */
function leagueRows(standings: LeagueStandingsByScoring, scoring: string): LeagueStandingRow[] {
  return leagueTable(standings, scoring)?.rows ?? [];
}

/**
 * #2980: what a round's row says, as one line for the screen reader: label,
 * window, dates and flights. The link to your card is named with it, so the
 * row reads as it did before it became a link.
 */
function roundSummary(
  round: { label: string; opensAt: string; closesAt: string; flightCount: number },
  ws: 'open' | 'upcoming' | 'closed',
  t: Awaited<ReturnType<typeof getTranslations<'liga.player'>>>,
  locale: AppLocale,
): string {
  return [
    round.label,
    t(`windowChip.${ws}`),
    `${fmtWindow(round.opensAt, locale)} – ${fmtWindow(round.closesAt, locale)}`,
    round.flightCount > 0 ? t('roundFlightCount', { count: round.flightCount }) : null,
  ]
    .filter(Boolean)
    .join(', ');
}

/**
 * #2662: the receipt after joining through the shareable link (with «Hent
 * appen»), and the intro until the first delivered round.
 */
function NewcomerBlocks({
  status,
  me,
  isSimulator,
  joinedLabel,
}: {
  /** `?status=` on the page; `joined` is where the join action lands. */
  status: string | undefined;
  /** The viewer's participant row, if they are in the league. */
  me: { hasPlayed: boolean } | undefined;
  isSimulator: boolean;
  joinedLabel: string;
}) {
  const joined = status === 'joined' && me !== undefined;
  const showIntro = me !== undefined && !me.hasPlayed;
  return (
    <>
      {joined && (
        <div className="mb-6 space-y-3">
          <Banner tone="success" testId="liga-joined-banner">
            {joinedLabel}
          </Banner>
          <GetTheApp testLinks={readTestLinks()} />
        </div>
      )}
      {showIntro && (
        <section className="mb-8">
          <LeagueIntroSteps isSimulator={isSimulator} />
        </section>
      )}
    </>
  );
}

/** #2662: participants pass the league on. */
function ShareLeagueSection({
  url,
  t,
}: {
  url: string | null;
  t: Awaited<ReturnType<typeof getTranslations<'liga'>>>;
}) {
  if (!url) return null;
  return (
    <section className="mb-6" data-testid="liga-share">
      <h2 className="font-sans text-xs font-semibold text-muted mb-3">
        {t('shareLink.heading')}
      </h2>
      <Card className="p-4 sm:p-5">
        <p className="mb-3 text-sm text-muted">{t('shareLink.participantHint')}</p>
        <ShareLinkField
          url={url}
          ariaLabel={t('shareLink.ariaLabel')}
          copyLabel={t('shareLink.copyButton')}
          copiedLabel={t('shareLink.copiedButton')}
          errorText={t('shareLink.copyError')}
          testId="liga-share-link"
        />
      </Card>
    </section>
  );
}

/**
 * The league id the season table links its cells by, or null: a cell links its
 * card only for a caller the card's gate lets through (`canOpenLeagueCards`).
 */
async function cardLinkLeagueId(
  league: { id: string; group_id: string | null; created_by: string },
  userId: string | null,
  isParticipant: boolean,
): Promise<string | null> {
  const canOpen = await canOpenLeagueCards(await getServerClient(), {
    groupId: league.group_id,
    createdBy: league.created_by,
    userId,
    isParticipant,
  });
  return canOpen ? league.id : null;
}

/**
 * #2638: the league round's two messages (open, closing) link here. #2759: they
 * wait until the round is played or closed, so the visit only checks that.
 */
function readLeagueNoticesOnVisit(viewerId: string | null, leagueId: string) {
  if (!viewerId) return;
  after(() => markReadOnVisit({ userId: viewerId, surface: 'league', entityId: leagueId }));
}

export default async function LigaPublicPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  // Audit 2026-11-20: a hand-typed or broken link is «not found», not a 22P02 crash.
  if (!isUuid(id)) notFound();
  const [t, tStatus, tFormatLine, tManage, tLiga, locale] = await Promise.all([
    getTranslations('liga.player'),
    getTranslations('gameStatus'),
    getTranslations('liga.player.formatLine'),
    getTranslations('liga.manage'),
    getTranslations('liga'),
    getLocale() as Promise<AppLocale>,
  ]);

  // Load snapshot (admin client — no auth needed for RLS bypass; route is
  // session-gated by proxy.ts already).
  const snapshot = await getLigaSnapshot(id);
  if (!snapshot) notFound();

  const { league, rounds, participants, standings } = snapshot;

  // Get current user id to check participation and show the "play" button.
  const userId = await getProxyVerifiedUserId();

  // If proxy header is missing, fall back to supabase.auth.getUser().
  let currentUserId = userId;
  if (!currentUserId) {
    const supabase = await getServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    currentUserId = user?.id ?? null;
  }

  // Before the visibility gate, like every caller of `markReadOnVisit`.
  readLeagueNoticesOnVisit(currentUserId, id);

  // #480: en klubb-scopet liga er kun synlig for klubbens medlemmer, deltakerne
  // og global admin. Snapshot-en bruker admin-client (RLS-bypass), så denne
  // gaten — ikke RLS — er det som skjuler klubb-ligaer på den lenke-delbare
  // siden for utenforstående. Regelen bor i canViewLeague (#2638), som appens
  // GET /api/liga/[id] også bruker.
  const { allowed, isClubMember } = await canViewLeague(await getServerClient(), {
    groupId: league.group_id,
    userId: currentUserId,
    isParticipant:
      currentUserId !== null && participants.some((p) => p.userId === currentUserId),
  });
  if (!allowed) notFound();

  const me =
    currentUserId !== null
      ? participants.find((p) => p.userId === currentUserId)
      : undefined;
  const isParticipant = me !== undefined;
  const cardLeagueId = await cardLinkLeagueId(league, currentUserId, isParticipant);

  // #463: å åpne liga-siden er en aktivitet = implisitt bekreftelse. Rydder
  // «Ikke bekreftet»-badgen for aktive deltakere. Deferert via after().
  if (me && me.acceptedAt == null) {
    after(() =>
      maybeAutoConfirmLeagueParticipation({ leagueId: id, userId: me.userId }),
    );
  }

  // #452 Fase 3: medlems-self-service. Knappene vises ut fra denne rene
  // predikaten; RPC-ene (0086) er sannheten ved klikk.
  const { canJoin, canLeave } = leagueSelfServiceState({
    groupId: league.group_id,
    status: league.status as LeagueStatus,
    isClubMember,
    isParticipant,
    hasPlayed: me?.hasPlayed ?? false,
  });
  // #2638: «Har spilt / I gang / Mangler» on an open round, for every league.
  const playedByLabels = {
    delivered: t('playedBy.delivered'),
    notCounting: t('playedBy.notCounting'),
    inProgress: t('playedBy.inProgress'),
    missing: t('playedBy.missing'),
    you: t('playedBy.you'),
    unknownPlayer: t('playedBy.unknownPlayer'),
  };
  // #2638: the round whose window is open now (the earliest, if several).
  const openRound = rounds.find((r) => windowStatus(r.opensAt, r.closesAt) === 'open') ?? null;
  // #1378: the table only gets columns for rounds that have opened.
  const table = tableRoundsNow(rounds);
  // #2980: your number per round in the round list, from the league's own axis
  // (the app's table reads the same one).
  const myRows = leagueRows(standings, league.scoring);
  const pointsBased = isPointsBasedFormat(league.format as LeagueFormat);

  const participantNames = participants.map((p) => ({
    userId: p.userId,
    name: playerName(p),
  }));

  const nameOf = (userId: string) =>
    participantNames.find((p) => p.userId === userId)?.name ?? t('playedBy.unknownPlayer');
  // #2661: the cards that wait for an answer (markerQueues is the rule).
  const queues = markerQueues(rounds, currentUserId, league.created_by === currentUserId);
  const queueRow = (card: QueuedCard, waitsFor?: string): MarkerQueueRow => ({
    key: `${card.gameId}:${card.userId}`,
    href: `/liga/${id}/godkjenn/${card.gameId}/${card.userId}`,
    playerName: nameOf(card.userId),
    roundLabel: card.roundLabel,
    waitsFor,
  });
  const markerRows = queues.forMarker.map((card) => queueRow(card));
  const organizerRows = queues.forOrganizer.map((card) =>
    queueRow(card, t('markerQueue.waitsFor', { name: nameOf(card.markerUserId) })),
  );

  const sp = await searchParams;
  const joinError = first(sp.error);
  const joinErrorMessage = joinError
    ? (t.has(`joinErrors.${joinError}` as Parameters<typeof t>[0])
        ? t(`joinErrors.${joinError}` as Parameters<typeof t>[0])
        : undefined)
    : undefined;

  return (
    <AppShell>
      <TopBar backHref="/" back="history" kicker={t('kicker')} />

      {/* Header */}
      <header className="mb-6">
        <div className="flex items-start justify-between gap-3">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-text leading-tight">
            {league.name}
          </h1>
          {/* Status chip — the same word as everywhere, from gameStatus (#2491) */}
          <span
            className="inline-block shrink-0 whitespace-nowrap rounded-full px-[7px] py-[3px] font-sans text-xs font-semibold"
            style={{
              ...(league.status === 'active'
                ? { background: 'var(--score-under-bg)', color: 'var(--score-under-fg)' }
                : league.status === 'finished'
                  ? { background: 'var(--score-par-bg)', color: 'var(--score-par-fg)' }
                  : { background: 'var(--score-over1-bg)', color: 'var(--score-over1-fg)' }),
            }}
          >
            {tStatus.has(league.status as Parameters<typeof tStatus>[0])
              ? tStatus(league.status as Parameters<typeof tStatus>[0])
              : league.status}
          </span>
        </div>
        <p className="mt-1 text-sm text-muted">
          {fmtWindow(league.season_start, locale)} – {fmtWindow(league.season_end, locale)}
        </p>
        {/* #2660: the format line, with the handicap share and cap (the app's
            line under the name, tegning 2 in #2638). */}
        <p className="mt-0.5 text-sm text-muted" data-testid="liga-format-line">
          {leagueFormatLine(
            tFormatLine as unknown as Parameters<typeof leagueFormatLine>[0],
            tManage(`formatLabel.${league.format as LeagueFormat}`),
            {
              // DB CHECKs (0087, 0212) hold these to the unions.
              format: league.format as LeagueFormat,
              scoring: league.scoring as LeagueScoring,
              standingsModel: league.standings_model as StandingsModel,
              bestN: league.best_n_count,
              hcpAllowancePct: league.hcp_allowance_pct,
              hcpMaxStrokes: league.hcp_max_strokes,
            },
            rounds.length,
          )}
        </p>
      </header>

      {/* #3044: the questionnaire, until this player has answered */}
      <LeagueSurveyCard leagueId={id} playerId={me?.userId} />

      <NewcomerBlocks
        status={first(sp.status)}
        me={me}
        isSimulator={league.is_simulator}
        joinedLabel={tLiga('join.joinedBanner')}
      />

      {/* #452 Fase 3: medlems-self-service */}
      {joinErrorMessage && (
        <div className="mb-6">
          <Banner tone="error">{joinErrorMessage}</Banner>
        </div>
      )}
      {canJoin && (
        <section className="mb-8">
          <Card className="p-4 sm:p-5">
            <p className="font-serif text-base text-text">{t('joinHeading')}</p>
            <p className="mt-1 mb-3 text-sm text-muted">
              {t('joinSubtitle')}
            </p>
            <form action={joinClubLeague}>
              <input type="hidden" name="league_id" value={league.id} />
              <SubmitButton
                className="w-full sm:w-auto"
                pendingLabel={t('joinPending')}
              >
                {t('joinButton')}
              </SubmitButton>
            </form>
          </Card>
        </section>
      )}

      {/* #2661: cards that wait for the viewer's answer as marker, or as organiser */}
      <MarkerQueueCard
        heading={t('markerQueue.heading')}
        reviewLabel={t('markerQueue.review')}
        rows={markerRows}
        testId="liga-marker-queue"
      />
      <MarkerQueueCard
        heading={t('markerQueue.organizerHeading')}
        reviewLabel={t('markerQueue.review')}
        rows={organizerRows}
        testId="liga-organizer-marker-queue"
      />

      {/* #2638: the open round's settings in a simulator league (artboard 7a) */}
      {league.is_simulator && openRound && (
        <section className="mb-8">
          <RoundSimSettingsCard round={openRound} locale={locale} />
        </section>
      )}

      {/* #774: season-finished banner */}
      {league.status === 'finished' && (
        <div className="mb-6">
          <Banner tone="success">{t('seasonFinishedBanner')}</Banner>
        </div>
      )}

      {/* Standings table */}
      <section className="mb-8">
        <h2 className="font-sans text-xs font-semibold text-muted mb-3">
          {t('seasonTableHeading')}
        </h2>
        <Card className="p-3 sm:p-4">
          <LeagueStandingsPanel
            standings={standings}
            rounds={table.shown}
            participants={participants}
            standingsModel={league.standings_model}
            bestNCount={league.best_n_count}
            pointsBased={pointsBased}
            openRoundId={table.openRoundId}
            leagueId={cardLeagueId}
          />
        </Card>
      </section>

      {/* Rounds list */}
      <section className="mb-6">
        <h2 className="font-sans text-xs font-semibold text-muted mb-3">
          {t('roundsHeading')}
        </h2>
        {rounds.length === 0 ? (
          <Card>
            <p className="text-sm text-muted">{t('noRoundsYet')}</p>
          </Card>
        ) : (
          <ul className="space-y-3">
            {rounds.map((round) => {
              const ws = windowStatus(round.opensAt, round.closesAt);
              const roundReady = round.courseId !== null && round.teeBoxId !== null;
              const canPlay = isParticipant && ws === 'open' && roundReady;
              // #740: mirrors the server gate in startLeagueRoundFlight —
              // finished + non-withdrawn. Withdrawn and started-not-finished → false.
              const alreadyDelivered =
                isParticipant &&
                currentUserId != null &&
                round.deliveredUserIds.includes(currentUserId);
              const notCounting =
                alreadyDelivered && round.notCountingUserIds.some((uid) => uid === currentUserId);
              // #2661: delivered, and the marker has not answered yet.
              const myWait = round.awaitingMarker.find((a) => a.userId === currentUserId);

              return (
                <li key={round.id} data-testid="liga-round">
                  <Card className="p-4 sm:p-5">
                    <RoundMyResult
                      mine={myRoundCell(myRows, currentUserId, round.id, league.standings_model)}
                      awaiting={myWait !== undefined}
                      model={league.standings_model}
                      pointsBased={pointsBased}
                      leagueId={cardLeagueId}
                      userId={currentUserId}
                      roundSummary={roundSummary(round, ws, t, locale)}
                      action={
                        myWait ? (
                          <span
                            className="block max-w-[140px] text-right text-xs text-muted"
                            data-testid="liga-round-awaiting-marker"
                          >
                            {t('awaitingMarker', { name: nameOf(myWait.markerUserId) })}
                          </span>
                        ) : notCounting ? (
                          <span className="text-xs text-muted">{t('playedBy.notCounting')}</span>
                        ) : alreadyDelivered ? (
                          <span className="text-xs text-muted">
                            {/* aria-label on a plain span is ignored; the
                                fuller text goes in as sr-only text. */}
                            <span aria-hidden="true">{t('delivered')}</span>
                            <span className="sr-only">{t('deliveredAria')}</span>
                          </span>
                        ) : canPlay ? (
                          <LinkButton
                            href={`/liga/${id}/runde/${round.id}/spill`}
                            variant="primary"
                            className="text-sm px-4 py-2 min-h-[44px]"
                          >
                            {t('playButton')}
                          </LinkButton>
                        ) : isParticipant && ws === 'open' && !roundReady ? (
                          <span className="text-xs text-muted">
                            {t('notReadyYet')}
                          </span>
                        ) : ws === 'upcoming' ? (
                          <span className="text-xs text-muted">
                            {t('opensOn', { date: fmtWindow(round.opensAt, locale) })}
                          </span>
                        ) : null
                      }
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-sans text-xs font-semibold text-muted">
                            {t('roundLabel', { sequence: round.sequence })}
                          </span>
                          {/* Window chip */}
                          <span
                            className="inline-block rounded-full px-2 py-0.5 font-sans text-xs font-semibold"
                            style={WINDOW_CHIP_STYLES[ws]}
                          >
                            {t(`windowChip.${ws}` as Parameters<typeof t>[0])}
                          </span>
                        </div>
                        <p className="font-serif text-base text-text">
                          {round.label}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          {fmtWindow(round.opensAt, locale)} – {fmtWindow(round.closesAt, locale)}
                        </p>
                        {round.flightCount > 0 && (
                          <p className="mt-0.5 text-xs text-muted">
                            {t('roundFlightCount', { count: round.flightCount })}
                          </p>
                        )}
                      </div>
                    </RoundMyResult>
                    {ws === 'open' && (
                      <RoundPlayedByList
                        groups={roundPlayedBy(
                          participantNames,
                          round.deliveredUserIds,
                          round.inProgressUserIds,
                          currentUserId,
                          round.notCountingUserIds,
                        )}
                        labels={playedByLabels}
                      />
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ShareLeagueSection url={participantShareUrl(league, isParticipant)} t={tLiga} />

      {/* #452 Fase 3: meld deg av (kun før spilt runde) */}
      {canLeave && (
        <div className="mb-6 text-center">
          <SmartLink
            href={`/liga/${id}/meld-av`}
            className="tap-extend font-sans text-[13px] text-muted underline underline-offset-2 hover:text-text [--tap-extend:-12px_-8px]"
          >
            {t('leaveLink')}
          </SmartLink>
        </div>
      )}
    </AppShell>
  );
}
