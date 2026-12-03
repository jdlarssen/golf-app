// Texas scramble-scoring (issue #44): lagene velger beste slag, alle slår
// derfra — én ball per lag, én score per lag per hull.
//
// Lag-handicap: NGF-aggregat. teamHandicap = round(combinedCourseHandicap ×
// team_handicap_pct / 100). #2997: summen er av de urundede banehandicapene når
// starten frøs dem (`sideHandicap`), så prosenten rundes én gang. Default fra validator: 25 % for 2-mannslag,
// 10 % for 4-mannslag. Allokeres per hull via vanlig SI-allokering. Et lag med
// én spiller mindre enn `team_size` (#2569) får samme prosent av snittet:
// `scrambleTeamHandicap` i `../teamHandicap.ts`.
//
// #3002 (F23): et spill med `team_handicap_rule: 'ngf_weighted'` vekter hver
// spiller etter NGF vedlegg C (`scrambleTeamHandicapFor`). Uten nøkkelen
// gjelder prosenten av summen over, så et spill fra før beholder tallene sine.
//
// Lag-score-lagring: en lexicographically utvalgt «kaptein» (minste userId
// per lag) eier scores-radene. Andre lag-medlemmer kan taste i UI; tap fra
// hvem som helst skriver til kaptein-raden (entered_by = den som tastet).
// Resultatet er ett delt scorekort per lag uten ny tabell.
//
// Ranking: lavest totalNet vinner, med 5-tier tie-break-cascade fra
// `rankTeams` på per-hull team_net-arrays. Samme padding-strategi som
// bestBall (0-padding for missing hull i ranking-arrayet; UI viser
// missingHoles separat slik at sammenligninger kan flagges som partial).
//
// #2625: games with `mode_config.ranking === 'net_to_par'` rank on team net
// against the team's par (the captain's tee) over the holes each team has
// played instead. Games without the flag keep the rule above, byte for byte.

import { pickTeamCaptain } from '@/lib/games/teamCaptain';
import { strokesForHole } from '../strokeAllocation';
import { scrambleTeamHandicapFor, sideHandicap } from '../teamHandicap';
import { countsBackByRulebook, rankingHolesByNumber, rankTeams, ranksByNetToPar, UNPLAYED_PADDING } from '../tiebreaker';
import { parFor } from './parResolver';
import type {
  ScoringContext,
  ScoringPlayer,
  TexasScrambleResult,
  TexasScrambleTeamLine,
  TexasScrambleHoleRow,
  TexasScramblePlayerCell,
} from './types';

/**
 * Velger lag-kaptein for Texas-scoring. Wrapper rundt felles helper
 * `pickTeamCaptain` (i `lib/games/teamCaptain.ts`) som også brukes av
 * scorekort-flaten for å resolve captain når non-captain-medlemmer åpner
 * scorekortet.
 */
function pickCaptain(members: ScoringPlayer[]): string {
  return pickTeamCaptain(members.map((m) => m.userId));
}

/**
 * Beregner Texas scramble-leaderboard fra en ScoringContext. Returnerer
 * én rad per lag, sortert på rank stigende (vinneren først, #1591).
 * Ranking-feltet `rank` reflekterer 1.-plass-finish (lavest totalNet vinner).
 *
 * Forutsetninger:
 *  - Spillere uten `teamNumber` hoppes over (filtreres ut). Validatoren
 *    i `lib/games/gamePayload.ts` håndhever lag-tilordning ved publish.
 *  - `mode_config.kind === 'texas_scramble'` — andre kinds gir defensiv
 *    fallback med team_handicap_pct = 0 (gross-modus).
 */
export function compute(ctx: ScoringContext): TexasScrambleResult {
  const handicapPct =
    ctx.game.mode_config.kind === 'texas_scramble'
      ? ctx.game.mode_config.team_handicap_pct
      : 0;
  return computeScramble(ctx, handicapPct);
}

/**
 * Delt scramble-kjerne. Regner ut lag-rader fra en ScoringContext gitt en
 * allerede-utledet lag-handicap-prosent. Brukes av både Texas scramble
 * (`compute` over) og Ambrose (`ambrose.ts`, #284) — sistnevnte utleder sin
 * egen default-prosent via standard Ambrose-formel (÷ 2×lagstørrelse) før
 * delegering hit.
 *
 * `handicapPct` kan være fraksjonell (Ambrose 4-mann = 12,5 %); team-handicapet
 * rundes til heltall med `roundHalfUp` for per-hull SI-allokering — konsistent
 * med all annen netto-scoring i Tørny (#3061).
 *
 * `handicapPct` er prosent av summen for `mode_config.team_size`. Lagets
 * faktiske størrelse er medlemmene i konteksten, også et trukket medlem som
 * blir stående (#2067), så et lag på 3 i et 4-mannsspill får samme prosent av
 * snittet som de fulle lagene (#2569).
 */
export function computeScramble(
  ctx: ScoringContext,
  handicapPct: number,
): TexasScrambleResult {
  const configuredTeamSize = ctx.game.mode_config.team_size;
  const config = ctx.game.mode_config as { team_handicap_rule?: 'ngf_weighted' | 'sum_pct' };
  const handicapConfig = {
    team_size: configuredTeamSize,
    team_handicap_pct: handicapPct,
    team_handicap_rule: config.team_handicap_rule,
  };
  const netToParRanking = ranksByNetToPar(ctx.game.mode_config);
  const holesSorted = [...ctx.holes].sort((a, b) => a.number - b.number);
  const grossByKey = new Map<string, number | null>();
  for (const s of ctx.scores) {
    grossByKey.set(`${s.userId}#${s.holeNumber}`, s.gross);
  }

  // Gruppér spillere på teamNumber. Filtrer ut spillere uten team — de
  // hoppes over i scoring (validation gjøres i payload-laget).
  const teamPlayers = new Map<number, ScoringPlayer[]>();
  for (const p of ctx.players) {
    if (p.teamNumber === null) continue;
    const arr = teamPlayers.get(p.teamNumber) ?? [];
    arr.push(p);
    teamPlayers.set(p.teamNumber, arr);
  }

  const teamNumbers = [...teamPlayers.keys()].sort((a, b) => a - b);

  const baseLines = teamNumbers.map(
    (teamNumber): Omit<TexasScrambleTeamLine, 'rank' | 'tiedWith'> => {
      const groupMembers = teamPlayers.get(teamNumber) ?? [];
      const captainUserId = pickCaptain(groupMembers);

      // Sorter members lexicographically og marker kaptein. UI render
      // får dermed deterministisk rekkefølge med kaptein først.
      const sortedMembers = [...groupMembers].sort((a, b) =>
        a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0,
      );
      const members: TexasScramblePlayerCell[] = sortedMembers.map((m) => ({
        userId: m.userId,
        courseHandicap: m.courseHandicap,
        isCaptain: m.userId === captainUserId,
      }));

      // #2997 (F25): the sum of the unrounded course handicaps when the start
      // froze them, rounded once (WHS 6.2a/1). #3002 (F23): the game's rule,
      // NGF's weighting or the share of the sum (`scrambleTeamHandicapFor`).
      const combinedCourseHandicap = sideHandicap('sum', groupMembers);
      const teamHandicap = scrambleTeamHandicapFor(handicapConfig, groupMembers);

      // Kapteinen eier scores-raden, og siden Texas-laget spiller én ball
      // bruker vi kapteinens teeGender som lag-referanse for par-display.
      // (Lag-medlemmer kan ha ulike tee-genders i prinsippet, men kun én
      // par-verdi gir mening for delt scorekort.) Faller tilbake til hole.par
      // når parByGender ikke er satt. #240.
      const captainPlayer = groupMembers.find((m) => m.userId === captainUserId);

      const holes: TexasScrambleHoleRow[] = holesSorted.map((hole) => {
        const teamGross = grossByKey.get(`${captainUserId}#${hole.number}`) ?? null;
        const teamExtraStrokes = strokesForHole(teamHandicap, hole.strokeIndex);
        const teamNet = teamGross === null ? null : teamGross - teamExtraStrokes;
        return {
          holeNumber: hole.number,
          par: parFor(hole, captainPlayer?.teeGender),
          strokeIndex: hole.strokeIndex,
          teamGross,
          teamExtraStrokes,
          teamNet,
        };
      });

      const missingHoles: number[] = [];
      let totalNet = 0;
      let totalGross = 0;
      let toPar = 0;
      for (const h of holes) {
        if (h.teamNet === null || h.teamGross === null) {
          missingHoles.push(h.holeNumber);
        } else {
          totalNet += h.teamNet;
          totalGross += h.teamGross;
          toPar += h.teamNet - h.par;
        }
      }

      return {
        teamNumber,
        members,
        combinedCourseHandicap,
        teamHandicap,
        holes,
        totalNet,
        totalGross,
        missingHoles,
        toPar: missingHoles.length < holes.length ? toPar : null,
      };
    },
  );

  // Bygg 18-lange teamNet-arrays for ranking. Et lag som har spilt minst ett
  // hull padder manglende hull med 0 (samme behandling som bestBall; UI bruker
  // missingHoles for å flagge partial). Et lag uten ETT eneste registrert hull
  // paddes med UNPLAYED_PADDING — ellers ville sum 0 kåre det som vinner (#635).
  // #2625: a net-to-par game ranks on teamNet − par, slotted by hole number
  // (`rankingHolesByNumber`): an unplayed hole counts 0 (par), and a team
  // without a single hole gets UNPLAYED_PADDING and ranks last.
  const ranked = rankTeams(
    baseLines.map((l) => {
      if (netToParRanking) {
        return {
          id: l.teamNumber,
          holes: rankingHolesByNumber(
            l.holes.map((h) => ({
              holeNumber: h.holeNumber,
              teamNet: h.teamNet === null ? null : h.teamNet - h.par,
            })),
          ),
        };
      }
      const teamPlayedAny = l.holes.some((h) => h?.teamNet != null);
      const arr: number[] = [];
      for (let i = 0; i < 18; i++) {
        const h = l.holes[i];
        arr.push(h?.teamNet ?? (teamPlayedAny ? 0 : UNPLAYED_PADDING));
      }
      return { id: l.teamNumber, holes: arr };
    }),
    { rulebook: countsBackByRulebook(ctx.game.mode_config) },
  );
  // #1591: returner i rangert rekkefølge (rank 1 først), samme kontrakt som
  // patsome og lag-stableford fikk i #1574 — podium/view-konsumentene plukker
  // vinneren på indeks 0 i stedet for å sortere selv.
  const lineByTeamNumber = new Map(baseLines.map((l) => [l.teamNumber, l]));
  const teams: TexasScrambleTeamLine[] = ranked.map((r) => {
    const l = lineByTeamNumber.get(r.id)!;
    return {
      ...l,
      rank: r.rank,
      tiedWith: r.tiedWith,
      decidedBy: r.decidedBy,
    };
  });

  return { kind: 'texas_scramble', ranking: netToParRanking ? 'net_to_par' : 'net_total', teams };
}
