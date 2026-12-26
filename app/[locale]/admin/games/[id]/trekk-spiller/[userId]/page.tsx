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
import type { GameStatus } from '@/lib/games/status';
import { cardModeOf, type GameMode } from '@/lib/scoring/modes/types';
import { supportsWithdrawal } from '@/lib/scoring';
import { localizeGameName } from '@/lib/games/autoGameName';
import { missingScoresNotes } from '@/lib/games/missingScoresNotes';
import { adminWithdrawPlayer } from '../../actions';
import { getAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/url/isUuid';
import { playerNameWithNicknameAfter } from '@/lib/names/playerName';

type Params = Promise<{ id: string; userId: string }>;

/**
 * Dedikert bekreftelses-side for admin-WD av en spiller (#386).
 *
 * Guards:
 *  - game må finnes (notFound ellers)
 *  - game.status === 'active' (redirect til detalj med ?error=not_active)
 *  - supportsWithdrawal(game.game_mode) (redirect til detalj)
 *  - målspilleren finnes i game_players og er ikke allerede trukket (redirect til detalj)
 *
 * Confirm-knappen binder til adminWithdrawPlayer(gameId, userId).
 */
export default async function TrekkSpillerPage({ params }: { params: Params }) {
  const { id: gameId, userId } = await params;
  const detailPath = `/admin/games/${gameId}`;

  const locale = await getLocale();
  const t = await getTranslations('admin.game.withdraw');
  const tDetail = await getTranslations('admin.game.detail');

  const supabase = await getServerClient();
  await requireAdmin(supabase);
  if (!isUuid(gameId) || !isUuid(userId)) notFound();

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select('id, name, status, game_mode, mode_config, source_game_id, courses(name)')
    .eq('id', gameId)
    .maybeSingle<{
      id: string;
      name: string;
      status: GameStatus;
      game_mode: GameMode;
      mode_config: unknown;
      // K11-2b (#3042): a derived cup match keeps its strokes under the host.
      source_game_id: string | null;
      courses: { name: string } | null;
    }>();

  // #3199: a read that fails is not «finnes ikke».
  if (gameError) throw gameError;
  if (!game) notFound();

  if (game.status !== 'active') {
    redirect({ href: `${detailPath}?error=not_active`, locale });
  }

  if (!supportsWithdrawal(cardModeOf(game.game_mode, game.mode_config))) {
    redirect({ href: detailPath, locale });
  }

  // Load the target player — must exist, must not already be withdrawn.
  const { data: player, error: playerError } = await getAdminClient()
    .from('game_players')
    .select(
      'withdrawn_at, users!game_players_user_id_fkey(name, nickname, email)',
    )
    .eq('game_id', gameId)
    .eq('user_id', userId)
    .maybeSingle<{
      withdrawn_at: string | null;
      users: { name: string | null; nickname: string | null; email: string | null } | null;
    }>();

  if (playerError) throw playerError;
  if (!player) {
    redirect({ href: detailPath, locale });
  }

  // Already withdrawn — nothing to confirm.
  if (player.withdrawn_at) {
    redirect({ href: detailPath, locale });
  }

  const u = player.users;
  const baseName = u?.name?.trim() || u?.email || tDetail('unknownPlayer');
  const playerName = playerNameWithNicknameAfter(baseName, u?.nickname);

  // #3209: in Byttelag the points already won stand.
  const mixedRoundText =
    game.game_mode === 'mixed_round'
      ? [
          (await getTranslations('mixedRound'))('withdraw.organiser', { name: baseName }),
          ...(await missingScoresNotes(gameId, [{ userId, name: baseName }])),
        ]
      : null;

  const withdrawAction = adminWithdrawPlayer.bind(null, gameId, userId);

  return (
    <AdminShell>
      <TopBar
        backHref={detailPath}
        kicker={t('topBarKicker')}
      />
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle', { name: playerName, game: localizeGameName(game.name, game.courses?.name ?? null, locale) })}
      />

      <div className="space-y-4 px-1">
        <div className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3 text-sm text-warning-text">
          <p className="font-medium">
            {t('warningBody', { name: playerName })}
          </p>
        </div>

        <p className="text-sm text-muted">
          {mixedRoundText?.filter(Boolean).join(' ') ?? t('bodyText')}
        </p>

        <form action={withdrawAction}>
          {/* K11-2b (#3042): the withdrawal locks this player's card. */}
          <QueueGatedSubmitButton
            gameIds={lockScopeGameIds(game)}
            playerId={userId}
            className="w-full"
            data-testid="withdraw-player-confirm"
            variant={t('dangerVariant') as 'danger'}
            pendingLabel={t('submittingBusy')}
          >
            {t('submitButton', { name: playerName })}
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
