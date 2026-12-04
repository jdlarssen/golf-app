import { describe, it, expect } from 'vitest';
import { compute } from './fourballMatchplay';
import { MIXED_PAR_18 } from '../__fixtures__/mixedPar';
import type {
  GameModeConfig,
  ScoringContext,
  ScoringHole,
  ScoringPlayer,
  ScoringHoleScore,
} from './types';

// ---------------------------------------------------------------------------
// Fixture-builders. Speilet singlesMatchplay.test.ts-mønsteret slik at
// scoring-suite-en bruker konsistent test-stil på tvers av matchplay-modusene.
// ---------------------------------------------------------------------------

function par4Holes(count: number): ScoringHole[] {
  return Array.from({ length: count }, (_, i) => ({
    number: i + 1,
    par: 4,
    strokeIndex: i + 1,
  }));
}

function makeCtx(opts: {
  players: ScoringPlayer[];
  holes: ScoringHole[];
  scores: ScoringHoleScore[];
  allowancePct?: number;
}): ScoringContext {
  const config: GameModeConfig = {
    kind: 'fourball_matchplay',
    team_size: 2,
    teams_count: 2,
    allowance_pct: opts.allowancePct ?? 100,
  };
  return {
    game: {
      id: 'g-4b',
      game_mode: 'fourball_matchplay',
      mode_config: config,
    },
    players: opts.players,
    holes: opts.holes,
    scores: opts.scores,
  };
}

function fourSides(): ScoringPlayer[] {
  return [
    { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
    { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
    { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
    { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
  ];
}

// ---------------------------------------------------------------------------
// Hovedscenarier
// ---------------------------------------------------------------------------

describe('compute — fourball matchplay basis', () => {
  it('side 1 vinner 3&2 mat-em: leder 3 hull med 2 igjen etter hull 16', () => {
    // Side 1 vinner hull 1-3 (en av spillerne par, motstandere bogey).
    // Hull 4-16 tied (alle par). Etter hull 16 er det 3 up / 2 igjen → mat-em 3&2.
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 16; h++) {
      if (h <= 3) {
        scores.push({ userId: 'a1', holeNumber: h, gross: 4 }); // par (best for side 1)
        scores.push({ userId: 'a2', holeNumber: h, gross: 5 });
        scores.push({ userId: 'b1', holeNumber: h, gross: 5 }); // bogey
        scores.push({ userId: 'b2', holeNumber: h, gross: 5 });
      } else {
        // Alle par → tied
        scores.push({ userId: 'a1', holeNumber: h, gross: 4 });
        scores.push({ userId: 'a2', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b1', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b2', holeNumber: h, gross: 4 });
      }
    }
    const ctx = makeCtx({
      players: fourSides(),
      holes: par4Holes(18),
      scores,
    });
    const r = compute(ctx);
    expect(r.kind).toBe('fourball_matchplay');
    expect(r.holesUp).toBe(3);
    expect(r.holesPlayed).toBe(16);
    expect(r.holesRemaining).toBe(2);
    expect(r.result).toEqual({
      winner: 'side1',
      marginUp: 3,
      decidedAtHole: 16,
      remainingAtDecision: 2,
      formatted: '3&2',
    });
  });

  it('AS etter 18 hull: hver side vinner 9 hull → result=AS', () => {
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 18; h++) {
      if (h % 2 === 1) {
        // Side 1 vinner: minst én partner med 3, motstander 4
        scores.push({ userId: 'a1', holeNumber: h, gross: 3 });
        scores.push({ userId: 'a2', holeNumber: h, gross: 5 });
        scores.push({ userId: 'b1', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b2', holeNumber: h, gross: 5 });
      } else {
        scores.push({ userId: 'a1', holeNumber: h, gross: 4 });
        scores.push({ userId: 'a2', holeNumber: h, gross: 5 });
        scores.push({ userId: 'b1', holeNumber: h, gross: 3 });
        scores.push({ userId: 'b2', holeNumber: h, gross: 5 });
      }
    }
    const ctx = makeCtx({
      players: fourSides(),
      holes: par4Holes(18),
      scores,
    });
    const r = compute(ctx);
    expect(r.holesUp).toBe(0);
    expect(r.holesPlayed).toBe(18);
    expect(r.holesRemaining).toBe(0);
    expect(r.result).toEqual({
      winner: 'tied',
      marginUp: 0,
      decidedAtHole: 18,
      remainingAtDecision: 0,
      formatted: 'AS',
    });
  });

  it('1up etter 18: side 2 vinner ett hull mer enn side 1', () => {
    const scores: ScoringHoleScore[] = [];
    // Hull 1-8: side 1 vinner
    for (let h = 1; h <= 8; h++) {
      scores.push({ userId: 'a1', holeNumber: h, gross: 3 });
      scores.push({ userId: 'a2', holeNumber: h, gross: 5 });
      scores.push({ userId: 'b1', holeNumber: h, gross: 4 });
      scores.push({ userId: 'b2', holeNumber: h, gross: 5 });
    }
    // Hull 9-17: side 2 vinner (9 hull)
    for (let h = 9; h <= 17; h++) {
      scores.push({ userId: 'a1', holeNumber: h, gross: 4 });
      scores.push({ userId: 'a2', holeNumber: h, gross: 5 });
      scores.push({ userId: 'b1', holeNumber: h, gross: 3 });
      scores.push({ userId: 'b2', holeNumber: h, gross: 5 });
    }
    // Hull 18: tied
    scores.push({ userId: 'a1', holeNumber: 18, gross: 4 });
    scores.push({ userId: 'a2', holeNumber: 18, gross: 4 });
    scores.push({ userId: 'b1', holeNumber: 18, gross: 4 });
    scores.push({ userId: 'b2', holeNumber: 18, gross: 4 });

    const ctx = makeCtx({
      players: fourSides(),
      holes: par4Holes(18),
      scores,
    });
    const r = compute(ctx);
    expect(r.holesUp).toBe(-1);
    expect(r.holesPlayed).toBe(18);
    expect(r.result).toEqual({
      winner: 'side2',
      marginUp: 1,
      decidedAtHole: 18,
      remainingAtDecision: 0,
      formatted: '1up',
    });
  });

  it('tied hole: lik best-netto begge sider → result=tied, ingen endring i holesUp', () => {
    const ctx = makeCtx({
      players: fourSides(),
      holes: par4Holes(1),
      scores: [
        { userId: 'a1', holeNumber: 1, gross: 4 },
        { userId: 'a2', holeNumber: 1, gross: 5 },
        { userId: 'b1', holeNumber: 1, gross: 5 },
        { userId: 'b2', holeNumber: 1, gross: 4 },
      ],
    });
    const r = compute(ctx);
    expect(r.holes[0].side1BestNet).toBe(4);
    expect(r.holes[0].side2BestNet).toBe(4);
    expect(r.holes[0].result).toBe('tied');
    expect(r.holesPlayed).toBe(1);
    expect(r.holesUp).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Best-ball-aggregering på siden
// ---------------------------------------------------------------------------

describe('compute — best-ball per side', () => {
  it('begge partnere på side 1 mangler gross → side1BestNet=null, hullet unplayed', () => {
    const ctx = makeCtx({
      players: fourSides(),
      holes: par4Holes(1),
      scores: [
        // Bare side 2 har gross
        { userId: 'b1', holeNumber: 1, gross: 4 },
        { userId: 'b2', holeNumber: 1, gross: 5 },
      ],
    });
    const r = compute(ctx);
    expect(r.holes[0].side1BestNet).toBeNull();
    expect(r.holes[0].side2BestNet).toBe(4);
    expect(r.holes[0].result).toBe('unplayed');
    expect(r.holesPlayed).toBe(0);
    expect(r.holesUp).toBe(0);
  });

  it('én partner med gross på en side teller fortsatt: hull avgjort', () => {
    // Side 1: bare a1 har gross (4 netto), a2 mangler. Side 2: begge har gross.
    // Best-ball-tradisjon: én er nok → side1BestNet=4, hull avgjøres.
    const ctx = makeCtx({
      players: fourSides(),
      holes: par4Holes(1),
      scores: [
        { userId: 'a1', holeNumber: 1, gross: 4 },
        // a2 mangler
        { userId: 'b1', holeNumber: 1, gross: 5 },
        { userId: 'b2', holeNumber: 1, gross: 5 },
      ],
    });
    const r = compute(ctx);
    expect(r.holes[0].side1BestNet).toBe(4);
    expect(r.holes[0].side2BestNet).toBe(5);
    expect(r.holes[0].result).toBe('side1_wins');
    expect(r.holes[0].side1ContributorIds).toEqual(['a1']);
    expect(r.holesPlayed).toBe(1);
    expect(r.holesUp).toBe(1);
  });

  it('tie på best-netto innenfor siden: contributors inneholder begge partnere', () => {
    // Begge partnere på side 1 har netto 4 → contributors = [a1, a2]
    const ctx = makeCtx({
      players: fourSides(),
      holes: par4Holes(1),
      scores: [
        { userId: 'a1', holeNumber: 1, gross: 4 },
        { userId: 'a2', holeNumber: 1, gross: 4 },
        { userId: 'b1', holeNumber: 1, gross: 5 },
        { userId: 'b2', holeNumber: 1, gross: 6 },
      ],
    });
    const r = compute(ctx);
    expect(r.holes[0].side1BestNet).toBe(4);
    expect(r.holes[0].side1ContributorIds.sort()).toEqual(['a1', 'a2']);
    // Per-spiller isContributor markert for begge
    const side1 = r.holes[0].side1Players;
    expect(side1.every((p) => p.isContributor)).toBe(true);
    // Side 2: best er 5 (b1), b2 ikke contributor
    expect(r.holes[0].side2BestNet).toBe(5);
    expect(r.holes[0].side2ContributorIds).toEqual(['b1']);
  });
});

// ---------------------------------------------------------------------------
// Allowance-pipeline
// ---------------------------------------------------------------------------

describe('compute — allowance-pipeline', () => {
  it('allowance 0% (brutto): effectiveHandicap=0 for alle, netto = gross', () => {
    const players: ScoringPlayer[] = [
      { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 18 },
      { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 12 },
      { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 20 },
      { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 8 },
    ];
    const ctx = makeCtx({
      players,
      holes: par4Holes(1),
      scores: [
        { userId: 'a1', holeNumber: 1, gross: 5 },
        { userId: 'a2', holeNumber: 1, gross: 4 },
        { userId: 'b1', holeNumber: 1, gross: 5 },
        { userId: 'b2', holeNumber: 1, gross: 4 },
      ],
      allowancePct: 0,
    });
    const r = compute(ctx);
    // Hver sides effektive HCP er 0 → ingen extra strokes, netto = gross
    for (const sp of r.sides[0].players) expect(sp.effectiveHandicap).toBe(0);
    for (const sp of r.sides[1].players) expect(sp.effectiveHandicap).toBe(0);
    for (const pc of r.holes[0].side1Players) {
      expect(pc.extraStrokes).toBe(0);
      expect(pc.net).toBe(pc.gross);
    }
    // Best netto = 4 begge sider (a2 / b2) → tied
    expect(r.holes[0].side1BestNet).toBe(4);
    expect(r.holes[0].side2BestNet).toBe(4);
    expect(r.holes[0].result).toBe('tied');
  });

  it('allowance 85% (WHS-default): effectiveHandicap = round(ch * 0.85)', () => {
    const players: ScoringPlayer[] = [
      { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 20 },
      { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 10 },
      { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 4 },
      { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
    ];
    const ctx = makeCtx({
      players,
      holes: par4Holes(18),
      scores: [],
      allowancePct: 85,
    });
    const r = compute(ctx);
    // applyAllowance(20, 85) = round(17) = 17
    // applyAllowance(10, 85) = round(8.5) = 9 (Math.round rounds half-up for positive)
    // applyAllowance(4, 85)  = round(3.4) = 3
    // applyAllowance(0, 85)  = 0
    const sideById = new Map<string, number>();
    for (const sp of r.sides[0].players) sideById.set(sp.userId, sp.effectiveHandicap);
    for (const sp of r.sides[1].players) sideById.set(sp.userId, sp.effectiveHandicap);
    expect(sideById.get('a1')).toBe(17);
    expect(sideById.get('a2')).toBe(9);
    expect(sideById.get('b1')).toBe(3);
    expect(sideById.get('b2')).toBe(0);
  });

  it('allowance 50%: effectiveHandicap halveres', () => {
    const players: ScoringPlayer[] = [
      { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 20 },
      { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 10 },
      { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 18 },
      { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
    ];
    const ctx = makeCtx({
      players,
      holes: par4Holes(1),
      scores: [],
      allowancePct: 50,
    });
    const r = compute(ctx);
    const sideById = new Map<string, number>();
    for (const sp of r.sides[0].players) sideById.set(sp.userId, sp.effectiveHandicap);
    for (const sp of r.sides[1].players) sideById.set(sp.userId, sp.effectiveHandicap);
    expect(sideById.get('a1')).toBe(10);
    expect(sideById.get('a2')).toBe(5);
    expect(sideById.get('b1')).toBe(9);
    expect(sideById.get('b2')).toBe(0);
  });

  it('høy CH får 2 slag på SI 1 (CH=20, 100%): netto = gross − 2 på SI 1', () => {
    // courseHandicap 20 → effektiv 20 (100%) → strokesForHole(20, 1) = 2
    const players: ScoringPlayer[] = [
      { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 20 },
      { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
      { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
      { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
    ];
    const ctx = makeCtx({
      players,
      // SI 1 på hull 1
      holes: [{ number: 1, par: 4, strokeIndex: 1 }],
      scores: [
        { userId: 'a1', holeNumber: 1, gross: 6 },
        { userId: 'a2', holeNumber: 1, gross: 6 },
        { userId: 'b1', holeNumber: 1, gross: 5 },
        { userId: 'b2', holeNumber: 1, gross: 5 },
      ],
      allowancePct: 100,
    });
    const r = compute(ctx);
    // a1 får 2 ekstra slag på SI 1
    const a1Cell = r.holes[0].side1Players.find((p) => p.userId === 'a1');
    expect(a1Cell?.extraStrokes).toBe(2);
    expect(a1Cell?.net).toBe(4);
    // Best netto side 1 = 4 (a1), best netto side 2 = 5 → side 1 vinner
    expect(r.holes[0].side1BestNet).toBe(4);
    expect(r.holes[0].side2BestNet).toBe(5);
    expect(r.holes[0].result).toBe('side1_wins');
  });
});

// ---------------------------------------------------------------------------
// Per-kjønn-tees (#240)
// ---------------------------------------------------------------------------

describe('compute — blandet-kjønn-tees (#240)', () => {
  it('side1Par og side2Par leses fra parByGender via første partners teeGender', () => {
    const ctx = makeCtx({
      players: [
        { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0, teeGender: 'mens' },
        { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 0, teeGender: 'mens' },
        { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0, teeGender: 'ladies' },
        { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0, teeGender: 'ladies' },
      ],
      holes: [
        { number: 1, par: 4, parByGender: { mens: 4, ladies: 5, juniors: 4 }, strokeIndex: 1 },
      ],
      scores: [
        { userId: 'a1', holeNumber: 1, gross: 4 },
        { userId: 'a2', holeNumber: 1, gross: 4 },
        { userId: 'b1', holeNumber: 1, gross: 4 },
        { userId: 'b2', holeNumber: 1, gross: 4 },
      ],
    });
    const r = compute(ctx);
    expect(r.holes[0].side1Par).toBe(4);
    expect(r.holes[0].side2Par).toBe(5);
    expect(r.holes[0].par).toBe(4); // backward-compat = side1Par
    // Netto er fortsatt lik (begge 4) → tied; SI-allokering avhenger ikke av par
    expect(r.holes[0].result).toBe('tied');
  });
});

// ---------------------------------------------------------------------------
// Sortering + sides-tuple
// ---------------------------------------------------------------------------

describe('compute — sides-tuple og deterministisk player-sortering', () => {
  it('sides[0]=side1, sides[1]=side2 uavhengig av input-rekkefølge', () => {
    const players: ScoringPlayer[] = [
      { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
      { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
      { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
      { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
    ];
    const ctx = makeCtx({
      players,
      holes: par4Holes(1),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.sides[0].sideNumber).toBe(1);
    expect(r.sides[1].sideNumber).toBe(2);
    // Spillere innen siden er sortert deterministisk (på userId)
    expect(r.sides[0].players.map((p) => p.userId)).toEqual(['a1', 'a2']);
    expect(r.sides[1].players.map((p) => p.userId)).toEqual(['b1', 'b2']);
  });
});

// ---------------------------------------------------------------------------
// Defensiv empty-shell
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// #1441 — segment-aware compute(). ctx.holes er antall hull i scope (front9/
// back9/full) — compute() skal ikke hardkode 18 noe sted i denne banen.
// ---------------------------------------------------------------------------

describe('compute — 9-hulls-scope (#1441)', () => {
  function sideWinsScore(
    hole: number,
    winnerPair: ['a1' | 'a2' | 'b1' | 'b2', 'a1' | 'a2' | 'b1' | 'b2'],
    loserPair: ['a1' | 'a2' | 'b1' | 'b2', 'a1' | 'a2' | 'b1' | 'b2'],
  ): ScoringHoleScore[] {
    return [
      { userId: winnerPair[0], holeNumber: hole, gross: 3 },
      { userId: winnerPair[1], holeNumber: hole, gross: 9 },
      { userId: loserPair[0], holeNumber: hole, gross: 9 },
      { userId: loserPair[1], holeNumber: hole, gross: 9 },
    ];
  }

  function tiedScore(hole: number): ScoringHoleScore[] {
    return [
      { userId: 'a1', holeNumber: hole, gross: 4 },
      { userId: 'a2', holeNumber: hole, gross: 9 },
      { userId: 'b1', holeNumber: hole, gross: 4 },
      { userId: 'b2', holeNumber: hole, gross: 9 },
    ];
  }

  it('«AS» etter 9 hull: 4 hull hver, siste hull tied', () => {
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 4; h++) {
      scores.push(...sideWinsScore(h, ['a1', 'a2'], ['b1', 'b2']));
    }
    for (let h = 5; h <= 8; h++) {
      scores.push(...sideWinsScore(h, ['b1', 'b2'], ['a1', 'a2']));
    }
    scores.push(...tiedScore(9));

    const ctx = makeCtx({ players: fourSides(), holes: par4Holes(9), scores });
    const r = compute(ctx);
    expect(r.holesUp).toBe(0);
    expect(r.holesPlayed).toBe(9);
    expect(r.holesRemaining).toBe(0);
    expect(r.result).toEqual({
      winner: 'tied',
      marginUp: 0,
      decidedAtHole: 9,
      remainingAtDecision: 0,
      formatted: 'AS',
    });
  });

  it('«2up» som sluttresultat etter 9 hull — avgjort på siste hull, ikke tidligere', () => {
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 8; h++) {
      scores.push(...tiedScore(h));
    }
    scores.push(...sideWinsScore(9, ['a1', 'a2'], ['b1', 'b2']));

    const ctx = makeCtx({ players: fourSides(), holes: par4Holes(9), scores });
    const r = compute(ctx);
    expect(r.holesPlayed).toBe(9);
    expect(r.holesUp).toBe(1);
    expect(r.result).toEqual({
      winner: 'side1',
      marginUp: 1,
      decidedAtHole: 9,
      remainingAtDecision: 0,
      formatted: '1up',
    });
  });

  it('«5&4» — maks mat-em-margin over 9 hull: side 1 vinner hull 1-5', () => {
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 5; h++) {
      scores.push(...sideWinsScore(h, ['a1', 'a2'], ['b1', 'b2']));
    }
    const ctx = makeCtx({ players: fourSides(), holes: par4Holes(9), scores });
    const r = compute(ctx);
    expect(r.holesPlayed).toBe(5);
    expect(r.holesUp).toBe(5);
    expect(r.holesRemaining).toBe(4);
    expect(r.result).toEqual({
      winner: 'side1',
      marginUp: 5,
      decidedAtHole: 5,
      remainingAtDecision: 4,
      formatted: '5&4',
    });
  });

  it('back9: hull-numre 10-18, men remaining telles på antall spilte hull, ikke hull-nummer', () => {
    const back9Holes: ScoringHole[] = Array.from({ length: 9 }, (_, i) => ({
      number: i + 10,
      par: 4,
      strokeIndex: i + 1,
    }));
    const scores: ScoringHoleScore[] = [];
    for (let h = 10; h <= 12; h++) {
      scores.push(...sideWinsScore(h, ['a1', 'a2'], ['b1', 'b2']));
    }
    const ctx = makeCtx({ players: fourSides(), holes: back9Holes, scores });
    const r = compute(ctx);
    expect(r.holes.map((h) => h.holeNumber)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(r.holesPlayed).toBe(3);
    expect(r.holesUp).toBe(3);
    expect(r.holesRemaining).toBe(6);
    expect(r.result).toBeNull();
  });

  it('emptyShell (feil spiller-fordeling) reflekterer scope-lengden: 9 hull inn → holesRemaining=9', () => {
    const ctx = makeCtx({
      players: [
        { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
      ],
      holes: par4Holes(9),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.holesRemaining).toBe(9);
  });
});

describe('compute — defensiv empty-shell ved feil spiller-fordeling', () => {
  it('0 spillere → empty shell, ikke kast', () => {
    const ctx = makeCtx({
      players: [],
      holes: par4Holes(18),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.holes).toEqual([]);
    expect(r.holesUp).toBe(0);
    expect(r.holesPlayed).toBe(0);
    expect(r.holesRemaining).toBe(18);
    expect(r.result).toBeNull();
  });

  it('empty shell har side 1 og side 2 med to tomme plasser og handicap 0', () => {
    const empty = { userId: '', courseHandicap: 0, effectiveHandicap: 0 };
    const r = compute(makeCtx({ players: [], holes: par4Holes(18), scores: [] }));
    expect(r.sides).toEqual([
      { sideNumber: 1, players: [empty, empty] },
      { sideNumber: 2, players: [empty, empty] },
    ]);
  });

  it('hull i omvendt rekkefølge gir samme match: 10&8, avgjort etter hull 10', () => {
    // Side 1 vinner hull 1–10, side 2 hull 11–18. Leses hullene baklengs, blir det 2up.
    const scores: ScoringHoleScore[] = Array.from({ length: 18 }, (_, i) =>
      fourSides().map((p) => ({
        userId: p.userId,
        holeNumber: i + 1,
        gross: p.teamNumber === 1 ? (i < 10 ? 3 : 5) : 4,
      })),
    ).flat();
    const sorted = compute(makeCtx({ players: fourSides(), holes: par4Holes(18), scores }));
    const reversed = compute(makeCtx({ players: fourSides(), holes: par4Holes(18).reverse(), scores }));
    expect(sorted.result?.formatted).toBe('10&8');
    expect(reversed).toEqual(sorted);
  });

  it('3 spillere på én side (overbooket) → empty shell', () => {
    // #1814 gjorde 1 spiller per side gyldig (makkeren spiller alene), men
    // FLERE enn 2 er fortsatt en umulig fourball-side.
    const ctx = makeCtx({
      players: [
        { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'a3', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
        { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
      ],
      holes: par4Holes(18),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.holes).toEqual([]);
    expect(r.result).toBeNull();
  });

  it('tom side (2 mot 0) → empty shell', () => {
    const ctx = makeCtx({
      players: [
        { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
      ],
      holes: par4Holes(18),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.holes).toEqual([]);
    expect(r.result).toBeNull();
  });

  it('alle 4 på samme side → empty shell', () => {
    const ctx = makeCtx({
      players: [
        { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'a3', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'a4', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
      ],
      holes: par4Holes(18),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.holes).toEqual([]);
    expect(r.holesUp).toBe(0);
  });

  it('manglende allowance_pct i mode_config → defensiv 100 (full HCP)', () => {
    // Hvis draft-state har en buggy mode_config uten allowance_pct, skal
    // scoring-laget defensivt bruke 100 % heller enn å kaste. Validatoren
    // i fase 4 garanterer feltet ved publish; dette er kun for draft-trygghet.
    const players: ScoringPlayer[] = [
      { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 18 },
      { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
      { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
      { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
    ];
    // Tving inn en mode_config UTEN allowance_pct ved å caste manuelt
    const ctx: ScoringContext = {
      game: {
        id: 'g-broken',
        game_mode: 'fourball_matchplay',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        mode_config: { kind: 'fourball_matchplay', team_size: 2, teams_count: 2 } as any,
      },
      players,
      holes: par4Holes(1),
      scores: [],
    };
    const r = compute(ctx);
    // Forventer at a1 har effektiv HCP 18 (100 % fallback)
    const a1 = r.sides[0].players.find((p) => p.userId === 'a1');
    expect(a1?.effectiveHandicap).toBe(18);
  });
});

// ---------------------------------------------------------------------------
// #1458/#1506: fourball har sin egen hull-walk (best-ball per side) og manglet
// samme mat-em-frysing som singles fikk i #800. Uten den formaterer walken kun
// slutt-aggregatene → «Xup» der golf-standarden er «X&Y».
// ---------------------------------------------------------------------------

describe('compute — lukk-ute-form fryses i fourballs egen walk (#1458/#1506)', () => {
  it('«5&4» selv om side 2 vinner hull 15-18: mat-em på hull 14 (5 up, 4 igjen)', () => {
    // Side 1 vinner hull 1-5 (beste netto 3 mot 5), hull 6-14 tied → 5 up / 4
    // igjen etter hull 14 = mat-em «5&4». Hull 15-18 vinnes av side 2 →
    // sluttaggregat holesUp=1. Uten fix: «1up». Med fix: frosset «5&4».
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 18; h++) {
      if (h <= 5) {
        // side 1 best = 3, side 2 best = 5 → side 1 vinner
        scores.push({ userId: 'a1', holeNumber: h, gross: 3 });
        scores.push({ userId: 'a2', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b1', holeNumber: h, gross: 5 });
        scores.push({ userId: 'b2', holeNumber: h, gross: 5 });
      } else if (h <= 14) {
        // alle par → tied
        scores.push({ userId: 'a1', holeNumber: h, gross: 4 });
        scores.push({ userId: 'a2', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b1', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b2', holeNumber: h, gross: 4 });
      } else {
        // side 2 best = 3, side 1 best = 5 → side 2 vinner
        scores.push({ userId: 'a1', holeNumber: h, gross: 5 });
        scores.push({ userId: 'a2', holeNumber: h, gross: 5 });
        scores.push({ userId: 'b1', holeNumber: h, gross: 3 });
        scores.push({ userId: 'b2', holeNumber: h, gross: 4 });
      }
    }
    const ctx = makeCtx({
      players: fourSides(),
      holes: par4Holes(18),
      scores,
      allowancePct: 0, // gross-only, CH 0 → net = gross
    });
    const r = compute(ctx);
    expect(r.holesPlayed).toBe(18);
    expect(r.holesUp).toBe(1); // sluttaggregat 5 − 4 = 1 (beviser frysing)
    expect(r.result).not.toBeNull();
    expect(r.result!.formatted).toBe('5&4');
    expect(r.result!.winner).toBe('side1');
    expect(r.result!.decidedAtHole).toBe(14);
    expect(r.result!.remainingAtDecision).toBe(4);
    expect(r.result!.marginUp).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// #1814: en makker som blir stående alene etter et trekk i cupen kan spille
// videre — én ball mot to. «Best ball av én» er hens egen ball, så hull-for-
// hull-sammenlikningen er uendret; det eneste som må vike er eksakt-2-vakta.
// ---------------------------------------------------------------------------

describe('compute — én spiller mot to (#1814)', () => {
  /** Side 1 er alene; side 2 er komplett. Alle med spillehandicap 0. */
  function soloVsPair(): ScoringPlayer[] {
    return [
      { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
      { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
      { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
    ];
  }

  it('scorer hull for hull og avgjør matchen: alenespilleren vinner 3&2', () => {
    // Hull 1-3: a1 par mot begge motstandernes bogey → 3 up.
    // Hull 4-16: alle par → tied. Etter hull 16: 3 up, 2 igjen → mat-em «3&2».
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 16; h++) {
      scores.push({ userId: 'a1', holeNumber: h, gross: 4 });
      const opponentGross = h <= 3 ? 5 : 4;
      scores.push({ userId: 'b1', holeNumber: h, gross: opponentGross });
      scores.push({ userId: 'b2', holeNumber: h, gross: opponentGross });
    }
    const r = compute(
      makeCtx({ players: soloVsPair(), holes: par4Holes(18), scores }),
    );

    expect(r.result).toEqual({
      winner: 'side1',
      marginUp: 3,
      decidedAtHole: 16,
      remainingAtDecision: 2,
      formatted: '3&2',
    });
    expect(r.holesUp).toBe(3);
    expect(r.holesPlayed).toBe(16);
  });

  it('lar den ene ballen være sidens best-ball, med alenespilleren som contributor', () => {
    const scores: ScoringHoleScore[] = [
      { userId: 'a1', holeNumber: 1, gross: 5 },
      { userId: 'b1', holeNumber: 1, gross: 4 },
      { userId: 'b2', holeNumber: 1, gross: 6 },
    ];
    const r = compute(
      makeCtx({ players: soloVsPair(), holes: par4Holes(1), scores }),
    );

    const hole = r.holes[0];
    expect(hole.side1Players).toHaveLength(1);
    expect(hole.side1BestNet).toBe(5);
    expect(hole.side1ContributorIds).toEqual(['a1']);
    // Motstandersiden er uendret: beste av to baller teller.
    expect(hole.side2BestNet).toBe(4);
    expect(hole.result).toBe('side2_wins');
  });

  it('gir alenespilleren sin egen slag-allokering (ingen fantom-makker)', () => {
    const players: ScoringPlayer[] = [
      { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 18 },
      { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
      { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
    ];
    const r = compute(
      makeCtx({
        players,
        holes: par4Holes(1),
        scores: [
          { userId: 'a1', holeNumber: 1, gross: 5 },
          { userId: 'b1', holeNumber: 1, gross: 4 },
          { userId: 'b2', holeNumber: 1, gross: 4 },
        ],
      }),
    );

    expect(r.sides[0].players).toHaveLength(1);
    expect(r.sides[0].players[0].userId).toBe('a1');
    expect(r.sides[0].players[0].effectiveHandicap).toBe(18);
    // 18 i spillehandicap = ett ekstra slag på SI 1 → netto 4, hullet deles.
    expect(r.holes[0].side1BestNet).toBe(4);
    expect(r.holes[0].result).toBe('tied');
  });

  it('takler at BEGGE sider står med én spiller hver', () => {
    const r = compute(
      makeCtx({
        players: [
          { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
          { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
        ],
        holes: par4Holes(1),
        scores: [
          { userId: 'a1', holeNumber: 1, gross: 4 },
          { userId: 'b1', holeNumber: 1, gross: 5 },
        ],
      }),
    );

    expect(r.sides[0].players).toHaveLength(1);
    expect(r.sides[1].players).toHaveLength(1);
    expect(r.holes[0].result).toBe('side1_wins');
    expect(r.holesUp).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// #2997 (F15/F16): a new match (`match_strokes: 'difference'`) gives the
// lowest player 0 and the others the share of the difference to the lowest
// (NGF vedlegg C s. 76; s. 8: the share goes on the difference). The share is
// taken of the unrounded course handicap when the start froze it.
// ---------------------------------------------------------------------------

describe('compute — slag etter differansen til den laveste (#2997, F15)', () => {
  function newMatchCtx(players: ScoringPlayer[], allowancePct: number): ScoringContext {
    return {
      game: {
        id: 'g-4b-diff',
        game_mode: 'fourball_matchplay',
        mode_config: {
          kind: 'fourball_matchplay',
          team_size: 2,
          teams_count: 2,
          allowance_pct: allowancePct,
          match_strokes: 'difference',
        },
      },
      players,
      holes: par4Holes(18),
      scores: [],
    };
  }
  const p = (
    userId: string,
    teamNumber: number,
    courseHandicap: number,
    rawCourseHandicap?: number | null,
  ): ScoringPlayer => ({ userId, teamNumber, flightNumber: 1, courseHandicap, rawCourseHandicap });
  const effective = (ctx: ScoringContext) =>
    Object.fromEntries(
      compute(ctx).sides.flatMap((s) => s.players.map((sp) => [sp.userId, sp.effectiveHandicap])),
    );
  const strokesOnSi = (ctx: ScoringContext, userId: string) =>
    compute(ctx).holes.map(
      (h) => [...h.side1Players, ...h.side2Players].find((c) => c.userId === userId)?.extraStrokes,
    );

  it('C/2 eksempel 2 ved 90 %: 10, 18, 27 og 39 gir 0, 7, 15 og 26 slag', () => {
    const ctx = newMatchCtx([p('a', 1, 10), p('b', 1, 18), p('c', 2, 27), p('d', 2, 39)], 90);
    expect(effective(ctx)).toEqual({ a: 0, b: 7, c: 15, d: 26 });
    expect(strokesOnSi(ctx, 'b')).toEqual([...Array(7).fill(1), ...Array(11).fill(0)]);
    expect(strokesOnSi(ctx, 'c')).toEqual([...Array(15).fill(1), ...Array(3).fill(0)]);
    expect(strokesOnSi(ctx, 'd')).toEqual([...Array(8).fill(2), ...Array(10).fill(1)]);
  });

  it('ved 85 % med 1 og 4: 85 % av 3 er 2,55, altså 3 slag', () => {
    const ctx = newMatchCtx([p('a', 1, 1), p('b', 1, 4), p('c', 2, 1), p('d', 2, 1)], 85);
    expect(effective(ctx)).toEqual({ a: 0, b: 3, c: 0, d: 0 });
  });

  it('C/3 med +4, 2, 11 og 23 ved 90 %: 0, 5, 14 og 24', () => {
    const ctx = newMatchCtx([p('a', 1, -4), p('b', 1, 2), p('c', 2, 11), p('d', 2, 23)], 90);
    expect(effective(ctx)).toEqual({ a: 0, b: 5, c: 14, d: 24 });
  });

  it('den laveste kan stå på motstandersiden: begge på side 1 får differansen', () => {
    const ctx = newMatchCtx([p('a', 1, 20), p('b', 1, 30), p('c', 2, 10), p('d', 2, 10)], 100);
    expect(effective(ctx)).toEqual({ a: 10, b: 20, c: 0, d: 0 });
  });

  it('regner differansen av det urundede banehandicapet og runder én gang (F16)', () => {
    // 90 % of 20,4 − 9,5 = 9,81 → 10. Rounded first: 90 % of 20 − 10 = 9.
    const ctx = newMatchCtx(
      [p('a', 1, 10, 9.5), p('b', 1, 20, 20.4), p('c', 2, 10, 9.5), p('d', 2, 10, 9.5)],
      90,
    );
    expect(effective(ctx)).toEqual({ a: 0, b: 10, c: 0, d: 0 });
  });

  it('én spiller mot to (#1814): den laveste av de tre som spiller er null', () => {
    const ctx = newMatchCtx([p('a', 1, 18), p('c', 2, 10), p('d', 2, 27)], 90);
    expect(effective(ctx)).toEqual({ a: 7, c: 0, d: 15 });
  });

  it('uten flagget (match opprettet før): egne slag, 9, 16, 24 og 35 ved 90 %', () => {
    const ctx = makeCtx({
      players: [p('a', 1, 10), p('b', 1, 18), p('c', 2, 27), p('d', 2, 39)],
      holes: par4Holes(18),
      scores: [],
      allowancePct: 90,
    });
    expect(effective(ctx)).toEqual({ a: 9, b: 16, c: 24, d: 35 });
  });

  it('uten flagget og med urundet tall: egen andel av det urundede, rundet én gang (F16)', () => {
    // 90 % of 20,5 is 18,45 → 18; the frozen 21 would give 18,9 → 19.
    const ctx = makeCtx({
      players: [p('a', 1, 21, 20.5), p('b', 1, 0, 0), p('c', 2, 0, 0), p('d', 2, 0, 0)],
      holes: par4Holes(18),
      scores: [],
      allowancePct: 90,
    });
    expect(effective(ctx).a).toBe(18);
  });
});

describe('compute — ulik par (#2941, F17)', () => {
  const players = (): ScoringPlayer[] =>
    fourSides().map((p) => ({ ...p, teeGender: p.userId === 'b2' ? 'ladies' : 'mens' }));
  const withConfig = (extra: object): ScoringContext => ({
    ...makeCtx({ players: players(), holes: MIXED_PAR_18, scores: [], allowancePct: 90 }),
    game: {
      id: 'g-4b',
      game_mode: 'fourball_matchplay',
      mode_config: {
        kind: 'fourball_matchplay',
        team_size: 2,
        teams_count: 2,
        allowance_pct: 90,
        match_strokes: 'difference',
        ...extra,
      } as GameModeConfig,
    },
  });
  const effective = (ctx: ScoringContext) =>
    compute(ctx).sides.flatMap((s) => s.players.map((p) => p.effectiveHandicap));

  it('uten par_strokes er alle på 0 (en match opprettet før)', () => {
    expect(effective(withConfig({}))).toEqual([0, 0, 0, 0]);
  });

  it('med par_strokes får damen to hele slag ved 90 %', () => {
    expect(effective(withConfig({ par_strokes: 'difference' }))).toEqual([0, 0, 0, 2]);
  });
});
