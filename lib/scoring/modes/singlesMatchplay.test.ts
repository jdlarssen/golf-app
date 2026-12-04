import { describe, it, expect } from 'vitest';
import { compute, computeMatchResult, computeMatchplayRunningStatus } from './singlesMatchplay';
import { MIXED_PAR_18 } from '../__fixtures__/mixedPar';
import type {
  ScoringContext,
  ScoringHole,
  ScoringPlayer,
  ScoringHoleScore,
} from './types';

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
}): ScoringContext {
  return {
    game: {
      id: 'g-mp',
      game_mode: 'singles_matchplay',
      mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
    },
    ...opts,
  };
}

function side1And2(): ScoringPlayer[] {
  return [
    { userId: 'a', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
    { userId: 'b', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
  ];
}

describe('computeMatchResult', () => {
  it('returnerer null mens matchen er live (få hull spilt, ikke mat-em)', () => {
    expect(computeMatchResult(1, 5, 13)).toBeNull();
    expect(computeMatchResult(0, 9, 9)).toBeNull();
    expect(computeMatchResult(-2, 10, 8)).toBeNull();
  });

  it('returnerer mat-em-result når |holesUp| > holesRemaining (3&2)', () => {
    // 3 hull foran med 2 hull igjen, side 1 leder
    const r = computeMatchResult(3, 16, 2);
    expect(r).toEqual({
      winner: 'side1',
      marginUp: 3,
      decidedAtHole: 16,
      remainingAtDecision: 2,
      formatted: '3&2',
    });
  });

  it('returnerer mat-em-result for side 2 (4&3)', () => {
    const r = computeMatchResult(-4, 15, 3);
    expect(r).toEqual({
      winner: 'side2',
      marginUp: 4,
      decidedAtHole: 15,
      remainingAtDecision: 3,
      formatted: '4&3',
    });
  });

  it('returnerer "AS" etter 18 hull spilt med holesUp=0', () => {
    const r = computeMatchResult(0, 18, 0);
    expect(r).toEqual({
      winner: 'tied',
      marginUp: 0,
      decidedAtHole: 18,
      remainingAtDecision: 0,
      formatted: 'AS',
    });
  });

  it('returnerer "Nup" etter 18 hull med holesUp != 0', () => {
    const r = computeMatchResult(2, 18, 0);
    expect(r).toEqual({
      winner: 'side1',
      marginUp: 2,
      decidedAtHole: 18,
      remainingAtDecision: 0,
      formatted: '2up',
    });
  });

  it('returnerer "Nup" for side 2 etter 18 hull', () => {
    const r = computeMatchResult(-1, 18, 0);
    expect(r).toEqual({
      winner: 'side2',
      marginUp: 1,
      decidedAtHole: 18,
      remainingAtDecision: 0,
      formatted: '1up',
    });
  });

  it('grensetilfelle: |holesUp| === holesRemaining er IKKE mat-em (kan fortsatt nivelleres)', () => {
    // 3 up med 3 hull igjen — taper kan fortsatt vinne alle tre og dekke
    // gapet (selv om de ikke kan vinne match). Matchen avgjøres ikke før
    // gapet er strengt større enn igjenværende hull.
    expect(computeMatchResult(3, 15, 3)).toBeNull();
    expect(computeMatchResult(-3, 15, 3)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// #1441 — segment-aware totalHoles. computeMatchResult tar en 4. parameter
// (default 18) slik at 9-hulls-matcher (front9/back9) får riktig «AS»/mat-em/
// «Nup»-grense i stedet for å alltid regne mot 18.
// ---------------------------------------------------------------------------

describe('computeMatchResult — totalHoles-parameter (#1441, 9-hulls-scope)', () => {
  it('default (ingen totalHoles-argument) er uendret 18-hulls-oppførsel', () => {
    expect(computeMatchResult(2, 18, 0)).toEqual({
      winner: 'side1',
      marginUp: 2,
      decidedAtHole: 18,
      remainingAtDecision: 0,
      formatted: '2up',
    });
  });

  it('«AS» etter 9 hull spilt med totalHoles=9', () => {
    const r = computeMatchResult(0, 9, 0, 9);
    expect(r).toEqual({
      winner: 'tied',
      marginUp: 0,
      decidedAtHole: 9,
      remainingAtDecision: 0,
      formatted: 'AS',
    });
  });

  it('«2up» som sluttresultat etter 9 hull (avgjort på siste hull, ikke tidligere)', () => {
    const r = computeMatchResult(2, 9, 0, 9);
    expect(r).toEqual({
      winner: 'side1',
      marginUp: 2,
      decidedAtHole: 9,
      remainingAtDecision: 0,
      formatted: '2up',
    });
  });

  it('maks margin over 9 hull er «5&4» (vinner alle 5 første, 4 igjen)', () => {
    const r = computeMatchResult(5, 5, 4, 9);
    expect(r).toEqual({
      winner: 'side1',
      marginUp: 5,
      decidedAtHole: 5,
      remainingAtDecision: 4,
      formatted: '5&4',
    });
  });

  it('mat-em «3&2» over 9 hull (7 spilt, 2 igjen, 3 up)', () => {
    const r = computeMatchResult(-3, 7, 2, 9);
    expect(r).toEqual({
      winner: 'side2',
      marginUp: 3,
      decidedAtHole: 7,
      remainingAtDecision: 2,
      formatted: '3&2',
    });
  });

  it('live midt i en 9-hulls-match (ikke mat-em) → null', () => {
    expect(computeMatchResult(1, 5, 4, 9)).toBeNull();
  });

  it('grensetilfelle over 9: |holesUp| === holesRemaining er ikke mat-em', () => {
    expect(computeMatchResult(2, 7, 2, 9)).toBeNull();
  });
});

describe('compute — singles matchplay basis', () => {
  it('side 1 vinner 4&3: leder 4 up etter hull 15, 3 hull igjen', () => {
    // Side 1 vinner 4 hull (1, 2, 3, 4), 11 hull tied. Etter hull 15:
    // side1Wins = 4, side2Wins = 0, holesPlayed = 15, holesRemaining = 3.
    // |4| > 3 → mat-em med 4&3.
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 15; h++) {
      if (h <= 4) {
        // side 1 vinner: side 1 par, side 2 bogey
        scores.push({ userId: 'a', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b', holeNumber: h, gross: 5 });
      } else {
        // tied: begge par
        scores.push({ userId: 'a', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b', holeNumber: h, gross: 4 });
      }
    }

    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(18),
      scores,
    });
    const r = compute(ctx);
    expect(r.kind).toBe('singles_matchplay');
    expect(r.holesUp).toBe(4);
    expect(r.holesPlayed).toBe(15);
    expect(r.holesRemaining).toBe(3);
    expect(r.result).toEqual({
      winner: 'side1',
      marginUp: 4,
      decidedAtHole: 15,
      remainingAtDecision: 3,
      formatted: '4&3',
    });
  });

  it('all square 18 hull: hver side vinner 9 hull → "AS"', () => {
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 18; h++) {
      // Annenhver hull: side 1 vinner først, så side 2.
      if (h % 2 === 1) {
        // side 1 vinner
        scores.push({ userId: 'a', holeNumber: h, gross: 3 });
        scores.push({ userId: 'b', holeNumber: h, gross: 4 });
      } else {
        // side 2 vinner
        scores.push({ userId: 'a', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b', holeNumber: h, gross: 3 });
      }
    }
    const ctx = makeCtx({
      players: side1And2(),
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

  it('lukk-ute «10&8»: side 1 vinner hull 1–10, side 2 vinner 11–18 (alle 18 tastet)', () => {
    // Matchen avgjøres etter hull 10: side1=10, side2=0 → 10 up med 8 igjen.
    // Hull 11–18 er tastet inn i etterkant (side2 vinner dem alle).
    // Sluttresultat etter 18: holesUp=2 — men golf-standarden er «10&8» (#800).
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 18; h++) {
      if (h <= 10) {
        scores.push({ userId: 'a', holeNumber: h, gross: 3 });
        scores.push({ userId: 'b', holeNumber: h, gross: 4 });
      } else {
        scores.push({ userId: 'a', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b', holeNumber: h, gross: 3 });
      }
    }
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(18),
      scores,
    });
    const r = compute(ctx);
    expect(r.holesUp).toBe(2); // endelig holesUp etter alle 18 (side2 hentet inn 8)
    expect(r.holesPlayed).toBe(18);
    // Golf-korrekt: mat-em etter hull 10 → «10&8», ikkje «2up»
    expect(r.result?.formatted).toBe('10&8');
    expect(r.result?.winner).toBe('side1');
    expect(r.result?.marginUp).toBe(10);
    expect(r.result?.remainingAtDecision).toBe(8);
  });

  it('tied hole: lik netto → result="tied", bidrar ikke til holesUp', () => {
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(1),
      scores: [
        { userId: 'a', holeNumber: 1, gross: 4 },
        { userId: 'b', holeNumber: 1, gross: 4 },
      ],
    });
    const r = compute(ctx);
    expect(r.holes[0].result).toBe('tied');
    expect(r.holesUp).toBe(0);
    expect(r.holesPlayed).toBe(1);
  });

  it('unplayed hole: én side mangler gross → result="unplayed", teller ikke som spilt', () => {
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(1),
      scores: [{ userId: 'a', holeNumber: 1, gross: 4 }],
    });
    const r = compute(ctx);
    expect(r.holes[0].result).toBe('unplayed');
    expect(r.holes[0].side1Gross).toBe(4);
    expect(r.holes[0].side2Gross).toBeNull();
    expect(r.holesPlayed).toBe(0);
    expect(r.holesUp).toBe(0);
  });

  it('begge sider mangler gross → result="unplayed"', () => {
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(1),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.holes[0].result).toBe('unplayed');
    expect(r.holesPlayed).toBe(0);
    expect(r.holesUp).toBe(0);
  });

  it('live midt i runden (10 hull spilt, ikke mat-em) → result=null', () => {
    // 1 up etter 10 hull, 8 hull igjen — ikke mat-em
    const scores: ScoringHoleScore[] = [];
    scores.push({ userId: 'a', holeNumber: 1, gross: 3 });
    scores.push({ userId: 'b', holeNumber: 1, gross: 4 });
    for (let h = 2; h <= 10; h++) {
      scores.push({ userId: 'a', holeNumber: h, gross: 4 });
      scores.push({ userId: 'b', holeNumber: h, gross: 4 });
    }
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(18),
      scores,
    });
    const r = compute(ctx);
    expect(r.holesUp).toBe(1);
    expect(r.holesPlayed).toBe(10);
    expect(r.holesRemaining).toBe(8);
    expect(r.result).toBeNull();
  });

  it('0 hull spilt → holesUp=0, holesPlayed=0, result=null', () => {
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(18),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.holesUp).toBe(0);
    expect(r.holesPlayed).toBe(0);
    expect(r.holesRemaining).toBe(18);
    expect(r.result).toBeNull();
  });

  it('inkluderer extra strokes via courseHandicap (HCP-stroke vinner hullet)', () => {
    // Side 1 har CH=18 → 1 ekstra slag på alle hull. Side 2 har CH=0.
    // Hull 1: side 1 brutto 5 → netto 4. Side 2 brutto 5 → netto 5.
    // Side 1 vinner hullet på netto.
    const players: ScoringPlayer[] = [
      { userId: 'a', teamNumber: 1, flightNumber: 1, courseHandicap: 18 },
      { userId: 'b', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
    ];
    const ctx = makeCtx({
      players,
      holes: par4Holes(1),
      scores: [
        { userId: 'a', holeNumber: 1, gross: 5 },
        { userId: 'b', holeNumber: 1, gross: 5 },
      ],
    });
    const r = compute(ctx);
    expect(r.holes[0].side1Extra).toBe(1);
    expect(r.holes[0].side2Extra).toBe(0);
    expect(r.holes[0].side1Net).toBe(4);
    expect(r.holes[0].side2Net).toBe(5);
    expect(r.holes[0].result).toBe('side1_wins');
    expect(r.holesUp).toBe(1);
  });

  it('per-hull-rad inneholder par + strokeIndex fra ctx.holes', () => {
    const ctx = makeCtx({
      players: side1And2(),
      holes: [
        { number: 1, par: 5, strokeIndex: 7 },
        { number: 2, par: 3, strokeIndex: 15 },
      ],
      scores: [
        { userId: 'a', holeNumber: 1, gross: 5 },
        { userId: 'b', holeNumber: 1, gross: 5 },
      ],
    });
    const r = compute(ctx);
    expect(r.holes[0]).toMatchObject({ holeNumber: 1, par: 5, strokeIndex: 7 });
    expect(r.holes[1]).toMatchObject({ holeNumber: 2, par: 3, strokeIndex: 15 });
  });

  it('sides-tuple er sortert side 1, så side 2 (uavhengig av input-rekkefølge)', () => {
    const players: ScoringPlayer[] = [
      // Side 2 først i input
      { userId: 'b', teamNumber: 2, flightNumber: 2, courseHandicap: 5 },
      { userId: 'a', teamNumber: 1, flightNumber: 1, courseHandicap: 10 },
    ];
    const ctx = makeCtx({
      players,
      holes: par4Holes(1),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.sides[0].sideNumber).toBe(1);
    expect(r.sides[0].userId).toBe('a');
    expect(r.sides[0].courseHandicap).toBe(10);
    expect(r.sides[1].sideNumber).toBe(2);
    expect(r.sides[1].userId).toBe('b');
    expect(r.sides[1].courseHandicap).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// Bug #800: «18up» vises når alle 18 hull tastes inn etter at matchen er
// matematisk avgjort. Korrekt golfformat er «X&Y» (lukk-ute-form).
// ---------------------------------------------------------------------------

describe('compute — lukk-ute-form når alle 18 hull er spilt men matchen var avgjort tidligere (#800)', () => {
  it('«10&8» når side 1 vinner alle 18 hull (avgjort etter hull 10)', () => {
    // side1 vinner alle 18 hull: par vs par+3 på hvert hull.
    // Matchen avgjøres etter hull 10: side1Wins=10, side2Wins=0 → 10 up med 8 igjen.
    // Hull 11–18 er spilt men matchen var allerede over.
    // Uten fix: compute() sender (holesUp=18, holesPlayed=18, holesRemaining=0)
    //   til computeMatchResult → «18up».
    // Med fix: mat-em fanges etter hull 10 → «10&8».
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 18; h++) {
      scores.push({ userId: 'a', holeNumber: h, gross: 4 }); // par
      scores.push({ userId: 'b', holeNumber: h, gross: 7 }); // triple bogey (+3)
    }
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(18),
      scores,
    });
    const r = compute(ctx);
    expect(r.holesPlayed).toBe(18);
    expect(r.holesUp).toBe(18);
    expect(r.result).not.toBeNull();
    expect(r.result!.formatted).toBe('10&8');
    expect(r.result!.winner).toBe('side1');
    expect(r.result!.marginUp).toBe(10);
    expect(r.result!.remainingAtDecision).toBe(8);
  });

  it('«5&4» via compute() — mat-em mid-runde, hull 15–18 tastet i etterkant', () => {
    // side1 vinner hull 1–3 og 13–14, hull 4–12 tied, hull 15–18 tastet (tied).
    // Etter hull 14: side1Wins=5, played=14, remaining=4 → |5|>4 = mat-em → «5&4».
    // Hull 15–18 spilles likevel (alle tied).
    // Sluttresultat: holesPlayed=18, holesUp=5.
    // Uten fix: «5up». Etter fix: mat-em-snapshot etter hull 14 → «5&4».
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 18; h++) {
      if (h <= 3 || (h >= 13 && h <= 14)) {
        // side1 vinner
        scores.push({ userId: 'a', holeNumber: h, gross: 3 }); // birdie
        scores.push({ userId: 'b', holeNumber: h, gross: 5 }); // bogey
      } else {
        // tied
        scores.push({ userId: 'a', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b', holeNumber: h, gross: 4 });
      }
    }
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(18),
      scores,
    });
    const r = compute(ctx);
    expect(r.holesPlayed).toBe(18);
    expect(r.holesUp).toBe(5); // sluttresultat etter alle 18
    expect(r.result).not.toBeNull();
    // Mat-em skjedde etter hull 14 med 5 up og 4 igjen → «5&4»
    expect(r.result!.formatted).toBe('5&4');
    expect(r.result!.winner).toBe('side1');
    expect(r.result!.marginUp).toBe(5);
    expect(r.result!.remainingAtDecision).toBe(4);
  });

  it('«3&1» via compute() — side 1 vinner hull 1–2 og 17, hull 3–16 og 18 tied', () => {
    // side1 vinner hull 1, 2 (holesUp=2). Hull 3–16 tied (holesUp forblir 2).
    // Etter hull 16: played=16, remaining=2 → |2|>2? NEI (lik, ikkje større) → ikke mat-em.
    // side1 vinner hull 17 (holesUp=3). Etter hull 17: played=17, remaining=1 → |3|>1 = mat-em → «3&1».
    // Hull 18 tastes inn (tied) etter at matchen er avgjort.
    // Sluttresultat: holesPlayed=18, holesUp=3.
    // Uten fix: «3up». Etter fix: mat-em-snapshot etter hull 17 → «3&1».
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 18; h++) {
      if (h <= 2 || h === 17) {
        // side1 vinner
        scores.push({ userId: 'a', holeNumber: h, gross: 3 });
        scores.push({ userId: 'b', holeNumber: h, gross: 5 });
      } else {
        // tied
        scores.push({ userId: 'a', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b', holeNumber: h, gross: 4 });
      }
    }
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(18),
      scores,
    });
    const r = compute(ctx);
    expect(r.holesPlayed).toBe(18);
    expect(r.holesUp).toBe(3);
    // Skal returnere lukk-ute-form etter hull 17, IKKE «3up»
    expect(r.result).not.toBeNull();
    expect(r.result!.formatted).toBe('3&1');
    expect(r.result!.winner).toBe('side1');
    expect(r.result!.marginUp).toBe(3);
    expect(r.result!.remainingAtDecision).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// #1441 — segment-aware compute(). ctx.holes er antall hull i scope (front9/
// back9/full) — compute() skal ikke hardkode 18 noe sted i denne banen.
// ---------------------------------------------------------------------------

describe('compute — 9-hulls-scope (#1441)', () => {
  it('«AS» etter 9 hull: hver side vinner like mange, ingen mat-em', () => {
    // Hull 1-8 delt likt (4-4), hull 9 tied → 4-4-1(tied) = AS.
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 8; h++) {
      if (h % 2 === 1) {
        scores.push({ userId: 'a', holeNumber: h, gross: 3 });
        scores.push({ userId: 'b', holeNumber: h, gross: 4 });
      } else {
        scores.push({ userId: 'a', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b', holeNumber: h, gross: 3 });
      }
    }
    scores.push({ userId: 'a', holeNumber: 9, gross: 4 });
    scores.push({ userId: 'b', holeNumber: 9, gross: 4 });

    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(9),
      scores,
    });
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

  it('«2up» som sluttresultat etter 9 hull — avgjort på siste hull, ikke tidligere (regresjon: ikke «2&0»)', () => {
    // Side 1 vinner kun hull 9; hull 1-8 tied. Aldri mat-em underveis
    // (|holesUp| overstiger aldri holesRemaining før siste hull).
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 9; h++) {
      if (h === 9) {
        scores.push({ userId: 'a', holeNumber: h, gross: 3 });
        scores.push({ userId: 'b', holeNumber: h, gross: 5 });
      } else {
        scores.push({ userId: 'a', holeNumber: h, gross: 4 });
        scores.push({ userId: 'b', holeNumber: h, gross: 4 });
      }
    }
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(9),
      scores,
    });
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
      scores.push({ userId: 'a', holeNumber: h, gross: 3 });
      scores.push({ userId: 'b', holeNumber: h, gross: 5 });
    }
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(9),
      scores,
    });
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

  it('back9: hull-numre 10-18, men remaining/decided telles på antall spilte hull, ikke hull-nummer', () => {
    // Kun hull 10-12 (av back9-scopet 10-18) er tastet inn så langt; side 1
    // vinner alle tre. holesRemaining skal telle "6 hull igjen av scopet"
    // (9 totalt − 3 spilt), ikke noe avledet fra at hull-nummeret er 12 av 18.
    const scores: ScoringHoleScore[] = [];
    for (let h = 10; h <= 12; h++) {
      scores.push({ userId: 'a', holeNumber: h, gross: 3 });
      scores.push({ userId: 'b', holeNumber: h, gross: 5 });
    }
    const back9Holes: ScoringHole[] = Array.from({ length: 9 }, (_, i) => ({
      number: i + 10,
      par: 4,
      strokeIndex: i + 1,
    }));
    const ctx = makeCtx({
      players: side1And2(),
      holes: back9Holes,
      scores,
    });
    const r = compute(ctx);
    expect(r.holes.map((h) => h.holeNumber)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(r.holesPlayed).toBe(3);
    expect(r.holesUp).toBe(3);
    expect(r.holesRemaining).toBe(6);
    expect(r.result).toBeNull(); // 3 up med 6 igjen — ikke mat-em ennå
  });

  it('back9 mat-em: side 1 vinner hull 10-14 (5 av 9) → «5&4», ikke forvekslet med hull-nummer 14', () => {
    const scores: ScoringHoleScore[] = [];
    for (let h = 10; h <= 14; h++) {
      scores.push({ userId: 'a', holeNumber: h, gross: 3 });
      scores.push({ userId: 'b', holeNumber: h, gross: 5 });
    }
    const back9Holes: ScoringHole[] = Array.from({ length: 9 }, (_, i) => ({
      number: i + 10,
      par: 4,
      strokeIndex: i + 1,
    }));
    const ctx = makeCtx({
      players: side1And2(),
      holes: back9Holes,
      scores,
    });
    const r = compute(ctx);
    expect(r.holesPlayed).toBe(5);
    expect(r.holesRemaining).toBe(4);
    expect(r.result?.formatted).toBe('5&4');
    expect(r.result?.decidedAtHole).toBe(5); // antall spilte hull, ikke hull-nummer 14
  });

  it('score på hull utenfor scope (hull 3 i en back9-match) ignoreres og påvirker ikke resultatet', () => {
    const back9Holes: ScoringHole[] = Array.from({ length: 9 }, (_, i) => ({
      number: i + 10,
      par: 4,
      strokeIndex: i + 1,
    }));
    // Legitime back9-scores: side 1 vinner hull 10, resten tied.
    const scores: ScoringHoleScore[] = [
      { userId: 'a', holeNumber: 10, gross: 3 },
      { userId: 'b', holeNumber: 10, gross: 5 },
    ];
    for (let h = 11; h <= 18; h++) {
      scores.push({ userId: 'a', holeNumber: h, gross: 4 });
      scores.push({ userId: 'b', holeNumber: h, gross: 4 });
    }
    // Fiendtlig/støy-rad på hull 3 — utenfor scope for denne back9-matchen.
    // Side 2 "vinner" den stort, men den skal ikke telle.
    scores.push({ userId: 'a', holeNumber: 3, gross: 10 });
    scores.push({ userId: 'b', holeNumber: 3, gross: 2 });

    const ctx = makeCtx({
      players: side1And2(),
      holes: back9Holes,
      scores,
    });
    const r = compute(ctx);
    expect(r.holes).toHaveLength(9); // ikke 10 — hull 3 er ikke en del av result-rekka
    expect(r.holesPlayed).toBe(9);
    expect(r.holesUp).toBe(1); // kun hull 10 avgjør — hull 3 uteblir helt
    expect(r.result?.formatted).toBe('1up');
  });

  it('emptyShell (feil sider) reflekterer scope-lengden, ikke hardkodet 18: 9 hull inn → holesRemaining=9', () => {
    const ctx = makeCtx({
      players: [{ userId: 'a', teamNumber: 1, flightNumber: 1, courseHandicap: 0 }],
      holes: par4Holes(9),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.holesRemaining).toBe(9);
  });
});

describe('compute — defensiv fallback ved feil sider', () => {
  it('1 spiller → tom shell (validatoren skal stoppe dette ved publish)', () => {
    const ctx = makeCtx({
      players: [{ userId: 'a', teamNumber: 1, flightNumber: 1, courseHandicap: 0 }],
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

  it('3 spillere → tom shell (matchplay krever EKSAKT 2 sider)', () => {
    const ctx = makeCtx({
      players: [
        { userId: 'a', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'b', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'c', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
      ],
      holes: par4Holes(18),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.holes).toEqual([]);
    expect(r.result).toBeNull();
  });

  it('begge spillere på samme side → tom shell', () => {
    const ctx = makeCtx({
      players: [
        { userId: 'a', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'b', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
      ],
      holes: par4Holes(18),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.holes).toEqual([]);
  });

  it('tom shell har side 1 og side 2 uten spiller og med handicap 0', () => {
    const ctx = makeCtx({ players: [], holes: par4Holes(18), scores: [] });
    expect(compute(ctx).sides).toEqual([
      { sideNumber: 1, userId: '', courseHandicap: 0 },
      { sideNumber: 2, userId: '', courseHandicap: 0 },
    ]);
  });
});

describe('compute — hullrekkefølgen', () => {
  it('hull i omvendt rekkefølge gir samme match: 10&8, avgjort etter hull 10', () => {
    // a vinner hull 1–10, b vinner hull 11–18. Leses hullene baklengs, blir det 2up.
    const scores: ScoringHoleScore[] = Array.from({ length: 18 }, (_, i) => [
      { userId: 'a', holeNumber: i + 1, gross: i < 10 ? 3 : 5 },
      { userId: 'b', holeNumber: i + 1, gross: 4 },
    ]).flat();
    const sorted = compute(makeCtx({ players: side1And2(), holes: par4Holes(18), scores }));
    const reversed = compute(makeCtx({ players: side1And2(), holes: par4Holes(18).reverse(), scores }));
    expect(sorted.result?.formatted).toBe('10&8');
    expect(reversed).toEqual(sorted);
  });
});

describe('computeMatchplayRunningStatus — hull igjen', () => {
  it('holesRemaining er hullene minus de spilte, 0 når alle er spilt', () => {
    const holes = par4Holes(3).map((h) => ({ number: h.number, strokeIndex: h.strokeIndex }));
    const side = (userId: string) => ({ userId, courseHandicap: 0 });
    const scores = (n: number) =>
      new Map(
        Array.from({ length: n }, (_, i) => [
          [`a#${i + 1}`, 4],
          [`b#${i + 1}`, 4],
        ] as const).flat(),
      );
    expect(computeMatchplayRunningStatus(holes, side('a'), side('b'), scores(1)).holesRemaining).toBe(2);
    expect(computeMatchplayRunningStatus(holes, side('a'), side('b'), scores(3)).holesRemaining).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Per-kjønn-par (#240). I matchplay kan side 1 og side 2 spille fra ulike
// tees (typisk herre vs dame). Hver side får sin egen par-referanse via
// parFor() slik at netto-sammenligning per hull skjer mot riktig par per
// side.
// ---------------------------------------------------------------------------

describe('compute — per-gender par (#240)', () => {
  it('side1Par og side2Par reflekterer hver sides teeGender', () => {
    // Side 1 herre (par_mens=4), side 2 dame (par_ladies=5). Begge gross=4,
    // CH=0. Netto er lik gross for begge — selve hull-resultatet er tied
    // (netto 4 vs netto 4) — men par-feltene skal vise ulike verdier.
    const ctx = makeCtx({
      players: [
        { userId: 'a', teamNumber: 1, flightNumber: 1, courseHandicap: 0, teeGender: 'mens' },
        { userId: 'b', teamNumber: 2, flightNumber: 2, courseHandicap: 0, teeGender: 'ladies' },
      ],
      holes: [
        { number: 1, par: 4, parByGender: { mens: 4, ladies: 5, juniors: 4 }, strokeIndex: 1 },
      ],
      scores: [
        { userId: 'a', holeNumber: 1, gross: 4 },
        { userId: 'b', holeNumber: 1, gross: 4 },
      ],
    });
    const r = compute(ctx);
    expect(r.holes[0].side1Par).toBe(4);
    expect(r.holes[0].side2Par).toBe(5);
    // Backward-compat: par-feltet er fortsatt satt og speiler side1Par.
    expect(r.holes[0].par).toBe(4);
    // Hull-resultat: netto er lik begge → tied
    expect(r.holes[0].result).toBe('tied');
  });

  it('faller tilbake til hole.par når parByGender ikke er satt', () => {
    const ctx = makeCtx({
      players: side1And2(),
      holes: par4Holes(1),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.holes[0].par).toBe(4);
    expect(r.holes[0].side1Par).toBe(4);
    expect(r.holes[0].side2Par).toBe(4);
  });

  it('sides-tuple bærer teeGender fra ScoringPlayer', () => {
    const ctx = makeCtx({
      players: [
        { userId: 'a', teamNumber: 1, flightNumber: 1, courseHandicap: 0, teeGender: 'mens' },
        { userId: 'b', teamNumber: 2, flightNumber: 2, courseHandicap: 0, teeGender: 'ladies' },
      ],
      holes: par4Holes(1),
      scores: [],
    });
    const r = compute(ctx);
    expect(r.sides[0].teeGender).toBe('mens');
    expect(r.sides[1].teeGender).toBe('ladies');
  });
});

describe('compute — slag etter forskjellen (revisjon 20.11, nye matcher)', () => {
  // A NEW singles match carries `match_strokes: 'difference'` (stamped at
  // creation). The higher handicap gets the difference on the hardest holes;
  // the lower gets none. Same rule as the alternate shot formats.
  function ctxWith(
    config: ScoringContext['game']['mode_config'],
    ch1: number,
    ch2: number,
  ): ScoringContext {
    return {
      game: { id: 'g-mp', game_mode: 'singles_matchplay', mode_config: config },
      players: [
        { userId: 'a', teamNumber: 1, flightNumber: 1, courseHandicap: ch1 },
        { userId: 'b', teamNumber: 2, flightNumber: 2, courseHandicap: ch2 },
      ],
      holes: par4Holes(18),
      scores: [],
    };
  }
  const DIFFERENCE = {
    kind: 'singles_matchplay',
    team_size: 1,
    teams_count: 2,
    match_strokes: 'difference',
  } as const;
  const extras = (ctx: ScoringContext) =>
    compute(ctx).holes.map((h) => [h.strokeIndex, h.side1Extra, h.side2Extra]);

  it('20 mot 5: 20-spilleren får ett slag på indeks 1–15, 5-spilleren ingen', () => {
    expect(extras(ctxWith(DIFFERENCE, 20, 5))).toEqual(
      Array.from({ length: 18 }, (_, i) => [i + 1, i + 1 <= 15 ? 1 : 0, 0]),
    );
  });

  it('5 mot 20 (høyest på side 2): forskjellen går til side 2', () => {
    expect(extras(ctxWith(DIFFERENCE, 5, 20))).toEqual(
      Array.from({ length: 18 }, (_, i) => [i + 1, 0, i + 1 <= 15 ? 1 : 0]),
    );
  });

  it('forskjell over 18: 30 mot 5 gir to slag på indeks 1–7, ett på resten', () => {
    expect(extras(ctxWith(DIFFERENCE, 30, 5)).map(([, s1]) => s1)).toEqual(
      Array.from({ length: 18 }, (_, i) => (i + 1 <= 7 ? 2 : 1)),
    );
  });

  it('plusshandicap: +2 mot 10 gir 10-spilleren 12 slag, plusspilleren ingen', () => {
    const rows = extras(ctxWith(DIFFERENCE, -2, 10));
    expect(rows.map(([, s1]) => s1)).toEqual(Array(18).fill(0));
    expect(rows.map(([, , s2]) => s2)).toEqual(
      Array.from({ length: 18 }, (_, i) => (i + 1 <= 12 ? 1 : 0)),
    );
  });

  it('likt handicap gir ingen slag til noen', () => {
    expect(extras(ctxWith(DIFFERENCE, 14, 14)).flatMap(([, a, b]) => [a, b])).toEqual(
      Array(36).fill(0),
    );
  });

  it('nettoen og hullvinneren følger forskjellen', () => {
    const ctx = ctxWith(DIFFERENCE, 20, 5);
    ctx.scores = [
      // SI 16: no stroke for the 20-player any more, so 5 against 5 is halved.
      { userId: 'a', holeNumber: 16, gross: 5 },
      { userId: 'b', holeNumber: 16, gross: 5 },
    ];
    const hole16 = compute(ctx).holes[15];
    expect(hole16.side1Net).toBe(5);
    expect(hole16.side2Net).toBe(5);
    expect(hole16.result).toBe('tied');
  });

  it('en match uten nøkkelen (laget før endringen) beholder den gamle regelen', () => {
    // Finished matches are never recalculated: each side keeps its own full
    // handicap, as before.
    const legacy = { kind: 'singles_matchplay', team_size: 1, teams_count: 2 } as const;
    expect(extras(ctxWith(legacy, 20, 5))).toEqual(
      Array.from({ length: 18 }, (_, i) => [i + 1, i + 1 <= 2 ? 2 : 1, i + 1 <= 5 ? 1 : 0]),
    );
  });
});

describe('compute — ulik par (#2941, F17)', () => {
  const herre: ScoringPlayer = { userId: 'a', teamNumber: 1, flightNumber: 1, courseHandicap: 0, teeGender: 'mens' };
  const dame: ScoringPlayer = { userId: 'b', teamNumber: 2, flightNumber: 2, courseHandicap: 0, teeGender: 'ladies' };
  const withConfig = (extra: object): ScoringContext => ({
    ...makeCtx({ players: [herre, dame], holes: MIXED_PAR_18, scores: [] }),
    game: {
      id: 'g-mp',
      game_mode: 'singles_matchplay',
      mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2, match_strokes: 'difference', ...extra },
    },
  });

  it('uten par_strokes får ingen slag for forskjellen i par (en match opprettet før)', () => {
    const result = compute(withConfig({}));
    expect(result.holes.every((h) => h.side1Extra === 0 && h.side2Extra === 0)).toBe(true);
  });

  it('med par_strokes får damen på par 74 ett slag på SI 1 og 2', () => {
    const result = compute(withConfig({ par_strokes: 'difference' }));
    expect(result.holes.map((h) => h.side2Extra).slice(0, 3)).toEqual([1, 1, 0]);
    expect(result.holes.every((h) => h.side1Extra === 0)).toBe(true);
  });
});
