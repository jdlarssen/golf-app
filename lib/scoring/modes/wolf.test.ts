import { describe, it, expect } from 'vitest';
import { compute } from './wolf';
import {
  wolfPayout,
  wolfStakeForHole,
  type WolfPayout,
} from '../../wolf/wolfPayout';
import { fourPlayers, holeScores, par4Holes } from '../__fixtures__/wolf';
import type {
  ScoringContext,
  ScoringHole,
  ScoringPlayer,
  ScoringHoleScore,
  WolfChoice,
  WolfHoleChoice,
  GameModeConfig,
} from './types';

// -----------------------------------------------------------------------------
// Fikstur-helpers
//
// Wolf krever EKSAKT 4 spillere med team_number 1-4. Vi bygger 18-hulls
// ScoringContexts med par 4, SI = hull-nummer som default. Scores og
// wolfChoices populeres per-test slik at hver test kun setter det
// minimum-strenge feltet den verifiserer. `par4Holes`, `fourPlayers` og
// `holeScores` bor i `../__fixtures__/wolf.ts`, fordi hull-sidens
// innsats-test bruker de samme scenarioene (#2313).
// -----------------------------------------------------------------------------

/**
 * Generisk felt-bygger for n spillere (#465 — Wolf støtter 3–5). Tildeler
 * team_number 1..n i rekkefølge. Brukes av n=3/n=5-testene; n=4-fikstur-en
 * (`fourPlayers`) er bevisst urørt som refaktor-bevis.
 */
function playersN(n: number, handicaps?: number[]): ScoringPlayer[] {
  return Array.from({ length: n }, (_, i) => ({
    userId: `p${i + 1}`,
    teamNumber: i + 1,
    flightNumber: i + 1,
    courseHandicap: handicaps?.[i] ?? 0,
  }));
}

function makeCtx(opts: {
  players?: ScoringPlayer[];
  holes?: ScoringHole[];
  scores?: ScoringHoleScore[];
  wolfChoices?: WolfHoleChoice[];
  scoring?: 'gross' | 'net';
  /** #2314: nye spill stemples med catch-up-regelen. */
  wolfRotation?: 'catch_up';
}): ScoringContext {
  const mode_config: GameModeConfig = {
    kind: 'wolf',
    team_size: 1,
    teams_count: 4,
    wolf_scoring: opts.scoring ?? 'gross',
    ...(opts.wolfRotation ? { wolf_rotation: opts.wolfRotation } : {}),
  };
  return {
    game: {
      id: 'g-wolf',
      game_mode: 'wolf',
      mode_config,
    },
    players: opts.players ?? fourPlayers(),
    holes: opts.holes ?? par4Holes(18),
    scores: opts.scores ?? [],
    wolfChoices: opts.wolfChoices ?? [],
  };
}

/**
 * Plukker total-poeng for en spiller fra resultatet. Returnerer 0 hvis
 * spilleren ikke fins (test-bug-detektor er ok her — assertion vil
 * uansett feile).
 */
function totalsByPlayer(result: ReturnType<typeof compute>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of result.players) {
    out[p.userId] = p.totalPoints;
  }
  return out;
}

// -----------------------------------------------------------------------------
// Tester
// -----------------------------------------------------------------------------

describe('wolf — basic shape', () => {
  it('returnerer kind: "wolf" og 4 spillere', () => {
    const result = compute(makeCtx({}));
    expect(result.kind).toBe('wolf');
    expect(result.players).toHaveLength(4);
    expect(result.rotation).toBe('random_with_trailing');
  });

  it('eksponerer scoring-feltet fra mode_config', () => {
    expect(compute(makeCtx({ scoring: 'gross' })).scoring).toBe('gross');
    expect(compute(makeCtx({ scoring: 'net' })).scoring).toBe('net');
  });

  it('inkluderer 18 hull-rader i resultatet', () => {
    const result = compute(makeCtx({}));
    expect(result.holes).toHaveLength(18);
    expect(result.holes[0].holeNumber).toBe(1);
    expect(result.holes[17].holeNumber).toBe(18);
  });

  it('alle spillere starter på 0 poeng når ingen choices/scores er gitt', () => {
    const result = compute(makeCtx({}));
    for (const p of result.players) {
      expect(p.totalPoints).toBe(0);
    }
  });
});

describe('wolf — rotation hull 1-16', () => {
  // Hull 1: team 1, Hull 2: team 2, Hull 3: team 3, Hull 4: team 4,
  // Hull 5: team 1, Hull 6: team 2, ... osv. (linear (h-1) % 4 + 1)
  it.each([
    [1, 'p1'],
    [2, 'p2'],
    [3, 'p3'],
    [4, 'p4'],
    [5, 'p1'],
    [6, 'p2'],
    [7, 'p3'],
    [8, 'p4'],
    [13, 'p1'],
    [16, 'p4'],
  ])('hull %d har wolf %s (lineær rotasjon)', (holeNumber, expectedWolf) => {
    const result = compute(makeCtx({}));
    expect(result.holes[holeNumber - 1].wolfUserId).toBe(expectedWolf);
  });

  it('respekterer team_number selv når spillerne er i annen array-rekkefølge', () => {
    // Reverser players-array — wolf skal fortsatt bestemmes av team_number,
    // ikke array-indeks.
    const players: ScoringPlayer[] = [
      { userId: 'p4', teamNumber: 4, flightNumber: 4, courseHandicap: 0 },
      { userId: 'p3', teamNumber: 3, flightNumber: 3, courseHandicap: 0 },
      { userId: 'p2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
      { userId: 'p1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
    ];
    const result = compute(makeCtx({ players }));
    expect(result.holes[0].wolfUserId).toBe('p1');
    expect(result.holes[3].wolfUserId).toBe('p4');
  });
});

describe('wolf — point matrix (partner)', () => {
  // Partner-modus: 2v2. Stake=1 (base, ingen carry-over fra forrige hull).
  // P1 er wolf på hull 1 (team_number 1). Vi varierer choice + score-utfall.

  it.each([
    {
      desc: 'partner + wolf-side wins → +2 til wolf + partner',
      wolfScore: 3,
      partnerScore: 4,
      opp1Score: 5,
      opp2Score: 5,
      expected: { p1: 2, p2: 2, p3: 0, p4: 0 },
    },
    {
      desc: 'partner + opp-side wins → +1 til hver opp',
      wolfScore: 5,
      partnerScore: 5,
      opp1Score: 3,
      opp2Score: 4,
      expected: { p1: 0, p2: 0, p3: 1, p4: 1 },
    },
    {
      desc: 'partner + tied → 0 til alle',
      wolfScore: 4,
      partnerScore: 5,
      opp1Score: 4,
      opp2Score: 6,
      expected: { p1: 0, p2: 0, p3: 0, p4: 0 },
    },
  ])('$desc', ({ wolfScore, partnerScore, opp1Score, opp2Score, expected }) => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, {
          p1: wolfScore,
          p2: partnerScore,
          p3: opp1Score,
          p4: opp2Score,
        }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
        ],
      }),
    );
    expect(totalsByPlayer(result)).toEqual(expected);
  });
});

describe('wolf — point matrix (lone)', () => {
  it.each([
    {
      desc: 'lone + wolf wins → +4 til wolf alene',
      wolfScore: 3,
      opp1: 4,
      opp2: 4,
      opp3: 5,
      expected: { p1: 4, p2: 0, p3: 0, p4: 0 },
    },
    {
      desc: 'lone + opp wins → +1 til hver av 3 opp',
      wolfScore: 6,
      opp1: 3,
      opp2: 4,
      opp3: 5,
      expected: { p1: 0, p2: 1, p3: 1, p4: 1 },
    },
    {
      desc: 'lone + tied (wolf matcher beste opp) → 0 til alle',
      wolfScore: 3,
      opp1: 3,
      opp2: 4,
      opp3: 5,
      expected: { p1: 0, p2: 0, p3: 0, p4: 0 },
    },
  ])('$desc', ({ wolfScore, opp1, opp2, opp3, expected }) => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: wolfScore, p2: opp1, p3: opp2, p4: opp3 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(totalsByPlayer(result)).toEqual(expected);
  });
});

describe('wolf — point matrix (blind)', () => {
  it.each([
    {
      desc: 'blind + wolf wins → +6 til wolf alene',
      wolfScore: 3,
      opp1: 4,
      opp2: 4,
      opp3: 5,
      expected: { p1: 6, p2: 0, p3: 0, p4: 0 },
    },
    {
      desc: 'blind + opp wins → +2 til hver av 3 opp',
      wolfScore: 6,
      opp1: 3,
      opp2: 4,
      opp3: 5,
      expected: { p1: 0, p2: 2, p3: 2, p4: 2 },
    },
    {
      desc: 'blind + tied → 0 til alle',
      wolfScore: 4,
      opp1: 4,
      opp2: 5,
      opp3: 6,
      expected: { p1: 0, p2: 0, p3: 0, p4: 0 },
    },
  ])('$desc', ({ wolfScore, opp1, opp2, opp3, expected }) => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: wolfScore, p2: opp1, p3: opp2, p4: opp3 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'blind', partnerUserId: null },
        ],
      }),
    );
    expect(totalsByPlayer(result)).toEqual(expected);
  });
});

describe('wolf — stake & carry-over', () => {
  it('tied hull øker stake til neste hull (1 → 2)', () => {
    // Hull 1: tied (stake=1). Hull 2: lone-win → stake=2 til wolf.
    // P1 er wolf hull 1, P2 er wolf hull 2.
    const scores = [
      ...holeScores(1, { p1: 4, p2: 4, p3: 4, p4: 4 }), // alle tied
      ...holeScores(2, { p1: 5, p2: 3, p3: 4, p4: 5 }), // p2 (lone) vinner
    ];
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores,
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
          { holeNumber: 2, wolfUserId: 'p2', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    // Hull 1 tied: 0 poeng. Stake bæres til hull 2 = 2.
    // Hull 2 lone-win: 4 × 2 = 8 til p2.
    expect(result.holes[0].stake).toBe(1);
    expect(result.holes[1].stake).toBe(2);
    expect(totalsByPlayer(result)).toEqual({ p1: 0, p2: 8, p3: 0, p4: 0 });
  });

  it('flere tied hull på rad: stake = 3 ved tredje hull, reset til 1 etterpå', () => {
    // Hull 1, 2 tied (stake 1, 2). Hull 3 avgjort på stake 3.
    // Hull 4: ny base stake = 1.
    const scores = [
      ...holeScores(1, { p1: 4, p2: 4, p3: 4, p4: 4 }),
      ...holeScores(2, { p1: 4, p2: 4, p3: 4, p4: 4 }),
      ...holeScores(3, { p1: 4, p2: 4, p3: 4, p4: 4 }),
      ...holeScores(4, { p1: 4, p2: 4, p3: 3, p4: 5 }),
    ];
    // Hull 4: p4 er wolf (team_number 4), velger lone, p3 vinner.
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores,
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
          { holeNumber: 2, wolfUserId: 'p2', choice: 'partner', partnerUserId: 'p3' },
          { holeNumber: 3, wolfUserId: 'p3', choice: 'partner', partnerUserId: 'p4' },
          { holeNumber: 4, wolfUserId: 'p4', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[0].stake).toBe(1);
    expect(result.holes[1].stake).toBe(2);
    expect(result.holes[2].stake).toBe(3);
    expect(result.holes[3].stake).toBe(4);
    // Hull 4: opp-side wins (p3 = 3, p4 = 4). Lone + opp-wins → +1×stake = 4
    // til hver av p1, p2, p3.
    expect(totalsByPlayer(result)).toEqual({ p1: 4, p2: 4, p3: 4, p4: 0 });
  });

  it('avgjort hull resetter stake til 1 for neste', () => {
    const scores = [
      ...holeScores(1, { p1: 3, p2: 4, p3: 5, p4: 5 }), // p1 partner-win
      ...holeScores(2, { p1: 5, p2: 5, p3: 5, p4: 5 }), // tied
      ...holeScores(3, { p1: 5, p2: 5, p3: 3, p4: 5 }), // p3 lone-win
    ];
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores,
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
          { holeNumber: 2, wolfUserId: 'p2', choice: 'partner', partnerUserId: 'p1' },
          { holeNumber: 3, wolfUserId: 'p3', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    // Hull 1 stake 1, hull 2 stake 1 (reset etter avgjort hull 1),
    // hull 3 stake 2 (carry fra tied hull 2)
    expect(result.holes[0].stake).toBe(1);
    expect(result.holes[1].stake).toBe(1);
    expect(result.holes[2].stake).toBe(2);
    // Hull 1: partner-win → +2 til p1, p2.
    // Hull 3: lone-win på stake 2 → +4×2 = 8 til p3.
    expect(totalsByPlayer(result)).toEqual({ p1: 2, p2: 2, p3: 8, p4: 0 });
  });

  it('pending hull bevarer stake uendret (verken øker eller resetter)', () => {
    // Hull 1: tied (stake → 2). Hull 2: pending (stake bevart 2).
    // Hull 3: avgjort på stake 2.
    const scores = [
      ...holeScores(1, { p1: 4, p2: 4, p3: 4, p4: 4 }),
      // hull 2: ingen scores, ingen choice → pending
      ...holeScores(3, { p1: 5, p2: 5, p3: 3, p4: 5 }),
    ];
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores,
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
          // ingen choice for hull 2
          { holeNumber: 3, wolfUserId: 'p3', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[1].stake).toBe(2); // pending bevart
    expect(result.holes[1].outcome).toBe('pending');
    expect(result.holes[2].stake).toBe(2); // fortsatt 2 ved hull 3
    // Hull 3: lone-win stake 2 → +4×2 = 8 til p3.
    expect(totalsByPlayer(result)).toEqual({ p1: 0, p2: 0, p3: 8, p4: 0 });
  });
});

describe('wolf — gross vs net', () => {
  it('gross-modus ignorerer HCP-strokes', () => {
    // P1 har hcp 18 (= 1 stroke per hull). I gross-modus skal det ikke
    // påvirke score-sammenligningen.
    const players = fourPlayers({ handicaps: [18, 0, 0, 0] });
    const result = compute(
      makeCtx({
        players,
        scoring: 'gross',
        scores: holeScores(1, { p1: 5, p2: 4, p3: 4, p4: 5 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    // Gross: wolf=5, opp-best=4 → opp wins. +1 til p2, p3, p4.
    expect(totalsByPlayer(result)).toEqual({ p1: 0, p2: 1, p3: 1, p4: 1 });
  });

  it('net-modus applikerer HCP-strokes per SI', () => {
    // P1 har hcp 18 (= 1 stroke på hvert hull). På hull 1 (SI=1) får P1 1 stroke.
    // P1 gross 5 → net 4. Resten: gross = net 4.
    // → alle på 4 netto, tied. 0 poeng.
    const players = fourPlayers({ handicaps: [18, 0, 0, 0] });
    const result = compute(
      makeCtx({
        players,
        scoring: 'net',
        scores: holeScores(1, { p1: 5, p2: 4, p3: 4, p4: 4 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[0].outcome).toBe('tied');
    expect(totalsByPlayer(result)).toEqual({ p1: 0, p2: 0, p3: 0, p4: 0 });
  });

  it('net-modus: hcp 18 gir wolf netto-vinst på SI=1', () => {
    // P1 hcp 18: 1 stroke på SI=1 (hull 1). Gross 4 → net 3.
    // Andre: gross 4 → net 4. P1 vinner alene → +4.
    const players = fourPlayers({ handicaps: [18, 0, 0, 0] });
    const result = compute(
      makeCtx({
        players,
        scoring: 'net',
        scores: holeScores(1, { p1: 4, p2: 4, p3: 4, p4: 4 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[0].outcome).toBe('wolf_side_wins');
    expect(totalsByPlayer(result)).toEqual({ p1: 4, p2: 0, p3: 0, p4: 0 });
  });
});

describe('wolf — trailing-wolf hull 17-18', () => {
  it('hull 17: wolf er spilleren med lavest total etter hull 16', () => {
    // Setup: p4 vinner et lone på hull 4 (+4) — er nå leder.
    // p3 vinner et partner med p4 på hull 3 — begge får +2.
    // p2 ingen poeng. p1 ingen poeng.
    // Etter hull 16: p4=4, p3=2, p2=0, p1=0.
    // Lavest total: p1 og p2 (begge 0). Tiebreak team_number ASC → p1 vinner.
    // P1 skal være wolf på hull 17.
    const scores = [
      ...holeScores(3, { p1: 5, p2: 5, p3: 3, p4: 3 }), // p3 wolf, partner p4 vinner
      ...holeScores(4, { p1: 5, p2: 5, p3: 5, p4: 3 }), // p4 wolf, lone, vinner
    ];
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores,
        wolfChoices: [
          { holeNumber: 3, wolfUserId: 'p3', choice: 'partner', partnerUserId: 'p4' },
          { holeNumber: 4, wolfUserId: 'p4', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[16].wolfUserId).toBe('p1');
  });

  it('hull 17: trailing-tiebreak går på team_number ASC når flere spillere er likt lavest', () => {
    // Ingen poeng for noen → alle 4 på 0. Tiebreak: lavest team_number = p1.
    const result = compute(makeCtx({}));
    expect(result.holes[16].wolfUserId).toBe('p1');
  });

  it('hull 18: tail-wolf basert på totalen ETTER hull 17 (ny situasjon)', () => {
    // Hull 17: P1 er trailing wolf (alle tied på 0). P1 velger lone, vinner +4.
    // Etter hull 17: P1=4, andre=0. Lavest = P2, P3, P4 (tied på 0).
    // Tiebreak team_number ASC → P2 wolf på hull 18.
    const scores = [
      ...holeScores(17, { p1: 3, p2: 4, p3: 5, p4: 5 }),
    ];
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores,
        wolfChoices: [
          { holeNumber: 17, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[16].wolfUserId).toBe('p1');
    expect(result.holes[17].wolfUserId).toBe('p2');
  });

  it('wolfChoices.wolfUserId overstyrer rotasjon når satt eksplisitt', () => {
    // Hvis admin/UI har lagret en eksplisitt wolfUserId, bruk den uavhengig
    // av rotasjons-regelen. (Sikrer at modulen leser kanonisk kilde.)
    const result = compute(
      makeCtx({
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p3', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[0].wolfUserId).toBe('p3');
  });
});

describe('wolf — pending & incomplete', () => {
  it('hull uten choice = pending, ingen poeng, stake bevart', () => {
    const result = compute(
      makeCtx({
        scores: holeScores(1, { p1: 3, p2: 4, p3: 5, p4: 5 }),
        // ingen wolfChoices
      }),
    );
    expect(result.holes[0].outcome).toBe('pending');
    expect(result.holes[0].choice).toBeNull();
    expect(result.holes[0].partnerUserId).toBeNull();
    expect(totalsByPlayer(result)).toEqual({ p1: 0, p2: 0, p3: 0, p4: 0 });
  });

  it('partner-modus: wolf har null gross → outcome pending', () => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: null, p2: 4, p3: 4, p4: 5 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
        ],
      }),
    );
    expect(result.holes[0].outcome).toBe('pending');
    expect(totalsByPlayer(result).p2).toBe(0);
  });

  it('lone-modus: en av opp-spillerne har null gross → outcome pending', () => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: 3, p2: 4, p3: null, p4: 5 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[0].outcome).toBe('pending');
  });

  it('pending hull har isContributor=false og side=null for alle spillere', () => {
    const result = compute(makeCtx({}));
    for (const cell of result.holes[0].players) {
      expect(cell.isContributor).toBe(false);
      expect(cell.side).toBeNull();
    }
  });
});

describe('wolf — isContributor & side', () => {
  it('partner-modus: begge wolf-side er contributors ved tie innen siden', () => {
    // Wolf=3, partner=3 (tied lavest på wolf-siden), opp=4, opp=5.
    // wolf-side wins. Begge p1 og p2 har best score på sin side.
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: 3, p2: 3, p3: 4, p4: 5 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
        ],
      }),
    );
    const cells = Object.fromEntries(
      result.holes[0].players.map((c) => [c.userId, c]),
    );
    expect(cells.p1.isContributor).toBe(true);
    expect(cells.p2.isContributor).toBe(true);
    expect(cells.p1.side).toBe('wolf');
    expect(cells.p2.side).toBe('wolf');
    expect(cells.p3.side).toBe('opp');
    expect(cells.p4.side).toBe('opp');
  });

  it('partner-modus: kun spilleren med best score på sin side er contributor', () => {
    // Wolf=4, partner=5, opp=3, opp=5. Wolf-best=4 (p1 alene). Opp-best=3 (p3).
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: 4, p2: 5, p3: 3, p4: 5 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
        ],
      }),
    );
    const cells = Object.fromEntries(
      result.holes[0].players.map((c) => [c.userId, c]),
    );
    expect(cells.p1.isContributor).toBe(true);
    expect(cells.p2.isContributor).toBe(false);
    expect(cells.p3.isContributor).toBe(true);
    expect(cells.p4.isContributor).toBe(false);
  });

  it('lone-modus: wolf er contributor hvis hullet er scorable', () => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: 3, p2: 4, p3: 5, p4: 6 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    const cells = Object.fromEntries(
      result.holes[0].players.map((c) => [c.userId, c]),
    );
    expect(cells.p1.isContributor).toBe(true);
    expect(cells.p1.side).toBe('wolf');
    expect(cells.p2.side).toBe('opp');
    expect(cells.p3.side).toBe('opp');
    expect(cells.p4.side).toBe('opp');
    // Kun den ene opp-spilleren med best score er contributor.
    expect(cells.p2.isContributor).toBe(true);
    expect(cells.p3.isContributor).toBe(false);
    expect(cells.p4.isContributor).toBe(false);
  });
});

describe('wolf — stats: blindWolfWins & wolfHolesPlayed', () => {
  it('blindWolfWins inkrementeres KUN ved blind+win', () => {
    const scores = [
      ...holeScores(1, { p1: 3, p2: 5, p3: 5, p4: 5 }), // p1 blind, vinner
      ...holeScores(2, { p1: 5, p2: 3, p3: 4, p4: 5 }), // p2 blind, vinner
      ...holeScores(3, { p1: 5, p2: 5, p3: 3, p4: 5 }), // p3 lone, vinner (ikke blind)
      ...holeScores(4, { p1: 5, p2: 5, p3: 5, p4: 6 }), // p4 blind, taper
    ];
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores,
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'blind', partnerUserId: null },
          { holeNumber: 2, wolfUserId: 'p2', choice: 'blind', partnerUserId: null },
          { holeNumber: 3, wolfUserId: 'p3', choice: 'lone', partnerUserId: null },
          { holeNumber: 4, wolfUserId: 'p4', choice: 'blind', partnerUserId: null },
        ],
      }),
    );
    const stats = Object.fromEntries(
      result.players.map((p) => [p.userId, p.blindWolfWins]),
    );
    expect(stats).toEqual({ p1: 1, p2: 1, p3: 0, p4: 0 });
  });

  it('wolfHolesPlayed counts no hole before anyone has played it', () => {
    // Nothing scored: the rotation has a wolf on every hole, but none of
    // them is played yet, so nobody has a played wolf hole.
    const result = compute(makeCtx({}));
    const stats = Object.fromEntries(
      result.players.map((p) => [p.userId, p.wolfHolesPlayed]),
    );
    expect(stats).toEqual({ p1: 0, p2: 0, p3: 0, p4: 0 });
  });

  it('wolfHolesPlayed counts a hole every player has a score on, whatever the outcome', () => {
    // Hole 1: p1 wolf, lone, wins. Hole 2: p2 wolf, tied. Hole 3: p3 wolf,
    // every player scored but no choice was saved — still a played hole.
    // Hole 4: p4 wolf, one score missing — not played yet.
    const scores = [
      ...holeScores(1, { p1: 3, p2: 4, p3: 5, p4: 5 }),
      ...holeScores(2, { p1: 4, p2: 4, p3: 4, p4: 4 }),
      ...holeScores(3, { p1: 4, p2: 5, p3: 4, p4: 5 }),
      ...holeScores(4, { p1: 4, p2: 5, p3: 4, p4: null }),
    ];
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores,
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
          { holeNumber: 2, wolfUserId: 'p2', choice: 'partner', partnerUserId: 'p3' },
          { holeNumber: 4, wolfUserId: 'p4', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    const stats = Object.fromEntries(
      result.players.map((p) => [p.userId, p.wolfHolesPlayed]),
    );
    expect(stats).toEqual({ p1: 1, p2: 1, p3: 1, p4: 0 });
  });

  it('wolfHolesPlayed: a played trailing hole counts for the trailing wolf', () => {
    // Hole 17: P1 trailing wolf (all on 0, team_number ASC), lone, wins +4.
    // Hole 18 (P2 trailing wolf) is not played yet and does not count.
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(17, { p1: 3, p2: 4, p3: 5, p4: 5 }),
        wolfChoices: [
          { holeNumber: 17, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    const stats = Object.fromEntries(
      result.players.map((p) => [p.userId, p.wolfHolesPlayed]),
    );
    expect(stats).toEqual({ p1: 1, p2: 0, p3: 0, p4: 0 });
  });
});

describe('wolf — ranking & tiebreak', () => {
  it('sorterer på totalPoints DESC', () => {
    // P1 = 2, P2 = 4, P3 = 0, P4 = 1
    const scores = [
      ...holeScores(1, { p1: 3, p2: 4, p3: 5, p4: 5 }), // p1 partner-win med p2: +2 begge → p1=2, p2=2
      ...holeScores(2, { p1: 5, p2: 3, p3: 4, p4: 5 }), // p2 lone-win: +4 → p2=6 totalt
      ...holeScores(3, { p1: 5, p2: 5, p3: 5, p4: 3 }), // p3 wolf, lone, vinner ikke siden p4=3 = p3 men opp-best…
    ];
    // Forenkler: bare to scoring-hull
    const scoresSimplified = [
      ...holeScores(1, { p1: 3, p2: 4, p3: 5, p4: 5 }),
      ...holeScores(2, { p1: 5, p2: 3, p3: 4, p4: 5 }),
    ];
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: scoresSimplified,
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
          { holeNumber: 2, wolfUserId: 'p2', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    // p2=2+4=6, p1=2, p3=0, p4=0
    expect(result.players[0].userId).toBe('p2');
    expect(result.players[0].rank).toBe(1);
    expect(result.players[1].userId).toBe('p1');
    expect(result.players[1].rank).toBe(2);
    // ignore for brevity p3 vs p4 tied
    void scores;
  });

  it('tiebreak: lik total → team_number ASC', () => {
    // Ingen poeng for noen → alle 0.
    const result = compute(makeCtx({}));
    // Sortering team_number ASC → p1, p2, p3, p4.
    expect(result.players.map((p) => p.userId)).toEqual(['p1', 'p2', 'p3', 'p4']);
    // tiedWith inneholder de andre 3.
    expect(result.players[0].tiedWith.sort()).toEqual(['p2', 'p3', 'p4']);
    expect(result.players[0].rank).toBe(1);
    expect(result.players[1].rank).toBe(1);
    expect(result.players[2].rank).toBe(1);
    expect(result.players[3].rank).toBe(1);
  });

  it('tiedWith er tom array når spilleren har unik total', () => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: 3, p2: 5, p3: 5, p4: 5 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    // p1 = 4, andre = 0
    const p1 = result.players.find((p) => p.userId === 'p1')!;
    expect(p1.tiedWith).toEqual([]);
    expect(p1.totalPoints).toBe(4);
    expect(p1.rank).toBe(1);
  });
});

describe('wolf — innsats etter delt hull, rekkefølge og plass', () => {
  // Hull 1 delt (innsats 2). Hull 2: p2 med p3 som partner taper, så p1 og p4 får 1 × 2.
  // Hull 3: p3 alene vinner på innsats 1 igjen: 4 × 1.
  const scores = [
    ...holeScores(1, { p1: 4, p2: 4, p3: 4, p4: 4 }),
    ...holeScores(2, { p1: 3, p2: 4, p3: 4, p4: 5 }),
    ...holeScores(3, { p1: 5, p2: 5, p3: 3, p4: 5 }),
  ];
  const wolfChoices: WolfHoleChoice[] = [
    { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
    { holeNumber: 2, wolfUserId: 'p2', choice: 'partner', partnerUserId: 'p3' },
    { holeNumber: 3, wolfUserId: 'p3', choice: 'lone', partnerUserId: null },
  ];

  it('motsiden vinner etter et delt hull: 1 × innsats 2, og innsatsen er 1 igjen etterpå', () => {
    const result = compute(makeCtx({ scores, wolfChoices, holes: par4Holes(3) }));
    expect(result.holes.map((h) => h.stake)).toEqual([1, 2, 1]);
    expect(totalsByPlayer(result)).toEqual({ p1: 2, p2: 0, p3: 4, p4: 2 });
  });

  it('blind ulv som taper etter et delt hull: motsiden får 2 × innsats 2', () => {
    const result = compute(
      makeCtx({
        holes: par4Holes(2),
        scores: [
          ...holeScores(1, { p1: 4, p2: 4, p3: 4, p4: 4 }),
          ...holeScores(2, { p1: 3, p2: 4, p3: 5, p4: 5 }),
        ],
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
          { holeNumber: 2, wolfUserId: 'p2', choice: 'blind', partnerUserId: null },
        ],
      }),
    );
    expect(totalsByPlayer(result)).toEqual({ p1: 4, p2: 0, p3: 4, p4: 4 });
  });

  it('hull i omvendt rekkefølge gir samme resultat', () => {
    const sorted = compute(makeCtx({ scores, wolfChoices, holes: par4Holes(3) }));
    const reversed = compute(makeCtx({ scores, wolfChoices, holes: par4Holes(3).reverse() }));
    expect(reversed).toEqual(sorted);
  });

  it.each([
    { order: 'baklengs', players: fourPlayers().reverse() },
    { order: 'i plassrekkefølge', players: fourPlayers() },
  ])('lik total: flest poeng på siste ulvehull først, så plassnummer; spillerne kommer $order', ({ players }) => {
    // p3 alene vinner hull 1 (4). p1 med p2 vinner hull 2, p2 med p1 hull 3: alle tre på 4.
    // Siste ulvehull: p3 4, p1 2, p2 2.
    const result = compute(
      makeCtx({
        players,
        holes: par4Holes(3),
        scores: [
          ...holeScores(1, { p1: 5, p2: 5, p3: 3, p4: 5 }),
          ...holeScores(2, { p1: 3, p2: 4, p3: 5, p4: 5 }),
          ...holeScores(3, { p1: 4, p2: 3, p3: 5, p4: 5 }),
        ],
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p3', choice: 'lone', partnerUserId: null },
          { holeNumber: 2, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
          { holeNumber: 3, wolfUserId: 'p2', choice: 'partner', partnerUserId: 'p1' },
        ],
      }),
    );
    expect(result.players.map((p) => [p.userId, p.totalPoints, p.rank, p.tiedWith])).toEqual([
      ['p3', 4, 1, []],
      ['p1', 4, 2, ['p2']],
      ['p2', 4, 2, ['p1']],
      ['p4', 0, 4, []],
    ]);
  });

  it('en ulv som tapte, og en spiller som aldri var ulv, står likt med 0 fra siste ulvehull', () => {
    // Fem spillere, fire hull. p1 alene taper, p2+p3 og p3+p2 vinner, p4+p5 taper. p5 er aldri ulv.
    const result = compute(
      makeCtx({
        players: playersN(5),
        holes: par4Holes(4),
        scores: [
          ...holeScores(1, { p1: 5, p2: 4, p3: 4, p4: 4, p5: 4 }),
          ...holeScores(2, { p1: 5, p2: 3, p3: 4, p4: 5, p5: 5 }),
          ...holeScores(3, { p1: 5, p2: 4, p3: 3, p4: 5, p5: 5 }),
          ...holeScores(4, { p1: 3, p2: 4, p3: 4, p4: 5, p5: 5 }),
        ],
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
          { holeNumber: 2, wolfUserId: 'p2', choice: 'partner', partnerUserId: 'p3' },
          { holeNumber: 3, wolfUserId: 'p3', choice: 'partner', partnerUserId: 'p2' },
          { holeNumber: 4, wolfUserId: 'p4', choice: 'partner', partnerUserId: 'p5' },
        ],
      }),
    );
    expect(result.players.map((p) => [p.userId, p.totalPoints, p.rank])).toEqual([
      ['p2', 6, 1],
      ['p3', 6, 1],
      ['p1', 1, 3],
      ['p4', 1, 3],
      ['p5', 1, 3],
    ]);
  });

  it('et hull uten ulv (ingen på plassen) gir en ventende rad uten catch-up og uten bidragsytere', () => {
    const players = fourPlayers().slice(1); // plass 2, 3 og 4: ingen har plass 1
    const result = compute(makeCtx({ players, holes: par4Holes(1), scores: holeScores(1, { p2: 4, p3: 4, p4: 4 }) }));
    const row = result.holes[0];
    expect([row.wolfUserId, row.catchUp, row.players.map((c) => c.isContributor)]).toEqual(['', false, [false, false, false]]);
  });
});

describe('wolf — outcome on hole row', () => {
  it('outcome reflekterer wolf_side_wins når wolf-side har best score', () => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: 3, p2: 5, p3: 5, p4: 5 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[0].outcome).toBe('wolf_side_wins');
  });

  it('outcome reflekterer opp_side_wins når opp-side vinner', () => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: 5, p2: 3, p3: 4, p4: 5 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[0].outcome).toBe('opp_side_wins');
  });

  it('outcome=tied når beste score på begge sider er likt', () => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: 4, p2: 5, p3: 4, p4: 6 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[0].outcome).toBe('tied');
  });

  it('pointsByPlayer er tom (0 for alle) når outcome=tied', () => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: holeScores(1, { p1: 4, p2: 5, p3: 4, p4: 6 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    const points = result.holes[0].pointsByPlayer;
    expect(points.p1 ?? 0).toBe(0);
    expect(points.p2 ?? 0).toBe(0);
    expect(points.p3 ?? 0).toBe(0);
    expect(points.p4 ?? 0).toBe(0);
  });
});

// =============================================================================
// #465 — Wolf støtter 3–5 spillere
//
// Generaliseringen: R = floor(18/n)*n er største multiplum av n ≤ 18.
//   - Hull 1..R: rotasjon (slot = ((hull-1) % n) + 1).
//   - Hull R+1..18: trailing-wolf (lavest total, tiebreak team_number ASC).
// Scoring-økonomi: lone-gevinst = n, blind = n+2. Partner (2 hver) og
// motstander-utdeling (1, eller 2 for blind) er per-person-faste.
// =============================================================================

describe('wolf — 3 spillere (#465)', () => {
  it('basic shape: 3 spillere i resultatet', () => {
    const result = compute(makeCtx({ players: playersN(3) }));
    expect(result.kind).toBe('wolf');
    expect(result.players).toHaveLength(3);
  });

  // n=3 → R=18: HELE runden er rotasjon, ingen trailing-segment.
  it.each([
    [1, 'p1'],
    [2, 'p2'],
    [3, 'p3'],
    [4, 'p1'],
    [16, 'p1'],
    [17, 'p2'],
    [18, 'p3'],
  ])('hull %d har wolf %s (rotasjon hele runden, R=18)', (hole, expected) => {
    const result = compute(makeCtx({ players: playersN(3) }));
    expect(result.holes[hole - 1].wolfUserId).toBe(expected);
  });

  it('hull 17/18 følger rotasjon, IKKE trailing (n=3 har ingen trailing)', () => {
    // p2 vinner lone på hull 2 (p2 er wolf hull 2) → p2 leder med 3.
    // Hvis trailing gjaldt hull 17 ville lavest (p1) blitt wolf — men
    // rotasjon gir p2. Assert p2 → beviser at trailing ikke trigges.
    const result = compute(
      makeCtx({
        players: playersN(3),
        scoring: 'gross',
        scores: holeScores(2, { p1: 4, p2: 3, p3: 5 }),
        wolfChoices: [
          { holeNumber: 2, wolfUserId: 'p2', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[16].wolfUserId).toBe('p2'); // rotasjon, ikke trailing
    expect(result.holes[17].wolfUserId).toBe('p3');
  });

  it.each([
    {
      desc: 'lone + wolf wins → +3 (= n) til wolf',
      choice: 'lone' as const,
      scores: { p1: 3, p2: 4, p3: 5 },
      expected: { p1: 3, p2: 0, p3: 0 },
    },
    {
      desc: 'lone + opp wins → +1 til hver av 2 opp',
      choice: 'lone' as const,
      scores: { p1: 6, p2: 3, p3: 5 },
      expected: { p1: 0, p2: 1, p3: 1 },
    },
    {
      desc: 'blind + wolf wins → +5 (= n+2) til wolf',
      choice: 'blind' as const,
      scores: { p1: 3, p2: 4, p3: 5 },
      expected: { p1: 5, p2: 0, p3: 0 },
    },
    {
      desc: 'blind + opp wins → +2 til hver av 2 opp',
      choice: 'blind' as const,
      scores: { p1: 6, p2: 3, p3: 5 },
      expected: { p1: 0, p2: 2, p3: 2 },
    },
  ])('$desc', ({ choice, scores, expected }) => {
    const result = compute(
      makeCtx({
        players: playersN(3),
        scoring: 'gross',
        scores: holeScores(1, scores),
        wolfChoices: [{ holeNumber: 1, wolfUserId: 'p1', choice, partnerUserId: null }],
      }),
    );
    expect(totalsByPlayer(result)).toEqual(expected);
  });

  it('partner: wolf+partner (2) mot 1 motstander', () => {
    // wolf-win → +2 til p1, p2. (p3 er eneste motstander.)
    const win = compute(
      makeCtx({
        players: playersN(3),
        scoring: 'gross',
        scores: holeScores(1, { p1: 3, p2: 4, p3: 5 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
        ],
      }),
    );
    expect(totalsByPlayer(win)).toEqual({ p1: 2, p2: 2, p3: 0 });

    // opp-win → +1 til den ene motstanderen.
    const lose = compute(
      makeCtx({
        players: playersN(3),
        scoring: 'gross',
        scores: holeScores(1, { p1: 5, p2: 5, p3: 3 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
        ],
      }),
    );
    expect(totalsByPlayer(lose)).toEqual({ p1: 0, p2: 0, p3: 1 });
  });
});

describe('wolf — 5 spillere (#465)', () => {
  it('basic shape: 5 spillere i resultatet', () => {
    const result = compute(makeCtx({ players: playersN(5) }));
    expect(result.players).toHaveLength(5);
  });

  // n=5 → R=15: hull 1-15 rotasjon, hull 16-18 trailing.
  it.each([
    [1, 'p1'],
    [5, 'p5'],
    [6, 'p1'],
    [15, 'p5'],
  ])('hull %d har wolf %s (rotasjon 1-15)', (hole, expected) => {
    const result = compute(makeCtx({ players: playersN(5) }));
    expect(result.holes[hole - 1].wolfUserId).toBe(expected);
  });

  it('hull 16 er trailing (lavest total), ikke rotasjon', () => {
    // p1 vinner lone på hull 1 (+5) → p1 leder. Rotasjon for hull 16 ville
    // gitt p1, men trailing skal velge lavest (p2, team_number ASC blant 0).
    const result = compute(
      makeCtx({
        players: playersN(5),
        scoring: 'gross',
        scores: holeScores(1, { p1: 3, p2: 4, p3: 5, p4: 5, p5: 5 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[0].wolfUserId).toBe('p1'); // rotasjon hull 1
    expect(result.holes[15].wolfUserId).toBe('p2'); // trailing hull 16
  });

  it.each([
    {
      desc: 'lone + wolf wins → +5 (= n) til wolf',
      choice: 'lone' as const,
      scores: { p1: 3, p2: 4, p3: 5, p4: 5, p5: 5 },
      expected: { p1: 5, p2: 0, p3: 0, p4: 0, p5: 0 },
    },
    {
      desc: 'lone + opp wins → +1 til hver av 4 opp',
      choice: 'lone' as const,
      scores: { p1: 6, p2: 3, p3: 5, p4: 5, p5: 5 },
      expected: { p1: 0, p2: 1, p3: 1, p4: 1, p5: 1 },
    },
    {
      desc: 'blind + wolf wins → +7 (= n+2) til wolf',
      choice: 'blind' as const,
      scores: { p1: 3, p2: 4, p3: 5, p4: 5, p5: 5 },
      expected: { p1: 7, p2: 0, p3: 0, p4: 0, p5: 0 },
    },
    {
      desc: 'blind + opp wins → +2 til hver av 4 opp',
      choice: 'blind' as const,
      scores: { p1: 6, p2: 3, p3: 5, p4: 5, p5: 5 },
      expected: { p1: 0, p2: 2, p3: 2, p4: 2, p5: 2 },
    },
  ])('$desc', ({ choice, scores, expected }) => {
    const result = compute(
      makeCtx({
        players: playersN(5),
        scoring: 'gross',
        scores: holeScores(1, scores),
        wolfChoices: [{ holeNumber: 1, wolfUserId: 'p1', choice, partnerUserId: null }],
      }),
    );
    expect(totalsByPlayer(result)).toEqual(expected);
  });

  it('partner: wolf+partner (2) mot 3 motstandere', () => {
    const result = compute(
      makeCtx({
        players: playersN(5),
        scoring: 'gross',
        scores: holeScores(1, { p1: 3, p2: 4, p3: 5, p4: 5, p5: 5 }),
        wolfChoices: [
          { holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' },
        ],
      }),
    );
    // wolf-side wins → +2 til p1, p2. Motstandere uendret.
    expect(totalsByPlayer(result)).toEqual({ p1: 2, p2: 2, p3: 0, p4: 0, p5: 0 });
  });
});

// -----------------------------------------------------------------------------
// #2313: Wolf-valget viser tallene fra `lib/wolf/wolfPayout.ts`, mens motoren
// regner sine egne i `buildHoleRow`. Regelen har altså to hjem (felle 4), og
// denne blokken holder dem like: etter delte hull skal valget love nøyaktig
// det tavla gir.
// -----------------------------------------------------------------------------

describe('wolf — gevinsten er enig med wolfPayout (#2313)', () => {
  const TIED_HOLE_1 = holeScores(1, { p1: 4, p2: 4, p3: 4, p4: 4 });
  const HOLE_1_CHOICE: WolfHoleChoice = {
    holeNumber: 1,
    wolfUserId: 'p1',
    choice: 'lone',
    partnerUserId: null,
  };

  it.each<[WolfChoice, string | null, keyof WolfPayout, string[]]>([
    ['partner', 'p3', 'partnerEach', ['p2', 'p3']],
    ['lone', null, 'lone', ['p2']],
    ['blind', null, 'blind', ['p2']],
  ])(
    '%s etter ett delt hull: innsats 2, og vinnerne får wolfPayout(4, 2)',
    (choice, partnerUserId, field, winners) => {
      const result = compute(
        makeCtx({
          scoring: 'gross',
          scores: [
            ...TIED_HOLE_1,
            ...holeScores(2, { p1: 5, p2: 3, p3: 4, p4: 5 }),
          ],
          wolfChoices: [
            HOLE_1_CHOICE,
            { holeNumber: 2, wolfUserId: 'p2', choice, partnerUserId },
          ],
        }),
      );
      const hole2 = result.holes[1];
      expect(hole2.outcome).toBe('wolf_side_wins');
      expect(hole2.stake).toBe(2);
      expect(wolfStakeForHole(result.holes, 2)).toBe(2);
      const promised = wolfPayout(4, wolfStakeForHole(result.holes, 2))[field];
      expect(hole2.pointsByPlayer).toEqual(
        Object.fromEntries(winners.map((id) => [id, promised])),
      );
    },
  );

  it('to delte hull på rad: innsats 3, og lone gir wolfPayout(4, 3).lone', () => {
    const result = compute(
      makeCtx({
        scoring: 'gross',
        scores: [
          ...TIED_HOLE_1,
          ...holeScores(2, { p1: 4, p2: 4, p3: 4, p4: 4 }),
          ...holeScores(3, { p1: 5, p2: 5, p3: 3, p4: 5 }),
        ],
        wolfChoices: [
          HOLE_1_CHOICE,
          { holeNumber: 2, wolfUserId: 'p2', choice: 'partner', partnerUserId: 'p1' },
          { holeNumber: 3, wolfUserId: 'p3', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(wolfStakeForHole(result.holes, 3)).toBe(3);
    expect(result.holes[2].pointsByPlayer).toEqual({ p3: wolfPayout(4, 3).lone });
  });

  it('n=5 etter ett delt hull: blind gir wolfPayout(5, 2).blind', () => {
    const result = compute(
      makeCtx({
        players: playersN(5),
        scoring: 'gross',
        scores: [
          ...holeScores(1, { p1: 4, p2: 4, p3: 4, p4: 4, p5: 4 }),
          ...holeScores(2, { p1: 5, p2: 3, p3: 4, p4: 5, p5: 5 }),
        ],
        wolfChoices: [
          HOLE_1_CHOICE,
          { holeNumber: 2, wolfUserId: 'p2', choice: 'blind', partnerUserId: null },
        ],
      }),
    );
    expect(wolfStakeForHole(result.holes, 2)).toBe(2);
    expect(result.holes[1].pointsByPlayer).toEqual({ p2: wolfPayout(5, 2).blind });
  });
});

describe('wolf — catch-up-regelen for nye spill (#2314)', () => {
  // Tre spillere, terskel 3. p1 og p2 vinner hvert sitt hull alene (+3), så
  // p3 ligger 3 bak før hull 16.
  const threeAhead = {
    players: playersN(3),
    scoring: 'gross' as const,
    scores: [
      ...holeScores(1, { p1: 3, p2: 4, p3: 4 }),
      ...holeScores(2, { p1: 4, p2: 3, p3: 4 }),
    ],
    wolfChoices: [
      { holeNumber: 1, wolfUserId: 'p1', choice: 'lone' as const, partnerUserId: null },
      { holeNumber: 2, wolfUserId: 'p2', choice: 'lone' as const, partnerUserId: null },
    ],
  };

  it('et spill uten flagget beholder regelen og merker ingen hull', () => {
    const result = compute(makeCtx(threeAhead));
    expect(result.rotation).toBe('random_with_trailing');
    expect(result.holes.slice(15).map((h) => h.wolfUserId)).toEqual(['p1', 'p2', 'p3']);
    expect(result.holes.every((h) => h.catchUp === false)).toBe(true);
  });

  it('med flagget: p3 ligger 3 bak og er ulv på hull 16 med catch-up', () => {
    const result = compute(makeCtx({ ...threeAhead, wolfRotation: 'catch_up' }));
    expect(result.rotation).toBe('catch_up');
    expect(result.holes[15]).toMatchObject({ wolfUserId: 'p3', catchUp: true });
    // Ingen poeng på 16: stillingen står, så p3 er ulv på 17 og 18 også.
    expect(result.holes[16]).toMatchObject({ wolfUserId: 'p3', catchUp: true });
    expect(result.holes[17]).toMatchObject({ wolfUserId: 'p3', catchUp: true });
    expect(result.holes.slice(0, 15).every((h) => h.catchUp === false)).toBe(true);
  });

  it('med flagget: når p3 tar igjen på hull 16, går rundgangen videre', () => {
    const result = compute(
      makeCtx({
        ...threeAhead,
        wolfRotation: 'catch_up',
        scores: [...threeAhead.scores, ...holeScores(16, { p1: 4, p2: 4, p3: 3 })],
        wolfChoices: [
          ...threeAhead.wolfChoices,
          { holeNumber: 16, wolfUserId: 'p3', choice: 'lone', partnerUserId: null },
        ],
      }),
    );
    expect(result.holes[15]).toMatchObject({ wolfUserId: 'p3', catchUp: true });
    expect(result.holes[15].pointsByPlayer).toEqual({ p3: 3 });
    // 3 · 3 · 3 før hull 17: ingen avstand, rundgangen gir plass 2 og 3.
    expect(result.holes[16]).toMatchObject({ wolfUserId: 'p2', catchUp: false });
    expect(result.holes[17]).toMatchObject({ wolfUserId: 'p3', catchUp: false });
  });

  it('med flagget: avstand 2 gir ingen catch-up', () => {
    const result = compute(
      makeCtx({
        players: playersN(3),
        scoring: 'gross',
        wolfRotation: 'catch_up',
        scores: holeScores(1, { p1: 3, p2: 3, p3: 4 }),
        // p1 og p2 vinner sammen: 2 hver, stillingen blir 2 · 2 · 0.
        wolfChoices: [{ holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' }],
      }),
    );
    expect(result.holes[15]).toMatchObject({ wolfUserId: 'p1', catchUp: false });
    expect(result.holes[16]).toMatchObject({ wolfUserId: 'p2', catchUp: false });
    expect(result.holes[17]).toMatchObject({ wolfUserId: 'p3', catchUp: false });
  });

  it('fire spillere med flagget: avstand under 4 gir rundgang på 17–18', () => {
    const result = compute(
      makeCtx({
        wolfRotation: 'catch_up',
        scores: [...holeScores(1, { p1: 3, p2: 4, p3: 4, p4: 4 })],
        wolfChoices: [{ holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' }],
      }),
    );
    // 2 · 2 · 0 · 0: avstand 2 < 4.
    expect(result.holes[16]).toMatchObject({ wolfUserId: 'p1', catchUp: false });
    expect(result.holes[17]).toMatchObject({ wolfUserId: 'p2', catchUp: false });
  });

  it('fire spillere med flagget: avstand 4 gir catch-up på 17', () => {
    const result = compute(
      makeCtx({
        wolfRotation: 'catch_up',
        scores: [...holeScores(1, { p1: 3, p2: 4, p3: 4, p4: 4 })],
        wolfChoices: [{ holeNumber: 1, wolfUserId: 'p1', choice: 'lone', partnerUserId: null }],
      }),
    );
    // 4 · 0 · 0 · 0: p2 er sist (lavest team_number) og 4 bak.
    expect(result.holes[16]).toMatchObject({ wolfUserId: 'p2', catchUp: true });
  });

  it('et gammelt spill med fire spillere gir den som ligger sist, uansett avstand', () => {
    const result = compute(
      makeCtx({
        scores: [...holeScores(1, { p1: 3, p2: 4, p3: 4, p4: 4 })],
        wolfChoices: [{ holeNumber: 1, wolfUserId: 'p1', choice: 'partner', partnerUserId: 'p2' }],
      }),
    );
    // 2 · 2 · 0 · 0: p3 er sist, bare 2 bak.
    expect(result.holes[16]).toMatchObject({ wolfUserId: 'p3', catchUp: false });
  });
});
