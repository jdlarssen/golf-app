'use client';

import { useEffect, useState, type JSX } from 'react';
import { useTranslations } from 'next-intl';
import { teamDisplayName, type TeamNames } from '@/lib/games/teamNames';
import { Card } from '@/components/ui/Card';
import { Kicker } from '@/components/ui/Kicker';
import { PullQuote } from '@/components/ui/PullQuote';
import { Medallion } from '@/components/ui/Medallion';
import { formatRevealName } from '@/lib/names/formatRevealName';
import type { ShambleResult, ShambleTeamLine } from '@/lib/scoring/modes/types';
import { headlineUnit, teamHeadline, type TeamRanking } from '@/lib/leaderboard/vsPar';
import { LeaderboardShell, LeaderboardHeader } from './LeaderboardChrome';
import {
  PLACE_TIER,
  SLOT_HEIGHTS_TALL,
  TIER_ACCENT,
  podiumPlace,
  type PodiumSlot,
} from './podiumPresentation';
import { ConfettiBurst } from './ConfettiBurst';
import type { ShamblePlayerInfo } from './ShambleView';
import { nobodyWon } from '@/lib/leaderboard/podium';

// Distinkt sessionStorage-prefiks fra andre podium-er — verifiseres via
// dedikert test slik at konfetti ikke trigges på feil mode.
const STORAGE_PREFIX = 'torny-shamble-podium-confetti-seen-';

export interface ShamblePodiumProps {
  /** Spill-id — brukes til sessionStorage-nøkkel. */
  gameId: string;
  /** Turneringsnavn — vises som kicker i header. */
  gameName: string;
  /**
   * Resultat fra `lib/scoring/modes/shamble.compute()`.
   * Caller må narrowe på `kind === 'shamble'` før propen sendes inn.
   */
  result: ShambleResult;
  /** Spillerinfo per userId for å rendre lag-medlemmenes navn. */
  playersById: Map<string, ShamblePlayerInfo>;
  /** Antall hull fullført av den ledende spilleren (#638). Brukes i sub-tittel. */
  holesPlayed: number;
  /** Hvor pilen tilbake skal peke. Defaults til spillets hjem. */
  backHref?: string;
  /**
   * Når true, hoppes Shell + Header (back-pil + kicker) over slik at podiet
   * kan rendres inni `LeaderboardTabs`. Outer-callern eier `AppShell + TopBar`
   * og er ansvarlig for chrome. Speiler `SoloStablefordPodium`-mønsteret.
   */
  chromeless?: boolean;
  /** #2479: the teams' names (games.team_names); a team without one is «Lag N». */
  teamNames?: TeamNames;
}

/**
 * Finished-state view for Shamble / Champagne Scramble — feirings-podium ved
 * `game.status === 'finished'`. Speiler TexasScramblePodium tett med disse
 * forskjellene:
 *   - Hoved-tallet er `totalScore` (laveste slagsum vinner).
 *   - Sub-tittel: variant (Shamble / Champagne Scramble) + scoring.
 *   - Distinkt sessionStorage-key: `torny-shamble-podium-confetti-seen-${gameId}`.
 *   - Resten (4.-plass og nedover) vises som flat liste, ikke i <details>.
 */
export function ShamblePodium({
  gameId,
  gameName,
  result,
  playersById,
  holesPlayed,
  backHref = '/',
  chromeless = false,
  teamNames,
}: ShamblePodiumProps): JSX.Element {
  const t = useTranslations('leaderboard');
  const [replayKey, setReplayKey] = useState(0);
  // Audit 2026-11-20: everyone on zero won nothing — «Ingen vinner», no confetti.
  const noWinner = nobodyWon(result);

  useEffect(() => {
    if (noWinner) return;
    const key = `${STORAGE_PREFIX}${gameId}`;
    try {
      if (window.sessionStorage.getItem(key) === '1') return;
      window.sessionStorage.setItem(key, '1');
    } catch {
      // Storage utilgjengelig — fyr konfettien uansett.
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReplayKey(1);
  }, [gameId, noWinner]);

  if (result.teams.length === 0) {
    return (
      <LeaderboardShell chromeless={chromeless}>
        {!chromeless && <LeaderboardHeader gameName={gameName} backHref={backHref} />}
        <p className="mt-12 text-center text-sm text-muted">
          {t('common.noTeams')}
        </p>
      </LeaderboardShell>
    );
  }

  // Podium-slottene fylles i den rekkefølgen computen returnerer — rank 1
  // først (#1591). Presentasjonen per trinn følger lagets FAKTISKE rank (#1573).
  const first = result.teams[0];
  const second = result.teams[1] ?? null;
  const third = result.teams[2] ?? null;
  const rest = result.teams.slice(3);
  const tiedBadge = (team: ShambleTeamLine): string | null =>
    team.tiedWith.length > 0
      ? t('common.tiedRank', { rank: team.rank })
      : null;

  const variantLabel =
    result.variant === 'champagne' ? 'Champagne Scramble' : 'Shamble';
  const scoringLabel = result.scoring === 'net' ? t('common.netto') : t('common.brutto');

  return (
    <LeaderboardShell chromeless={chromeless}>
      {!chromeless && <LeaderboardHeader gameName={gameName} backHref={backHref} />}

      <div className="px-6 pt-1.5 pb-3.5 text-center">
        <Kicker tone="accent">{t('common.podiumKicker')}</Kicker>
        <h1 className="mt-2 font-serif text-[28px] font-medium leading-[1.1] tracking-[-0.02em] text-text">
          {noWinner ? t('common.noWinner') : t('common.winnerTeamAnnounced2')}
        </h1>
        <p className="mt-1 text-[11.5px] tabular-nums text-muted">
          {variantLabel} · {scoringLabel} · {t('common.afterNHoles', { holes: holesPlayed })}
        </p>
      </div>

      <div
        data-testid="shamble-podium"
        className="relative isolate px-3.5 pt-3 pb-2"
      >
        {replayKey > 0 && <ConfettiBurst key={replayKey} />}

        <div className="grid grid-cols-3 items-end gap-2">
          {/* Slot 2 — venstre (andrelaget i sortert rekkefølge) */}
          <div className="col-start-1">
            {second && (
              <PodiumStep
                slot={2}
                ranking={result.ranking}
                team={second}
                playersById={playersById}
                teamNames={teamNames}
                staggerIndex={1}
                tiedBadge={tiedBadge(second)}
              />
            )}
          </div>

          {/* Slot 1 — midten (høyeste trinn) */}
          <div className="col-start-2">
            <PodiumStep
              slot={1}
              ranking={result.ranking}
              team={first}
              playersById={playersById}
              teamNames={teamNames}
              staggerIndex={0}
              tiedBadge={tiedBadge(first)}
            />
          </div>

          {/* Slot 3 — høyre (tredjelaget i sortert rekkefølge) */}
          <div className="col-start-3">
            {third && (
              <PodiumStep
                slot={3}
                ranking={result.ranking}
                team={third}
                playersById={playersById}
                teamNames={teamNames}
                staggerIndex={2}
                tiedBadge={tiedBadge(third)}
              />
            )}
          </div>
        </div>
      </div>

      {rest.length > 0 && (
        <ul
          data-testid="shamble-rest"
          className="mx-4 mt-4 flex flex-col gap-2 list-none"
        >
          {rest.map((team) => {
            const memberNames = team.members
              .map((uid) => {
                const info = playersById.get(uid);
                return info
                  ? formatRevealName(info.name, info.nickname)
                  : t('common.unknownPlayer');
              })
              .join(', ');
            return (
              <li key={team.teamNumber} className="list-none">
                <Card className="flex items-center gap-3.5 px-4 py-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border bg-surface font-serif text-[18px] font-medium text-muted tabular-nums">
                    {team.rank}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-serif text-[16px] font-medium tracking-[-0.005em] text-text truncate">
                      {teamDisplayName(teamNames, team.teamNumber, (n) => t('common.teamLabel', { number: n }))}
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted truncate">
                      {memberNames}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="score-num block text-[22px] leading-none tracking-[-0.02em] text-text tabular-nums">
                      {teamHeadline(result.ranking, { total: team.totalScore, toPar: team.toPar }).text}
                    </span>
                    <span className="mt-0.5 block text-xs font-semibold text-muted">
                      {t(headlineUnit(result.ranking) === 'toPar' ? 'common.vsParLabel' : 'common.slagLabel')}
                    </span>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {!noWinner && <PullQuote className="px-6 pt-4 pb-4">{t('common.congratulations')}</PullQuote>}
    </LeaderboardShell>
  );
}


function PodiumStep({
  slot,
  ranking,
  team,
  playersById,
  staggerIndex,
  teamNames,
  tiedBadge,
}: {
  /** Grid-posisjon: 1 = midten (høyest trinn), 2 = venstre, 3 = høyre. */
  slot: PodiumSlot;
  /** #2625: the result's ranking rule; to par leads in a net-to-par game. */
  ranking: TeamRanking;
  team: ShambleTeamLine;
  playersById: Map<string, ShamblePlayerInfo>;
  /** #2479: the teams' names; a team without one is «Lag N». */
  teamNames?: TeamNames;
  staggerIndex: number;
  /** «Delt N. plass»-merke, eller null når laget ikke er delt-rangert. */
  tiedBadge: string | null;
}) {
  const t = useTranslations('leaderboard');
  const teamLabel = teamDisplayName(teamNames, team.teamNumber, (n) => t('common.teamLabel', { number: n }));
  const memberNames = team.members
    .map((uid) => {
      const info = playersById.get(uid);
      return info ? formatRevealName(info.name, info.nickname) : t('common.unknownPlayer');
    })
    .join(', ');
  const headline = teamHeadline(ranking, { total: team.totalScore, toPar: team.toPar });

  // Akse-splitt (#1573): layout (høyde, testid, stagger) følger slotten;
  // presentasjon (farge, medaljong, tall-styling) følger lagets faktiske rank.
  const place = podiumPlace(team.rank);
  const tierClass = TIER_ACCENT[PLACE_TIER[place]];
  const heightClass = SLOT_HEIGHTS_TALL[slot];
  const medallionSize = place === 1 ? 48 : 36;

  return (
    <div
      data-testid={`podium-rank-${slot}`}
      data-rank={team.rank}
      className={`reveal-up flex flex-col items-center justify-end gap-2 rounded-2xl border ${tierClass} ${heightClass} px-2 py-3`}
      style={{ animationDelay: `${80 + staggerIndex * 90}ms` }}
    >
      <Medallion place={place} size={medallionSize} />

      {tiedBadge && (
        <p
          className={`text-center text-xs font-semibold ${
            place === 1 ? 'text-accent-text' : 'text-muted'
          }`}
        >
          {tiedBadge}
        </p>
      )}

      <p
        className="min-w-0 max-w-full truncate text-center font-serif text-[14px] font-medium leading-tight text-text"
        title={teamLabel}
      >
        {teamLabel}
      </p>
      <p className="text-center text-[10.5px] leading-tight text-muted break-words">
        {memberNames}
      </p>

      <div className="text-center">
        <span
          className={`score-num block leading-none tracking-[-0.02em] tabular-nums ${
            place === 1
              ? 'text-[32px] text-accent-text'
              : place === 2
                ? 'text-[24px] text-text'
                : 'text-[22px] text-text'
          }`}
        >
          {headline.text}
        </span>
        <span className="mt-1 block text-xs font-semibold text-muted">
          {t(headline.unit === 'toPar' ? 'common.vsParLabel' : 'common.slagLabel')}
        </span>
      </div>
    </div>
  );
}
