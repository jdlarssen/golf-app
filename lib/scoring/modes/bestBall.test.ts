import { describe, it, expect } from 'vitest';
import { netScore, bestBallForHole, teamTotal, compute } from './bestBall';
import type { GameModeConfig, ScoringContext, ScoringHoleScore } from './types';

describe('netScore', () => {
  it('subtracts strokes from gross', () => {
    expect(netScore({ gross: 6, extraStrokes: 2 })).toBe(4);
  });
  it('returns null for missing gross', () => {
    expect(netScore({ gross: null, extraStrokes: 1 })).toBeNull();
  });
  it('handles negative extra strokes (plus golfer)', () => {
    expect(netScore({ gross: 4, extraStrokes: -1 })).toBe(5);
  });
});

describe('bestBallForHole', () => {
  it('returns min of two net scores', () => {
    const r = bestBallForHole([
      { userId: 'a', gross: 6, extraStrokes: 2 },
      { userId: 'b', gross: 5, extraStrokes: 1 },
    ]);
    expect(r.teamNet).toBe(4);
    expect(r.contributors.sort()).toEqual(['a', 'b']);
  });

  it('picks the lower one', () => {
    const r = bestBallForHole([
      { userId: 'a', gross: 7, extraStrokes: 1 },
      { userId: 'b', gross: 5, extraStrokes: 1 },
    ]);
    expect(r.teamNet).toBe(4);
    expect(r.contributors).toEqual(['b']);
  });

  it('handles one missing player', () => {
    const r = bestBallForHole([
      { userId: 'a', gross: null, extraStrokes: 1 },
      { userId: 'b', gross: 5, extraStrokes: 1 },
    ]);
    expect(r.teamNet).toBe(4);
    expect(r.contributors).toEqual(['b']);
  });

  it('returns null teamNet when both missing', () => {
    const r = bestBallForHole([
      { userId: 'a', gross: null, extraStrokes: 1 },
      { userId: 'b', gross: null, extraStrokes: 1 },
    ]);
    expect(r.teamNet).toBeNull();
    expect(r.contributors).toEqual([]);
  });
});

describe('teamTotal', () => {
  it('sums all holes', () => {
    const holes = Array.from({ length: 18 }, (_, i) => ({ holeNumber: i + 1, teamNet: 4 }));
    expect(teamTotal(holes)).toEqual({ total: 72, missingHoles: [] });
  });
  it('tracks missing holes', () => {
    const holes = [
      { holeNumber: 1, teamNet: 4 },
      { holeNumber: 2, teamNet: null },
    ];
    expect(teamTotal(holes)).toEqual({ total: 4, missingHoles: [2] });
  });
  it('returns partial total when some holes are missing', () => {
    const holes = [
      { holeNumber: 1, teamNet: 4 },
      { holeNumber: 2, teamNet: null },
      { holeNumber: 3, teamNet: 3 },
    ];
    const result = teamTotal(holes);
    expect(result.total).toBe(7);  // 4 + 3, partial — caller must check missingHoles
    expect(result.missingHoles).toEqual([2]);
  });
});

// ---------------------------------------------------------------------------
// Per-kjønn-par (#240). Når hull har `parByGender` settes, leser scoring-
// laget par via `parFor(hole, player.teeGender)` per spiller — slik at
// `BestBallPlayerCell.par` bærer riktig referanse for UI-rendering.
// ---------------------------------------------------------------------------

describe('compute — per-gender par (#240)', () => {
  it('bærer riktig par per BestBallPlayerCell for blandet-kjønn-lag', () => {
    // Lag 1 har én herre (u1, par_mens=4) og én dame (u2, par_ladies=5).
    // Begge gross=5, CH=0. Per-spiller-par skal reflektere teeGender.
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 4 },
      },
      players: [
        { userId: 'u1', teamNumber: 1, flightNumber: 1, courseHandicap: 0, teeGender: 'mens' },
        { userId: 'u2', teamNumber: 1, flightNumber: 1, courseHandicap: 0, teeGender: 'ladies' },
      ],
      holes: [{ number: 1, par: 4, parByGender: { mens: 4, ladies: 5, juniors: 4 }, strokeIndex: 1 }],
      scores: [
        { userId: 'u1', holeNumber: 1, gross: 5 },
        { userId: 'u2', holeNumber: 1, gross: 5 },
      ],
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    const team1 = result.teams[0];
    const cell1 = team1.holes[0].players.find((p) => p.userId === 'u1');
    const cell2 = team1.holes[0].players.find((p) => p.userId === 'u2');
    expect(cell1?.par).toBe(4);
    expect(cell2?.par).toBe(5);
  });

  it('faller tilbake til hole.par når parByGender ikke er satt', () => {
    // Backward-compat: eksisterende fixtures uten parByGender/teeGender
    // skal fortsatt få hole.par.
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 4 },
      },
      players: [{ userId: 'u1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 }],
      holes: [{ number: 1, par: 4, strokeIndex: 1 }],
      scores: [{ userId: 'u1', holeNumber: 1, gross: 4 }],
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    expect(result.teams[0].holes[0].players[0].par).toBe(4);
  });

  it('BestBallHoleRow.par bruker første medlem som lag-representant', () => {
    // Damer først i player-listen → teamPar fra parByGender.ladies (5).
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 4 },
      },
      players: [
        { userId: 'u1', teamNumber: 1, flightNumber: 1, courseHandicap: 0, teeGender: 'ladies' },
        { userId: 'u2', teamNumber: 1, flightNumber: 1, courseHandicap: 0, teeGender: 'mens' },
      ],
      holes: [{ number: 1, par: 4, parByGender: { mens: 4, ladies: 5, juniors: 4 }, strokeIndex: 1 }],
      scores: [
        { userId: 'u1', holeNumber: 1, gross: 5 },
        { userId: 'u2', holeNumber: 1, gross: 5 },
      ],
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    expect(result.teams[0].holes[0].par).toBe(5);
  });

  it('BestBallHoleRow.par for et lag med én spiller igjen er den spillerens par', () => {
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 4 },
      },
      players: [{ userId: 'u1', teamNumber: 1, flightNumber: 1, courseHandicap: 0, teeGender: 'ladies' }],
      holes: [{ number: 1, par: 4, parByGender: { mens: 4, ladies: 5, juniors: 4 }, strokeIndex: 1 }],
      scores: [{ userId: 'u1', holeNumber: 1, gross: 5 }],
    };
    const result = compute(ctx);
    expect(result.teams[0].holes[0].par).toBe(5);
  });
});

describe('compute — rekkefølgen på lag og hull', () => {
  const players: ScoringContext['players'] = [
    { userId: 'u3', teamNumber: 2, flightNumber: 1, courseHandicap: 0 },
    { userId: 'u1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
  ];
  const holes = Array.from({ length: 3 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
  const scores: ScoringHoleScore[] = [
    { userId: 'u1', holeNumber: 1, gross: 4 },
    { userId: 'u3', holeNumber: 1, gross: 5 },
  ];
  const ctx = (h: ScoringContext['holes']): ScoringContext => ({
    game: { id: 'g1', game_mode: 'best_ball', mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 } },
    players,
    holes: h,
    scores,
  });

  it('lagene står i lagnummer-rekkefølge, ikke i rekkefølgen spillerne kom i', () => {
    expect(compute(ctx(holes)).teams.map((t) => t.teamNumber)).toEqual([1, 2]);
  });

  it('hull i omvendt rekkefølge gir hull-radene i hullnummer-rekkefølge', () => {
    const result = compute(ctx([...holes].reverse()));
    expect(result.teams[0].holes.map((h) => h.holeNumber)).toEqual([1, 2, 3]);
    expect(result).toEqual(compute(ctx(holes)));
  });

  it('toPar er satt etter nøyaktig ett spilt hull', () => {
    const result = compute(ctx(holes));
    expect(result.teams.map((t) => [t.teamNumber, t.toPar])).toEqual([
      [1, 0],
      [2, 1],
    ]);
  });
});

// ---------------------------------------------------------------------------
// WD / «trekk spiller» (#386): best-ball med redusert lag-størrelse.
//
// Leaderboard-siden filtrerer ut trukne spillere FØR ctx bygges, så
// `compute()` mottar aldri withdrawn players direkte. Disse testene verifiserer
// at scoring-laget håndterer 1-manns-lag riktig (bruker det ene
// medlemmets netto), og at et lag med null members (begge trukket)
// ikke dukker opp i resultatet.
// ---------------------------------------------------------------------------

describe('compute — WD-scenario: redusert lag-størrelse (#386)', () => {
  it('ranker 1-manns-lag korrekt (bruker eneste members netto)', () => {
    // Lag 1: u1 alene (u2 er filtrert ut som WD), CH=10, SI=1 → 1 ekstra slag
    // Lag 2: u3 + u4, begge CH=0
    // Lag 1: gross 5 - 1 = netto 4; Lag 2: gross 5 - 0 = netto 5 (begge).
    // Forventet: Lag 1 vinner (4 < 5).
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
      },
      players: [
        { userId: 'u1', teamNumber: 1, flightNumber: 1, courseHandicap: 10, teeGender: 'mens' },
        { userId: 'u3', teamNumber: 2, flightNumber: 1, courseHandicap: 0, teeGender: 'mens' },
        { userId: 'u4', teamNumber: 2, flightNumber: 1, courseHandicap: 0, teeGender: 'mens' },
      ],
      holes: [{ number: 1, par: 4, strokeIndex: 1 }],
      scores: [
        { userId: 'u1', holeNumber: 1, gross: 5 },
        { userId: 'u3', holeNumber: 1, gross: 5 },
        { userId: 'u4', holeNumber: 1, gross: 5 },
      ],
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    expect(result.teams).toHaveLength(2);
    const team1 = result.teams.find((t) => t.teamNumber === 1);
    const team2 = result.teams.find((t) => t.teamNumber === 2);
    expect(team1?.holes[0].teamNet).toBe(4);
    expect(team2?.holes[0].teamNet).toBe(5);
    expect(team1?.rank).toBe(1);
    expect(team2?.rank).toBe(2);
  });

  it('utelater lag med null members (begge WD-filtrert)', () => {
    // Kun Lag 2 har gjenværende spillere etter WD-filtrering.
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
      },
      players: [
        // Lag 1 har ingen spillere (begge filtrert som WD)
        { userId: 'u3', teamNumber: 2, flightNumber: 1, courseHandicap: 0, teeGender: 'mens' },
        { userId: 'u4', teamNumber: 2, flightNumber: 1, courseHandicap: 0, teeGender: 'mens' },
      ],
      holes: [{ number: 1, par: 4, strokeIndex: 1 }],
      scores: [
        { userId: 'u3', holeNumber: 1, gross: 4 },
        { userId: 'u4', holeNumber: 1, gross: 5 },
      ],
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    // Only team 2 appears — team 1 has no members and is never built.
    expect(result.teams).toHaveLength(1);
    expect(result.teams[0].teamNumber).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Hole-segment-bevissthet (#1441, D11). Back9-hosten på splittet cup-dag er
// et best_ball-spill: motoren må regne lagtotal over hull-i-scope, ikke
// hardkodet 18. Caller segment-filtrerer ctx.holes via `holesForSegment` FØR
// kall — 18 hull inn er identisk med i dag; 9 hull inn skal regne total,
// rank og tie-break-cascade over KUN de 9 hullene i scope.
// ---------------------------------------------------------------------------

describe('compute — hole segment-bevissthet (#1441, D11)', () => {
  function backNineHoles(): ScoringContext['holes'] {
    // Hull 10-18 (back9-nummerering), CH=0 på alle spillere under → SI er
    // irrelevant for disse testene, men skal fortsatt sendes.
    return Array.from({ length: 9 }, (_, i) => ({
      number: i + 10,
      par: 4,
      strokeIndex: i + 1,
    }));
  }

  function frontNineHoles(): ScoringContext['holes'] {
    return Array.from({ length: 9 }, (_, i) => ({
      number: i + 1,
      par: 4,
      strokeIndex: i + 1,
    }));
  }

  it('back9: lagtotal summerer kun hull 10-18', () => {
    // Ett-manns-lag (speiler #386-WD-mønsteret) for enkel netto = gross.
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
      },
      players: [{ userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 }],
      holes: backNineHoles(),
      scores: Array.from({ length: 9 }, (_, i) => ({
        userId: 'a1',
        holeNumber: i + 10,
        gross: 4,
      })),
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    const team1 = result.teams.find((t) => t.teamNumber === 1)!;
    expect(team1.total).toBe(36); // 9 hull × 4
    expect(team1.missingHoles).toEqual([]);
    expect(team1.holes).toHaveLength(9);
    expect(team1.holes.map((h) => h.holeNumber)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
  });

  it('front9: lagtotal summerer kun hull 1-9', () => {
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
      },
      players: [{ userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 }],
      holes: frontNineHoles(),
      scores: Array.from({ length: 9 }, (_, i) => ({
        userId: 'a1',
        holeNumber: i + 1,
        gross: 5,
      })),
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    const team1 = result.teams.find((t) => t.teamNumber === 1)!;
    expect(team1.total).toBe(45); // 9 hull × 5
    expect(team1.holes.map((h) => h.holeNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('ignorerer scores på hull utenfor scope (back9-spill, fiendtlig hull 3-rad)', () => {
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
      },
      players: [{ userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 }],
      holes: backNineHoles(),
      scores: [
        ...Array.from({ length: 9 }, (_, i) => ({
          userId: 'a1',
          holeNumber: i + 10,
          gross: 4,
        })),
        // Hull 3 er utenfor scope (back9-spillet har kun hull 10-18 i ctx.holes).
        // Motoren skal aldri lese denne raden — den er støy, ikke korrupsjon
        // (0151-migrasjonskommentaren).
        { userId: 'a1', holeNumber: 3, gross: 1 },
      ],
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    const team1 = result.teams.find((t) => t.teamNumber === 1)!;
    expect(team1.total).toBe(36); // uendret av hull-3-raden
    expect(team1.holes.some((h) => h.holeNumber === 3)).toBe(false);
  });

  it('back9 tie-break-cascade: hole18 (siste hull i scope) skiller lag med lik total', () => {
    // Begge lag spiller hull 10-18 (9 hull, ett-manns-lag). Total tier for
    // begge = 36, back6/back3-tier (holdt av samme sum-mønster) tier også —
    // KUN faktisk hull 18-netto skiller dem. Dette tvinger rankTeams til å
    // lese ranking-arrayet på riktig POSISJON (hull-nummer − 1), ikke bare
    // sekvensiell rekkefølge i et 9-langt array — bug fanget av denne testen
        // før fiksen (se PR/commit-historikk).
    const holes = backNineHoles();
    const players = [
      { userId: 't1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
      { userId: 't2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
    ];
    // t1: hull 10-15 = 4 hver (24), 16=5, 17=4, 18=3 → total 24+5+4+3=36
    // t2: hull 10-15 = 4 hver (24), 16=3, 17=4, 18=5 → total 24+3+4+5=36
    const t1Gross = [4, 4, 4, 4, 4, 4, 5, 4, 3];
    const t2Gross = [4, 4, 4, 4, 4, 4, 3, 4, 5];
    const scores: ScoringHoleScore[] = [];
    for (let i = 0; i < 9; i++) {
      scores.push({ userId: 't1', holeNumber: i + 10, gross: t1Gross[i] });
      scores.push({ userId: 't2', holeNumber: i + 10, gross: t2Gross[i] });
    }
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
      },
      players,
      holes,
      scores,
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    const team1 = result.teams.find((t) => t.teamNumber === 1)!;
    const team2 = result.teams.find((t) => t.teamNumber === 2)!;
    expect(team1.total).toBe(36);
    expect(team2.total).toBe(36);
    // hull 18 (siste hull i scope): t1 netto 3 < t2 netto 5 → t1 vinner tie-break.
    expect(team1.rank).toBe(1);
    expect(team2.rank).toBe(2);
    expect(team1.tiedWith).toEqual([]);
    expect(team2.tiedWith).toEqual([]);
  });

  it('18-hull (full) uendret: eksisterende ranking-oppførsel er byte-identisk', () => {
    // Speiler #635-testen over, men bekrefter eksplisitt at full-18-banen
    // (holesForSegment('full') === alle hull) ikke er påvirket av
    // segment-fiksen — samme scenario, samme forventede rank.
    const holes = Array.from({ length: 18 }, (_, i) => ({
      number: i + 1,
      par: 4,
      strokeIndex: i + 1,
    }));
    const scores: ScoringHoleScore[] = [];
    for (let h = 1; h <= 18; h++) {
      scores.push({ userId: 'a1', holeNumber: h, gross: 4 });
      scores.push({ userId: 'b1', holeNumber: h, gross: 5 });
    }
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 4 },
      },
      players: [
        { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
      ],
      holes,
      scores,
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    const team1 = result.teams.find((t) => t.teamNumber === 1)!;
    const team2 = result.teams.find((t) => t.teamNumber === 2)!;
    expect(team1.total).toBe(72);
    expect(team2.total).toBe(90);
    expect(team1.rank).toBe(1);
    expect(team2.rank).toBe(2);
  });
});

describe('compute — lag uten skår rangeres sist (#635)', () => {
  it('lag uten registrerte skår rangeres sist, ikke som vinner', () => {
    const holes = Array.from({ length: 18 }, (_, i) => ({
      number: i + 1,
      par: 4,
      strokeIndex: i + 1,
    }));
    // Lag 1 spiller alle 18 hull (best net 4/hull → total 72). Lag 2 har ingen skår.
    const scores = [];
    for (let h = 1; h <= 18; h++) {
      scores.push({ userId: 'a1', holeNumber: h, gross: 4 });
      scores.push({ userId: 'a2', holeNumber: h, gross: 5 });
    }
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 4 },
      },
      players: [
        { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
        { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
        { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
      ],
      holes,
      scores,
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    const team1 = result.teams.find((t) => t.teamNumber === 1)!;
    const team2 = result.teams.find((t) => t.teamNumber === 2)!;
    expect(team1.rank).toBe(1);
    expect(team2.rank).toBe(2);
    // Vist total upåvirket av padding.
    expect(team1.total).toBe(72);
  });
});

describe('compute — flere enn fire par (#2148)', () => {
  it('seks par med flight 1, 1, 2, 2, 3, 3 rangeres alle', () => {
    const holes = Array.from({ length: 18 }, (_, i) => ({
      number: i + 1,
      par: 4,
      strokeIndex: i + 1,
    }));
    const players: ScoringContext['players'] = [];
    const scores: ScoringHoleScore[] = [];
    for (let team = 1; team <= 6; team++) {
      const flight = Math.ceil(team / 2);
      players.push({ userId: `p${team}a`, teamNumber: team, flightNumber: flight, courseHandicap: 0 });
      players.push({ userId: `p${team}b`, teamNumber: team, flightNumber: flight, courseHandicap: 0 });
      // Lag k: best net 4 per hull, pluss (6 - k) ekstra på hull 1 → lag 6 vinner.
      for (let h = 1; h <= 18; h++) {
        scores.push({ userId: `p${team}a`, holeNumber: h, gross: h === 1 ? 4 + (6 - team) : 4 });
        scores.push({ userId: `p${team}b`, holeNumber: h, gross: h === 1 ? 4 + (6 - team) : 5 });
      }
    }
    const ctx: ScoringContext = {
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 6 },
      },
      players,
      holes,
      scores,
    };
    const result = compute(ctx);
    if (result.kind !== 'best_ball') throw new Error('expected best_ball');
    expect(result.teams).toHaveLength(6);
    const ranked = [...result.teams].sort((a, b) => a.rank - b.rank);
    expect(ranked.map((t) => t.teamNumber)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(ranked.map((t) => t.total)).toEqual([72, 73, 74, 75, 76, 77]);
  });
});

describe('compute — ranking: net_to_par (#2625)', () => {
  // #2625: a new best ball game ranks on the team's net against par over the
  // holes it has played, so a pair that is three holes behind on the course
  // does not lead on its smaller sum. Without the flag: today's rule.
  const PLAIN: GameModeConfig = { kind: 'best_ball', team_size: 2, teams_count: 2 };
  const FLAGGED = { ...PLAIN, ranking: 'net_to_par' } as GameModeConfig;
  const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));
  const players: ScoringContext['players'] = [
    { userId: 'a1', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
    { userId: 'a2', teamNumber: 1, flightNumber: 1, courseHandicap: 0 },
    { userId: 'b1', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
    { userId: 'b2', teamNumber: 2, flightNumber: 2, courseHandicap: 0 },
  ];
  /** The partner always takes one more, so the first card is the best ball. */
  function pairCards(best: string, partner: string, gross: number[]): ScoringHoleScore[] {
    return gross.flatMap((g, i) => [
      { userId: best, holeNumber: i + 1, gross: g },
      { userId: partner, holeNumber: i + 1, gross: g + 1 },
    ]);
  }
  const ctx = (mode_config: GameModeConfig, scores: ScoringHoleScore[]): ScoringContext => ({
    game: { id: 'g1', game_mode: 'best_ball', mode_config },
    players,
    holes,
    scores,
  });
  // The issue's example in best ball: pair 1 net 7 after 3 holes (−5), pair 2
  // net 17 after 6 holes (−7).
  const issueScores = [...pairCards('a1', 'a2', [2, 2, 3]), ...pairCards('b1', 'b2', [3, 3, 3, 3, 3, 2])];
  const byTeam = (r: ReturnType<typeof compute>) =>
    [...r.teams].sort((a, b) => a.teamNumber - b.teamNumber).map((t) => [t.teamNumber, t.rank, t.toPar, t.total]);

  it('the issue example: pair 2 (−7 after 6) ranks ahead of pair 1 (−5 after 3) with the flag', () => {
    const result = compute(ctx(FLAGGED, issueScores));
    expect(byTeam(result)).toEqual([
      [1, 2, -5, 7],
      [2, 1, -7, 17],
    ]);
    expect(result.ranking).toBe('net_to_par');
  });

  it('without the flag the same round keeps today’s order', () => {
    const result = compute(ctx(PLAIN, issueScores));
    expect(
      [...result.teams]
        .sort((a, b) => a.teamNumber - b.teamNumber)
        .map(({ teamNumber, rank, tiedWith, decidedBy, total }) => ({ teamNumber, rank, tiedWith, decidedBy, total })),
    ).toEqual([
      { teamNumber: 1, rank: 1, tiedWith: [], decidedBy: null, total: 7 },
      { teamNumber: 2, rank: 2, tiedWith: [], decidedBy: 'total', total: 17 },
    ]);
    expect(result.ranking).toBe('net_total');
  });

  it('toPar reads the team row par (the first member’s tee), null without a hole', () => {
    // Hole 1 is par 5 from the ladies' tee. Pair 1 is led by a lady: best net
    // 4 there is −1 against her par, not 0.
    const mixedHoles = holes.map((h) =>
      h.number === 1 ? { ...h, parByGender: { mens: 4, ladies: 5, juniors: 4 } } : h,
    );
    const result = compute({
      ...ctx(PLAIN, pairCards('a1', 'a2', [4, 4])),
      holes: mixedHoles,
      players: players.map((p) => (p.userId === 'a1' ? { ...p, teeGender: 'ladies' as const } : p)),
    });
    expect(result.teams.find((t) => t.teamNumber === 1)!.toPar).toBe(-1);
    expect(result.teams.find((t) => t.teamNumber === 2)!.toPar).toBeNull();
  });

  it('a pair without a single hole still ranks last with the flag (#635)', () => {
    const result = compute(ctx(FLAGGED, pairCards('a1', 'a2', [6, 6, 6])));
    expect(byTeam(result)).toEqual([
      [1, 1, 6, 18],
      [2, 2, null, 0],
    ]);
  });

  it('a finished round with the same par for everyone ranks the same with and without the flag', () => {
    const grossFor = (seed: number, hole: number) => 3 + ((seed * 7 + hole * 5) % 4);
    const field: ScoringContext['players'] = [1, 2, 3, 4].flatMap((team) => [
      { userId: `t${team}a`, teamNumber: team, flightNumber: team, courseHandicap: 0 },
      { userId: `t${team}b`, teamNumber: team, flightNumber: team, courseHandicap: 0 },
    ]);
    const seeds: Record<number, number> = { 1: 1, 2: 2, 3: 2, 4: 5 };
    const scores = [1, 2, 3, 4].flatMap((team) =>
      pairCards(`t${team}a`, `t${team}b`, Array.from({ length: 18 }, (_, i) => grossFor(seeds[team], i + 1))),
    );
    const shape = (mode_config: GameModeConfig) =>
      compute({ ...ctx(mode_config, scores), players: field }).teams.map(
        ({ teamNumber, rank, tiedWith, decidedBy }) => ({ teamNumber, rank, tiedWith, decidedBy }),
      );
    const withFlag = shape(FLAGGED);
    expect(withFlag).toEqual(shape(PLAIN));
    expect(withFlag.find((t) => t.teamNumber === 2)!.tiedWith).toEqual([3]);
  });
});

describe('compute — net_to_par tie-break on a part-played round (#2625)', () => {
  // Same shape as the scramble test: mixed pars, pairs in different places on
  // the course. The first card is the best ball; the partner takes one more.
  const PARS = [5, 3, 4, 4, 4, 3, 5, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 4];
  const holes = PARS.map((par, i) => ({ number: i + 1, par, strokeIndex: i + 1 }));
  const players: ScoringContext['players'] = [1, 2, 3, 4, 5].flatMap((team) => [
    { userId: `t${team}a`, teamNumber: team, flightNumber: team, courseHandicap: 0 },
    { userId: `t${team}b`, teamNumber: team, flightNumber: team, courseHandicap: 0 },
  ]);
  const card = (team: number, from: number, deltas: number[]): ScoringHoleScore[] =>
    deltas.flatMap((d, i) => {
      const gross = PARS[from + i - 1] + d;
      return [
        { userId: `t${team}a`, holeNumber: from + i, gross },
        { userId: `t${team}b`, holeNumber: from + i, gross: gross + 1 },
      ];
    });
  const scores = [
    ...card(1, 1, [1, 0, 0, 0, 0]),
    ...card(2, 1, [0, 0, 0, 0, 0, 0, 0, 0, -1]),
    ...card(3, 10, [1, 0, 0]),
    ...card(4, 1, [1, -1]),
    ...card(5, 1, [0, 0, 0]),
  ];

  it('ranks on to par, shares the place at E, and splits +1 on the back nine', () => {
    const result = compute({
      game: {
        id: 'g1',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 5, ranking: 'net_to_par' } as GameModeConfig,
      },
      players,
      holes,
      scores,
    });
    expect(
      [...result.teams]
        .sort((a, b) => a.rank - b.rank || a.teamNumber - b.teamNumber)
        .map((t) => [t.teamNumber, t.toPar, t.rank, t.tiedWith, t.decidedBy]),
    ).toEqual([
      [2, -1, 1, [], null],
      [4, 0, 2, [5], 'total'],
      [5, 0, 2, [4], null],
      [1, 1, 4, [], 'total'],
      [3, 1, 5, [], 'back9'],
    ]);
  });
});

// #2940: a game stamped `countback: 'rulebook'` goes on after hole 18 to
// holes 4-9, 7-9 and 9 (F4). Pair 1 and pair 2 are level on total and the
// five old steps; pair 1 is better on holes 4-9.
describe('compute — countback: rulebook (#2940)', () => {
  const PLAIN: GameModeConfig = { kind: 'best_ball', team_size: 2, teams_count: 2, ranking: 'net_to_par' };
  const players: ScoringContext['players'] = ['a1', 'a2', 'b1', 'b2'].map((userId) => ({
    userId,
    teamNumber: userId.startsWith('a') ? 1 : 2,
    flightNumber: userId.startsWith('a') ? 1 : 2,
    courseHandicap: 0,
  }));
  const backNine = Array(9).fill(4);
  /** The partner always takes one more, so the first card is the best ball. */
  const pairCards = (best: string, partner: string, gross: number[]): ScoringHoleScore[] =>
    gross.flatMap((g, i) => [
      { userId: best, holeNumber: i + 1, gross: g },
      { userId: partner, holeNumber: i + 1, gross: g + 1 },
    ]);
  const scores = [
    ...pairCards('b1', 'b2', [4, 4, 4, 4, 4, 4, 5, 5, 5, ...backNine]),
    ...pairCards('a1', 'a2', [5, 5, 5, 4, 4, 4, 4, 4, 4, ...backNine]),
  ];
  const ctx = (mode_config: GameModeConfig): ScoringContext => ({
    game: { id: 'g1', game_mode: 'best_ball', mode_config },
    players,
    holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
    scores,
  });
  const rows = (r: ReturnType<typeof compute>) =>
    [...r.teams].sort((a, b) => a.rank - b.rank || a.teamNumber - b.teamNumber).map((t) => [t.teamNumber, t.rank, t.total, t.decidedBy]);

  it('shares the place without the stamp, pair 1 wins on holes 4-9 with it', () => {
    expect(rows(compute(ctx(PLAIN)))).toEqual([
      [1, 1, 75, null],
      [2, 1, 75, null],
    ]);
    expect(rows(compute(ctx({ ...PLAIN, countback: 'rulebook' } as GameModeConfig)))).toEqual([
      [1, 1, 75, null],
      [2, 2, 75, 'front6'],
    ]);
  });
});
