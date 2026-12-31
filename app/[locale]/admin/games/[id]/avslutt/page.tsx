import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { getTranslations, getLocale } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin/auth';
import { AdminShell } from '@/components/ui/AdminShell';
import { TopBar } from '@/components/ui/TopBar';
import { PageHeader } from '@/components/ui/PageHeader';
import { HolesFilledNote, HolesLeftNote, LeagueFinishNote } from '@/components/games/FinishGaps';
import { RemindMissing } from '@/components/games/RemindMissing';
import { formatRevealName } from '@/lib/names/formatRevealName';
import { matchesFinishNote } from '@/lib/games/matchesFinishNote';
import { openRoundOf, withRoundDeliveries } from '@/lib/games/roundBundle';
import type { GameStatus } from '@/lib/games/status';
import type { GameMode } from '@/lib/scoring/modes/types';
import { localizeGameName } from '@/lib/games/autoGameName';
import { splitFinishRoster, stampsFromRow } from '@/lib/games/finishGate';
import { loadSideSlotViews } from '@/lib/games/finishSideSlots';
import { SideWinnersForm, type PlayerOption } from './SideWinnersForm';
import { lockScopeGameIds } from '@/lib/sync/queueScope';
import { endGameWithSideWinners, remindMissingPlayers } from './actions';
import { MissingChoicesNote } from '@/components/games/MissingChoicesNote';
import { OpenMatchesNote } from '@/components/games/OpenMatchesNote';
import { openHoleLines, withdrawalNotes } from '@/lib/games/withdrawalNotes';
import { TeeShotOrganizerNotice } from '@/components/games/TeeShotOrganizerNotice';

type Params = Promise<{ id: string }>;
// `status=reminded` er kvitteringen purre-action-en redirecter tilbake med
// (#1889) — samme search-param-mønster som admin-status-siden bruker.
type SearchParams = Promise<{ error?: string; status?: string }>;

/**
 * Admin wizard for selecting LD/CTP winners before flipping a side-tournament
 * game to `finished`. EndGameButton (Task 5) redirects here when the game
 * has side_tournament_enabled + at least one slot configured; otherwise the
 * button submits the direct endGame action.
 *
 * Guards:
 *  - game must exist (notFound otherwise)
 *  - game must be `active` (redirect to detail with not_active error)
 *  - game must actually have side-tournament slots (redirect to detail)
 *
 * The form submits to `endGameWithSideWinners` which validates submissions,
 * inserts winner rows, flips status, and fires "Resultatet er klart"-mail.
 */
export default async function AvsluttPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id: gameId } = await params;
  const { error, status: notice } = await searchParams;

  const locale = await getLocale();
  const t = await getTranslations('admin.game.finish');

  const supabase = await getServerClient();
  // Self-gate for Fase 4 chunk 2 layout-loosening (#223). Replaces the
  // page-local inline `requireAdmin()` wrapper that previously did the
  // auth.getUser + users.is_admin round-trip inline.
  await requireAdmin(supabase);

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select(
      'id, name, status, require_peer_approval, game_mode, mode_config, course_id, hole_from, hole_to, side_tournament_enabled, side_ld_count, side_ctp_count, side_ld_holes, side_ctp_holes, source_game_id, courses(name)',
    )
    .eq('id', gameId)
    .single<{
      id: string;
      name: string;
      status: GameStatus;
      // K11-2b (#3042): a derived cup match keeps its strokes under the host.
      source_game_id: string | null;
      require_peer_approval: boolean;
      game_mode: GameMode;
      // #2580: for the tee-shot notice.
      mode_config: unknown;
      // #3209: the scored round, for the open holes.
      course_id: string;
      hole_from: number;
      hole_to: number;
      side_tournament_enabled: boolean;
      side_ld_count: number;
      side_ctp_count: number;
      // #2283: the hole for each slot, for the label and the flights' reports.
      side_ld_holes: (number | null)[] | null;
      side_ctp_holes: (number | null)[] | null;
      courses: { name: string } | null;
    }>();

  // Audit 2026-11-20: error ≠ absence (#1445) — a failed read is not a 404.
  if (gameError) throw gameError;
  if (!game) notFound();

  if (game.status !== 'active') {
    redirect({ href: `/admin/games/${gameId}?error=not_active`, locale });
  }
  // #3174: a match on another round is finished with it.
  const round = await openRoundOf(supabase, game);
  if (round) redirect({ href: `/admin/games/${round}/avslutt`, locale });
  if (
    !game.side_tournament_enabled ||
    game.side_ld_count + game.side_ctp_count === 0
  ) {
    redirect({ href: `/admin/games/${gameId}`, locale });
  }

  const { data: ownRows, error: gamePlayersError } = await supabase
    .from('game_players')
    .select(
      'user_id, flight_number, submitted_at, approved_at, withdrawn_at, users!game_players_user_id_fkey(name, nickname)',
    )
    .eq('game_id', gameId)
    .returns<
      {
        user_id: string;
        // #2283: which flights have not reported on a contest hole.
        flight_number: number | null;
        submitted_at: string | null;
        approved_at: string | null;
        withdrawn_at: string | null;
        users: { name: string | null; nickname: string | null } | null;
      }[]
    >();
  // Audit 2026-11-20: a failed roster read is not «nobody missing».
  if (gamePlayersError) throw gamePlayersError;
  const gamePlayers = await withRoundDeliveries(supabase, game, ownRows ?? []);

  // #2284: withdrawn players are neither missing nor winner candidates. The
  // lists come from the finish gate (`finishGate`, #2222); this page reads only
  // `active` and `missing`, but gets the real peer flag so the split never
  // carries a hard-coded guess.
  const roster = splitFinishRoster(
    gamePlayers,
    stampsFromRow,
    game.require_peer_approval,
  );

  const players: PlayerOption[] = roster.active.map((gp) => ({
    user_id: gp.user_id,
    display_name: formatRevealName(
      gp.users?.name ?? '',
      gp.users?.nickname ?? null,
    ),
  }));

  // «Avslutt likevel» (#375): spillere som aldri leverte blokkerer ikke lenger.
  // Vis hvem som mangler her, og send allowMissing til actionen så den hopper
  // over dem (submitted_at forblir null → «ikke levert», ikke falsk levering;
  // scorene deres teller fortsatt i resultatet).
  const missing = roster.missing.map((gp) => ({
    userId: gp.user_id,
    name: formatRevealName(gp.users?.name ?? '', gp.users?.nickname ?? null),
  }));

  // #3209: in Byttelag a hole without a score can take points from the others.
  const isMixedRound = game.game_mode === 'mixed_round';
  const missingScores = isMixedRound && missing.length > 0 ? (await withdrawalNotes(game)).missing(missing) : [];
  const openHoles =
    isMixedRound && missing.length === 0
      ? await openHoleLines(game, (id) => {
          const user = gamePlayers.find((gp) => gp.user_id === id)?.users;
          return formatRevealName(user?.name ?? '', user?.nickname ?? null);
        })
      : [];

  const action = endGameWithSideWinners.bind(null, gameId, missing.length > 0);

  // #2283: the hole of each slot and what the flights reported for it. Read
  // after the gate above; a failed read shows a line in the box, never breaks
  // the finish.
  const sideSlots = await loadSideSlotViews(gameId, game, gamePlayers);

  const matchesNote = await matchesFinishNote(gameId);

  return (
    <AdminShell>
      <TopBar
        backHref={`/admin/games/${gameId}`}
        kicker={t('topBarKicker')}
      />
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle', { name: localizeGameName(game.name, game.courses?.name ?? null, locale) })}
      />
      {/* #2580: who lacks tee shots («Hvem sitt utslag»). */}
      <TeeShotOrganizerNotice gameId={gameId} gameMode={game.game_mode} modeConfig={game.mode_config} />
      <MissingChoicesNote gameId={gameId} gameMode={game.game_mode} />
      <OpenMatchesNote gameId={gameId} gameMode={game.game_mode} />
      {missing.length > 0 && (
        // Purreknappen (#1889) hører til her, i blokken som sier hvem som
        // mangler — ikke på status-siden i et annet rom.
        <div className="mb-4 space-y-3">
          <div
            data-testid="finish-missing"
            className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3 text-sm text-warning-text"
          >
            <p className="font-medium">
              {t('missingHeader', { count: missing.length })}
            </p>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
              {missing.map((player) => (
                <li
                  key={player.userId}
                  data-testid={`finish-missing-${player.userId}`}
                >
                  {player.name}
                  <HolesFilledNote gameId={gameId} userId={player.userId} />
                </li>
              ))}
            </ul>
            <div className="mt-2 text-text">
              <LeagueFinishNote
                gameId={gameId}
                players={gamePlayers ?? []}
                nameOf={(gp) => formatRevealName(gp.users?.name ?? '', gp.users?.nickname ?? null)}
              >
                <p>
                  {t.rich('missingBody', {
                    bold: (chunks) => <strong>{chunks}</strong>,
                  })}
                </p>
              </LeagueFinishNote>
            </div>
          </div>
          {missingScores.map((note) => (
            <p key={note} data-testid="missing-scores" className="text-sm text-muted">{note}</p>
          ))}
          <RemindMissing
            gameId={gameId}
            remindAction={remindMissingPlayers.bind(null, gameId, 'avslutt')}
            justReminded={notice === 'reminded'}
          />
          <HolesLeftNote gameId={gameId} />
        </div>
      )}
      {openHoles.map((note) => (
        <p key={note} data-testid="missing-scores" className="mb-4 text-sm text-muted">{note}</p>
      ))}
      {matchesNote && <p data-testid="matches-finish-note" className="whitespace-pre-line mb-4 text-sm text-muted">{matchesNote}</p>}
      <SideWinnersForm
        gameId={gameId}
        lockGameIds={lockScopeGameIds(game)}
        ldCount={game.side_ld_count}
        ctpCount={game.side_ctp_count}
        players={players}
        ldSlots={sideSlots.ld}
        ctpSlots={sideSlots.ctp}
        action={action}
        error={error}
      />
    </AdminShell>
  );
}
