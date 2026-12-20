'use client';

import { useEffect, useState, type JSX, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { teamDisplayName, type TeamNames } from '@/lib/games/teamNames';
import { Card } from '@/components/ui/Card';
import { Kicker } from '@/components/ui/Kicker';
import { PullQuote } from '@/components/ui/PullQuote';
import { Medallion } from '@/components/ui/Medallion';
import { formatRevealName } from '@/lib/names/formatRevealName';
import { showHolesColumn, teamHolesPlayed } from '@/lib/leaderboard/holesColumn';
import type {
  TexasScrambleResult,
  TexasScrambleTeamLine,
} from '@/lib/scoring/modes/types';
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
import { nobodyWon } from '@/lib/leaderboard/podium';

/**
 * Spillerinfo for podiet. En map fra userId → navn + kallenavn. Caller
 * (formats/texasScramble.tsx) bygger map-en fra game_players-joinen og sender
 * den inn slik at podiet kan rendre menneske-lesbare navn der scoring-laget
 * kun har userId-er.
 */
export interface TexasScramblePlayerInfo {
  name: string;
  nickname: string | null;
}

// Distinkt sessionStorage-prefix fra andre podium-er — verifiseres via
// dedikert test slik at konfetti ikke trigges på feil mode.
const STORAGE_PREFIX = 'torny-texas-scramble-podium-confetti-seen-';

export interface TexasScramblePodiumProps {
  gameId: string;
  gameName: string;
  /**
   * Resultat fra `lib/scoring/modes/texasScramble.compute()`.
   * Caller må narrowe på `kind === 'texas_scramble'` før propen sendes inn.
   */
  result: TexasScrambleResult;
  /** Spillerinfo per userId for å rendre lag-medlemmenes navn. */
  playersById: Map<string, TexasScramblePlayerInfo>;
  /** Antall hull fullført av den ledende spilleren (#638). Brukes i sub-tittel. */
  holesPlayed: number;
  backHref?: string;
  /**
   * Format-navn som vises i sub-tittel under podiet. Default «Texas scramble».
   * Settes av caller basert på `game.game_mode` slik at Ambrose-spill viser
   * «Ambrose» i stedet for det hardkodede Texas-navnet.
   */
  formatLabel?: string;
  /**
   * Når true, hoppes Shell + Header (back-pil + kicker) over slik at podiet
   * kan rendres inni `LeaderboardTabs`. Outer-callern eier `AppShell + TopBar`
   * og er ansvarlig for chrome. Speiler `SoloStablefordPodium`-mønsteret.
   */
  chromeless?: boolean;
  /**
   * Valgfri hale-seksjon rendret ETTER hovedinnholdet, men INNI shell-en
   * (#386/#1008-mønster). Brukes av `renderTexasScramble` til å komponere
   * AI-rundereferat + «Trukne spillere» under podiet.
   */
  footerSlot?: ReactNode;
  /** #2479: the teams' names (games.team_names); a team without one is «Lag N». */
  teamNames?: TeamNames;
}

/**
 * Finished-state view for Texas scramble — feirings-view ved
 * `game.status === 'finished'`. Speilar `SoloStrokeplayPodium` med disse
 * forskjellene:
 *   - Topp 3 LAG (ikke spillere) på podiet
 *   - Hoved-tallet er `totalNet` (laveste vinner)
 *   - Sub-tittel: «Texas scramble · Etter 18 hull»
 *   - Label «slag» under tallet
 *   - Lag-navnet «Lag N» med medlemsnavn under på podium-trinnet
 *   - Distinkt sessionStorage-key
 */
export function TexasScramblePodium({
  gameId,
  gameName,
  result,
  playersById,
  teamNames,
  holesPlayed,
  backHref = '/',
  formatLabel = 'Texas scramble',
  chromeless = false,
  footerSlot,
}: TexasScramblePodiumProps): JSX.Element {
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
      <LeaderboardShell chromeless={chromeless} footerSlot={footerSlot}>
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
  const tiedBadge = (team: TexasScrambleTeamLine): string | null =>
    team.tiedWith.length > 0
      ? t('common.tiedRank', { rank: team.rank })
      : null;
  // #1982: `totalNet` summerer bare hullene laget har en sum for. Hulltallet
  // står derfor på hvert lag når lagene er uenige. Samme regel som de andre
  // podiene og appens Hull-kolonne (#1892); podiet vises bare på ferdige spill.
  const showHoles = showHolesColumn('finished', result.teams.map(teamHolesPlayed));

  return (
    <LeaderboardShell chromeless={chromeless} footerSlot={footerSlot}>
      {!chromeless && <LeaderboardHeader gameName={gameName} backHref={backHref} />}

      <div className="px-6 pt-1.5 pb-3.5 text-center">
        <Kicker tone="accent">{t('common.podiumKicker')}</Kicker>
        <h1 className="mt-2 font-serif text-[28px] font-medium leading-[1.1] tracking-[-0.02em] text-text">
          {noWinner ? t('common.noWinner') : t('common.winnerTeamAnnounced2')}
        </h1>
        <p className="mt-1 text-[11.5px] tabular-nums text-muted">
          {t('texasScramble.podiumSubtitle', { holes: holesPlayed, format: formatLabel })}
        </p>
      </div>

      <div
        data-testid="texas-podium"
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
                showHoles={showHoles}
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
              showHoles={showHoles}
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
                showHoles={showHoles}
              />
            )}
          </div>
        </div>
      </div>

      {rest.length > 0 && (
        <details
          data-testid="texas-rest"
          className="mx-4 mt-4 rounded-2xl border border-border bg-surface"
        >
          <summary className="cursor-pointer list-none rounded-2xl px-4 py-3 font-serif text-[15px] font-medium tracking-[-0.005em] text-text marker:hidden">
            {t('common.showFullRankingTeams', { count: result.teams.length })}
          </summary>
          <ul className="flex flex-col gap-2 list-none px-4 pb-3">
            {rest.map((team) => {
              const memberNames = team.members
                .map((m) => {
                  const info = playersById.get(m.userId);
                  return info
                    ? formatRevealName(info.name, info.nickname)
                    : t('common.unknownPlayer');
                })
                .join(', ');
              return (
                <li key={team.teamNumber} className="list-none">
                  <Card className="flex items-center gap-3.5 px-4 py-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border bg-surface font-serif text-[18px] font-medium text-muted">
                      {team.rank}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-serif text-[16px] font-medium tracking-[-0.005em] text-text truncate">
                        {teamDisplayName(teamNames, team.teamNumber, (n) => t('common.teamLabel', { number: n }))}
                      </p>
                      <p className="mt-0.5 text-[12px] text-muted truncate">
                        {memberNames}
                      </p>
                      <p className="mt-0.5 text-[12px] text-muted tabular-nums">
                        {t('common.grossBrutto', { count: team.totalGross })}
                      </p>
                      {showHoles && (
                        <p data-testid="row-holes" className="mt-0.5 text-[12px] text-muted tabular-nums">
                          {t('common.holesPlayedCount', { count: teamHolesPlayed(team) })}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="score-num block text-[22px] leading-none tracking-[-0.02em] text-text tabular-nums">
                        {teamHeadline(result.ranking, { total: team.totalNet, toPar: team.toPar }).text}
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
        </details>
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
  showHoles,
}: {
  /** Grid-posisjon: 1 = midten (høyest trinn), 2 = venstre, 3 = høyre. */
  slot: PodiumSlot;
  /** #2625: the result's ranking rule; to par leads in a net-to-par game. */
  ranking: TeamRanking;
  team: TexasScrambleTeamLine;
  playersById: Map<string, TexasScramblePlayerInfo>;
  /** #2479: the teams' names; a team without one is «Lag N». */
  teamNames?: TeamNames;
  staggerIndex: number;
  /** «Delt N. plass»-merke, eller null når laget ikke er delt-rangert. */
  tiedBadge: string | null;
  /** Lagene har spilt ulikt antall hull (#1982) — regnet ut én gang i podiet. */
  showHoles: boolean;
}) {
  const t = useTranslations('leaderboard');
  const teamLabel = teamDisplayName(teamNames, team.teamNumber, (n) => t('common.teamLabel', { number: n }));
  const memberNames = team.members
    .map((m) => {
      const info = playersById.get(m.userId);
      return info ? formatRevealName(info.name, info.nickname) : t('common.unknownPlayer');
    })
    .join(', ');
  const headline = teamHeadline(ranking, { total: team.totalNet, toPar: team.toPar });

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

      {showHoles && (
        <p data-testid="row-holes" className="text-[11px] tabular-nums text-muted">
          {t('common.holesPlayedCount', { count: teamHolesPlayed(team) })}
        </p>
      )}
    </div>
  );
}
