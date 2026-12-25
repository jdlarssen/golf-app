import { parseTeamNames, teamDisplayName } from '@/lib/games/teamNames';
import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { playerFirstName } from '@/lib/names/playerName';
import { strokesForHole } from '@/lib/scoring/strokeAllocation';
import { foldTeamScoreRows } from '@/lib/scoring/context/foldTeamRows';
import { formatRevealName } from '@/lib/names/formatRevealName';
import {
  calculateSideTournament,
  type SideTournamentInput,
} from '@/lib/scoring/sideTournament';
import { rowModeOf } from '@/lib/scoring/modes/types';
import { buildCourseArrays, mapSideWinners, playerParsByHole } from '@/lib/scoring/sideTournamentInput';
import type { GameForHole } from '@/lib/games/getGameWithPlayers';
import { teamBuckets } from '@/lib/games/teamScope';
import { hasSideTournament, sideCategoriesOff } from '@/lib/games/sideCategories';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';
import { LeaderboardTabs } from './LeaderboardTabs';
import {
  SideTournamentView,
  type SideTournamentTeam,
} from './SideTournamentView';
import { MatchplaySideTournamentSection } from './MatchplaySideTournamentSection';
import { getResultReadClient, fetchSideWinners } from './leaderboardContext';
import type { SideWinnerRow, SideTournamentPlayer } from './leaderboardTypes';

/**
 * Format-uavhengig data-kjerne for sideturneringen. Henter `game_side_winners`,
 * bygger per-spiller netto/brutto, grupperer lag (`teamGrouping`), og kjører
 * `calculateSideTournament`. Returnerer akkurat de propsene `SideTournamentView`
 * konsumerer — gjenbrukes både av tabs-stien (score-/podium-formater, se
 * `renderSideTournamentTabs`) og av matchplay-seksjonen (#585), som rendrer
 * de samme dataene kompakt under duell-kortet i stedet for i en fane.
 */
export async function computeSideTournament(opts: {
  gameId: string;
  game: GameForHole;
  gwp: { players: SideTournamentPlayer[] };
  rawHolesRows: { hole_number: number; par_mens: number; par_ladies: number; par_juniors: number; stroke_index: number }[];
  // Scores for the whole game, already fetched once by LeaderboardBody. Passed
  // through here so the side-tournament path reuses them instead of issuing a
  // second identical `scores` query in the same render tree.
  rawScoresRows: { user_id: string; hole_number: number; strokes: number | null }[];
  /** Lag-format → 'byTeamNumber'; individuelt/pott-format → 'solo'. */
  teamGrouping: 'solo' | 'byTeamNumber';
}) {
  const { gameId, game, gwp, rawHolesRows, rawScoresRows, teamGrouping } = opts;
  // #1542: LD/CTP-vinnerne er resultat-data på lik linje med slagene — samme
  // lese-regel, ellers forsvant sideturneringen for alle utenfor kampen.
  const [tc, supabase] = await Promise.all([
    getTranslations('leaderboard.common'),
    getResultReadClient(game),
  ]);

  const sideWinnerRows: SideWinnerRow[] = await fetchSideWinners(supabase, gameId);

  // coursePars / courseStrokeIndices + siByHole: bygget av den delte
  // buildCourseArrays (samme fallback-disiplin som leaderboard-siden og
  // delekortet). siByHole gjenbrukes i netto-loopen under — men MED en annen
  // fallback (`?? 18`) enn courseStrokeIndices-arrayet (`?? h`), så vi tar imot
  // det rå map-et her.
  const { coursePars, courseStrokeIndices, siByHole } = buildCourseArrays(
    rawHolesRows.map((h) => ({
      holeNumber: h.hole_number,
      par: h.par_mens,
      strokeIndex: h.stroke_index,
    })),
  );

  // Per-spiller perHoleGross + perHoleNetto. Henter rå-scores siden
  // sideturneringen krever brutto OG netto per hull — stableford-result-en
  // bærer kun stableford-poeng. Filtrerer ut spillere uten users (defensiv;
  // RLS slipper kun gjennom registrerte spillere på et finished-spill).
  // WD (#386): trukne spillere deltar ikke i sideturneringen.
  const eligiblePlayers = gwp.players.filter((p) => p.users != null && p.withdrawn_at == null);

  // Rå-scores er allerede hentet én gang av LeaderboardBody og sendt hit som
  // `rawScoresRows` — gjenbruk dem i stedet for å fyre en ny identisk `scores`-
  // query i samme render-tre (#416). Samme tabell, samme game_id-filter.
  // #2067: in the one-ball formats a captain who deleted their account
  // mid-round is withdrawn but still holds the team's entered holes — fold
  // them onto the team's row owner, who is still eligible. #3174: a match on a
  // round card reads the card's rows, so it follows the card's rule.
  const scoresByPlayer = new Map<string, Map<number, number>>();
  for (const s of foldTeamScoreRows({
    roster: gwp.players.map((p) => ({ ...p, withdrawn_at: p.withdrawn_at ?? null })),
    rows: rawScoresRows,
    mode: rowModeOf(game.game_mode, game.source_game_id !== null),
  })) {
    if (s.strokes == null) continue;
    let inner = scoresByPlayer.get(s.user_id);
    if (!inner) {
      inner = new Map();
      scoresByPlayer.set(s.user_id, inner);
    }
    inner.set(s.hole_number, s.strokes);
  }

  type PerHole = {
    userId: string;
    perHoleGross: Array<number | null>;
    perHoleNetto: Array<number | null>;
    perHolePar: number[];
  };
  const perHolePerPlayer: PerHole[] = eligiblePlayers.map((p) => {
    const ch = p.course_handicap ?? 0;
    const gross: Array<number | null> = new Array(18).fill(null);
    const netto: Array<number | null> = new Array(18).fill(null);
    const playerScores = scoresByPlayer.get(p.user_id);
    if (playerScores) {
      for (let h = 1; h <= 18; h++) {
        const grossVal = playerScores.get(h);
        if (grossVal == null) continue;
        const si = siByHole.get(h) ?? 18;
        const extra = strokesForHole(ch, si);
        gross[h - 1] = grossVal;
        netto[h - 1] = grossVal - extra;
      }
    }
    // Audit 2026-11-20: every score-against-par category measures the player
    // against the par of their own tee, not the men's par.
    const perHolePar = playerParsByHole(
      rawHolesRows.map((h) => ({
        holeNumber: h.hole_number,
        parMens: h.par_mens,
        parLadies: h.par_ladies,
        parJuniors: h.par_juniors,
      })),
      p.tee_gender,
    );
    return { userId: p.user_id, perHoleGross: gross, perHoleNetto: netto, perHolePar };
  });

  // Lag-grupperinger: par-stableford bruker eksisterende team_number; solo
  // mapper hver spiller til en team of 1 med løpende teamId. Solo-mapping
  // gjør at SideTournamentView kan rendre én rad per spiller med spillernavn
  // som label, og at lag-aggregerte kategorier faller bort som forventet.
  type TeamGroup = {
    teamId: number;
    label: string;
    userIds: string[];
  };
  const teamGroups: TeamGroup[] = [];
  if (teamGrouping === 'byTeamNumber') {
    const byTeam = teamBuckets(
      eligiblePlayers.map((p) => ({ ...p, withdrawn_at: p.withdrawn_at ?? null })),
    ).assigned;
    const teamNumbers = [...byTeam.keys()].sort((a, b) => a - b);
    // #2479: a named team is its name, the rest «Lag N».
    const teamNames = parseTeamNames(game.team_names);
    for (const t of teamNumbers) {
      teamGroups.push({
        teamId: t,
        label: teamDisplayName(teamNames, t, (n) => tc('teamLabel', { number: n })),
        userIds: (byTeam.get(t) ?? []).map((p) => p.user_id),
      });
    }
  } else {
    const unknownPlayer = tc('unknownPlayer');
    eligiblePlayers.forEach((p, idx) => {
      teamGroups.push({
        teamId: idx + 1,
        label: playerFirstName(p.users) ?? unknownPlayer,
        userIds: [p.user_id],
      });
    });
  }

  // Best ball per hull per lag. For solo (team of 1) er det bare
  // spillerens egen netto; for par-stableford er det MIN av lagets to
  // spillere per hull (null hvis alle mangler scoren).
  const nettoBestBallPerHole = teamGroups.map((tg) => {
    const perHoleNetto: Array<number | null> = new Array(18).fill(null);
    for (let h = 0; h < 18; h++) {
      const nettos = tg.userIds
        .map((uid) => perHolePerPlayer.find((p) => p.userId === uid)?.perHoleNetto[h])
        .filter((v): v is number => typeof v === 'number');
      if (nettos.length > 0) perHoleNetto[h] = Math.min(...nettos);
    }
    return { teamId: tg.teamId, perHoleNetto };
  });

  const sideWinnersForInput = mapSideWinners(sideWinnerRows);

  const ldCount = game.side_ld_count as 0 | 1 | 2;
  const ctpCount = game.side_ctp_count as 0 | 1 | 2;
  const disabledCategories = sideCategoriesOff(game.side_disabled_categories ?? [], holeRangeForGame(game));

  const sideInput: SideTournamentInput = {
    config: {
      enabled: true,
      ldCount,
      ctpCount,
      disabledCategories,
    },
    teams: teamGroups.map((tg) => ({ teamId: tg.teamId, userIds: tg.userIds })),
    coursePars,
    courseStrokeIndices,
    playerScoresPerHole: perHolePerPlayer,
    nettoBestBallPerHole,
    sideWinners: sideWinnersForInput,
  };

  const sideResult = calculateSideTournament(sideInput);

  const sideTeams: SideTournamentTeam[] = teamGroups.map((tg) => ({
    teamId: tg.teamId,
    label: tg.label,
    members: tg.userIds.map((uid) => {
      const p = eligiblePlayers.find((q) => q.user_id === uid);
      return {
        userId: uid,
        displayName:
          formatRevealName(p?.users?.name ?? '', p?.users?.nickname ?? null) ||
          tc('unknownPlayer'),
        firstName: playerFirstName(p?.users) ?? '?',
      };
    }),
  }));

  return {
    teams: sideTeams,
    result: sideResult,
    ldCount,
    ctpCount,
    sideWinners: sideWinnerRows.map((w) => ({
      category: w.category,
      position: w.position,
      winnerUserId: w.winner_user_id,
    })),
    coursePars,
    disabledCategories,
  };
}

/**
 * Tabs-stien for score-/podium-formater: pakker `mainContent` (podium/view) +
 * `SideTournamentView` i `LeaderboardTabs` under en delt AppShell + TopBar.
 * Data bygges av `computeSideTournament`; denne eier kun chrome + tabs.
 */
export async function renderSideTournamentTabs(opts: {
  gameId: string;
  game: GameForHole;
  gwp: { players: SideTournamentPlayer[] };
  rawHolesRows: { hole_number: number; par_mens: number; par_ladies: number; par_juniors: number; stroke_index: number }[];
  rawScoresRows: { user_id: string; hole_number: number; strokes: number | null }[];
  backHref: string;
  mainContent: ReactNode;
  /** Lag-format → 'byTeamNumber'; individuelt/pott-format → 'solo'. */
  teamGrouping: 'solo' | 'byTeamNumber';
}) {
  const { gameId, game, gwp, rawHolesRows, rawScoresRows, backHref, mainContent, teamGrouping } = opts;
  const data = await computeSideTournament({
    gameId,
    game,
    gwp,
    rawHolesRows,
    rawScoresRows,
    teamGrouping,
  });
  return (
    <AppShell>
      <TopBar backHref={backHref} kicker={game.name} />
      <LeaderboardTabs mainContent={mainContent} sideContent={<SideTournamentView {...data} />} />
    </AppShell>
  );
}

/**
 * Bygger sideturnering-seksjonen som matchplay-duellkortene rendrer kompakt
 * under duell-resultatet (#585). De to duell-sidene er lag 1/2
 * (`teamGrouping: 'byTeamNumber'` — validatoren håndhever `team_number ∈ {1,2}`).
 * Returnerer `undefined` når spillet ikke er `finished`, ikke har sideturnering
 * på (`hasSideTournament`), eller ingen kvalifiserte lag finnes (f.eks. begge sider trukket) — da er
 * matchplay-view-en byte-identisk med før.
 */
export async function renderMatchplaySideSection(opts: {
  gameId: string;
  game: GameForHole;
  gwp: { players: SideTournamentPlayer[] };
  rawHolesRows: { hole_number: number; par_mens: number; par_ladies: number; par_juniors: number; stroke_index: number }[];
  rawScoresRows: { user_id: string; hole_number: number; strokes: number | null }[];
}): Promise<ReactNode> {
  const { game } = opts;
  const side = {
    enabled: game.side_tournament_enabled,
    ldCount: game.side_ld_count,
    ctpCount: game.side_ctp_count,
  };
  if (game.status !== 'finished' || !hasSideTournament(side, holeRangeForGame(game))) return undefined;
  const data = await computeSideTournament({ ...opts, teamGrouping: 'byTeamNumber' });
  if (data.teams.length === 0) return undefined;
  return <MatchplaySideTournamentSection {...data} />;
}
