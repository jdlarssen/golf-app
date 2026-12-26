import type { ReactNode } from 'react';
import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { formatTeeOffDateLocale, formatTeeOffTimeLocale } from '@/lib/i18n/format';
import { teeOffZoneSuffix } from '@/lib/format/zoneTime';
import { localizeGameName } from '@/lib/games/autoGameName';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { PageHeader } from '@/components/ui/PageHeader';
import { Banner } from '@/components/ui/Banner';
import { StatusChip } from '@/components/ui/StatusChip';
import { Card } from '@/components/ui/Card';
import { Kicker } from '@/components/ui/Kicker';
import { SmartLink } from '@/components/ui/SmartLink';
import type { GameRow } from './gameHomeSelect';
import type { ScheduledDoors } from '@/lib/games/roundBundle';
import { CreatorControls } from './CreatorControls';
import { FinishGameCard } from './FinishGameCard';
import { LiveFollowControl } from './LiveFollowControl';
import { CeremonyEntry } from './CeremonyEntry';
import { CupStandingsLink } from './CupStandingsLink';
import { GameStartListener } from '../GameStartListener';
import { nonPlayerGameDoor } from '@/lib/games/nonPlayerGameDoor';
import { isGroupScorecard, resultPlace } from '@/lib/games/groupScorecard';
import { ChevronRightIcon } from '@/components/icons';

/**
 * `/games/[id]` for the organiser who is not on the roster (#2202). Every
 * organiser flow lands on the game page (publish, finish, edit, delete, the
 * back arrow from «Styr spillere», Klubbhuset, notifications), so this view
 * shows what the organiser needs for the game's status instead of a 404.
 *
 * Nothing here assumes the viewer plays: no score entry, no payment box, no
 * waiting room, and no auto-start (the organiser has «Start runden nå», and
 * the cron sweep starts the round anyway). While the round runs the
 * organiser follows it on the leaderboard (owner's choice C), and «Følg live»
 * stays for sharing it with others.
 */
export async function OrganiserGameView({
  id,
  game,
  doors,
  locale,
  spectateToken,
  embed,
  ceremonyOpen,
  errorBanner,
  statusBanner,
  startBlockNotice = null,
  openInApp = null,
}: {
  id: string;
  game: GameRow;
  /** #3174: what the organiser can do with a scheduled game now. */
  doors: ScheduledDoors;
  locale: AppLocale;
  spectateToken: string | null;
  /** #2330: the embed frame for «Kopier koden til nettsiden» (`embedSnippetHeight`). */
  embed: { compact: boolean; height: number };
  /** #2712: the page's `ceremonyAvailable` (no prize-giving for a league flight). */
  ceremonyOpen: boolean;
  errorBanner: ReactNode;
  statusBanner: ReactNode;
  /** #2204: why a scheduled round would not start, shown over the controls. */
  startBlockNotice?: ReactNode;
  /** #2748: «Åpne i appen» for someone a link left in a browser. */
  openInApp?: ReactNode;
}) {
  const t = await getTranslations('game.home');
  const tErrors = await getTranslations('admin.game.errors');
  const tCeremony = await getTranslations('ceremony');
  const gameName = localizeGameName(game.name, game.courses?.name ?? null, locale);
  // The board door decides when the organiser gets the link: once the round
  // runs (#2202, owner's choice C) and after it. «Følg live» stays for sharing
  // the round with others.
  const boardOpen =
    // #3174: a cup group's scorecard has no board; the cup link below has the matches.
    !isGroupScorecard(game) &&
    nonPlayerGameDoor({ gameId: id, isAdmin: false, isCreator: true, surface: 'board', status: game.status })
      .kind === 'board';
  const teeOffDate =
    game.status === 'scheduled' && game.scheduled_tee_off_at
      ? new Date(game.scheduled_tee_off_at)
      : null;

  return (
    <AppShell>
      <div data-testid="organiser-view">
        <TopBar backHref="/" backLabel={t('backToHome')} kicker={t('tournamentKicker')} />
        <PageHeader title={gameName} />

        {openInApp}

        <div className="mb-4">
          <StatusChip status={game.status} />
        </div>

        {errorBanner}
        {statusBanner}

        {/* A start by the cron sweep, another tab or the app flips the page
            without a reload, so «Start runden nå» never answers not_scheduled
            on a round that is already running (#2219's listener). */}
        {game.status === 'scheduled' && <GameStartListener gameId={id} />}

        <p className="mb-4 text-sm text-muted" data-testid="organiser-view-hint">
          {t('organiserViewHint')}
        </p>

        <div className="space-y-4">
          <Card>
            <div className="flex justify-between items-baseline gap-4">
              <div className="min-w-0">
                <Kicker tone="muted">{t('courseLabel')}</Kicker>
                <p className="mt-1 font-serif text-[19px] font-medium tracking-[-0.01em] text-text truncate">
                  {game.courses?.name ?? t('unknownCourse')}
                </p>
              </div>
              {game.status === 'scheduled' && (
                <div className="text-right shrink-0">
                  <Kicker tone="muted">{t('teeOffLabel')}</Kicker>
                  {teeOffDate ? (
                    <>
                      <p className="mt-1 font-serif text-[22px] font-semibold tracking-[-0.02em] text-text tabular-nums">
                        {formatTeeOffTimeLocale(teeOffDate, locale, game.timezone)}
                      </p>
                      <p className="mt-1 text-[11px] text-muted">
                        {formatTeeOffDateLocale(teeOffDate, locale, game.timezone)}
                        {teeOffZoneSuffix(game.timezone, locale) && ` ·${teeOffZoneSuffix(game.timezone, locale)}`}
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 text-[11px] text-muted">{t('teeOffNotSet')}</p>
                  )}
                </div>
              )}
            </div>
          </Card>

          {boardOpen && (
            <SmartLink href={`/games/${id}/leaderboard`} className="block">
              <Card className="min-h-[44px] flex items-center justify-between transition-colors hover:border-primary/30">
                <span className="text-base font-medium text-text">{t('leaderboard')}</span>
                <ChevronRightIcon className="shrink-0 text-muted" />
              </Card>
            </SmartLink>
          )}

          {/* #2298: the prize-giving on the big screen — above all for the
              organiser who runs the evening without playing. */}
          {game.status === 'finished' && ceremonyOpen && (
            <CeremonyEntry gameId={id} label={tCeremony('entryLink')} />
          )}

          {game.status === 'active' && (
            <>
              <FinishGameCard gameId={id} result={resultPlace(game)} />
              {!isGroupScorecard(game) && (
                <LiveFollowControl
                  gameId={id}
                  spectateToken={spectateToken}
                  locale={locale}
                  gameName={gameName}
                  embed={embed}
                />
              )}
            </>
          )}

          {/* Self-gates on status: draft and scheduled get edit/delete,
              scheduled and active «Styr spillere», scheduled the start. */}
          {startBlockNotice}
          {game.status === 'scheduled' && doors.closed && (
            <Banner tone="warning" testId="start-closed-banner">
              {doors.closed === 'cup_finished' ? t('startBlockedCupFinished') : tErrors(doors.closed)}
            </Banner>
          )}
          <CreatorControls gameId={id} status={game.status} hasTeeOff={game.scheduled_tee_off_at != null} game={game} doors={doors} />

          <Suspense fallback={null}>
            <CupStandingsLink tournamentId={game.tournament_id} />
          </Suspense>

          <div className="pt-2">
            <SmartLink
              href="/"
              className="flex min-h-[44px] items-center justify-center text-center text-sm text-muted hover:text-text transition-colors"
            >
              {t('backToHome')}
            </SmartLink>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
