import { teamDisplayName, type TeamNames } from '@/lib/games/teamNames';
import { getLocale, getTranslations } from 'next-intl/server';
import { AppShell } from '@/components/ui/AppShell';
import { BackLink } from '@/components/ui/BackLink';
import { Kicker } from '@/components/ui/Kicker';
import { PullQuote } from '@/components/ui/PullQuote';
import { HourGlass } from '@/components/icons/HourGlass';
import { firstName } from '@/lib/firstName';
import { preRoundTimes } from './preRoundTimes';
import type { LbPlayer } from '@/lib/leaderboard';
import { PreRoundLeaderboardRealtime } from '../PreRoundLeaderboard';

/**
 * State #3 — "Stille før stormen". Rendered when the game hasn't progressed
 * far enough for a leaderboard to be meaningful: status=scheduled, or
 * status=active with no team yet through front 9. The PreRoundLeaderboardRealtime
 * client component subscribes to scores INSERTs and refreshes the route on
 * the first score so the server re-evaluates the gate and can flip to the team board (#2316).
 *
 * The startliste shows one row per team (sorted by team_number). Tee-off is
 * the same per row for now — per-flight staggered tee times are a future
 * feature. When `teeOffAt` is null (legacy game from before D2 migration),
 * the heading falls back to "Stille før stormen." and the tee column shows
 * an em-dash.
 */
export async function renderState3(opts: {
  gameId: string;
  teeOffAt: string | null;
  /** #3099: `games.timezone`; the times are on the round's clock. */
  teeOffZone?: string | null;
  players: LbPlayer[];
  backHref: string;
  /** #2479: the teams' names (games.team_names); a team without one is «Lag N». */
  teamNames?: TeamNames;
}) {
  const tc = await getTranslations('leaderboard.common');
  const ts3 = await getTranslations('leaderboard.state3');
  const { gameId, teeOffAt, teeOffZone, players, backHref, teamNames } = opts;
  const { teeOffLabel, firstScoreTime } = preRoundTimes(teeOffAt, teeOffZone, await getLocale());

  // Group players by team, sorted by team_number ascending.
  const teamNumbers = Array.from(
    new Set(players.map((p) => p.teamNumber)),
  ).sort((a, b) => a - b);
  const teams = teamNumbers.map((teamNumber) => ({
    teamNumber,
    members: players.filter((p) => p.teamNumber === teamNumber),
  }));
  const teamCount = teams.length;

  return (
    <AppShell>
      <PreRoundLeaderboardRealtime gameId={gameId} />

      <header className="mb-6 flex items-center justify-between gap-4">
        <BackLink href={backHref}>{tc('back')}</BackLink>
        {/* Per design spec § state 3: kicker is the literal «Leaderboard»
            section label (not the game name like state #2 uses). */}
        <Kicker tone="accent">{tc('leaderboardKicker')}</Kicker>
        <span className="w-12" aria-hidden />
      </header>

      {/* Hero */}
      <section className="flex flex-col items-center text-center px-5 pt-6 pb-2">
        <HourGlass size={48} className="text-primary" />
        <Kicker tone="muted" className="mt-14">
          {ts3('kicker')}
        </Kicker>
        <h1 className="mt-6 font-serif text-[24px] font-medium tracking-[-0.015em] leading-tight text-text">
          {firstScoreTime
            ? ts3('firstScoreExpected', { time: firstScoreTime })
            : ts3('headingFallback')}
        </h1>
        <p className="mt-10 max-w-[280px] font-sans text-[13px] leading-[1.5] text-muted">
          {ts3('teamCountText', { count: teamCount })}
        </p>
      </section>

      {/* Startliste header */}
      <section className="px-6 pt-[22px] pb-2 text-center">
        <Kicker tone="muted">{ts3('startlistKicker')}</Kicker>
      </section>

      {/* Team list */}
      <ul className="px-4 pb-4 flex flex-col gap-2">
        {teams.map((team, idx) => (
          <li
            key={team.teamNumber}
            className="px-3.5 py-3 bg-surface border border-border rounded-xl shadow-sm flex items-center gap-3"
          >
            <span className="w-6 shrink-0 text-center font-serif tabular-nums text-[13px] text-muted">
              {idx + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p
                className="truncate font-serif text-[15px] font-medium tracking-[-0.005em] text-text"
                title={teamDisplayName(teamNames, team.teamNumber, (n) => tc('teamLabel', { number: n }))}
              >
                {teamDisplayName(teamNames, team.teamNumber, (n) => tc('teamLabel', { number: n }))}
              </p>
              <p className="mt-0.5 truncate font-sans text-[11.5px] text-muted">
                {team.members
                  .map((m) => firstName(m.name) ?? m.name)
                  .join(' · ') || tc('noPlayers')}
              </p>
            </div>
            <div className="text-right shrink-0">
              <Kicker tone="muted">{tc('teeKicker')}</Kicker>
              <p className="mt-0.5 font-serif text-[15px] font-medium tracking-[-0.01em] tabular-nums text-text">
                {teeOffLabel}
              </p>
            </div>
          </li>
        ))}
      </ul>

      <PullQuote className="px-6 pt-1 pb-4">{tc('goodLuck')}</PullQuote>
    </AppShell>
  );
}
