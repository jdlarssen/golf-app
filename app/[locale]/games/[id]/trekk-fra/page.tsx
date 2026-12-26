import { first } from '@/lib/url/searchParams';
import { getTranslations, getLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { getServerClient } from '@/lib/supabase/server';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { Banner } from '@/components/ui/Banner';
import { QueueGatedSubmitButton } from '@/components/sync/QueueGatedSubmitButton';
import { lockScopeGameIds } from '@/lib/sync/queueScope';
import { SmartLink } from '@/components/ui/SmartLink';
import type { GameStatus } from '@/lib/games/status';
import { localizeGameName } from '@/lib/games/autoGameName';
import type { GameMode } from '@/lib/scoring/modes/types';
import { supportsWithdrawal } from '@/lib/scoring';
import { cardModeOf } from '@/lib/scoring/modes/types';
import { formatTeeOffDateLocale } from '@/lib/i18n/format';
import { getAdminClient } from '@/lib/supabase/admin';
import { afterWithdrawal } from '@/lib/games/afterWithdrawal';
import { isSignupClosed } from '@/lib/games/signupClosed';
import { captainWithdrawalState } from '@/lib/games/teamCaptaincy';
import { missingScoresNotes } from '@/lib/games/missingScoresNotes';
import { guestNamesOf, readBroughtGuests } from '@/lib/games/broughtGuests';
import { submitWithdraw } from './actions';
import { CaptainHasTeamNotice } from './CaptainHasTeamNotice';
import { PreStartWithdrawItems } from './PreStartWithdrawItems';

/**
 * Dedikert konfirmasjons-side for self-withdraw fra et spill (#199 chunk 11).
 *
 * Vi følger Tørny-konvensjonen for destruktive admin-actions: aldri inline-
 * modal eller `<details>`-toggle, alltid en egen rute med tydelig advarsel
 * og avbryt-link. Speiler `/profile/slett-konto` strukturelt — Banner +
 * info-kort + button + cancel-link.
 *
 * Gating:
 *   - Bruker må være authenticated (proxy redirecter ellers).
 *   - Spillet må eksistere.
 *   - Bruker må være påmeldt (game_players-rad finnes).
 *   - Spillet må være pre-active (draft / scheduled).
 *   - #2358: en kaptein med lagkamerater som har takket ja får ingen
 *     trekk-knapp, men en lenke til lagsida, eller beskjed om at arrangøren må
 *     hjelpe når laget ikke kan endres (#3192).
 *
 * Hvis noen av disse failer, redirecter vi tilbake til `/games/[id]` med
 * en error-param — fronten viser ikke en stillstands-side fordi
 * destinasjonen alt har all kontekst.
 */

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{ error?: string | string[] }>;

type GameRow = {
  id: string;
  name: string;
  short_id: string;
  status: GameStatus;
  game_mode: GameMode;
  mode_config: unknown;
  scheduled_tee_off_at: string | null;
  /** #1814: en ikke-startet cup-kamp trekker man seg fra på cup-nivå. */
  tournament_id: string | null;
  /** K11-2b (#3042): a derived cup match keeps its strokes under the host. */
  source_game_id: string | null;
  is_round_card: boolean;
  signups_closed_at: string | null;
  signup_deadline: string | null;
  courses: { name: string } | null;
};

export default async function TrekkFraPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const t = await getTranslations('game.withdraw');
  const locale = await getLocale();
  const errorCode = first(sp.error);
  // `game_locked` is said below, and only while the player cannot withdraw (#3199).
  const errorMessage =
    errorCode && errorCode !== 'game_locked'
      ? t(`errors.${errorCode}` as Parameters<typeof t>[0])
      : undefined;

  const userId = await getProxyVerifiedUserId();
  if (!userId) redirect({ href: '/login', locale });

  const supabase = await getServerClient();

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select('id, name, short_id, status, game_mode, mode_config, scheduled_tee_off_at, tournament_id, source_game_id, is_round_card, signups_closed_at, signup_deadline, courses(name)')
    .eq('id', id)
    .maybeSingle<GameRow>();

  // #3199: a read that fails is not «finnes ikke».
  if (gameError) throw gameError;
  if (!game) notFound();

  // #1814: en cup-kamp som ennå ikke har startet trekker man seg fra på
  // cup-nivå — pre-start-grenen her SLETTER `game_players`-raden, og på en
  // cup-kamp etterlater det en ufullstendig side auto-start aldri kan starte.
  // `withdrawFromGame` avviser den samme kombinasjonen (`game_locked`); uten
  // denne omdirigeringen møtte spilleren en side som lovet noe serveren nekter.
  // En cup-kamp som ER i gang beholder det myke trekket (#386) og siden under.
  if (
    game.tournament_id &&
    (game.status === 'draft' || game.status === 'scheduled')
  ) {
    redirect({ href: `/cup/${game.tournament_id}/trekk`, locale });
  }

  // Sjekk at brukeren faktisk er påmeldt og at spillet er pre-active.
  // Hvis ikke: redirect tilbake — det er ikke noe meningsfullt å vise her.
  const { data: player, error: playerError } = await supabase
    .from('game_players')
    .select('user_id')
    .eq('game_id', id)
    .eq('user_id', userId)
    .maybeSingle<{ user_id: string }>();

  if (playerError) throw playerError;
  if (!player) {
    redirect({ href: `/games/${id}`, locale });
  }

  const isPreStart = game.status === 'draft' || game.status === 'scheduled';
  const isActiveWithdrawable =
    game.status === 'active' && supportsWithdrawal(cardModeOf(game.game_mode, game.mode_config));

  if (!isPreStart && !isActiveWithdrawable) {
    if (errorCode !== 'game_locked') redirect({ href: `/games/${id}`, locale });
    // #3199: the round started before the withdrawal went through.
    return (
      <AppShell>
        <TopBar backHref={`/games/${id}`} backLabel={t('backToGame')} kicker={t('kicker')} />
        <Banner tone="error" testId="withdraw-locked">
          {t('errors.game_locked')}
        </Banner>
      </AppShell>
    );
  }

  // #2358: samme regel som kjernen (`lib/games/teamCaptaincy.ts`). Laget er
  // lest med tjenesteklienten: lagkameratenes påmeldinger er ikke synlige for
  // kapteinen under RLS.
  const captainRead = isPreStart
    ? await captainWithdrawalState(getAdminClient(), game.id, userId)
    : null;
  const captain = captainRead === 'unread' ? null : captainRead;
  // #2607: a player who signed up alone may have brought a guest («Ta med en
  // gjest»), who leaves too. A failed read names nobody; the trigger still
  // takes the guest.
  const soloGuests =
    isPreStart && !captain ? await readBroughtGuests(getAdminClient(), game.id, userId) : null;
  const guestNames =
    captain?.guestNames ?? (soloGuests?.ok ? guestNamesOf(soloGuests.guests) : []);

  // #3192: a request somebody turned down stays, so the page must not promise
  // a new signup it would refuse. Nor anything when it is unread whether the
  // player is a captain.
  const after = isPreStart && captainRead === null ? await afterWithdrawal(getAdminClient(), game, userId) : null;

  // #3209: in Byttelag the points already won stand, so the round has its own text.
  const mixedRound =
    isActiveWithdrawable && game.game_mode === 'mixed_round'
      ? {
          warning: (await getTranslations('mixedRound'))('withdraw.self'),
          missing: (await missingScoresNotes(game.id, [{ userId, name: null }]))[0],
        }
      : null;

  const teeOffDate = game.scheduled_tee_off_at
    ? formatTeeOffDateLocale(new Date(game.scheduled_tee_off_at), locale)
    : null;

  return (
    <AppShell>
      <TopBar
        backHref={`/games/${id}`}
        backLabel={t('backToGame')}
        kicker={t('kicker')}
      />

      <div className="px-1">
        <h1 className="mb-3 font-serif text-2xl font-medium leading-snug tracking-[-0.015em]">
          {t('heading', { name: localizeGameName(game.name, game.courses?.name ?? null, locale) })}
        </h1>
        <p className="font-sans text-[13px] leading-relaxed text-muted">
          {[game.courses?.name, teeOffDate].filter(Boolean).join(' · ')}
        </p>
      </div>

      {errorMessage && (
        <div className="mt-4">
          <Banner tone="error">{errorMessage}</Banner>
        </div>
      )}

      <div className="mt-5">
        <Banner tone="warning">
          {mixedRound?.warning ?? (isActiveWithdrawable ? t('warningActive') : t('warningPreStart'))}
        </Banner>
      </div>

      {mixedRound?.missing && (
        <p data-testid="withdraw-missing-scores" className="mt-5 px-1 font-sans text-[13px] text-text">
          {mixedRound.missing}
        </p>
      )}

      {!mixedRound && (
      <div className="mt-5 rounded-xl border border-border bg-surface px-4 py-3.5">
        <p className="mb-2 font-sans text-xs font-semibold text-muted">
          {t('whatHappensLabel')}
        </p>
        {isActiveWithdrawable ? (
          <>
            <ul className="space-y-1 font-sans text-[13px] text-text">
              <li>{t('activeItems.scoresNotRanked')}</li>
              <li>{t('activeItems.cardLocked')}</li>
              <li>{t('activeItems.shownAsWithdrawn')}</li>
            </ul>
            <p className="mt-3 font-sans text-[12px] leading-relaxed text-muted">
              {t('activeNote')}
            </p>
          </>
        ) : (
          <>
            <PreStartWithdrawItems
              captain={captain}
              guestNames={guestNames}
              requestStays={after?.requestStays ?? null}
            />
            {(captain !== null || after?.canSignUpAgain != null) && (
              <p className="mt-3 font-sans text-[12px] leading-relaxed text-muted">
                {after?.canSignUpAgain ? t('preStartNote') : t('captainPreStartNote')}
              </p>
            )}
          </>
        )}
      </div>
      )}

      <div className="mt-6 flex flex-col gap-2.5">
        {captain?.blocked ? (
          <CaptainHasTeamNotice
            shortId={game.short_id}
            canEditTeam={captain.marksRequest && game.status === 'scheduled' && !isSignupClosed(game)}
          />
        ) : (
          <form action={submitWithdraw} data-testid="withdraw-form">
            <input type="hidden" name="gameId" value={game.id} />
            {/* K11-2b (#3042): withdrawing locks my card and refuses my tee shot
                choices. Everything queued for the game must be out first
                (`isBlockingLock`). */}
            <QueueGatedSubmitButton
              gameIds={lockScopeGameIds(game)}
              className="w-full"
              data-testid="withdraw-submit"
              pendingLabel={t('withdrawPending')}
              style={{
                background: 'var(--danger-deep)',
                borderColor: 'var(--danger-deep)',
              }}
            >
              {t('withdrawButton')}
            </QueueGatedSubmitButton>
          </form>
        )}
        <SmartLink
          href={`/games/${id}`}
          className="rounded-full border border-border bg-surface px-3 py-3 text-center font-sans text-[13px] font-medium text-text"
        >
          {t('cancelButton')}
        </SmartLink>
      </div>
    </AppShell>
  );
}
