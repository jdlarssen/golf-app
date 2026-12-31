import { useTranslations, useLocale } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { GameRowCard, GameRowMetaLine } from '@/components/games/GameRowCard';
import { formatShortOsloDayMonthLocale } from '@/lib/i18n/format';
import { formatDisplayLabelKey } from '@/lib/games/formatLabel';
import { localizeGameName } from '@/lib/games/autoGameName';
import { finishedResultBadge } from '@/lib/games/finishedResultBadge';
import type { FinishedGame } from '@/lib/games/getFinishedGamesForUser';
import { knockoutBallOf } from '@/lib/games/miniCup';
import { splitBallName } from '@/lib/knockout/roundPlan';
import { PokalIcon } from '@/components/icons';

/**
 * Kort for et avsluttet spill, delt mellom Hjem («Avsluttede spill», siste 5)
 * og /spill-arkiv (alle, gruppert per måned) så de aldri visuelt driver fra
 * hverandre (#571). Layout per #570: navn / «bane · spillform» / sluttdato +
 * spillerens eget resultat (#572).
 *
 * Resultat-badgen viser ditt utfall: «Du vant» / «Laget vant» med gull-
 * accent for egen seier, «2. plass av 4» / «Du tapte 2&1» / «4 skins» dempet
 * ellers. Faller tilbake til den tegnede pokalen (`PokalIcon`, dempet) når
 * `result_summary` mangler (spill avsluttet før #572). En ball i runde 1 av et
 * sluttspill har ingen plass ennå, og der står det «Runde 1 av 2» (#3199). Teksten kommer fra next-intl så den oversettes med #60.
 *
 * Ren server-trygg modul (ingen 'use client') — tappet leder til leaderboardet.
 * Dato og spillform-etikett rendres locale-bevisst (#60): `formatShortOsloDayMonthLocale`
 * + rute-locale, og spillform via `modes.*`-katalogen (ikke den norsk-only
 * `formatDisplayLabel`-konstanten).
 */
export function FinishedGameCard({ game }: { game: FinishedGame }) {
  const t = useTranslations('finishedCard');
  const tModes = useTranslations('modes');
  const tCup = useTranslations('miniCup');
  const locale = useLocale() as AppLocale;
  const badge = game.result_summary
    ? finishedResultBadge(game.result_summary, { leagueFlight: game.league_round_id != null })
    : null;
  const ball = knockoutBallOf(game.mode_config);
  const name = localizeGameName(game.name, game.courses?.name ?? null, locale);

  return (
    <GameRowCard
      href={`/games/${game.id}/leaderboard`}
      cardClassName="px-[min(1.5rem,7.5vw)]"
      wrapTrailing={badge !== null || ball?.round === 1}
      title={ball ? <BallName {...splitBallName(name, ball)} /> : name}
      meta={
        <>
          <GameRowMetaLine>
            {[
              game.courses?.name,
              tModes(
                formatDisplayLabelKey(
                  game.game_mode,
                  game.mode_config,
                ) as Parameters<typeof tModes>[0],
              ),
            ]
              .filter(Boolean)
              .join(' · ')}
          </GameRowMetaLine>
          {game.ended_at && (
            <GameRowMetaLine tabular>
              {formatShortOsloDayMonthLocale(game.ended_at, locale)}
            </GameRowMetaLine>
          )}
        </>
      }
      trailing={
        badge ? (
          <span
            className={`ml-auto shrink-0 max-w-[min(100%,max(45%,6.5rem))] text-right text-sm font-medium leading-snug ${
              badge.isWin ? 'text-accent-text' : 'text-muted'
            }`}
          >
            {t(
              badge.key as Parameters<typeof t>[0],
              badge.values as Parameters<typeof t>[1],
            )}
          </span>
        ) : ball?.round === 1 ? (
          <span className="ml-auto max-w-full shrink-0 text-right text-sm font-medium leading-snug text-muted">{tCup('roundOneOfTwo')}</span>
        ) : (
          <span
            aria-hidden
            data-testid="finished-card-trophy"
            className="shrink-0 text-muted"
          >
            <PokalIcon size={18} />
          </span>
        )
      }
    />
  );
}

/** A long name is cut in the name of the knockout: which ball it was always shows. */
function BallName({ name, ball }: { name: string; ball: string }) {
  return (
    <span className="flex">
      <span className="truncate">{name}</span>
      <span className="shrink-0 whitespace-pre">{ball}</span>
    </span>
  );
}
