import { describe, it, expect } from 'vitest';
import { computeCupLeaderboard } from './computeCupLeaderboard';
import type { CupMatchInput, CupSideAwardInput, TournamentInput } from './computeCupLeaderboard';

function cup(overrides: Partial<TournamentInput> = {}): TournamentInput {
  return {
    team_1_name: 'Lag Skog',
    team_2_name: 'Lag Sjø',
    points_to_win: 4.5,
    status: 'active',
    winner_team: null,
    ...overrides,
  };
}

function match(overrides: Partial<CupMatchInput> = {}): CupMatchInput {
  return {
    gameId: 'g1',
    matchLabel: 'Singles 1',
    team1PlayerName: 'Per',
    team2PlayerName: 'Knut',
    status: 'finished',
    result: { winnerSide: 1, formatted: '3&2' },
    ...overrides,
  };
}

describe('computeCupLeaderboard', () => {
  it('gir 0-0 og winner=null for en cup uten matches', () => {
    const result = computeCupLeaderboard(cup({ status: 'draft' }), []);
    expect(result.team1Points).toBe(0);
    expect(result.team2Points).toBe(0);
    expect(result.winner).toBeNull();
    expect(result.matches).toEqual([]);
  });

  it('tildeler 1 point til vinnersiden ved finished match', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', result: { winnerSide: 1, formatted: '3&2' } }),
    ];
    const result = computeCupLeaderboard(cup(), matches);
    expect(result.team1Points).toBe(1);
    expect(result.team2Points).toBe(0);
    expect(result.matches[0].pointsTeam1).toBe(1);
    expect(result.matches[0].pointsTeam2).toBe(0);
  });

  it('tildeler 0,5 point til hvert lag ved halvert match (AS)', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', result: { winnerSide: 'tied', formatted: 'AS' } }),
    ];
    const result = computeCupLeaderboard(cup(), matches);
    expect(result.team1Points).toBe(0.5);
    expect(result.team2Points).toBe(0.5);
    expect(result.matches[0].pointsTeam1).toBe(0.5);
    expect(result.matches[0].pointsTeam2).toBe(0.5);
  });

  it('gir 0 point til begge når matchen ikke er ferdig (in-progress eller draft)', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', status: 'active', result: null }),
      match({ gameId: 'g2', status: 'draft', result: null }),
    ];
    const result = computeCupLeaderboard(cup(), matches);
    expect(result.team1Points).toBe(0);
    expect(result.team2Points).toBe(0);
    expect(result.matches[0].pointsTeam1).toBe(0);
    expect(result.matches[1].pointsTeam1).toBe(0);
  });

  it('aggregerer en blandet portefølje av matches korrekt', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', result: { winnerSide: 1, formatted: '3&2' } }),
      match({ gameId: 'g2', result: { winnerSide: 2, formatted: '2&1' } }),
      match({ gameId: 'g3', result: { winnerSide: 'tied', formatted: 'AS' } }),
      match({ gameId: 'g4', status: 'active', result: null }),
    ];
    const result = computeCupLeaderboard(cup(), matches);
    expect(result.team1Points).toBe(1.5);
    expect(result.team2Points).toBe(1.5);
    expect(result.winner).toBeNull();
  });

  it('deklarerer vinner når point-mål er nådd', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', result: { winnerSide: 1, formatted: '3&2' } }),
      match({ gameId: 'g2', result: { winnerSide: 1, formatted: '4&3' } }),
      match({ gameId: 'g3', result: { winnerSide: 1, formatted: '2up' } }),
      match({ gameId: 'g4', result: { winnerSide: 1, formatted: '1up' } }),
      match({ gameId: 'g5', result: { winnerSide: 'tied', formatted: 'AS' } }),
    ];
    const result = computeCupLeaderboard(cup({ points_to_win: 4.5 }), matches);
    expect(result.team1Points).toBe(4.5);
    expect(result.winner).toBe(1);
  });

  it('kårer ingen vinner når poengmålet ennå ikke er satt (#1142)', () => {
    // En draft-cup bærer points_to_win = NULL fram til startTournament utleder
    // målet fra det reelle match-antallet. Uten et mål kan ingen stilling —
    // heller ikke en klar ledelse — kåre en vinner.
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', result: { winnerSide: 1, formatted: '3&2' } }),
      match({ gameId: 'g2', result: { winnerSide: 1, formatted: '4&3' } }),
      match({ gameId: 'g3', result: { winnerSide: 1, formatted: '2up' } }),
    ];
    const result = computeCupLeaderboard(cup({ points_to_win: null }), matches);
    expect(result.team1Points).toBe(3);
    expect(result.winner).toBeNull();
    expect(result.pointsToWin).toBeNull();
  });

  it('respekterer eksplisitt winner_team fra cup-raden (finished cup)', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', result: { winnerSide: 1, formatted: '3&2' } }),
    ];
    const result = computeCupLeaderboard(
      cup({ status: 'finished', winner_team: 2, points_to_win: 4.5 }),
      matches,
    );
    expect(result.winner).toBe(2);
  });

  it('returnerer point-mål og lag-navn på resultatet', () => {
    const result = computeCupLeaderboard(
      cup({ team_1_name: 'Team A', team_2_name: 'Team B', points_to_win: 3 }),
      [],
    );
    expect(result.team1Name).toBe('Team A');
    expect(result.team2Name).toBe('Team B');
    expect(result.pointsToWin).toBe(3);
  });

  it('bevarer match-rekkefølgen fra input', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', matchLabel: 'Singles 1' }),
      match({ gameId: 'g2', matchLabel: 'Singles 2' }),
      match({ gameId: 'g3', matchLabel: 'Singles 3' }),
    ];
    const result = computeCupLeaderboard(cup(), matches);
    expect(result.matches.map((m) => m.gameId)).toEqual(['g1', 'g2', 'g3']);
    expect(result.matches.map((m) => m.matchLabel)).toEqual([
      'Singles 1',
      'Singles 2',
      'Singles 3',
    ]);
  });

  it('rapporterer remainingMatches (status !== finished) for cup-summary-bruk', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', status: 'finished', result: { winnerSide: 1, formatted: '3&2' } }),
      match({ gameId: 'g2', status: 'active', result: null }),
      match({ gameId: 'g3', status: 'draft', result: null }),
    ];
    const result = computeCupLeaderboard(cup(), matches);
    expect(result.finishedMatches).toBe(1);
    expect(result.remainingMatches).toBe(2);
  });

  it('håndterer flytende-komma-summering uten avrundingsfeil (0,5 + 0,5 + 0,5 = 1,5)', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', result: { winnerSide: 'tied', formatted: 'AS' } }),
      match({ gameId: 'g2', result: { winnerSide: 'tied', formatted: 'AS' } }),
      match({ gameId: 'g3', result: { winnerSide: 'tied', formatted: 'AS' } }),
    ];
    const result = computeCupLeaderboard(cup(), matches);
    expect(result.team1Points).toBe(1.5);
    expect(result.team2Points).toBe(1.5);
  });
});

// #1441 (D8): vektbare cup-poeng — win_points/tie_points fra cup-raden i
// stedet for hardkodet 1/½. Default (fraværende felt) = dagens oppførsel.
describe('computeCupLeaderboard — vektede poeng (#1441, D8)', () => {
  it('bruker win_points/tie_points fra cup-raden i stedet for hardkodet 1/½', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', result: { winnerSide: 1, formatted: '3&2' } }),
    ];
    const result = computeCupLeaderboard(cup({ win_points: 5, tie_points: 2 }), matches);
    expect(result.team1Points).toBe(5);
    expect(result.team2Points).toBe(0);
    expect(result.matches[0].pointsTeam1).toBe(5);
  });

  it('delt match betaler tie_points til BEGGE lag (5/2-vekting: 2 + 2, ikke 0,5 + 0,5)', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', result: { winnerSide: 'tied', formatted: 'AS' } }),
    ];
    const result = computeCupLeaderboard(cup({ win_points: 5, tie_points: 2 }), matches);
    expect(result.team1Points).toBe(2);
    expect(result.team2Points).toBe(2);
  });

  it('5/2-eksempelet fra designet: 12 matcher vunnet av lag 1 → maks 60 poeng', () => {
    const matches: CupMatchInput[] = Array.from({ length: 12 }, (_, i) =>
      match({ gameId: `g${i + 1}`, result: { winnerSide: 1, formatted: '3&2' } }),
    );
    const result = computeCupLeaderboard(
      cup({ win_points: 5, tie_points: 2, points_to_win: null }),
      matches,
    );
    expect(result.team1Points).toBe(60);
    expect(result.team2Points).toBe(0);
  });

  it('default win_points/tie_points (felt fraværende) = dagens 1/½-oppførsel', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', result: { winnerSide: 1, formatted: '3&2' } }),
      match({ gameId: 'g2', result: { winnerSide: 'tied', formatted: 'AS' } }),
    ];
    const cupWithoutWeights: TournamentInput = {
      team_1_name: 'Lag Skog',
      team_2_name: 'Lag Sjø',
      points_to_win: 4.5,
      status: 'active',
      winner_team: null,
    };
    const result = computeCupLeaderboard(cupWithoutWeights, matches);
    expect(result.team1Points).toBe(1.5); // 1 (win) + 0.5 (tie)
    expect(result.team2Points).toBe(0.5);
  });
});

// #1441 (D9): manuelle sidepoeng (closest to pin / longest drive). Vinnerens
// lag (fra roster, mappet i F3b) får poengene lagt til cup-totalen direkte.
describe('computeCupLeaderboard — sidepoeng (#1441, D9)', () => {
  it('legger sidepoeng til vinnerens lag-total', () => {
    const awards: CupSideAwardInput[] = [
      { kind: 'ctp', holeNumber: 4, points: 2, winnerTeam: 1 },
    ];
    const result = computeCupLeaderboard(cup({ points_to_win: 4.5 }), [], awards);
    expect(result.team1Points).toBe(2);
    expect(result.team2Points).toBe(0);
  });

  it('sidepoeng til hvert lag akkumuleres uavhengig (ctp 4 + ctp 11 til lag 1, ld 6 til lag 2)', () => {
    const awards: CupSideAwardInput[] = [
      { kind: 'ctp', holeNumber: 4, points: 2, winnerTeam: 1 },
      { kind: 'ctp', holeNumber: 11, points: 2, winnerTeam: 1 },
      { kind: 'ld', holeNumber: 6, points: 3, winnerTeam: 2 },
    ];
    const result = computeCupLeaderboard(cup({ points_to_win: 4.5 }), [], awards);
    expect(result.team1Points).toBe(4);
    expect(result.team2Points).toBe(3);
  });

  it('vinner=null bidrar med 0 til begge lag (arrangør har ikke tastet ennå)', () => {
    const awards: CupSideAwardInput[] = [
      { kind: 'ctp', holeNumber: 4, points: 2, winnerTeam: null },
    ];
    const result = computeCupLeaderboard(cup({ points_to_win: 4.5 }), [], awards);
    expect(result.team1Points).toBe(0);
    expect(result.team2Points).toBe(0);
  });

  it('sidepoeng legges OVENPÅ match-poeng i totalen (5/2-eksempelet: 12 matcher = 60 + 7 sidepoeng)', () => {
    const matches: CupMatchInput[] = Array.from({ length: 12 }, (_, i) =>
      match({ gameId: `g${i + 1}`, result: { winnerSide: 1, formatted: '3&2' } }),
    );
    const awards: CupSideAwardInput[] = [
      { kind: 'ctp', holeNumber: 4, points: 2, winnerTeam: 1 },
      { kind: 'ctp', holeNumber: 11, points: 2, winnerTeam: 1 },
      { kind: 'ld', holeNumber: 6, points: 3, winnerTeam: 1 },
    ];
    const result = computeCupLeaderboard(
      cup({ win_points: 5, tie_points: 2, points_to_win: null }),
      matches,
      awards,
    );
    expect(result.team1Points).toBe(67); // 60 match-poeng + 2 + 2 + 3 sidepoeng
    expect(result.team2Points).toBe(0);
  });

  it('6 matcher og 2 sidepoeng, først til 4,5: 3,5 poeng er ikke nok (#3174)', () => {
    const matches = (['1', '1', '1', 'tied', '2', '2'] as const).map((side, i) =>
      match({
        gameId: `g${i}`,
        result: { winnerSide: side === 'tied' ? 'tied' : side === '1' ? 1 : 2, formatted: '1up' },
      }),
    );
    const award = (winnerTeam: 1 | 2 | null): CupSideAwardInput => ({
      kind: 'ctp',
      holeNumber: 4,
      points: 1,
      winnerTeam,
    });
    const standing = cup({ points_to_win: 4.5 });

    // Et sidepoeng ingen vant, gir ingen poeng og flytter ikke målet.
    const open = computeCupLeaderboard(standing, matches, [award(null), award(null)]);
    expect(open).toMatchObject({ team1Points: 3.5, winner: null, pointsToWin: 4.5 });

    const won = computeCupLeaderboard(standing, matches, [award(1), award(null)]);
    expect(won).toMatchObject({ team1Points: 4.5, winner: 1 });
  });

  it('ingen sidepoeng-argument (bakoverkompatibelt) → oppfører seg som tom liste', () => {
    const matches: CupMatchInput[] = [
      match({ gameId: 'g1', result: { winnerSide: 1, formatted: '3&2' } }),
    ];
    const result = computeCupLeaderboard(cup(), matches);
    expect(result.team1Points).toBe(1);
  });
});

// #1814: en kamp avgjort ved trekk har `status: 'scheduled'` og ingen `result`
// — poengene kommer fra `withdrawal`, utledet av konvoluttregelen. Regelen
// selv er dekket i `cupWithdrawalOutcome.test.ts`; her testes bare at
// aggregatoren teller den riktig.
describe('computeCupLeaderboard — kamper avgjort ved trekk (#1814)', () => {
  const halved = (winnerSide: 'tied' = 'tied') => ({
    outcome: 'halved' as const,
    winnerSide,
    withdrawnSide: 1 as const,
    withdrawnUserIds: ['p1'],
    late: false,
  });
  const walkoverTo = (winnerSide: 1 | 2) => ({
    outcome: 'walkover' as const,
    winnerSide,
    withdrawnSide: (winnerSide === 1 ? 2 : 1) as 1 | 2,
    withdrawnUserIds: ['p1'],
    late: true,
  });

  it('halvert kamp gir tie_points til begge lag, uten at kampen er spilt', () => {
    const r = computeCupLeaderboard(cup(), [
      match({ status: 'scheduled', result: null, withdrawal: halved() }),
    ]);
    expect(r.team1Points).toBe(0.5);
    expect(r.team2Points).toBe(0.5);
    expect(r.matches[0].pointsTeam1).toBe(0.5);
    expect(r.matches[0].pointsTeam2).toBe(0.5);
  });

  it('walkover gir win_points til motstanderlaget og 0 til den trukne siden', () => {
    const r = computeCupLeaderboard(cup(), [
      match({ status: 'scheduled', result: null, withdrawal: walkoverTo(2) }),
    ]);
    expect(r.team1Points).toBe(0);
    expect(r.team2Points).toBe(1);
  });

  it('bruker cupens egne vekter (#1441, D8) også for trekk', () => {
    const weighted = cup({ win_points: 3, tie_points: 1, points_to_win: 6 });
    const halvedResult = computeCupLeaderboard(weighted, [
      match({ status: 'scheduled', result: null, withdrawal: halved() }),
    ]);
    expect(halvedResult.team1Points).toBe(1);
    expect(halvedResult.team2Points).toBe(1);

    const walkoverResult = computeCupLeaderboard(weighted, [
      match({ status: 'scheduled', result: null, withdrawal: walkoverTo(1) }),
    ]);
    expect(walkoverResult.team1Points).toBe(3);
    expect(walkoverResult.team2Points).toBe(0);
  });

  it('teller avgjorte kamper som ferdige i «X av N matcher spilt»', () => {
    const r = computeCupLeaderboard(cup(), [
      match({ gameId: 'g1' }),
      match({ gameId: 'g2', status: 'scheduled', result: null, withdrawal: halved() }),
      match({ gameId: 'g3', status: 'scheduled', result: null }),
    ]);
    expect(r.finishedMatches).toBe(2);
    expect(r.remainingMatches).toBe(1);
  });

  // #3042 K7-12: «Avslutt likevel» ends a match after 3 holes. It is
  // `finished` but has no result and gives no points, so it was never played.
  it('teller ikke en kamp avsluttet uten resultat som spilt', () => {
    const r = computeCupLeaderboard(cup({ status: 'finished', winner_team: 1 }), [
      match({ gameId: 'g1', status: 'scheduled', result: null, withdrawal: walkoverTo(1) }),
      match({ gameId: 'g2', status: 'finished', result: null }),
    ]);
    expect(r.finishedMatches).toBe(1);
    expect(r.remainingMatches).toBe(1);
    expect(r.team1Points).toBe(1);
    expect(r.team2Points).toBe(0);
  });

  it('kan kåre en vinner på poeng som kom fra trekk', () => {
    const r = computeCupLeaderboard(cup({ points_to_win: 1 }), [
      match({ status: 'scheduled', result: null, withdrawal: walkoverTo(2) }),
    ]);
    expect(r.winner).toBe(2);
  });

  it('lar trekket gå foran et gammelt result på samme rad (defensivt)', () => {
    const r = computeCupLeaderboard(cup(), [
      match({
        status: 'scheduled',
        result: { winnerSide: 1, formatted: '3&2' },
        withdrawal: halved(),
      }),
    ]);
    expect(r.team1Points).toBe(0.5);
    expect(r.team2Points).toBe(0.5);
  });
});

// #3174: a cup round can hold matches of different length, so each match can
// be worth its own points. The group's round card holds the strokes and is
// never a match.
describe('computeCupLeaderboard — points per match and the round card (#3174)', () => {
  it('uses the match\'s own points where they are set, else the cup\'s', () => {
    const result = computeCupLeaderboard(cup({ win_points: 5, tie_points: 2 }), [
      match({ gameId: 'egen', winPoints: 2, tiePoints: 1 }),
      match({ gameId: 'cupens', result: { winnerSide: 2, formatted: '1up' } }),
      match({
        gameId: 'egen-delt',
        winPoints: 3,
        tiePoints: 1.5,
        result: { winnerSide: 'tied', formatted: 'AS' },
      }),
      match({ gameId: 'null', winPoints: null, tiePoints: null }),
    ]);
    expect(result.matches.map((m) => [m.gameId, m.pointsTeam1, m.pointsTeam2])).toEqual([
      ['egen', 2, 0],
      ['cupens', 0, 5],
      ['egen-delt', 1.5, 1.5],
      ['null', 5, 0],
    ]);
    expect([result.team1Points, result.team2Points]).toEqual([8.5, 6.5]);
  });

  it('a withdrawal pays the match\'s own points: walkover the win, halved the tie', () => {
    const withdrawn = (winnerSide: 1 | 2 | 'tied') =>
      ({ winnerSide }) as NonNullable<CupMatchInput['withdrawal']>;
    const result = computeCupLeaderboard(cup(), [
      match({
        gameId: 'wo',
        status: 'scheduled',
        result: null,
        winPoints: 3,
        tiePoints: 1.5,
        withdrawal: withdrawn(2),
      }),
      match({
        gameId: 'halvert',
        status: 'scheduled',
        result: null,
        winPoints: 2,
        tiePoints: 1,
        withdrawal: withdrawn('tied'),
      }),
    ]);
    expect([result.team1Points, result.team2Points]).toEqual([1, 4]);
  });

  it('the round card is not a match: no points, no row, no count', () => {
    const result = computeCupLeaderboard(cup(), [
      match({ gameId: 'kort', isRoundCard: true }),
      match({ gameId: 'g1', isRoundCard: false }),
      match({ gameId: 'g2', status: 'active', result: null }),
    ]);
    expect(result.matches.map((m) => m.gameId)).toEqual(['g1', 'g2']);
    expect([result.team1Points, result.finishedMatches, result.remainingMatches]).toEqual([1, 1, 1]);
  });
});
