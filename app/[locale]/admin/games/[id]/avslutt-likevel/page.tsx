import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { Link } from '@/i18n/navigation';
import { getTranslations, getLocale } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin/auth';
import { AdminShell } from '@/components/ui/AdminShell';
import { TopBar } from '@/components/ui/TopBar';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueueGatedSubmitButton } from '@/components/sync/QueueGatedSubmitButton';
import { lockScopeGameIds } from '@/lib/sync/queueScope';
import { Banner } from '@/components/ui/Banner';
import { HolesFilledNote, HolesLeftNote, LeagueFinishNote } from '@/components/games/FinishGaps';
import { RemindMissing } from '@/components/games/RemindMissing';
import {
  END_ANYWAY_FORM_ID,
  MissingPlayersWithdrawList,
} from '@/components/games/MissingPlayersWithdrawList';
import { resultPlace } from '@/lib/games/groupScorecard';
import { matchesFinishNote } from '@/lib/games/matchesFinishNote';
import { openRoundOf, withRoundDeliveries } from '@/lib/games/roundBundle';
import type { GameStatus } from '@/lib/games/status';
import { cardModeOf, type GameMode } from '@/lib/scoring/modes/types';
import { finishWithdrawalOffered } from '@/lib/games/softWithdrawRule';
import { localizeGameName } from '@/lib/games/autoGameName';
import { splitFinishRoster, stampsFromRow } from '@/lib/games/finishGate';
import { endGameMarkingWithdrawals } from './actions';
// Purringen deles med søsterflaten «/avslutt» — én action, én gate
// (`requireAdmin`), og `surface` sier bare hvor brukeren skal tilbake (#1889).
import { remindMissingPlayers } from '../avslutt/actions';
import { getAdminClient } from '@/lib/supabase/admin';
import { MissingChoicesNote } from '@/components/games/MissingChoicesNote';
import { OpenMatchesNote } from '@/components/games/OpenMatchesNote';
import { withdrawalNotes } from '@/lib/games/withdrawalNotes';
import { TeeShotOrganizerNotice } from '@/components/games/TeeShotOrganizerNotice';
import { playerNameWithNicknameAfter } from '@/lib/names/playerName';

type Params = Promise<{ id: string }>;
// `status=reminded` er kvitteringen purre-action-en redirecter tilbake med —
// samme search-param-mønster som admin-status-siden bruker.
// `error=roster_changed` er endGameMarkingWithdrawals som tapte et kappløp
// (#1986): noen leverte eller ble trukket mens siden sto åpen.
type SearchParams = Promise<{ status?: string; error?: string }>;

/**
 * «Avslutt likevel»-bekreftelse (#375) for spill UTEN sideturnering.
 *
 * Når én eller flere spillere aldri leverte, blokkerer den vanlige
 * endGame-validering med `not_all_submitted`. Denne dedikerte siden er den
 * eksplisitte escapen: den lister hvem som mangler og lar arrangøren bekrefte.
 *
 * #386-utvidelse: allerede trukne spillere vises ikke i listen (de blokkerer
 * ikke endGame). For gjenværende manglende spillere vises en avkrysningsboks
 * «Marker som trukket» (default av = «tell scorene»).
 *
 * Guards:
 *  - game må finnes (notFound ellers)
 *  - game må være `active` (redirect til detalj med not_active)
 *  - sideturneringsspill rutes til /avslutt (som håndterer manglende + vinnere)
 *  - hvis ingen mangler → redirect til detalj (bruk den vanlige avslutt-stien)
 *
 * Skjemaet kaller `endGameMarkingWithdrawals(gameId, formData)`.
 */
export default async function AvsluttLikevelPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id: gameId } = await params;
  const { status: notice, error } = await searchParams;
  const detailPath = `/admin/games/${gameId}`;

  const locale = await getLocale();
  const t = await getTranslations('admin.game.finishAnyway');
  const tDetail = await getTranslations('admin.game.detail');
  const tMixed = await getTranslations('mixedRound');

  const supabase = await getServerClient();
  await requireAdmin(supabase);

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select(
      'id, name, status, game_mode, mode_config, course_id, hole_from, hole_to, require_peer_approval, side_tournament_enabled, side_ld_count, side_ctp_count, source_game_id, is_round_card, tournament_id, courses(name)',
    )
    .eq('id', gameId)
    .single<{
      id: string;
      name: string;
      status: GameStatus;
      // K11-2b (#3042): a derived cup match keeps its strokes under the host.
      source_game_id: string | null;
      is_round_card: boolean;
      tournament_id: string | null;
      game_mode: GameMode;
      // #2580: for the tee-shot notice.
      mode_config: unknown;
      course_id: string;
      hole_from: number;
      hole_to: number;
      require_peer_approval: boolean;
      side_tournament_enabled: boolean;
      side_ld_count: number;
      side_ctp_count: number;
      courses: { name: string } | null;
    }>();

  if (gameError) throw gameError;
  if (!game) notFound();

  if (game.status !== 'active') {
    redirect({ href: `${detailPath}?error=not_active`, locale });
  }
  // #3174: a match on another round is finished with it.
  const round = await openRoundOf(supabase, game);
  if (round) redirect({ href: `/admin/games/${round}/avslutt-likevel`, locale });
  // Sideturneringsspill må innom vinnervalg-wizarden, som selv håndterer
  // manglende leveringer. Send dem dit i stedet for å duplisere flyten.
  if (game.side_tournament_enabled && game.side_ld_count + game.side_ctp_count > 0) {
    redirect({ href: `${detailPath}/avslutt`, locale });
  }

  const { data: ownRows, error: gamePlayersError } = await getAdminClient()
    .from('game_players')
    .select(
      'user_id, submitted_at, approved_at, withdrawn_at, users!game_players_user_id_fkey(name, nickname, email)',
    )
    .eq('game_id', gameId)
    .returns<
      {
        user_id: string;
        submitted_at: string | null;
        approved_at: string | null;
        withdrawn_at: string | null;
        users: {
          name: string | null;
          nickname: string | null;
          email: string | null;
        } | null;
      }[]
    >();
  // Audit 2026-11-20: a failed read throws to the error screen; before, it
  // looked like «nobody missing» and silently redirected (#1445).
  if (gamePlayersError) throw gamePlayersError;
  const gamePlayers = await withRoundDeliveries(getAdminClient(), game, ownRows ?? []);

  // Allerede trukne er allerede ute av rangeringen — filtrer dem vekk.
  // endGame hopper over dem automatisk (#386). Lista er sperrens egen
  // (`finishGate`, #2222).
  const nameOf = ({ users: u }: Pick<NonNullable<typeof gamePlayers>[number], 'users'>) =>
    playerNameWithNicknameAfter(
      u?.name?.trim() || u?.email || tDetail('unknownPlayer'),
      u?.nickname,
    );
  const missing = splitFinishRoster(
    gamePlayers,
    stampsFromRow,
    game.require_peer_approval,
  ).missing.map((gp) => ({ userId: gp.user_id, displayName: nameOf(gp) }));

  // Ingen mangler → ingenting å «avslutte likevel». Bruk den vanlige stien.
  if (missing.length === 0) {
    redirect({ href: detailPath, locale });
  }

  // WD tilbys kun for in-scope-modi, og ikke i en cup (#3174). For andre format (matchplay/pott) vises
  // ingen «trukket»-hake — de manglende telles som «ikke levert» (som #375).
  const allowWd = finishWithdrawalOffered({ tournamentId: game.tournament_id, mode: cardModeOf(game.game_mode, game.mode_config) });

  // #3209: in Byttelag a hole without a score can take points from the others.
  const roundNotes = game.game_mode === 'mixed_round' ? await withdrawalNotes(game) : null;
  const mixedRound = roundNotes?.ending(missing.map(({ userId, displayName }) => ({ userId, name: displayName })));
  const openHoles =
    roundNotes?.openHoles(
      (id) => {
        const gp = gamePlayers.find((p) => p.user_id === id);
        return gp ? nameOf(gp) : '';
      },
      missing.map(({ userId }) => userId),
    ) ?? [];

  const endAnywayAction = endGameMarkingWithdrawals.bind(null, gameId);

  const matchesNote = await matchesFinishNote(gameId);

  return (
    <AdminShell>
      <TopBar
        backHref={detailPath}
        kicker={t('topBarKicker')}
      />
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle', { name: localizeGameName(game.name, game.courses?.name ?? null, locale) })}
      />

      <div className="space-y-4 px-1">
        {/* #2580: who lacks tee shots; «Avslutt likevel» still ends the game. */}
        <TeeShotOrganizerNotice gameId={gameId} gameMode={game.game_mode} modeConfig={game.mode_config} className="" />
        <MissingChoicesNote gameId={gameId} gameMode={game.game_mode} className="" />
        <OpenMatchesNote gameId={gameId} gameMode={game.game_mode} className="" />
        {error === 'roster_changed' && (
          <Banner tone="error" testId="roster-changed-banner">
            {t('rosterChanged')}
          </Banner>
        )}
        {error === 'withdraw_in_cup' && <Banner tone="error" testId="withdraw-in-cup-banner">{t('withdrawInCup')}</Banner>}
        {/* Per-spiller valg (kun in-scope-modi): default = tell scorene
            (ingen hake), opt-in = marker som trukket. Hakene står utenfor
            skjemaet under og bindes til det med id (#1932). */}
        <MissingPlayersWithdrawList
          players={missing}
          allowWd={allowWd}
          formId={END_ANYWAY_FORM_ID}
          heading={t('missingHeader', { count: missing.length })}
          withdrawLabel={t('markWithdrawn')}
          note={(userId) => <HolesFilledNote gameId={gameId} userId={userId} />}
        />

        {/* Purreknappen (#1889): den ikke-destruktive veien videre, rett under
            lista over hvem som mangler — før «avslutt likevel»-forklaringen.
            #3174: not on a match, whose cards are delivered on its round. */}
        {!game.source_game_id && (
          <RemindMissing
            gameId={gameId}
            remindAction={remindMissingPlayers.bind(
              null,
              gameId,
              'avslutt-likevel',
            )}
            justReminded={notice === 'reminded'}
          />
        )}

        <LeagueFinishNote gameId={gameId} players={gamePlayers} nameOf={nameOf} allowWd={allowWd}>
          <p className="text-sm text-muted">
            {mixedRound
            ? tMixed('withdraw.finishing', { ending: mixedRound.text })
            : allowWd
              ? t.rich('bodyWithWd', {
                  result: resultPlace(game),
                  notDelivered: (chunks) => <strong>{chunks}</strong>,
                  withdrawn: (chunks) => <strong>{chunks}</strong>,
                })
              : t.rich('bodyNoWd', {
                  result: resultPlace(game),
                  notDelivered: (chunks) => <strong>{chunks}</strong>,
                })}
          </p>
        </LeagueFinishNote>
        <HolesLeftNote gameId={gameId} />

        {matchesNote && <p data-testid="matches-finish-note" className="whitespace-pre-line text-sm text-muted">{matchesNote}</p>}
        {[...new Set([...(mixedRound?.notes ?? []), ...openHoles])].map((note) => (
          <p key={note} data-testid="missing-scores" className="text-sm text-muted">{note}</p>
        ))}

        <form id={END_ANYWAY_FORM_ID} action={endAnywayAction}>
          {/* K11-2b (#3042): finishing locks every card in the game. */}
          <QueueGatedSubmitButton
            gameIds={lockScopeGameIds(game)}
            className="w-full"
            pendingLabel={t('submittingBusy')}
          >
            {t('submitButton')}
          </QueueGatedSubmitButton>
        </form>

        <Link
          href={detailPath}
          className="block min-h-[44px] rounded-full border border-border px-4 py-3 text-center font-medium text-text transition-colors hover:bg-surface-2"
        >
          {t('cancel')}
        </Link>
      </div>
    </AdminShell>
  );
}
