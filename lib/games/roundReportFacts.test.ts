/**
 * Tests for buildRoundReportFacts (#1008 — AI round-report fact-builder).
 * Written FIRST (TDD); run `npx vitest run lib/games/roundReportFacts.test.ts`.
 *
 * Fasit criterion: every number that appears in `facts` MUST equal the
 * corresponding number in the `ModeResult` fixture — these tests assert
 * that equality directly, not via a snapshot, so a scoring regression fails
 * loudly here rather than silently drifting into the LLM prompt.
 */

import { describe, expect, it } from 'vitest';

import { MODE_LABELS } from '@/lib/scoring/modes/types';
import type {
  AceyDeuceyResult,
  BestBallResult,
  BingoBangoBongoResult,
  FourballMatchplayResult,
  ModeResult,
  NassauResult,
  NinesResult,
  RoundRobinResult,
  ShambleResult,
  SinglesMatchplayResult,
  SkinsResult,
  SoloStrokeplayResult,
  StablefordResult,
  TexasScrambleResult,
  WolfResult,
} from '@/lib/scoring/modes/types';

import { FLAGGED_POINTS } from './__fixtures__/flaggedPointsGames';
import { knockoutBall, miniCupRound } from './__fixtures__/miniCupRound';
import type { KnockoutBracket } from '@/lib/knockout/setup';
import { mixedRoundResult } from './__fixtures__/mixedRound';
import { formatRevealName } from '@/lib/names/formatRevealName';
import type { FlightLeagueFacts } from '@/lib/league/flightLeagueFacts';
import {
  buildRoundReportFacts,
  factsShowAnyPlayer,
  reportName,
  type RoundReportMatchplayFacts,
} from './roundReportFacts';

/** Narrows the decided-match branch so tests can read winnerName/margin/momentum directly. */
function decided(
  facts: RoundReportMatchplayFacts | undefined,
): Extract<RoundReportMatchplayFacts, { undecided: false }> {
  if (!facts || facts.undecided) throw new Error('expected a decided match in the fixture');
  return facts;
}

function names(...pairs: [string, string][]): Map<string, string> {
  return new Map(pairs);
}

const BASE = {
  gameName: 'Lørdagscup',
  courseName: 'Oslo GK',
  // Par 4 on holes 1–18 (par 72).
  parByHole: new Map(Array.from({ length: 18 }, (_, i) => [i + 1, 4] as const)) as ReadonlyMap<
    number,
    number
  >,
};

// ---------------------------------------------------------------------------
// Placement band — solo_strokeplay
// ---------------------------------------------------------------------------
describe('solo_strokeplay — placement band + checkpoints', () => {
  const result: SoloStrokeplayResult = {
    kind: 'solo_strokeplay',
    ranking: 'net_total',
    holes: [
      {
        holeNumber: 1,
        par: 4,
        strokeIndex: 1,
        perPlayer: [
          { userId: 'u1', gross: 4, net: 4, par: 4, toPar: 0 },
          { userId: 'u2', gross: 5, net: 5, par: 4, toPar: 1 },
        ],
        bestUserIds: ['u1'],
      },
      {
        holeNumber: 2,
        par: 4,
        strokeIndex: 2,
        perPlayer: [
          { userId: 'u1', gross: 4, net: 4, par: 4, toPar: 0 },
          // #2217: Bob has played every hole (holesPlayed 18), so hole 2 has
          // a score — a null here would count it unplayed in his vs par.
          { userId: 'u2', gross: 5, net: 5, par: 4, toPar: 1 },
        ],
        bestUserIds: ['u1'],
      },
    ],
    players: [
      { userId: 'u1', totalNetStrokes: 70, totalGrossStrokes: 74, holesPlayed: 18, netToPar: -2, rank: 1, tiedWith: [] },
      { userId: 'u2', totalNetStrokes: 75, totalGrossStrokes: 79, holesPlayed: 18, netToPar: 3, rank: 2, tiedWith: [] },
    ],
  };
  const nameByUserId = names(['u1', 'Alice'], ['u2', 'Bob']);

  it('band is placement', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'solo_strokeplay',
      ...BASE,
    });
    expect(facts.band).toBe('placement');
  });

  it('formatLabel comes from MODE_LABELS[gameMode]', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'solo_strokeplay',
      ...BASE,
    });
    expect(facts.formatLabel).toBe('Slagspill');
  });

  it('winner name + standings numbers match the ModeResult totals', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'solo_strokeplay',
      ...BASE,
    });
    expect(facts.winnerName).toBe('Alice');
    expect(facts.standings).toEqual([
      { rank: 1, name: 'Alice', scoreLabel: '−2' },
      { rank: 2, name: 'Bob', scoreLabel: '+3' },
    ]);
  });

  it('scoredHoles counts holes with at least one recorded gross', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'solo_strokeplay',
      ...BASE,
    });
    // Both hole 1 and hole 2 have at least one non-null gross.
    expect(facts.scoredHoles).toBe(2);
  });

  it('never emits raw userIds — missing name falls back', () => {
    const sparseNames = names(['u1', 'Alice']); // u2 missing
    const facts = buildRoundReportFacts({
      result,
      nameByUserId: sparseNames,
      gameMode: 'solo_strokeplay',
      ...BASE,
    });
    const serialized = JSON.stringify(facts);
    expect(serialized).not.toContain('u2');
    expect(facts.standings[1].name).not.toBe('u2');
  });
});

// ---------------------------------------------------------------------------
// #1029 — raw-score tie at the top: the final checkpoint must agree with the
// engine's tiebreak ranking, and the tie itself becomes an explicit fact.
// Mirrors the «Byneset North 21. juni»-case (stableford, 33–33) in miniature.
// ---------------------------------------------------------------------------
describe('#1029 — final checkpoint agrees with standings at a raw-score tie', () => {
  /** 7 holes: Karl (u1) leads 12–10 after 6; Jørgen (u2) draws level 14–14 on
   * hole 7 and takes rank 1 on the engine's tiebreak cascade. */
  function tieHole(
    holeNumber: number,
    u1Points: number,
    u2Points: number,
  ): Extract<StablefordResult, { variant: 'solo' }>['holes'][number] {
    const best =
      u1Points === u2Points ? ['u1', 'u2'] : u1Points > u2Points ? ['u1'] : ['u2'];
    return {
      holeNumber,
      par: 4,
      strokeIndex: holeNumber,
      perPlayer: [
        { userId: 'u1', gross: 4, points: u1Points, par: 4 },
        { userId: 'u2', gross: 4, points: u2Points, par: 4 },
      ],
      bestUserIds: best,
    };
  }

  const result: StablefordResult = {
    kind: 'stableford',
    variant: 'solo',
    holes: [
      tieHole(1, 2, 2),
      tieHole(2, 2, 2),
      tieHole(3, 2, 2),
      tieHole(4, 2, 2),
      tieHole(5, 2, 1),
      tieHole(6, 2, 1),
      tieHole(7, 2, 4),
    ],
    players: [
      { userId: 'u2', totalPoints: 14, rank: 1, holesPlayed: 7, tiedWith: [] },
      { userId: 'u1', totalPoints: 14, rank: 2, holesPlayed: 7, tiedWith: [] },
    ],
  };
  const nameByUserId = names(['u1', 'Karl'], ['u2', 'Jørgen']);

  function build() {
    return buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'stableford',
      ...BASE,
    });
  }

  it('final checkpoint names the tiebreak winner, not the raw-sum leader', () => {
    const facts = build();
    expect(facts.winnerName).toBe('Jørgen');
    const last = facts.checkpoints?.at(-1);
    expect(last).toEqual({ afterHole: 7, leaderName: 'Jørgen' });
  });

  it('mid-round checkpoints keep the raw running leader', () => {
    const facts = build();
    expect(facts.checkpoints?.[0]).toEqual({ afterHole: 6, leaderName: 'Karl' });
  });

  it('sets decidedByTiebreak when the top two share the same score label', () => {
    const facts = build();
    expect(facts.standings[0].scoreLabel).toBe(facts.standings[1].scoreLabel);
    expect(facts.decidedByTiebreak).toBe(true);
  });

  it('omits decidedByTiebreak when the winner is clear on raw score', () => {
    const clearResult: StablefordResult = {
      ...result,
      holes: [tieHole(1, 4, 2)],
      players: [
        { userId: 'u1', totalPoints: 4, rank: 1, holesPlayed: 1, tiedWith: [] },
        { userId: 'u2', totalPoints: 2, rank: 2, holesPlayed: 1, tiedWith: [] },
      ],
    };
    const facts = buildRoundReportFacts({
      result: clearResult,
      nameByUserId,
      gameMode: 'stableford',
      ...BASE,
    });
    expect(facts.decidedByTiebreak).toBeUndefined();
  });

  it('points below zero have a minus sign in the score label (#3209)', () => {
    const facts = buildRoundReportFacts({
      result: {
        ...result,
        holes: [tieHole(1, 2, -3)],
        players: [
          { userId: 'u1', totalPoints: 2, rank: 1, holesPlayed: 1, tiedWith: [] },
          { userId: 'u2', totalPoints: -3, rank: 2, holesPlayed: 1, tiedWith: [] },
        ],
      },
      nameByUserId,
      gameMode: 'modified_stableford',
      ...BASE,
    });
    expect(facts.standings.map((s) => s.scoreLabel)).toEqual(['2 poeng', '−3 poeng']);
  });

  it('#2738: a points game with the #2625 flag says its points in the score label', () => {
    const facts = (r: StablefordResult) =>
      buildRoundReportFacts({
        result: r,
        nameByUserId: names(['u1', 'Karl'], ['u2', 'Jørgen'], ['u3', 'Ola']),
        gameMode: 'stableford',
        ...BASE,
      });
    // Mid-round: 22 p after 12 holes leads 20 p after 9, on points.
    expect(facts(FLAGGED_POINTS.solo as StablefordResult).standings.map((s) => [s.name, s.scoreLabel])).toEqual([
      ['Jørgen', '22 poeng'],
      ['Karl', '20 poeng'],
    ]);
    // The round of 30.10: the 25s are split on the back nine.
    const prod = facts(FLAGGED_POINTS.prodRound as StablefordResult);
    expect(prod.standings.map((s) => s.scoreLabel)).toEqual(['25 poeng', '25 poeng', '20 poeng']);
    expect([prod.winnerName, prod.decidedByTiebreak]).toEqual(['Karl', true]);
  });

  // #2561: the tie is Karl's result too. Without his «ja» the facts may not
  // say that the winner was level with someone.
  it('#2561: omits decidedByTiebreak when the tied runner-up has not said yes', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'stableford',
      ...BASE,
      aiAllowedUserIds: new Set(['u2']),
    });
    expect(facts.winnerName).toBe('Jørgen');
    expect(facts.decidedByTiebreak).toBeUndefined();
  });

  // #2561: the tiebreak winner is hidden, the raw leader is not. The final
  // checkpoint must go rather than crown Karl.
  it('#2561: drops the final checkpoint when the tiebreak winner has not said yes', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'stableford',
      ...BASE,
      aiAllowedUserIds: new Set(['u1']),
    });
    expect(facts.winnerName).toBeNull();
    expect(facts.checkpoints?.some((c) => c.afterHole === 7) ?? false).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Placement band — team format (best_ball) — standings + margin only, no checkpoints
// ---------------------------------------------------------------------------
describe('best_ball — team placement, no checkpoints field', () => {
  const result: BestBallResult = {
    kind: 'best_ball',
    ranking: 'net_total',
    teams: [
      {
        teamNumber: 1,
        playerIds: ['u1', 'u2'],
        holes: [
          {
            holeNumber: 1,
            par: 4,
            strokeIndex: 1,
            teamNet: 3,
            contributorIds: ['u1'],
            players: [
              { userId: 'u1', gross: 3, extraStrokes: 0, net: 3, isContributor: true, par: 4 },
              { userId: 'u2', gross: 5, extraStrokes: 0, net: 5, isContributor: false, par: 4 },
            ],
          },
        ],
        total: 68,
        missingHoles: [],
        toPar: null,
        rank: 1,
        tiedWith: [],
      },
      {
        teamNumber: 2,
        playerIds: ['u3', 'u4'],
        holes: [],
        total: 71,
        missingHoles: [],
        toPar: null,
        rank: 2,
        tiedWith: [],
      },
    ],
  };
  const nameByUserId = names(['u1', 'Alice'], ['u2', 'Bob'], ['u3', 'Carl'], ['u4', 'Dana']);

  it('standings numbers match team totals vs par', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'best_ball',
      ...BASE,
    });
    expect(facts.band).toBe('placement');
    expect(facts.winnerName).toBe('Alice / Bob');
    expect(facts.standings).toEqual([
      { rank: 1, name: 'Alice / Bob', scoreLabel: '−4' },
      { rank: 2, name: 'Carl / Dana', scoreLabel: '−1' },
    ]);
  });

  it('has no checkpoints field (only solo strokeplay/stableford get checkpoints)', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'best_ball',
      ...BASE,
    });
    expect(facts.checkpoints).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Matchplay band
// ---------------------------------------------------------------------------
describe('singles_matchplay — decided match', () => {
  const result: SinglesMatchplayResult = {
    kind: 'singles_matchplay',
    sides: [
      { sideNumber: 1, userId: 'u1', courseHandicap: 5 },
      { sideNumber: 2, userId: 'u2', courseHandicap: 8 },
    ],
    holes: [
      { holeNumber: 1, par: 4, side1Par: 4, side2Par: 4, strokeIndex: 1, side1Gross: 4, side2Gross: 5, side1Net: 4, side2Net: 5, side1Extra: 0, side2Extra: 0, result: 'side1_wins' },
      { holeNumber: 2, par: 4, side1Par: 4, side2Par: 4, strokeIndex: 2, side1Gross: 5, side2Gross: 4, side1Net: 5, side2Net: 4, side1Extra: 0, side2Extra: 0, result: 'side2_wins' },
      { holeNumber: 3, par: 4, side1Par: 4, side2Par: 4, strokeIndex: 3, side1Gross: 3, side2Gross: 5, side1Net: 3, side2Net: 5, side1Extra: 0, side2Extra: 0, result: 'side1_wins' },
    ],
    holesUp: 3,
    holesPlayed: 16,
    holesRemaining: 2,
    result: {
      winner: 'side1',
      marginUp: 3,
      decidedAtHole: 16,
      remainingAtDecision: 2,
      formatted: '3&2',
    },
  };
  const nameByUserId = names(['u1', 'Alice'], ['u2', 'Bob']);

  it('band is matchplay', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'singles_matchplay',
      ...BASE,
    });
    expect(facts.band).toBe('matchplay');
  });

  it('margin + decidedAtHole match the ModeResult exactly', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'singles_matchplay',
      ...BASE,
    });
    expect(facts.matchplay).toMatchObject({
      undecided: false,
      margin: '3&2',
      decidedAtHole: 16,
      winnerName: 'Alice',
    });
  });

  it('momentum: leadChanges + biggest lead computed from runningMatchStatus', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'singles_matchplay',
      ...BASE,
    });
    // running status after each hole: +1, 0, +1 — side1 never trails, so 0 lead changes.
    const matchplay = decided(facts.matchplay);
    expect(matchplay.leadChanges).toBe(0);
    expect(matchplay.biggestLeadSide1).toBe(1);
    expect(matchplay.biggestLeadSide2).toBe(0);
  });
});

describe('singles_matchplay — undecided (result null)', () => {
  const result: SinglesMatchplayResult = {
    kind: 'singles_matchplay',
    sides: [
      { sideNumber: 1, userId: 'u1', courseHandicap: 5 },
      { sideNumber: 2, userId: 'u2', courseHandicap: 8 },
    ],
    holes: [],
    holesUp: 1,
    holesPlayed: 6,
    holesRemaining: 12,
    result: null,
  };
  const nameByUserId = names(['u1', 'Alice'], ['u2', 'Bob']);

  it('facts say undecided, no margin/decidedAtHole', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'singles_matchplay',
      ...BASE,
    });
    expect(facts.matchplay).toEqual({ undecided: true });
  });
});

// #1441: a front9/back9 segment match's totalHoles is 9, not 18 — the
// "went the distance" check must compare decidedAtHole against the real
// scope, not a hardcoded 18.
describe('singles_matchplay — #1441 segment match (totalHoles: 9)', () => {
  const nameByUserId = names(['u1', 'Alice'], ['u2', 'Bob']);

  it('decided on the last hole of a 9-hole segment reads as "went the distance" (decidedAtHole null)', () => {
    const result: SinglesMatchplayResult = {
      kind: 'singles_matchplay',
      sides: [
        { sideNumber: 1, userId: 'u1', courseHandicap: 5 },
        { sideNumber: 2, userId: 'u2', courseHandicap: 8 },
      ],
      holes: [],
      holesUp: 2,
      holesPlayed: 9,
      holesRemaining: 0,
      result: {
        winner: 'side1',
        marginUp: 2,
        decidedAtHole: 9,
        remainingAtDecision: 0,
        formatted: '2up',
      },
    };

    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'singles_matchplay',
      totalHoles: 9,
      ...BASE,
    });

    // Without the #1441 fix this would wrongly be 9 (read as `9 < 18`).
    expect(decided(facts.matchplay).decidedAtHole).toBeNull();
    expect(decided(facts.matchplay).margin).toBe('2up');
  });

  it('a genuine mat-em finish inside the 9-hole scope still reports decidedAtHole', () => {
    const result: SinglesMatchplayResult = {
      kind: 'singles_matchplay',
      sides: [
        { sideNumber: 1, userId: 'u1', courseHandicap: 5 },
        { sideNumber: 2, userId: 'u2', courseHandicap: 8 },
      ],
      holes: [],
      holesUp: 3,
      holesPlayed: 7,
      holesRemaining: 2,
      result: {
        winner: 'side1',
        marginUp: 3,
        decidedAtHole: 7,
        remainingAtDecision: 2,
        formatted: '3&2',
      },
    };

    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'singles_matchplay',
      totalHoles: 9,
      ...BASE,
    });

    expect(decided(facts.matchplay).decidedAtHole).toBe(7);
    expect(decided(facts.matchplay).margin).toBe('3&2');

    // The same finish on holes 10–18 (#3174): the seventh hole played is hole 16.
    const back = buildRoundReportFacts({
      result: {
        ...result,
        holes: Array.from({ length: 9 }, (_, i) => ({
          holeNumber: i + 10, par: 4, side1Par: 4, side2Par: 4, strokeIndex: i + 1,
          side1Gross: null, side2Gross: null, side1Net: null, side2Net: null,
          side1Extra: 0, side2Extra: 0, result: 'unplayed' as const,
        })),
      },
      nameByUserId,
      gameMode: 'singles_matchplay',
      totalHoles: 9,
      ...BASE,
    });
    expect(decided(back.matchplay).decidedAtHole).toBe(16);
  });

  it('omitting totalHoles defaults to 18 (byte-identical to pre-#1441 callers)', () => {
    const result: SinglesMatchplayResult = {
      kind: 'singles_matchplay',
      sides: [
        { sideNumber: 1, userId: 'u1', courseHandicap: 5 },
        { sideNumber: 2, userId: 'u2', courseHandicap: 8 },
      ],
      holes: [],
      holesUp: 2,
      holesPlayed: 18,
      holesRemaining: 0,
      result: {
        winner: 'side1',
        marginUp: 2,
        decidedAtHole: 18,
        remainingAtDecision: 0,
        formatted: '2up',
      },
    };

    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'singles_matchplay',
      ...BASE,
    });

    expect(decided(facts.matchplay).decidedAtHole).toBeNull();
  });
});

describe('fourball_matchplay — reuses matchplay band via buildShareCardData headline', () => {
  const result: FourballMatchplayResult = {
    kind: 'fourball_matchplay',
    sides: [
      {
        sideNumber: 1,
        players: [
          { userId: 'u1', courseHandicap: 5, effectiveHandicap: 4 },
          { userId: 'u2', courseHandicap: 6, effectiveHandicap: 5 },
        ],
      },
      {
        sideNumber: 2,
        players: [
          { userId: 'u3', courseHandicap: 8, effectiveHandicap: 7 },
          { userId: 'u4', courseHandicap: 9, effectiveHandicap: 8 },
        ],
      },
    ],
    holes: [],
    holesUp: 2,
    holesPlayed: 18,
    holesRemaining: 0,
    result: {
      winner: 'side2',
      marginUp: 2,
      decidedAtHole: 18,
      remainingAtDecision: 0,
      formatted: '2up',
    },
  };
  const nameByUserId = names(['u1', 'Alice'], ['u2', 'Bob'], ['u3', 'Carl'], ['u4', 'Dana']);

  it('winnerName joins the winning side, margin matches', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'fourball_matchplay',
      ...BASE,
    });
    const matchplay = decided(facts.matchplay);
    expect(matchplay.winnerName).toBe('Carl / Dana');
    expect(matchplay.margin).toBe('2up');
  });
});

// ---------------------------------------------------------------------------
// Skins band
// ---------------------------------------------------------------------------
describe('skins — carryover + big-skin holes', () => {
  const result: SkinsResult = {
    kind: 'skins',
    scoring: 'net',
    holes: [
      {
        holeNumber: 1,
        par: 4,
        strokeIndex: 1,
        carriedIn: 0,
        atStake: 1,
        outcome: 'carryover',
        winnerUserId: null,
        skinsAwarded: 0,
        perPlayer: [
          { userId: 'u1', gross: 4, effectiveScore: 4, isWinner: true },
          { userId: 'u2', gross: 4, effectiveScore: 4, isWinner: true },
        ],
      },
      {
        holeNumber: 2,
        par: 4,
        strokeIndex: 2,
        carriedIn: 1,
        atStake: 2,
        outcome: 'won',
        winnerUserId: 'u1',
        skinsAwarded: 2,
        perPlayer: [
          { userId: 'u1', gross: 3, effectiveScore: 3, isWinner: true },
          { userId: 'u2', gross: 5, effectiveScore: 5, isWinner: false },
        ],
      },
    ],
    players: [
      { userId: 'u1', totalSkins: 2, holesWon: 1, rank: 1, tiedWith: [] },
      { userId: 'u2', totalSkins: 0, holesWon: 0, rank: 2, tiedWith: [] },
    ],
    carriedPot: 0,
  };
  const nameByUserId = names(['u1', 'Alice'], ['u2', 'Bob']);

  it('band is skins', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'skins',
      ...BASE,
    });
    expect(facts.band).toBe('skins');
  });

  it('bigSkinHoles lists holes with skinsAwarded >= 2, numbers match', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'skins',
      ...BASE,
    });
    expect(facts.skins?.bigSkinHoles).toEqual([
      { holeNumber: 2, skinsAwarded: 2, winnerName: 'Alice', carriedIn: 1 },
    ]);
  });

  it('carriedPot mirrors the ModeResult value', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'skins',
      ...BASE,
    });
    expect(facts.skins?.carriedPot).toBe(0);
  });

  it('standings totals match totalSkins', () => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'skins',
      ...BASE,
    });
    expect(facts.standings).toEqual([
      { rank: 1, name: 'Alice', scoreLabel: '2 skins' },
      { rank: 2, name: 'Bob', scoreLabel: '0 skins' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// scoredHoles thin-data guard input (band coverage sanity for remaining kinds)
// ---------------------------------------------------------------------------
describe('band coverage — remaining placement kinds produce a placement band', () => {
  it.each<[string, () => { result: StablefordResult | TexasScrambleResult | WolfResult | NassauResult | BingoBangoBongoResult | NinesResult | RoundRobinResult | AceyDeuceyResult | ShambleResult; gameMode: 'stableford' | 'texas_scramble' | 'wolf' | 'nassau' | 'bingo_bango_bongo' | 'nines' | 'round_robin' | 'acey_deucey' | 'shamble' }]>([
    [
      'stableford solo',
      () => ({
        gameMode: 'stableford',
        result: {
          kind: 'stableford',
          variant: 'solo',
          holes: [],
          players: [
            { userId: 'u1', totalPoints: 30, rank: 1, holesPlayed: 18, tiedWith: [] },
            { userId: 'u2', totalPoints: 25, rank: 2, holesPlayed: 18, tiedWith: [] },
          ],
        },
      }),
    ],
    [
      'texas_scramble',
      () => ({
        gameMode: 'texas_scramble',
        result: {
          kind: 'texas_scramble',
          ranking: 'net_total',
          teams: [
            {
              teamNumber: 1,
              members: [{ userId: 'u1', courseHandicap: 5, isCaptain: true }],
              combinedCourseHandicap: 5,
              teamHandicap: 1,
              holes: [],
              totalNet: 68,
              totalGross: 70,
              missingHoles: [],
              toPar: null,
              rank: 1,
              tiedWith: [],
            },
          ],
        },
      }),
    ],
    [
      'wolf',
      () => ({
        gameMode: 'wolf',
        result: {
          kind: 'wolf',
          scoring: 'net',
          rotation: 'random_with_trailing',
          holes: [],
          players: [
            { userId: 'u1', teamNumber: 1, totalPoints: 10, wolfHolesPlayed: 4, blindWolfWins: 0, rank: 1, tiedWith: [] },
          ],
        },
      }),
    ],
    [
      'nassau',
      () => ({
        gameMode: 'nassau',
        result: {
          kind: 'nassau',
          scoring: 'net',
          ranking: 'net_total',
          sections: {
            front9: { name: 'front9', holeNumbers: [], players: [], winnerUserIds: [], isPending: false },
            back9: { name: 'back9', holeNumbers: [], players: [], winnerUserIds: [], isPending: false },
            total18: { name: 'total18', holeNumbers: [], players: [], winnerUserIds: [], isPending: false },
          },
          players: [
            { userId: 'u1', units: 2, unitBreakdown: { front9: true, back9: true, total18: false }, total18EffectiveStrokes: 70, total18SectionRank: 1, rank: 1, tiedWith: [] },
          ],
          holes: [],
        },
      }),
    ],
    [
      'bingo_bango_bongo',
      () => ({
        gameMode: 'bingo_bango_bongo',
        result: {
          kind: 'bingo_bango_bongo',
          holes: [],
          players: [{ userId: 'u1', bingos: 2, bangos: 1, bongos: 1, totalPoints: 4, rank: 1, tiedWith: [] }],
        },
      }),
    ],
    [
      'nines',
      () => ({
        gameMode: 'nines',
        result: {
          kind: 'nines',
          variant: 'nines',
          scoring: 'net',
          holes: [],
          players: [{ userId: 'u1', totalPoints: 20, holesScored: 9, rank: 1, tiedWith: [] }],
        },
      }),
    ],
    [
      'round_robin',
      () => ({
        gameMode: 'round_robin',
        result: {
          kind: 'round_robin',
          allowancePct: 85,
          holes: [],
          players: [
            { userId: 'u1', teamNumber: 1, totalHoleWins: 5, totalHolesLost: 3, totalHolesHalved: 1, segments: [], rank: 1, tiedWith: [] },
          ],
        },
      }),
    ],
    [
      'acey_deucey',
      () => ({
        gameMode: 'acey_deucey',
        result: {
          kind: 'acey_deucey',
          scoring: 'net',
          holes: [],
          players: [{ userId: 'u1', aces: 2, deuces: 1, total: 3, rank: 1, tiedWith: [] }],
        },
      }),
    ],
    [
      'shamble',
      () => ({
        gameMode: 'shamble',
        result: {
          kind: 'shamble',
          ranking: 'net_total',
          variant: 'shamble',
          count: 2,
          scoring: 'net',
          teamSize: 4,
          holes: [],
          teams: [
            { teamNumber: 1, members: ['u1', 'u2', 'u3', 'u4'], totalScore: 68, holesCounted: 18, toPar: null, rank: 1, tiedWith: [] },
          ],
        },
      }),
    ],
  ])('%s produces a placement band with a winner', (_label, build) => {
    const { result, gameMode } = build();
    const nameByUserId = names(['u1', 'Alice'], ['u2', 'Bob'], ['u3', 'Carl'], ['u4', 'Dana']);
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode,
      ...BASE,
    });
    expect(facts.band).toBe('placement');
    expect(facts.winnerName).toContain('Alice');
  });
});

// ---------------------------------------------------------------------------
// #2217 (D6): the report reuses the share card's score label. Shamble counts
// par once per ball that counts — 148 on a par-72 course with best 2 is +4,
// not the «+76» the report inherited.
// ---------------------------------------------------------------------------
describe('shamble — score label counts par per ball (#2217)', () => {
  it('4-man team, best 2, 148 → +4', () => {
    const result: ShambleResult = {
      kind: 'shamble',
      ranking: 'net_total',
      variant: 'shamble',
      count: 2,
      scoring: 'net',
      teamSize: 4,
      holes: [],
      teams: [
        { teamNumber: 1, members: ['u1', 'u2', 'u3', 'u4'], totalScore: 148, holesCounted: 18, toPar: null, rank: 1, tiedWith: [] },
      ],
    };
    const facts = buildRoundReportFacts({
      result,
      nameByUserId: names(['u1', 'Alice'], ['u2', 'Bob'], ['u3', 'Carl'], ['u4', 'Dana']),
      gameMode: 'shamble',
      ...BASE,
    });
    expect(facts.standings[0].scoreLabel).toBe('+4');
  });
});

// ---------------------------------------------------------------------------
// scoredHoles across kinds — deterministic count of holes with any recorded score
// ---------------------------------------------------------------------------
describe('scoredHoles — deterministic per-kind hole counting', () => {
  it('skins counts holes present in the holes array (all have scores by construction)', () => {
    const result: SkinsResult = {
      kind: 'skins',
      scoring: 'net',
      holes: [
        {
          holeNumber: 1,
          par: 4,
          strokeIndex: 1,
          carriedIn: 0,
          atStake: 1,
          outcome: 'won',
          winnerUserId: 'u1',
          skinsAwarded: 1,
          perPlayer: [
            { userId: 'u1', gross: 4, effectiveScore: 4, isWinner: true },
            { userId: 'u2', gross: 5, effectiveScore: 5, isWinner: false },
          ],
        },
        {
          holeNumber: 2,
          par: 4,
          strokeIndex: 2,
          carriedIn: 0,
          atStake: 1,
          outcome: 'pending',
          winnerUserId: null,
          skinsAwarded: 0,
          perPlayer: [
            { userId: 'u1', gross: null, effectiveScore: null, isWinner: false },
            { userId: 'u2', gross: null, effectiveScore: null, isWinner: false },
          ],
        },
      ],
      players: [
        { userId: 'u1', totalSkins: 1, holesWon: 1, rank: 1, tiedWith: [] },
        { userId: 'u2', totalSkins: 0, holesWon: 0, rank: 2, tiedWith: [] },
      ],
      carriedPot: 0,
    };
    const nameByUserId = names(['u1', 'Alice'], ['u2', 'Bob']);
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'skins',
      ...BASE,
    });
    expect(facts.scoredHoles).toBe(1);
  });

  it('singles_matchplay counts holes where at least one side has gross', () => {
    const result: SinglesMatchplayResult = {
      kind: 'singles_matchplay',
      sides: [
        { sideNumber: 1, userId: 'u1', courseHandicap: 5 },
        { sideNumber: 2, userId: 'u2', courseHandicap: 8 },
      ],
      holes: [
        { holeNumber: 1, par: 4, side1Par: 4, side2Par: 4, strokeIndex: 1, side1Gross: 4, side2Gross: null, side1Net: 4, side2Net: null, side1Extra: 0, side2Extra: 0, result: 'unplayed' },
        { holeNumber: 2, par: 4, side1Par: 4, side2Par: 4, strokeIndex: 2, side1Gross: null, side2Gross: null, side1Net: null, side2Net: null, side1Extra: 0, side2Extra: 0, result: 'unplayed' },
      ],
      holesUp: 0,
      holesPlayed: 0,
      holesRemaining: 18,
      result: null,
    };
    const nameByUserId = names(['u1', 'Alice'], ['u2', 'Bob']);
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode: 'singles_matchplay',
      ...BASE,
    });
    expect(facts.scoredHoles).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// #2561 PR B — players without AI consent are nowhere in the facts
// ---------------------------------------------------------------------------
describe('#2561 — a player without «ja» never reaches the facts', () => {
  /** Bob leads after hole 6, Alice wins on hole 7, Carl is third. */
  function soloHole(holeNumber: number, alice: number, bob: number, carl: number) {
    return {
      holeNumber,
      par: 4,
      strokeIndex: holeNumber,
      perPlayer: [
        { userId: 'u1', gross: alice, net: alice, par: 4, toPar: alice - 4 },
        { userId: 'u2', gross: bob, net: bob, par: 4, toPar: bob - 4 },
        { userId: 'u3', gross: carl, net: carl, par: 4, toPar: carl - 4 },
      ],
      bestUserIds: [],
    };
  }
  const solo: SoloStrokeplayResult = {
    kind: 'solo_strokeplay',
    ranking: 'net_total',
    holes: [
      ...[1, 2, 3, 4, 5, 6].map((h) => soloHole(h, 4, 3, 5)),
      soloHole(7, 1, 10, 5),
    ],
    players: [
      { userId: 'u1', totalNetStrokes: 25, totalGrossStrokes: 25, holesPlayed: 7, netToPar: -3, rank: 1, tiedWith: [] },
      { userId: 'u2', totalNetStrokes: 28, totalGrossStrokes: 28, holesPlayed: 7, netToPar: 0, rank: 2, tiedWith: [] },
      { userId: 'u3', totalNetStrokes: 35, totalGrossStrokes: 35, holesPlayed: 7, netToPar: 7, rank: 3, tiedWith: [] },
    ],
  };
  const soloNames = names(['u1', 'Alice'], ['u2', 'Bob'], ['u3', 'Carl']);

  const bestBall: BestBallResult = {
    kind: 'best_ball',
    ranking: 'net_total',
    teams: [
      { teamNumber: 1, playerIds: ['u1', 'u2'], holes: [], total: 68, missingHoles: [], toPar: null, rank: 1, tiedWith: [] },
      { teamNumber: 2, playerIds: ['u3', 'u4'], holes: [], total: 71, missingHoles: [], toPar: null, rank: 2, tiedWith: [] },
    ],
  };
  const teamNames = names(['u1', 'Alice'], ['u2', 'Bob'], ['u3', 'Carl'], ['u4', 'Dana']);

  const singles: SinglesMatchplayResult = {
    kind: 'singles_matchplay',
    sides: [
      { sideNumber: 1, userId: 'u1', courseHandicap: 5 },
      { sideNumber: 2, userId: 'u2', courseHandicap: 8 },
    ],
    holes: [
      { holeNumber: 1, par: 4, side1Par: 4, side2Par: 4, strokeIndex: 1, side1Gross: 4, side2Gross: 5, side1Net: 4, side2Net: 5, side1Extra: 0, side2Extra: 0, result: 'side1_wins' },
    ],
    holesUp: 3,
    holesPlayed: 16,
    holesRemaining: 2,
    result: { winner: 'side1', marginUp: 3, decidedAtHole: 16, remainingAtDecision: 2, formatted: '3&2' },
  };

  const skins: SkinsResult = {
    kind: 'skins',
    scoring: 'net',
    holes: [
      {
        holeNumber: 1, par: 4, strokeIndex: 1, carriedIn: 1, atStake: 2, outcome: 'won', winnerUserId: 'u1', skinsAwarded: 2,
        perPlayer: [
          { userId: 'u1', gross: 3, effectiveScore: 3, isWinner: true },
          { userId: 'u2', gross: 5, effectiveScore: 5, isWinner: false },
        ],
      },
    ],
    players: [
      { userId: 'u1', totalSkins: 2, holesWon: 1, rank: 1, tiedWith: [] },
      { userId: 'u2', totalSkins: 0, holesWon: 0, rank: 2, tiedWith: [] },
    ],
    carriedPot: 0,
  };

  type Case = {
    result: SoloStrokeplayResult | BestBallResult | SinglesMatchplayResult | SkinsResult;
    gameMode: 'solo_strokeplay' | 'best_ball' | 'singles_matchplay' | 'skins';
    nameByUserId: Map<string, string>;
    allowed: string[];
    absent: string;
    ranks: number[];
  };

  it.each<[string, Case]>([
    ['standings row and a mid-round checkpoint (Bob led after 6)', { result: solo, gameMode: 'solo_strokeplay', nameByUserId: soloNames, allowed: ['u1', 'u3'], absent: 'Bob', ranks: [1, 3] }],
    ['winnerName and the final checkpoint (Alice won)', { result: solo, gameMode: 'solo_strokeplay', nameByUserId: soloNames, allowed: ['u2', 'u3'], absent: 'Alice', ranks: [2, 3] }],
    ['matchplay block (Alice won the match)', { result: singles, gameMode: 'singles_matchplay', nameByUserId: soloNames, allowed: ['u2'], absent: 'Alice', ranks: [] }],
    ['skins block (Alice took the big skin)', { result: skins, gameMode: 'skins', nameByUserId: soloNames, allowed: ['u2'], absent: 'Alice', ranks: [2] }],
    ['team name built from members', { result: bestBall, gameMode: 'best_ball', nameByUserId: teamNames, allowed: ['u1', 'u3', 'u4'], absent: 'Bob', ranks: [1, 2] }],
  ])('%s', (_label, c) => {
    const facts = buildRoundReportFacts({
      result: c.result,
      nameByUserId: c.nameByUserId,
      gameMode: c.gameMode,
      ...BASE,
      aiAllowedUserIds: new Set(c.allowed),
    });
    expect(JSON.stringify(facts)).not.toContain(c.absent);
    expect(facts.standings.map((s) => s.rank)).toEqual(c.ranks);
  });

  it('keeps the checkpoints and names of players who said yes', () => {
    const facts = buildRoundReportFacts({
      result: solo,
      nameByUserId: soloNames,
      gameMode: 'solo_strokeplay',
      ...BASE,
      aiAllowedUserIds: new Set(['u1', 'u3']),
    });
    expect(facts.winnerName).toBe('Alice');
    expect(facts.checkpoints).toEqual([{ afterHole: 7, leaderName: 'Alice' }]);
  });

  it('a team with nobody who said yes is «Lag N»', () => {
    const facts = buildRoundReportFacts({
      result: bestBall,
      nameByUserId: teamNames,
      gameMode: 'best_ball',
      ...BASE,
      aiAllowedUserIds: new Set(['u1']),
    });
    expect(facts.standings.map((s) => s.name)).toEqual(['Alice', 'Lag 2']);
  });

  it('a winner without «ja» leaves winnerName null', () => {
    const facts = buildRoundReportFacts({
      result: solo,
      nameByUserId: soloNames,
      gameMode: 'solo_strokeplay',
      ...BASE,
      aiAllowedUserIds: new Set(['u2', 'u3']),
    });
    expect(facts.winnerName).toBeNull();
  });

  // #2561: a «Lag N» row or a skins block without big skins names nobody.
  it.each([
    ['team rows named only «Lag N»', bestBall, 'best_ball' as const, teamNames, ['u9'], false],
    ['a team row with a member who said yes', bestBall, 'best_ball' as const, teamNames, ['u1'], true],
    ['a solo row with a player who said yes', solo, 'solo_strokeplay' as const, soloNames, ['u3'], true],
  ])('factsShowAnyPlayer: %s', (_label, result, gameMode, nameByUserId, allowed, expected) => {
    const facts = buildRoundReportFacts({
      result,
      nameByUserId,
      gameMode,
      ...BASE,
      aiAllowedUserIds: new Set(allowed),
    });
    const shown = new Set(allowed.flatMap((id) => nameByUserId.get(id) ?? []));
    expect(factsShowAnyPlayer(facts, shown)).toBe(expected);
  });

  it('factsShowAnyPlayer: a skins block without big skins names nobody', () => {
    const noBigSkins: SkinsResult = { ...skins, holes: [] };
    const facts = buildRoundReportFacts({
      result: noBigSkins,
      nameByUserId: soloNames,
      gameMode: 'skins',
      ...BASE,
      aiAllowedUserIds: new Set(['u9']),
    });
    expect(factsShowAnyPlayer(facts, new Set())).toBe(false);
  });
});

// #2712, #2850 (owner 12.11): a league flight has no placement and no win,
// alone or with others. The report keeps the players and the scores, but
// crowns nobody.
describe('league flight (#2712, #2850)', () => {
  const solo: SoloStrokeplayResult = {
    kind: 'solo_strokeplay',
    ranking: 'net_total',
    holes: [
      {
        holeNumber: 1,
        par: 4,
        strokeIndex: 1,
        perPlayer: [{ userId: 'u1', gross: 4, net: 4, par: 4, toPar: 0 }],
        bestUserIds: ['u1'],
      },
    ],
    players: [
      { userId: 'u1', totalNetStrokes: 70, totalGrossStrokes: 74, holesPlayed: 18, netToPar: -2, rank: 1, tiedWith: [] },
    ],
  };
  const nameByUserId = names(['u1', 'Siri']);

  it('no winner, no place, no running leader; the player stays in the facts', () => {
    const facts = buildRoundReportFacts({ result: solo, nameByUserId, gameMode: 'solo_strokeplay', ...BASE, leagueFlight: true });
    expect(facts.winnerName).toBeNull();
    expect(facts.standings).toHaveLength(1);
    expect(facts.standings[0]).not.toHaveProperty('rank');
    expect(facts.standings[0].name).toBe('Siri');
    expect(facts.checkpoints).toBeUndefined();
    expect(factsShowAnyPlayer(facts, new Set(['Siri']))).toBe(true);
  });

  it('a flight of two: still no winner and no place, both players stay', () => {
    const two: SoloStrokeplayResult = {
      ...solo,
      players: [
        ...solo.players,
        { userId: 'u2', totalNetStrokes: 75, totalGrossStrokes: 80, holesPlayed: 18, netToPar: 3, rank: 2, tiedWith: [] },
      ],
    };
    const facts = buildRoundReportFacts({
      result: two,
      nameByUserId: names(['u1', 'Siri'], ['u2', 'Ola']),
      gameMode: 'solo_strokeplay',
      ...BASE,
      leagueFlight: true,
    });
    expect(facts.winnerName).toBeNull();
    expect(facts.standings.map((r) => r.name)).toEqual(['Siri', 'Ola']);
    expect(facts.standings.every((r) => !('rank' in r))).toBe(true);
    expect(facts.checkpoints).toBeUndefined();
  });

  it('a flight of four: every player stays in the facts, none ranked (#2850)', () => {
    const player = (userId: string, net: number, rank: number) => ({
      userId, totalNetStrokes: net, totalGrossStrokes: net + 4, holesPlayed: 18, netToPar: net - 72, rank, tiedWith: [],
    });
    const four: SoloStrokeplayResult = {
      ...solo,
      players: [player('u1', 70, 1), player('u2', 72, 2), player('u3', 75, 3), player('u4', 80, 4)],
    };
    const nameMap = names(['u1', 'Siri'], ['u2', 'Ola'], ['u3', 'Kari'], ['u4', 'Per']);
    const flight = buildRoundReportFacts({ result: four, nameByUserId: nameMap, gameMode: 'solo_strokeplay', ...BASE, leagueFlight: true });
    expect(flight.standings.map((r) => r.name)).toEqual(['Siri', 'Ola', 'Kari', 'Per']);
    expect(flight.standings.every((r) => !('rank' in r))).toBe(true);
    expect(flight.winnerName).toBeNull();
    // Outside a league the podium keeps three.
    const plain = buildRoundReportFacts({ result: four, nameByUserId: nameMap, gameMode: 'solo_strokeplay', ...BASE });
    expect(plain.standings.map((r) => r.name)).toEqual(['Siri', 'Ola', 'Kari']);
  });

  it('the same round outside a league keeps its winner', () => {
    const facts = buildRoundReportFacts({ result: solo, nameByUserId, gameMode: 'solo_strokeplay', ...BASE });
    expect(facts.winnerName).toBe('Siri');
    expect(facts.standings[0].rank).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// #2983: the league block, a flight of one, the name form, and no date
// ---------------------------------------------------------------------------
describe('#2983: a league flight knows the league, and no report gets a date', () => {
  const solo: SoloStrokeplayResult = {
    kind: 'solo_strokeplay',
    ranking: 'net_total',
    holes: [
      {
        holeNumber: 1,
        par: 4,
        strokeIndex: 1,
        perPlayer: [{ userId: 'u1', gross: 4, net: 4, par: 4, toPar: 0 }],
        bestUserIds: ['u1'],
      },
    ],
    players: [
      { userId: 'u1', totalNetStrokes: 70, totalGrossStrokes: 74, holesPlayed: 18, netToPar: -2, rank: 1, tiedWith: [] },
    ],
  };
  const league: FlightLeagueFacts = {
    leagueName: 'Vinterligaen',
    roundLabel: 'Runde 2',
    provisional: true,
    playedThisRound: 4,
    playersInLeague: 11,
    tableSize: 10,
    players: [{ name: 'Kari N.', roundPlace: 1, tablePlace: 2, tablePlaceBefore: 5, move: 3, passed: ['Bo B.'] }],
  };
  const nameByUserId = names(['u1', 'Kari N.']);

  it('the facts have no date, in any game (the weekday 22.11 came from one)', () => {
    const plain = buildRoundReportFacts({ result: solo, nameByUserId, gameMode: 'solo_strokeplay', ...BASE });
    expect(Object.keys(plain)).not.toContain('endedAt');
    expect(JSON.stringify(plain)).not.toMatch(/2026-/);
  });

  it('a flight of one says so; a flight of two does not', () => {
    const one = buildRoundReportFacts({
      result: solo, nameByUserId, gameMode: 'solo_strokeplay', ...BASE, leagueFlight: true, activePlayerCount: 1,
    });
    const two = buildRoundReportFacts({
      result: solo, nameByUserId, gameMode: 'solo_strokeplay', ...BASE, leagueFlight: true, activePlayerCount: 2,
    });
    expect({ one: one.soloFlight, two: 'soloFlight' in two }).toEqual({ one: true, two: false });
  });

  it('a league flight carries the league block and says it is a league flight; another game carries neither', () => {
    const flight = buildRoundReportFacts({
      result: solo, nameByUserId, gameMode: 'solo_strokeplay', ...BASE, leagueFlight: true, activePlayerCount: 1, league,
    });
    expect({ leagueFlight: flight.leagueFlight, league: flight.league }).toEqual({ leagueFlight: true, league });
    const plain = buildRoundReportFacts({ result: solo, nameByUserId, gameMode: 'solo_strokeplay', ...BASE });
    expect(['leagueFlight' in plain, 'league' in plain]).toEqual([false, false]);
  });

  it('a league flight names players as the news story does («Jørgen L.»); other games keep name and nickname', () => {
    const user = { name: 'Jørgen Larssen', nickname: 'Jøggi' };
    expect(reportName(user, true)).toBe('Jørgen L.');
    expect(reportName(user, false)).toBe(formatRevealName('Jørgen Larssen', 'Jøggi'));
    // Without a name: the nickname in a league flight, the fallback elsewhere.
    expect(reportName({ name: null, nickname: 'Jøggi' }, true)).toBe('Jøggi');
    expect(reportName({ name: null, nickname: null }, true)).toBe('Ukjent spiller');
    expect(reportName({ name: null, nickname: null }, false)).toBe(formatRevealName('Ukjent spiller', null));
  });
});


describe('mini_cup — the report is about the final (#3199)', () => {
  const nameByUserId = names(['a', 'Alice'], ['b', 'Bob'], ['c', 'Charlie'], ['d', 'Dave']);
  const facts = (result: ModeResult, aiAllowedUserIds?: ReadonlySet<string>) =>
    buildRoundReportFacts({ result, nameByUserId, gameMode: 'mini_cup', ...BASE, aiAllowedUserIds });

  it('winner, margin and holes of a final won on the course', () => {
    const decidedFinal = facts(miniCupRound({ finalHole10: 5 }));
    expect(decidedFinal).toMatchObject({
      formatLabel: 'Sluttspill',
      band: 'matchplay',
      winnerName: 'Alice',
      scoredHoles: 18,
      // Nine holes, so a win on the last one went the distance.
      matchplay: { undecided: false, winnerName: 'Alice', margin: '1up', decidedAtHole: null },
    });
    expect(decidedFinal.decidedByTiebreak).toBeUndefined();
  });

  it('an all square final has a winner, says the rule decided it, and has no margin', () => {
    expect(facts(miniCupRound())).toMatchObject({
      winnerName: 'Alice',
      decidedByTiebreak: true,
      matchplay: { undecided: false, winnerName: 'Alice', margin: null },
    });
  });

  it('a final the organiser decided has a winner, no margin, and no tie to speak of', () => {
    const decided = facts(
      knockoutBall({ bracket: { size: 8, round: 2, ball: 1 }, awarded: [{ match: 'final', seat: 1 }] }),
    );
    expect(decided).toMatchObject({
      winnerName: 'Alice',
      matchplay: { undecided: false, winnerName: 'Alice', margin: null, decidedAtHole: null },
    });
    expect(decided.decidedByTiebreak).toBeUndefined();
  });

  it('a finalist without «ja» keeps the final out, a semifinalist does not', () => {
    const hidden = facts(miniCupRound(), new Set(['a', 'b', 'd']));
    expect(hidden.winnerName).toBeNull();
    expect(hidden.matchplay).toBeUndefined();
    expect(hidden.decidedByTiebreak).toBeUndefined();
    expect(facts(miniCupRound(), new Set(['a', 'c'])).winnerName).toBe('Alice');
  });

  it('a round that stopped in the semifinals has no final', () => {
    expect(facts(miniCupRound({ through: 3 }))).toMatchObject({
      winnerName: null,
      scoredHoles: 3,
      matchplay: { undecided: true },
    });
  });
});

describe('a ball in a knockout for eight or sixteen — the facts say which match it is, and what it gave (#3199)', () => {
  const nameByUserId = names(['a', 'Alice'], ['b', 'Bob'], ['c', 'Charlie'], ['d', 'Dave']);
  const match = (size: KnockoutBracket['size'], round: KnockoutBracket['round'], ball: number, through?: number) =>
    buildRoundReportFacts({
      result: knockoutBall({ bracket: { size, round, ball }, bLeavesAfter: 18, through }),
      nameByUserId,
      gameMode: 'mini_cup',
      ...BASE,
    }).knockoutMatch;

  it.each([
    [8, 1, 1, 'semifinalen', 'er videre til finalen i runde 2'],
    [16, 1, 4, 'kvartfinalen', 'er videre til semifinalen i runde 2'],
    [8, 2, 1, 'finalen', 'vant hele sluttspillet'],
    [8, 2, 2, 'kampen om 5. plass', 'fikk 5. plass i sluttspillet'],
    [16, 2, 4, 'kampen om 13. plass', 'fikk 13. plass i sluttspillet'],
  ] as const)('%i players, round %i, ball %i', (size, round, ball, name, winner) => {
    expect(match(size, round, ball)).toEqual({ name, winner });
  });

  it('a match without a winner says only which match it is', () => {
    expect(match(8, 1, 1, 3)).toEqual({ name: 'semifinalen', winner: null });
  });

  it('a knockout for four has none', () => {
    const four = buildRoundReportFacts({ result: miniCupRound(), nameByUserId, gameMode: 'mini_cup', ...BASE });
    expect(four).not.toHaveProperty('knockoutMatch');
  });
});

describe('mixed_round — places by points (#3209)', () => {
  const nameByUserId = names(['a', 'Alice'], ['b', 'Bob'], ['c', 'Charlie'], ['d', 'Dave']);
  const facts = (opts?: Parameters<typeof mixedRoundResult>[0]) =>
    buildRoundReportFacts({ result: mixedRoundResult(opts), nameByUserId, gameMode: 'mixed_round', ...BASE });

  it('names the winner, and counts the holes the engine counts', () => {
    expect(facts()).toMatchObject({ formatLabel: MODE_LABELS.mixed_round, band: 'placement', winnerName: 'Alice', scoredHoles: 18 });
    expect(facts({ through: 12 }).scoredHoles).toBe(12);
    expect(facts({ through: 0 }).scoredHoles).toBe(0);
  });

  it('a withdrawn player with the most points is not the winner', () => {
    expect(facts({ withdrawn: ['a', 'c'] }).winnerName).toBe('Dave');
  });

  describe('three who share the win', () => {
    const base = mixedRoundResult();
    const tied = {
      ...base,
      players: base.players.map((p) => (p.userId === 'b' ? { ...p, rank: 4 } : { ...p, points: 7.5, rank: 1 })),
    };
    const report = (allowed?: string[]) =>
      buildRoundReportFacts({
        result: tied,
        nameByUserId,
        gameMode: 'mixed_round',
        ...BASE,
        ...(allowed ? { aiAllowedUserIds: new Set(allowed) } : {}),
      });

    it('names all of them, and writes a half with a comma', () => {
      expect(report().winnerName).toBe('Alice / Charlie / Dave');
      expect(report().standings.map((row) => row.scoreLabel)).toEqual(['7,5 poeng', '7,5 poeng', '7,5 poeng', '2,5 poeng']);
    });

    it('names no winner when one of them has said no', () => {
      expect(report(['a', 'b', 'c']).winnerName).toBeNull();
      expect(report(['a', 'c', 'd']).winnerName).toBe('Alice / Charlie / Dave');
    });
  });

  it('names no winner when nobody has a point', () => {
    expect(facts({ through: 0 }).winnerName).toBeNull();
  });
});
