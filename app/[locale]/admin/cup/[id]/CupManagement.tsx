import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { getAdminClient } from '@/lib/supabase/admin';
import { AdminShell } from '@/components/ui/AdminShell';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { BrassRibbon } from '@/components/ui/BrassRibbon';
import { PageHeader } from '@/components/ui/PageHeader';
import { Banner } from '@/components/ui/Banner';
import { Card } from '@/components/ui/Card';
import { StatusChip } from '@/components/ui/StatusChip';
import { SmartLink } from '@/components/ui/SmartLink';
import { getCupSnapshot, type CupRosterPlayer } from '@/lib/cup/getCupSnapshot';
import { withCupMatchNames, withReportNames } from '@/lib/cup/webMatchNames';
import { loadCupSideReports } from '@/lib/cup/loadCupSideReports';
import { startLeftBehindMatches } from '@/lib/cup/startLeftBehindMatches';
import type { CupMatchSummary } from '@/lib/cup/computeCupLeaderboard';
import { activeCupHosts, matchBlocksOneTapFinish } from '@/lib/cup/matchSubmissionStatus';
import { matchTitle } from '@/lib/cup/cupRoster';
import { undecidedMatches } from '@/lib/cup/undecidedMatches';
import { undecidedNote } from '@/lib/cup/undecidedNote';
import { formatPoints } from '@/lib/cup/formatPoints';
import { unregisteredSideAwards } from '@/lib/cup/sideAwardsRegistered';
import { pendingPlayOnChoices } from '@/lib/cup/pendingPlayOnChoices';
import { isOpenForWithdrawal, losesItsPointsAtFinish } from '@/lib/cup/cupWithdrawalOutcome';
import { SideAwardsPanel, type SideAwardRosterOption } from './SideAwardsPanel';
import { CupMatchList } from './CupMatchList';
import { CupActionsSection } from './CupActionsSection';
import { CupDoorsSection } from './CupDoorsSection';
import { CupLineupDoor } from './CupLineupDoor';
import { playerName } from '@/lib/names/playerName';

export type CupManagementVariant = 'admin' | 'club';

type CupTournamentForCopy = {
  points_to_win: number | null;
  status: 'draft' | 'active' | 'finished';
  team_1_name: string;
  team_2_name: string;
};

/**
 * Header-subtitle + matches-summary-copy (#1441, D8) — trukket ut av
 * `CupManagement` for å holde komponentens cyclomatic complexity nede; disse
 * grenene hører uansett sammen (samme points_to_win/status-beslutning).
 */
function cupHeaderSubtitle(
  tournament: CupTournamentForCopy,
  t: Awaited<ReturnType<typeof getTranslations<'cup'>>>,
  locale: AppLocale,
): string {
  if (tournament.points_to_win !== null) {
    return t('manage.headerSubtitle', {
      team1: tournament.team_1_name,
      team2: tournament.team_2_name,
      points: formatPoints(tournament.points_to_win, locale),
    });
  }
  // #1441 (D8): egendefinerte poeng-vekter holder points_to_win NULL gjennom
  // hele aktiv-fasen (ikke bare før start) — «poengmål klart ved start» ville
  // da vært misvisende etter start.
  return t(tournament.status === 'draft' ? 'manage.headerSubtitlePending' : 'manage.headerSubtitlePendingActive', {
    team1: tournament.team_1_name,
    team2: tournament.team_2_name,
  });
}

function cupMatchesSummary(
  tournament: CupTournamentForCopy,
  leaderboard: { finishedMatches: number; matches: unknown[] },
  t: Awaited<ReturnType<typeof getTranslations<'cup'>>>,
  locale: AppLocale,
): string {
  if (tournament.points_to_win !== null) {
    return t('manage.matchesSummary', {
      points: formatPoints(tournament.points_to_win, locale),
      finished: leaderboard.finishedMatches,
      total: leaderboard.matches.length,
    });
  }
  return t(tournament.status === 'draft' ? 'manage.matchesSummaryPending' : 'manage.matchesSummaryPendingActive', {
    finished: leaderboard.finishedMatches,
    total: leaderboard.matches.length,
  });
}

/**
 * #1814: hvem har i det hele tatt en kamp igjen å trekke seg fra? Både
 * `withdrawCupPlayer` og `undoCupWithdrawal` avviser en spiller uten
 * ikke-startede kamper (`no_pending_matches`/`not_withdrawn`) — uten dette sto
 * trekk-lenka der og lovet noe serveren nekter, for hver eneste spiller i en
 * cup der alt er i gang eller ferdigspilt.
 */
function playersWithNotStartedMatch(matches: CupMatchSummary[]): Set<string> {
  return new Set(
    matches
      .filter(isOpenForWithdrawal)
      .flatMap((m) => [...(m.team1UserIds ?? []), ...(m.team2UserIds ?? [])]),
  );
}

/**
 * Venter-banneret selv — hopp-lenka scroller ned til kampens valg-panel.
 * Utenfor en cup i gang finnes ikke valget: `setFourballWithdrawalChoice`
 * avviser både utkast og ferdigspilt (`wrong_status`).
 */
function playOnPendingBanner(
  rows: { gameId: string; label: string; partner: string }[],
  t: Awaited<ReturnType<typeof getTranslations<'cup'>>>,
  cupActive: boolean,
) {
  if (!cupActive || rows.length === 0) return null;
  return (
    <div className="mb-4">
      <Banner tone="warning" testId="cup-playon-pending">
        <p className="font-semibold">{t('manage.playOnPendingHeading')}</p>
        <ul className="mt-1 space-y-1">
          {rows.map((m) => (
            // #1969: the jump link is its own flex item, not inline in the
            // sentence, so a 44 px tap target doesn't stretch the line box.
            <li key={m.gameId} className="flex flex-wrap items-center gap-x-2">
              <span>{t('manage.playOnPending', { match: m.label, partner: m.partner })}</span>
              <a
                href={`#playon-${m.gameId}`}
                data-testid={`cup-playon-pending-link-${m.gameId}`}
                className="inline-flex min-h-[44px] items-center underline underline-offset-2 hover:opacity-70"
              >
                {t('manage.playOnChoose')}
              </a>
            </li>
          ))}
        </ul>
      </Banner>
    </div>
  );
}

/**
 * Delt cup-styringsflate (#524). Begge ruter (`/admin/cup/[id]` og
 * `/klubber/[id]/cup/[cupId]`) rendrer denne. Gaten gjøres i ruten; komponenten
 * henter snapshot + chrome.
 *
 * Variant-forskjeller: shell (Admin/App), back/generer/slett-href, og at
 * admin kan bore ned i hver match (SmartLink til /admin/games/[id]) mens
 * club-varianten lenker ferdige matcher til kampens leaderboard (#1456) og
 * viser uferdige som rene info-kort.
 */
export async function CupManagement({
  tournamentId,
  variant,
  errorCode,
  statusCode,
  viewer,
}: {
  tournamentId: string;
  variant: CupManagementVariant;
  errorCode?: string;
  statusCode?: string;
  /**
   * #2202: read by the admin route's cup gate. Only a global admin drills
   * into `/admin/games/[id]`; the club variant never passes it.
   */
  viewer?: { id: string; isAdmin: boolean };
}) {
  // Oversettelsene først: navne-fallbacken (#1527) er input til snapshot-en.
  const [t, tStatus, locale] = await Promise.all([
    getTranslations('cup'),
    getTranslations('gameStatus'),
    getLocale(),
  ]);
  const unknownLabel = t('manage.unknownPlayer');

  const stored = await getCupSnapshot(tournamentId, unknownLabel);
  if (!stored) notFound();
  const snapshot = withCupMatchNames(stored, t);
  startLeftBehindMatches(stored);

  const { tournament, leaderboard, roster } = snapshot;

  // #2283 (V4): what the matches reported, under «Etter runden». The routes
  // gate before this component renders; the read uses the admin client because
  // the claim tables show a player only their own flight. A failed read is
  // `'failed'` and the registration works as before.
  const sideReports = await loadCupSideReports({
    tournamentId,
    status: tournament.status,
    awards: snapshot.sideAwards,
  });
  const groupId = tournament.group_id;
  const isClub = variant === 'club';

  let clubName: string | null = null;
  if (isClub && groupId) {
    const { data: club } = await getAdminClient()
      .from('groups')
      .select('name')
      .eq('id', groupId)
      .maybeSingle();
    clubName = (club?.name as string | null | undefined) ?? null;
  }

  const errorMessageMap: Record<string, string> = {
    // #1814 — trekk-handlingene redirecter hit ved avslag.
    no_pending_matches: t('manage.errors.no_pending_matches'),
    not_participant: t('manage.errors.not_participant'),
    not_withdrawn: t('manage.errors.not_withdrawn'),
    match_not_eligible: t('manage.errors.match_not_eligible'),
    withdraw_failed: t('manage.errors.withdraw_failed'),
    start_failed: t('manage.errors.start_failed'),
    finish_failed: t('manage.errors.finish_failed'),
    too_few_matches: t('manage.errors.too_few_matches'),
    wrong_status: t('manage.errors.wrong_status'),
    not_started: t('manage.errors.not_started'),
    already_finished: t('manage.errors.already_finished'),
  };
  const statusMessageMap: Record<string, string> = {
    created: t('manage.statusMessages.created'),
    started: t('manage.statusMessages.started'),
    finished: t('manage.statusMessages.finished'),
    matches_generated: t('manage.statusMessages.matches_generated'),
    player_swapped: t('manage.statusMessages.player_swapped'),
    player_swapped_links_off: t('manage.statusMessages.player_swapped_links_off'),
    // #1814
    player_withdrawn: t('manage.statusMessages.player_withdrawn'),
    player_withdrawn_partial: t('manage.statusMessages.player_withdrawn_partial'),
    withdrawal_undone: t('manage.statusMessages.withdrawal_undone'),
    withdrawal_undone_partial: t('manage.statusMessages.withdrawal_undone_partial'),
    play_on_saved: t('manage.statusMessages.play_on_saved'),
  };
  const errorMessage = errorCode ? errorMessageMap[errorCode] : undefined;
  const statusMessage = statusCode ? statusMessageMap[statusCode] : undefined;

  const statusLabel = tStatus(tournament.status);

  const canStart = tournament.status === 'draft' && leaderboard.matches.length >= 2;
  const showStartHint =
    tournament.status === 'draft' && leaderboard.matches.length < 2;

  // #1501: sidepoeng-gate — «Avslutt cupen» disables til alle konfigurerte
  // sidepoeng er registrert. Samme regel serveren håndhever (ett hjem via
  // `unregisteredSideAwards`), så UI aldri lover noe serveren avviser.
  const unregisteredAwards = unregisteredSideAwards(snapshot.sideAwards);
  const sideAwardsRegistered = unregisteredAwards.length === 0;
  const canFinish = tournament.status === 'active' && sideAwardsRegistered;

  const sideAwardKindLabel = (kind: 'ctp' | 'ld' | 'gir'): string =>
    kind === 'ctp'
      ? t('sideAwards.kindCtp')
      : kind === 'ld'
        ? t('sideAwards.kindLd')
        : t('sideAwards.kindGir');
  const missingAwardsList = unregisteredAwards
    .map(
      (a) =>
        `${sideAwardKindLabel(a.kind)} (${t('sideAwards.holeShort', { n: a.holeNumber })})`,
    )
    .join(', ');

  // #1501: host-kamper som fortsatt er aktive driver leverings-/feil-banneret.
  // Avledede kamper følger verten (source_game_id !== null) og endes aldri
  // eksplisitt, så de holdes utenfor listene.
  const activeHostMatches = activeCupHosts(snapshot);
  const notSubmittedMatchesList = activeHostMatches
    .filter(matchBlocksOneTapFinish)
    .map((m) => m.matchLabel ?? t('matchFallback'))
    .join(', ');
  const failedMatchesList = activeHostMatches
    .map((m) => m.matchLabel ?? t('matchFallback'))
    .join(', ');

  function preferredName(p: CupRosterPlayer): string {
    return playerName(p) ?? unknownLabel;
  }

  // #1814: trekk-flatene (lenkene i spillerlista, fourball-valget og venter-
  // banneret) finnes bare mens cupen er i gang — i utkast er det ingenting å
  // trekke seg fra, og en avsluttet cup har et signert resultat. Serveren
  // avviser begge tilfeller (`wrong_status`); dette holder inngangene borte.
  const cupActive = tournament.status === 'active';
  const playersWithPendingMatch = playersWithNotStartedMatch(leaderboard.matches);
  const rosterNameOf = (userId: string): string => {
    const p = [...roster.team1, ...roster.team2].find((r) => r.userId === userId);
    return p ? preferredName(p) : unknownLabel;
  };
  const pendingPlayOn = pendingPlayOnChoices(
    leaderboard.matches,
    rosterNameOf,
    t('matchFallback'),
  );

  /**
   * #1814: én roster-rad. Den trukne blir stående på laget sitt, merket
   * «Trukket» (E5) — merket flytter ingen og tar ingen poeng. Lenkene under
   * finnes kun mens cupen er i gang: i utkast er det ingenting å trekke seg
   * fra, og en avsluttet cup har et signert resultat.
   */
  function rosterRow(p: CupRosterPlayer) {
    const canAct = cupActive && playersWithPendingMatch.has(p.userId);
    return (
      <li key={p.userId} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span>{preferredName(p)}</span>
        {p.withdrawn && (
          <span
            data-testid={`cup-roster-withdrawn-${p.userId}`}
            className="rounded-full border border-border px-1.5 py-0.5 font-sans text-xs font-semibold text-muted"
          >
            {t('manage.withdrawnChip')}
          </span>
        )}
        {canAct && (
          <SmartLink
            href={`${roomHref('trekk')}/${p.userId}`}
            data-testid={`cup-withdraw-link-${p.userId}`}
            className="min-h-[44px] inline-flex items-center rounded px-2 py-1 font-sans text-[11px] font-medium text-muted underline hover:opacity-70"
          >
            {p.withdrawn ? t('manage.undoWithdrawLink') : t('manage.withdrawLink')}
          </SmartLink>
        )}
      </li>
    );
  }

  // #1441 (D9): vinner-dropdownen i SideAwardsPanel trenger navn merket med
  // lag, så arrangøren ser hvem som er hvem uten å bla mellom seksjonene.
  const rosterOptions: SideAwardRosterOption[] = [
    ...roster.team1.map((p) => ({
      userId: p.userId,
      label: `${preferredName(p)} (${tournament.team_1_name})`,
    })),
    ...roster.team2.map((p) => ({
      userId: p.userId,
      label: `${preferredName(p)} (${tournament.team_2_name})`,
    })),
  ];

  const Shell = isClub ? AppShell : AdminShell;
  const backHref = isClub && groupId ? `/klubber/${groupId}` : '/admin/cup';
  const kicker = isClub ? (clubName ?? t('ledger.kicker')) : t('ledger.kicker');
  const ribbonKicker = isClub
    ? t('manage.brassRibbonClub', { status: statusLabel })
    : t('manage.brassRibbonAdmin', { status: statusLabel });
  // Rom-lenker (#1472) deler samme admin/klubb-form. Alle rommene (oppsett,
  // spillere, generer) og slett henger under samme cup.
  const roomHref = (room: string) =>
    isClub && groupId
      ? `/klubber/${groupId}/cup/${tournamentId}/${room}`
      : `/admin/cup/${tournamentId}/${room}`;

  return (
    <Shell>
      <TopBar backHref={backHref} kicker={kicker} />
      <BrassRibbon kicker={ribbonKicker} />
      <PageHeader
        title={tournament.name}
        subtitle={cupHeaderSubtitle(tournament, t, locale)}
        action={<StatusChip status={tournament.status} />}
      />

      {errorMessage && (
        <div className="mb-4">
          <Banner tone="error">{errorMessage}</Banner>
        </div>
      )}
      {statusMessage && !errorMessage && (
        <div className="mb-4">
          <Banner tone="success">{statusMessage}</Banner>
        </div>
      )}

      {playOnPendingBanner(pendingPlayOn, t, cupActive)}

      {/* Status-kort. Totaler + sidepoeng skjules her og på cup-siden (#1468) —
          resultatet bor på den låste resultatsiden. «X av N matcher spilt»
          består (fremdrift, ikke resultat). To dører: cup-siden og
          resultatsiden (samme låse-oppførsel som for spillerne). */}
      <Card className="mb-5">
        <p className="text-center text-xs text-muted">
          {cupMatchesSummary(tournament, leaderboard, t, locale)}
        </p>
        <div className="mt-3 flex flex-col items-center gap-0">
          <SmartLink
            href={`/cup/${tournamentId}`}
            className="flex min-h-[44px] items-center justify-center text-center text-xs text-primary underline-offset-2 hover:underline"
          >
            {t('manage.openCupPage')}
          </SmartLink>
          <SmartLink
            href={`/cup/${tournamentId}/resultater`}
            className="flex min-h-[44px] items-center justify-center text-center text-xs text-primary underline-offset-2 hover:underline"
          >
            {t('manage.openResults')}
          </SmartLink>
        </div>
      </Card>

      {/* Lag-roster. Skjules helt til minst én match har gitt lagene spillere —
          to tomme «Ingen spillere»-kort før generering er bare støy
          (eier-tilbakemelding fra staging-runden, #1441). */}
      {(roster.team1.length > 0 || roster.team2.length > 0) && (
      <section className="mb-5">
        <h2 className="font-sans text-xs font-semibold text-muted mb-2">
          {t('manage.rosterHeading')}
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <Card>
            <p className="font-serif text-base text-text mb-2">
              {tournament.team_1_name}
            </p>
            {roster.team1.length === 0 ? (
              <p className="text-xs text-muted">
                {t('manage.emptyRoster')}
              </p>
            ) : (
              <ul className="space-y-1 text-sm text-text">
                {roster.team1.map(rosterRow)}
              </ul>
            )}
          </Card>
          <Card>
            <p className="font-serif text-base text-text mb-2">
              {tournament.team_2_name}
            </p>
            {roster.team2.length === 0 ? (
              <p className="text-xs text-muted">
                {t('manage.emptyRoster')}
              </p>
            ) : (
              <ul className="space-y-1 text-sm text-text">
                {roster.team2.map(rosterRow)}
              </ul>
            )}
          </Card>
        </div>
      </section>
      )}

      {/* Sidepoeng: ctp/ld/gir-oppsett + registrering etter runden (#1441 D9,
          #1489 slots + GIR — lagnavnene trengs til GIR-teller-feltene) */}
      <SideAwardsPanel
        tournamentId={tournamentId}
        initialAwards={snapshot.sideAwards}
        rosterOptions={rosterOptions}
        team1Name={tournament.team_1_name}
        team2Name={tournament.team_2_name}
        configEditable={tournament.status === 'draft'}
        showWinnerRegistration={tournament.status === 'active' || tournament.status === 'finished'}
        cupFinished={tournament.status === 'finished'}
        sideReports={withReportNames(sideReports, snapshot)}
      />

      <CupDoorsSection
        tournamentId={tournamentId}
        isDraft={tournament.status === 'draft'}
        isClub={isClub}
        groupId={groupId}
        matchCount={leaderboard.matches.length}
      />

      {/* #1884: uttaks-døra lever gjennom hele cupen, ikke bare i utkast —
          økt 2 og 3 åpnes mens det spilles. Vises kun når cupen har en
          kaptein, så cuper uten kapteiner ser ut nøyaktig som før. */}
      <CupLineupDoor
        tournamentId={tournamentId}
        isClub={isClub}
        groupId={groupId}
        isFinished={tournament.status === 'finished'}
      />

      <CupMatchList
        tournamentId={tournamentId}
        isClub={isClub}
        groupId={groupId}
        matches={leaderboard.matches}
        rounds={snapshot.rounds}
        roster={roster}
        team1Name={tournament.team_1_name}
        team2Name={tournament.team_2_name}
        cupActive={cupActive}
        viewer={viewer}
      />

      <CupActionsSection
        tournament={{ id: tournament.id, status: tournament.status }}
        canStart={canStart}
        showStartHint={showStartHint}
        canFinish={canFinish}
        sideAwardsRegistered={sideAwardsRegistered}
        missingAwardsList={missingAwardsList}
        notSubmittedMatchesList={notSubmittedMatchesList}
        failedMatchesList={failedMatchesList}
        unstartedMatches={leaderboard.matches
          .filter(losesItsPointsAtFinish)
          .map((m) => matchTitle(m.matchLabel, m.sides, t('manage.mot')) ?? t('matchFallback'))}
        undecidedNote={undecidedNote(
          undecidedMatches(leaderboard.matches, { all: errorCode === 'matches_not_submitted', versus: t('manage.mot') }),
          t('matchFallback'),
          (key, values) => t(`undecided.${key}`, values),
        )}
        errorCode={errorCode}
        deleteHref={roomHref('slett')}
        lockedGameIds={activeHostMatches.map((m) => m.gameId)}
      />
    </Shell>
  );
}
