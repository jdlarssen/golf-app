'use client';

import { useEffect, useState, type JSX, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { teamDisplayName, type TeamNames } from '@/lib/games/teamNames';
import { Card } from '@/components/ui/Card';
import { Kicker } from '@/components/ui/Kicker';
import { PullQuote } from '@/components/ui/PullQuote';
import { Medallion } from '@/components/ui/Medallion';
import { firstName } from '@/lib/firstName';
import { formatRevealName } from '@/lib/names/formatRevealName';
import { pointsHeadline } from '@/lib/leaderboard/vsPar';
import type {
  StablefordTeamLine,
  StablefordTeamResult,
} from '@/lib/scoring/modes/types';
import { LeaderboardShell, LeaderboardHeader } from './LeaderboardChrome';
import {
  PLACE_TIER,
  SLOT_HEIGHTS_TALL,
  TIER_ACCENT,
  podiumPlace,
  type PodiumSlot,
} from './podiumPresentation';
import { ConfettiBurst } from './ConfettiBurst';
import type { SoloStablefordPlayerInfo } from './SoloStablefordView';
import { nobodyWon } from '@/lib/leaderboard/podium';

// Distinkt fra solo-key (`torny-stableford-podium-confetti-seen-…`) slik at
// admin som har sett solo-podium for spill X ikke skipper konfettien hvis
// hen kommer tilbake til en par-stableford-podium for samme id (skal ikke
// kunne skje i praksis, men nøkkel-isolasjon koster ingenting).
const STORAGE_PREFIX = 'torny-par-stableford-podium-confetti-seen-';

export interface TeamStablefordPodiumProps {
  /** Modified stableford: 0 points is a par, so everyone on 0 is a tie, not «Ingen vinner». */
  modifiedStableford?: boolean;
  /** Spill-id — brukes til drilldown/analytics + sessionStorage-nøkkel. */
  gameId: string;
  /** Turneringsnavn — vises som kicker i header. */
  gameName: string;
  /**
   * Resultat fra `lib/scoring/modes/stableford.compute()` for team-varianten.
   * Caller må narrowe på `variant === 'team'` før propen sendes inn.
   */
  result: StablefordTeamResult;
  /** Spillerinfo per userId for å rendre partnernavn på podium-trinnene. */
  playersById: Map<string, SoloStablefordPlayerInfo>;
  /** Antall hull fullført av den ledende spilleren (#638). Brukes i sub-tittel. */
  holesPlayed: number;
  /** Hvor pilen tilbake skal peke. Defaults til spillets hjem. */
  backHref?: string;
  /**
   * Når true, hoppes Shell + Header (back-pil + kicker) over slik at podiet
   * kan rendres inni `LeaderboardTabs`. Outer-callern eier `AppShell + TopBar`
   * og er ansvarlig for chrome. Speiler `State4View`-mønsteret.
   */
  chromeless?: boolean;
  /** Hale-seksjon rendret inni shell-en, etter hovedinnholdet (#386). */
  footerSlot?: ReactNode;
  /** #2479: the teams' names (games.team_names); a team without one is «Lag N». */
  teamNames?: TeamNames;
}

/**
 * State #4 for par-stableford — feirings-view ved `game.status === 'finished'`.
 *
 * Speilar `SoloStablefordPodium` strukturelt:
 *  1. Champagne-tiered hierarchy — 1. plass midten (høyest trinn), 2. venstre,
 *     3. høyre. Hver podium-trinn viser LAG (Lag N) med begge partnernes
 *     fornavn på en linje under medaljongen.
 *  2. One-shot `ConfettiBurst` på 1.-plass, auto-fyrer på første mount per
 *     browser-sesjon (sessionStorage-key isolert fra solo-podium).
 *  3. Staggered fade-up entry på podium-trinnene via reveal-up.
 *
 * Resten av lagene (rank 4+) ligger i et collapsed `<details>`-element under
 * podiet — default closed. Skjules helt når det ikke finnes ≥4 lag.
 *
 * Hele view-en er client-only fordi confetti-burst + sessionStorage er
 * client-side. Data fetches server-side og pasres som plain props.
 */
export function TeamStablefordPodium({
  gameId,
  gameName,
  result,
  playersById,
  teamNames,
  holesPlayed,
  backHref = '/',
  chromeless = false,
  footerSlot,
  modifiedStableford = false,
}: TeamStablefordPodiumProps): JSX.Element {
  const t = useTranslations('leaderboard');
  const [replayKey, setReplayKey] = useState(0);
  // Audit 2026-11-20: everyone on zero won nothing — «Ingen vinner», no confetti.
  const noWinner = nobodyWon(result, { modifiedStableford });

  // Auto-fyr konfetti på første besøk per browser-sesjon. Wrapped i try/catch
  // siden sessionStorage kan kaste i private-browsing eller når brukeren har
  // site-data disabled. Samme mønster som SoloStablefordPodium.
  useEffect(() => {
    if (noWinner) return;
    const key = `${STORAGE_PREFIX}${gameId}`;
    try {
      if (window.sessionStorage.getItem(key) === '1') return;
      window.sessionStorage.setItem(key, '1');
    } catch {
      // Fall through — fyr konfettien uansett om storage er utilgjengelig.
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

  // Podium-slottene fylles i sortert rekkefølge (rank 1 først) — men
  // presentasjonen per trinn følger lagets FAKTISKE rank, så delt plassering
  // vises som delt og ikke som sølv/bronse (#1573).
  const first = result.teams[0];
  const second = result.teams[1] ?? null;
  const third = result.teams[2] ?? null;
  const rest = result.teams.slice(3);
  const tiedBadge = (team: StablefordTeamLine): string | null =>
    team.tiedWith.length > 0
      ? t('common.tiedRank', { rank: team.rank })
      : null;

  return (
    <LeaderboardShell chromeless={chromeless} footerSlot={footerSlot}>
      {!chromeless && <LeaderboardHeader gameName={gameName} backHref={backHref} />}

      <div className="px-6 pt-1.5 pb-3.5 text-center">
        <Kicker tone="accent">{t('common.podiumKicker')}</Kicker>
        <h1 className="mt-2 font-serif text-[28px] font-medium leading-[1.1] tracking-[-0.02em] text-text">
          {noWinner ? t('common.noWinner') : t('common.winnerTeamAnnounced')}
        </h1>
        <p className="mt-1 text-[11.5px] tabular-nums text-muted">
          {t('teamStableford.podiumSubtitle', { holes: holesPlayed })}
        </p>
      </div>

      {/* Podium-container — relative + isolate slik at confetti-burst-en
          kan posisjoneres absolutt mot 1.-plass-cardet uten å lekke ut
          over resten av siden. */}
      <div
        data-testid="stableford-team-podium"
        className="relative isolate px-3.5 pt-3 pb-2"
      >
        {/* Confetti — kun på 1.-plass. Inline med podium-container slik at
            pieces faller "ned" over hele podiet (og over på 2/3 ved siden). */}
        {replayKey > 0 && <ConfettiBurst key={replayKey} />}

        {/* 3-kolonne layout: 2. plass venstre, 1. plass midten (høyere),
            3. plass høyre. Når vi ikke har 3 lag lar vi tom slot stå
            (visuelt sentrert via centered grid). */}
        <div className="grid grid-cols-3 items-end gap-2">
          {/* Slot 2 — venstre (andrelaget i sortert rekkefølge) */}
          <div className="col-start-1">
            {second && (
              <PodiumStep
                slot={2}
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

      {/* Resten av rangeringen — kun hvis det er noen 4+. Collapsed by default. */}
      {rest.length > 0 && (
        <details
          data-testid="stableford-team-rest"
          className="mx-4 mt-4 rounded-2xl border border-border bg-surface"
        >
          <summary className="cursor-pointer list-none rounded-2xl px-4 py-3 font-serif text-[15px] font-medium tracking-[-0.005em] text-text marker:hidden">
            {t('common.showFullRankingTeams', { count: result.teams.length })}
          </summary>
          <ul className="flex flex-col gap-2 list-none px-4 pb-3">
            {rest.map((team) => (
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
                      {teamPartnerLabel(team.playerIds, playersById, t('common.noPlayers'), t('common.unknownPlayer'))}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="score-num block text-[22px] leading-none tracking-[-0.02em] text-text tabular-nums">
                      {pointsHeadline(team).text}
                    </span>
                    <span className="mt-0.5 block text-xs font-semibold text-muted">
                      {t(`common.${pointsHeadline(team).labelKey}`)}
                    </span>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </details>
      )}

      {!noWinner && <PullQuote className="px-6 pt-4 pb-4">{t('common.congratulations')}</PullQuote>}
    </LeaderboardShell>
  );
}


/**
 * Mapper userIds + map til en kompakt partner-streng for podium-trinnet.
 * Bruker fornavn («Alice · Bjørn») for å holde linjen lesbar på små
 * podium-bredder. Faller tilbake til hele `formatRevealName`-utgaven hvis
 * fornavnet ikke kan parses (typisk hvis navnet bare er et kallenavn).
 */
function teamPartnerLabel(
  playerIds: string[],
  playersById: Map<string, SoloStablefordPlayerInfo>,
  noPlayersLabel: string,
  unknownLabel: string,
): string {
  if (playerIds.length === 0) return noPlayersLabel;
  const labels = playerIds.map((id) => {
    const info = playersById.get(id);
    if (!info) return unknownLabel;
    const first = firstName(info.name);
    return first ?? formatRevealName(info.name, info.nickname);
  });
  return labels.join(' · ');
}

function PodiumStep({
  slot,
  team,
  playersById,
  staggerIndex,
  teamNames,
  tiedBadge,
}: {
  /** Grid-posisjon: 1 = midten (høyest trinn), 2 = venstre, 3 = høyre. */
  slot: PodiumSlot;
  team: StablefordTeamLine;
  playersById: Map<string, SoloStablefordPlayerInfo>;
  /** #2479: the teams' names; a team without one is «Lag N». */
  teamNames?: TeamNames;
  staggerIndex: number;
  /** «Delt N. plass»-merke, eller null når laget ikke er delt-rangert. */
  tiedBadge: string | null;
}) {
  const t = useTranslations('leaderboard');
  const teamLabel = teamDisplayName(teamNames, team.teamNumber, (n) => t('common.teamLabel', { number: n }));
  const partners = teamPartnerLabel(
    team.playerIds,
    playersById,
    t('common.noPlayers'),
    t('common.unknownPlayer'),
  );
  // Akse-splitt (#1573): layout (høyde, testid, stagger) følger slotten;
  // presentasjon (farge, medaljong, tall-styling) følger lagets faktiske rank.
  const place = podiumPlace(team.rank);
  const tierClass = TIER_ACCENT[PLACE_TIER[place]];
  const headline = pointsHeadline(team);
  const heightClass = SLOT_HEIGHTS_TALL[slot];
  // Medallion-størrelse: 1.-plass får større for å forsterke hierarkiet.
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

      {/* Lag-label — sentrert, bold-vekt for visuell vekt over partnernavn. */}
      <p
        className="min-w-0 max-w-full truncate text-center font-serif text-[14px] font-medium leading-tight text-text"
        title={teamLabel}
      >
        {teamLabel}
      </p>

      {/* Partnernavn — sentrert, mindre, brytes på 2 linjer hvis lange. */}
      <p className="text-center font-sans text-[11px] leading-tight text-muted break-words">
        {partners}
      </p>

      {/* Poeng-total */}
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
          {t(`common.${headline.labelKey}`)}
        </span>
      </div>
    </div>
  );
}
