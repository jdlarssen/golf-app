import { describe, it, expect } from 'vitest';
import type { HoleScore } from '@/lib/stats/achievements';
import type { GameMode } from '@/lib/scoring/modes/types';
import type { ResultSummary } from '@/lib/scoring/resultSummary';
import { KAVALKADE_CUTOFF, KAVALKADE_YEAR } from './release';
import {
  buildKavalkadeFacts,
  KAVALKADE_ROUNDS_NEEDED,
  type KavalkadeGame,
  type KavalkadePlayerRound,
} from './buildKavalkadeFacts';

const ME = 'user-me';
const PAR = 4;

/** 18 hull à par 4. `strokes` settes per hull av overstyringene. */
function holes(overrides: Record<number, number | null> = {}): HoleScore[] {
  return Array.from({ length: 18 }, (_, i) => {
    const holeNumber = i + 1;
    const override = Object.prototype.hasOwnProperty.call(overrides, holeNumber)
      ? overrides[holeNumber]
      : PAR;
    return { holeNumber, strokes: override, par: PAR };
  });
}

/** Runde der hvert hull gikk på `strokes` slag. 18 × 4 = 72 brutto. */
function flatRound(strokes: number): HoleScore[] {
  return Array.from({ length: 18 }, (_, i) => ({
    holeNumber: i + 1,
    strokes,
    par: PAR,
  }));
}

function player(
  userId: string,
  opts: Partial<KavalkadePlayerRound> = {},
): KavalkadePlayerRound {
  return {
    userId,
    name: userId,
    withdrawnAt: null,
    resultSummary: null,
    courseHandicap: null,
    teamNumber: null,
    holes: holes(),
    ...opts,
  };
}

function placement(rank: number, fieldSize = 4): ResultSummary {
  return { kind: 'placement', rank, fieldSize, isTeam: false };
}

let gameCounter = 0;
function game(opts: Partial<KavalkadeGame> = {}): KavalkadeGame {
  gameCounter += 1;
  const playedAt = opts.playedAt ?? new Date('2026-06-01T08:00:00Z');
  return {
    gameId: `game-${String(gameCounter).padStart(3, '0')}`,
    gameName: 'Torsdagsrunden',
    courseId: 'course-losby',
    courseName: 'Losby',
    gameMode: 'solo_strokeplay',
    year: KAVALKADE_YEAR,
    endedAt: opts.endedAt ?? playedAt,
    playedAt,
    players: [player(ME)],
    ...opts,
  };
}

function build(games: KavalkadeGame[], viewerUserId = ME) {
  return buildKavalkadeFacts({
    viewerUserId,
    year: KAVALKADE_YEAR,
    cutoff: KAVALKADE_CUTOFF,
    games,
  });
}

/** Tre likegyldige runder — nok til å komme over terskelen. */
function threeRounds(): KavalkadeGame[] {
  return [
    game({ playedAt: new Date('2026-05-01T08:00:00Z') }),
    game({ playedAt: new Date('2026-06-01T08:00:00Z') }),
    game({ playedAt: new Date('2026-07-01T08:00:00Z') }),
  ];
}

describe('terskelen på tre runder', () => {
  it('holds the personal cards back below the threshold', () => {
    const facts = build([game(), game()]);
    expect(facts.rounds).toBe(2);
    expect(facts.roundsNeeded).toBe(KAVALKADE_ROUNDS_NEEDED);
    expect(facts.personal).toBeNull();
  });

  it('still builds the gang cavalcade below the threshold', () => {
    const facts = build([
      game({ players: [player(ME), player('user-b')] }),
    ]);
    expect(facts.personal).toBeNull();
    expect(facts.gang).not.toBeNull();
    expect(facts.gang?.members).toBe(2);
  });

  it('opens the personal cards at exactly three finished rounds', () => {
    const facts = build(threeRounds());
    expect(facts.rounds).toBe(3);
    expect(facts.personal).not.toBeNull();
  });

  it('counts finished rounds, not only complete 18-hole ones', () => {
    const nineHoles = holes().slice(0, 9);
    const facts = build([
      game({ players: [player(ME, { holes: nineHoles })] }),
      game({ players: [player(ME, { holes: nineHoles })] }),
      game({ players: [player(ME, { holes: nineHoles })] }),
    ]);
    expect(facts.rounds).toBe(3);
    expect(facts.personal).not.toBeNull();
    expect(facts.personal?.bestRound).toBeNull();
  });

  it('is empty all round when the year has no finished games', () => {
    const facts = build([]);
    expect(facts).toMatchObject({
      year: KAVALKADE_YEAR,
      rounds: 0,
      personal: null,
      gang: null,
    });
    expect(facts.cutoff).toBe(KAVALKADE_CUTOFF.toISOString());
  });
});

describe('frysegrensen', () => {
  const justBefore = new Date(KAVALKADE_CUTOFF.getTime() - 1);
  const justAfter = new Date(KAVALKADE_CUTOFF.getTime() + 1);

  it('includes a round that ended one millisecond before the cutoff', () => {
    const facts = build([
      game({ playedAt: justBefore, endedAt: justBefore }),
    ]);
    expect(facts.rounds).toBe(1);
  });

  it('excludes a round that ended one millisecond after the cutoff', () => {
    const facts = build([game({ playedAt: justAfter, endedAt: justAfter })]);
    expect(facts.rounds).toBe(0);
    expect(facts.gang).toBeNull();
  });

  it('excludes a round that ended exactly at the cutoff', () => {
    const facts = build([
      game({ playedAt: KAVALKADE_CUTOFF, endedAt: new Date(KAVALKADE_CUTOFF) }),
    ]);
    expect(facts.rounds).toBe(0);
  });

  it('keeps a Christmas Eve round out even when the rest of the year is in', () => {
    const facts = build([
      ...threeRounds(),
      game({
        gameName: 'Julaftenrunden',
        playedAt: justAfter,
        endedAt: justAfter,
        players: [player(ME, { holes: flatRound(2) })], // ville vært årets beste
      }),
    ]);
    expect(facts.rounds).toBe(3);
    expect(facts.personal?.bestRound?.gameName).not.toBe('Julaftenrunden');
  });

  it('excludes a round with no end time at all', () => {
    const facts = build([game({ endedAt: null })]);
    expect(facts.rounds).toBe(0);
  });

  it('keeps a post-cutoff round out of the gang cards too', () => {
    const facts = build([
      ...threeRounds(),
      game({
        playedAt: justAfter,
        endedAt: justAfter,
        players: [
          player(ME, { resultSummary: placement(2) }),
          player('user-julenisse', {
            resultSummary: placement(1),
            holes: holes({ 1: 3, 2: 3, 3: 3, 4: 8 }),
          }),
        ],
      }),
    ]);
    expect(facts.gang?.games).toBe(3);
    expect(facts.gang?.members).toBe(1);
    expect(facts.gang?.topWinner).toBeNull();
    expect(facts.gang?.mostBirdies).toBeNull();
    expect(facts.gang?.mostSnowmen).toBeNull();
  });

  it('excludes rounds from another year', () => {
    const facts = build([
      game({ year: 2025, playedAt: new Date('2025-06-01T08:00:00Z') }),
    ]);
    expect(facts.rounds).toBe(0);
  });
});

describe('beste runde', () => {
  it('picks the lowest complete 18-hole gross of the year', () => {
    const facts = build([
      game({
        gameName: 'Mai',
        playedAt: new Date('2026-05-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(5) })], // 90
      }),
      game({
        gameName: 'Juni',
        playedAt: new Date('2026-06-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(4) })], // 72
      }),
      game({
        gameName: 'Juli',
        playedAt: new Date('2026-07-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(6) })], // 108
      }),
    ]);
    expect(facts.personal?.bestRound).toMatchObject({
      gameName: 'Juni',
      courseName: 'Losby',
      brutto: 72,
      playedAt: '2026-06-01T08:00:00.000Z',
    });
  });

  it('keeps the earliest round when two share the record', () => {
    const facts = build([
      game({
        gameName: 'Først',
        playedAt: new Date('2026-05-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(4) })],
      }),
      game({
        gameName: 'Senere',
        playedAt: new Date('2026-06-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(4) })],
      }),
      game({ playedAt: new Date('2026-07-01T08:00:00Z') }),
    ]);
    expect(facts.personal?.bestRound?.gameName).toBe('Først');
  });

  it('ignores an incomplete round even when its partial total is lower', () => {
    const nine = flatRound(3).slice(0, 9); // 27 slag, men bare 9 hull
    const facts = build([
      game({ players: [player(ME, { holes: nine })] }),
      game({ players: [player(ME, { holes: flatRound(5) })] }), // 90
      game({ players: [player(ME, { holes: flatRound(5) })] }),
    ]);
    expect(facts.personal?.bestRound?.brutto).toBe(90);
  });
});

describe('årets totaler', () => {
  it('reports the season the same way the history hub does', () => {
    const facts = build([
      game({
        playedAt: new Date('2026-05-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(5) })], // 90
      }),
      game({
        playedAt: new Date('2026-06-01T08:00:00Z'),
        players: [player(ME, { holes: holes({ 1: 3, 2: 8 }) })], // 72 − 1 + 4 = 75
      }),
      game({
        playedAt: new Date('2026-07-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(4) })], // 72
      }),
    ]);
    expect(facts.personal?.season).toEqual({
      year: KAVALKADE_YEAR,
      rounds: 3,
      grossAverage: 79, // (90 + 75 + 72) / 3 = 79
      bestRound: 72,
      achievements: {
        holeInOne: 0,
        eagle: 0,
        birdie: 1,
        turkey: 0,
        snowman: 1,
      },
    });
  });

  it('agrees with the best-round card — one number, two homes', () => {
    const facts = build([
      game({ players: [player(ME, { holes: flatRound(5) })] }),
      game({ players: [player(ME, { holes: flatRound(4) })] }),
      game({ players: [player(ME, { holes: flatRound(6) })] }),
    ]);
    expect(facts.personal?.season?.bestRound).toBe(facts.personal?.bestRound?.brutto);
  });

  it('counts every finished round but averages only the complete ones', () => {
    const facts = build([
      game({ players: [player(ME, { holes: flatRound(4).slice(0, 9) })] }),
      game({ players: [player(ME, { holes: flatRound(5) })] }), // 90
      game({ players: [player(ME, { holes: flatRound(5) })] }), // 90
    ]);
    expect(facts.personal?.season).toMatchObject({
      rounds: 3,
      grossAverage: 90,
      bestRound: 90,
    });
  });
});

describe('nemesis-hullet', () => {
  it('finds the hole with the worst average against par', () => {
    // Hull 7 går på 8 slag hver gang (+4), hull 3 på 6 slag (+2).
    const bad = () => holes({ 7: 8, 3: 6 });
    const facts = build([
      game({ players: [player(ME, { holes: bad() })] }),
      game({ players: [player(ME, { holes: bad() })] }),
      game({ players: [player(ME, { holes: bad() })] }),
    ]);
    expect(facts.personal?.nemesisHole).toEqual({
      holeNumber: 7,
      courseName: 'Losby',
      played: 3,
      averageToPar: 4,
      worstStrokes: 8,
    });
  });

  it('needs at least three visits before a hole can be the nemesis', () => {
    // Hull 12 er grusomt, men bare spilt to ganger; hull 5 er nest verst × 3.
    const withTwelve = holes({ 12: 10, 5: 6 });
    const withoutTwelve = holes({ 12: null, 5: 6 });
    const facts = build([
      game({ players: [player(ME, { holes: withTwelve })] }),
      game({ players: [player(ME, { holes: withTwelve })] }),
      game({ players: [player(ME, { holes: withoutTwelve })] }),
    ]);
    expect(facts.personal?.nemesisHole?.holeNumber).toBe(5);
    expect(facts.personal?.nemesisHole?.played).toBe(3);
  });

  it('breaks a tie on visits first, then on the lower hole number', () => {
    const both = holes({ 4: 6, 9: 6 });
    const facts = build([
      game({ players: [player(ME, { holes: both })] }),
      game({ players: [player(ME, { holes: both })] }),
      game({ players: [player(ME, { holes: both })] }),
    ]);
    expect(facts.personal?.nemesisHole?.holeNumber).toBe(4);
  });

  it('counts a hole per course, never across two courses with the same number', () => {
    // Hull 7 på Losby går +4 to ganger; hull 7 på Bærum går +4 én gang. Slått
    // sammen ville «hull 7» fått tre besøk. Per bane har ingen av dem det, så
    // versting er hull 3 på Losby (+1, tre besøk).
    const losby = (h: HoleScore[]) =>
      game({ players: [player(ME, { holes: h })] });
    const baerum = (h: HoleScore[]) =>
      game({
        courseId: 'course-baerum',
        courseName: 'Bærum',
        players: [player(ME, { holes: h })],
      });
    const facts = build([
      losby(holes({ 7: 8, 3: 5 })),
      losby(holes({ 7: 8, 3: 5 })),
      losby(holes({ 7: null, 3: 5 })),
      baerum(holes({ 7: 8 })),
    ]);
    expect(facts.personal?.nemesisHole).toEqual({
      holeNumber: 3,
      courseName: 'Losby',
      played: 3,
      averageToPar: 1,
      worstStrokes: 5,
    });
  });

  it('names the course of the worst hole when two courses both qualify', () => {
    const losby = () => game({ players: [player(ME, { holes: holes({ 7: 5 }) })] });
    const baerum = () =>
      game({
        courseId: 'course-baerum',
        courseName: 'Bærum',
        players: [player(ME, { holes: holes({ 7: 7 }) })],
      });
    const facts = build([losby(), losby(), losby(), baerum(), baerum(), baerum()]);
    expect(facts.personal?.nemesisHole).toMatchObject({
      holeNumber: 7,
      courseName: 'Bærum',
      played: 3,
      averageToPar: 3,
    });
  });

  it('has no worst hole when every hole averages at or under par', () => {
    // A strong player: every hole is a birdie, except hole 5, which is par in
    // two of three rounds. Its average is -0.33, so the card would have said
    // «-0,33 over par». No hole is over par, so there is no worst hole.
    const birdiesWithParOnFive = () =>
      flatRound(3).map((h) => (h.holeNumber === 5 ? { ...h, strokes: PAR } : h));
    const facts = build([
      game({ players: [player(ME, { holes: birdiesWithParOnFive() })] }),
      game({ players: [player(ME, { holes: birdiesWithParOnFive() })] }),
      game({ players: [player(ME, { holes: flatRound(3) })] }),
    ]);
    expect(facts.personal).not.toBeNull();
    expect(facts.personal?.nemesisHole).toBeNull();
  });

  it('is null when no hole has been played three times', () => {
    const facts = build([
      game({ players: [player(ME, { holes: holes().slice(0, 6) })] }),
      game({ players: [player(ME, { holes: holes().slice(6, 12) })] }),
      game({ players: [player(ME, { holes: holes().slice(12, 18) })] }),
    ]);
    expect(facts.personal?.nemesisHole).toBeNull();
  });
});

describe('rival-regnskapet', () => {
  it('picks the player met most often and tallies the head-to-head', () => {
    const rounds = [
      game({
        playedAt: new Date('2026-05-01T08:00:00Z'),
        players: [
          player(ME, { resultSummary: placement(1) }),
          player('user-rival', { resultSummary: placement(2) }),
        ],
      }),
      game({
        playedAt: new Date('2026-06-01T08:00:00Z'),
        players: [
          player(ME, { resultSummary: placement(2) }),
          player('user-rival', { resultSummary: placement(1) }),
        ],
      }),
      game({
        playedAt: new Date('2026-07-01T08:00:00Z'),
        players: [
          player(ME, { resultSummary: placement(1) }),
          player('user-rival', { resultSummary: placement(1) }),
          player('user-sjelden', { resultSummary: placement(3) }),
        ],
      }),
    ];
    expect(build(rounds).personal?.rival).toEqual({
      userId: 'user-rival',
      name: 'user-rival',
      met: 3,
      decided: 3,
      wins: 1,
      losses: 1,
      ties: 1,
    });
  });

  it('counts a shared round as a meeting even when the outcome is missing', () => {
    const rounds = [
      game({ players: [player(ME), player('user-rival')] }),
      game({
        players: [
          player(ME, { resultSummary: placement(1) }),
          player('user-rival', { resultSummary: placement(2) }),
        ],
      }),
      game({ players: [player(ME), player('user-rival')] }),
    ];
    expect(build(rounds).personal?.rival).toMatchObject({
      met: 3,
      decided: 1,
      wins: 1,
      losses: 0,
      ties: 0,
    });
  });

  it('reads a matchplay result on its own scale', () => {
    const matchplay = (outcome: 'win' | 'loss' | 'tie'): ResultSummary => ({
      kind: 'matchplay',
      outcome,
      margin: outcome === 'tie' ? null : '3&2',
    });
    const rounds = [
      game({
        players: [
          player(ME, { resultSummary: matchplay('win') }),
          player('user-rival', { resultSummary: matchplay('loss') }),
        ],
      }),
      game({
        players: [
          player(ME, { resultSummary: matchplay('loss') }),
          player('user-rival', { resultSummary: matchplay('win') }),
        ],
      }),
      game({
        players: [
          player(ME, { resultSummary: matchplay('tie') }),
          player('user-rival', { resultSummary: matchplay('tie') }),
        ],
      }),
    ];
    expect(build(rounds).personal?.rival).toMatchObject({
      decided: 3,
      wins: 1,
      losses: 1,
      ties: 1,
    });
  });

  it('counts a match over nine holes as a win, never as the best round (#3198)', () => {
    const nine = holes().slice(9);
    const won: ResultSummary = { kind: 'matchplay', outcome: 'win', margin: '3&2' };
    const match = () =>
      game({
        gameMode: 'singles_matchplay',
        players: [
          player(ME, { holes: nine, resultSummary: won }),
          player('user-rival', { holes: nine, resultSummary: { kind: 'matchplay', outcome: 'loss', margin: '3&2' } }),
        ],
      });
    const facts = build([...threeRounds(), match(), match(), match()]);
    expect(facts.rounds).toBe(6);
    // 36 strokes over nine holes would beat 72 if it counted as a round.
    expect(facts.personal?.bestRound?.brutto).toBe(72);
    expect(facts.personal?.rival).toMatchObject({ decided: 3, wins: 3, losses: 0 });
  });

  it('never measures a placement against a matchplay outcome', () => {
    const rounds = [
      game({
        players: [
          player(ME, { resultSummary: placement(1) }),
          player('user-rival', {
            resultSummary: { kind: 'matchplay', outcome: 'win', margin: '2 up' },
          }),
        ],
      }),
      game({ players: [player(ME), player('user-rival')] }),
      game({ players: [player(ME), player('user-rival')] }),
    ];
    expect(build(rounds).personal?.rival).toMatchObject({ met: 3, decided: 0 });
  });

  it('breaks a tie on meetings with the most recent partner', () => {
    const rounds = [
      game({
        playedAt: new Date('2026-05-01T08:00:00Z'),
        players: [player(ME), player('user-a')],
      }),
      game({
        playedAt: new Date('2026-06-01T08:00:00Z'),
        players: [player(ME), player('user-b')],
      }),
      game({
        playedAt: new Date('2026-07-01T08:00:00Z'),
        players: [player(ME), player('user-b')],
      }),
      game({
        playedAt: new Date('2026-08-01T08:00:00Z'),
        players: [player(ME), player('user-a')],
      }),
    ];
    expect(build(rounds).personal?.rival?.userId).toBe('user-a');
  });

  it('does not book a fourball partner as twelve draws', () => {
    // Makker i fourball: begge sider deler utfall, så uten lag-regelen ville
    // hver eneste runde blitt en uavgjort mot den du spiller mest med.
    const rounds = [1, 2, 3].map(() =>
      game({
        players: [
          player(ME, {
            resultSummary: { kind: 'matchplay', outcome: 'win', margin: '3&2' },
          }),
          player('user-makker', {
            resultSummary: { kind: 'matchplay', outcome: 'win', margin: '3&2' },
          }),
        ],
      }),
    );
    expect(build(rounds).personal?.rival).toMatchObject({
      userId: 'user-makker',
      met: 3,
      decided: 0,
      ties: 0,
    });
  });

  it('still books an all-square match as a real draw', () => {
    const rounds = [1, 2, 3].map(() =>
      game({
        players: [
          player(ME, { resultSummary: { kind: 'matchplay', outcome: 'tie', margin: null } }),
          player('user-rival', {
            resultSummary: { kind: 'matchplay', outcome: 'tie', margin: null },
          }),
        ],
      }),
    );
    expect(build(rounds).personal?.rival).toMatchObject({ decided: 3, ties: 3 });
  });

  it('does not book a team-mate sharing your placement as a draw', () => {
    const teamPlacement = (rank: number): ResultSummary => ({
      kind: 'placement',
      rank,
      fieldSize: 3,
      isTeam: true,
    });
    const rounds = [1, 2, 3].map(() =>
      game({
        players: [
          player(ME, { resultSummary: teamPlacement(1) }),
          player('user-lagkamerat', { resultSummary: teamPlacement(1) }),
          player('user-motstander', { resultSummary: teamPlacement(2) }),
        ],
      }),
    );
    // Begge er møtt tre ganger, men bare motstanderen gir et regnskap.
    expect(build(rounds).personal?.rival).toMatchObject({
      userId: 'user-motstander',
      met: 3,
      decided: 3,
      wins: 3,
      ties: 0,
    });
  });

  it('is null when every round was played alone', () => {
    expect(build(threeRounds()).personal?.rival).toBeNull();
  });

  it('ignores a player who withdrew from the round', () => {
    const rounds = threeRounds().map((g) => ({
      ...g,
      players: [player(ME), player('user-trakk-seg', { withdrawnAt: '2026-06-01T09:00:00Z' })],
    }));
    expect(build(rounds).personal?.rival).toBeNull();
  });
});

describe('formtoppen', () => {
  it('finds the best three-round stretch of the year', () => {
    const rounds = [
      game({
        playedAt: new Date('2026-04-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(6) })], // 108
      }),
      game({
        playedAt: new Date('2026-05-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(4) })], // 72
      }),
      game({
        playedAt: new Date('2026-06-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(4) })], // 72
      }),
      game({
        playedAt: new Date('2026-07-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(5) })], // 90
      }),
    ];
    expect(build(rounds).personal?.formPeak.stretch).toEqual({
      rounds: 3,
      averageBrutto: 78,
      fromDate: '2026-05-01T08:00:00.000Z',
      toDate: '2026-07-01T08:00:00.000Z',
    });
  });

  it('summarises the season start, now and best alongside it', () => {
    const rounds = [
      game({
        playedAt: new Date('2026-04-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(5), courseHandicap: 10 })], // 90 / 80
      }),
      game({
        playedAt: new Date('2026-05-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(4), courseHandicap: 10 })], // 72 / 62
      }),
      game({
        playedAt: new Date('2026-06-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(6), courseHandicap: 10 })], // 108 / 98
      }),
    ];
    expect(build(rounds).personal?.formPeak.season).toEqual({
      brutto: { start: 90, now: 108, best: 72 },
      netto: { start: 80, now: 98, best: 62 },
    });
  });

  it.each(['mini_cup', 'mixed_round'] as const)('takes no netto from %s: the strokes belong to the matches (#3199, #3209)', (gameMode) => {
    const rounds = [
      game({
        playedAt: new Date('2026-04-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(5), courseHandicap: 10 })], // 90 / 80
      }),
      game({
        gameMode,
        playedAt: new Date('2026-05-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(4), courseHandicap: 10 })], // 72, no netto
      }),
      game({
        playedAt: new Date('2026-06-01T08:00:00Z'),
        players: [player(ME, { holes: flatRound(6), courseHandicap: 10 })], // 108 / 98
      }),
    ];
    expect(build(rounds).personal?.formPeak.season).toEqual({
      brutto: { start: 90, now: 108, best: 72 },
      netto: { start: 80, now: 98, best: 80 },
    });
  });

  // Every GameMode, so a new format fails here until it is placed.
  // 'own' = own ball: brutto and netto. 'team' = one ball for the team: no round
  // of the player's own.
  const FORMATS: Record<Exclude<GameMode, 'mini_cup' | 'mixed_round'>, 'own' | 'team'> = {
    best_ball: 'own', stableford: 'own', modified_stableford: 'own', singles_matchplay: 'own',
    solo_strokeplay: 'own', fourball_matchplay: 'own', wolf: 'own', nassau: 'own', skins: 'own',
    bingo_bango_bongo: 'own', nines: 'own', round_robin: 'own', acey_deucey: 'own', shamble: 'own',
    texas_scramble: 'team', ambrose: 'team', florida_scramble: 'team', foursomes_matchplay: 'team',
    greensome_matchplay: 'team', chapman_matchplay: 'team', gruesome_matchplay: 'team', patsome: 'team',
  };

  it.each(Object.entries(FORMATS))('%s gives the netto it always gave (%s ball)', (mode, ball) => {
    const rounds = [5, 4, 6].map((strokes, i) =>
      game({
        gameMode: mode as GameMode,
        playedAt: new Date(`2026-0${i + 4}-01T08:00:00Z`),
        players: [player(ME, { holes: flatRound(strokes), courseHandicap: 10 })],
      }),
    );
    expect(build(rounds).personal?.formPeak.season ?? null).toEqual(
      ball === 'own'
        ? { brutto: { start: 90, now: 108, best: 72 }, netto: { start: 80, now: 98, best: 62 } }
        : null,
    );
  });

  it('keeps the earliest window when two stretches are equally good', () => {
    const rounds = ['04', '05', '06', '07'].map((month) =>
      game({
        playedAt: new Date(`2026-${month}-01T08:00:00Z`),
        players: [player(ME, { holes: flatRound(5) })], // alle 90
      }),
    );
    expect(build(rounds).personal?.formPeak.stretch).toMatchObject({
      fromDate: '2026-04-01T08:00:00.000Z',
      toDate: '2026-06-01T08:00:00.000Z',
    });
  });

  it('has no stretch when fewer than three rounds were complete', () => {
    const nine = flatRound(4).slice(0, 9);
    const rounds = [
      game({ players: [player(ME, { holes: flatRound(5) })] }),
      game({ players: [player(ME, { holes: flatRound(4) })] }),
      game({ players: [player(ME, { holes: nine })] }),
    ];
    const formPeak = build(rounds).personal?.formPeak;
    expect(formPeak?.stretch).toBeNull();
    expect(formPeak?.season).not.toBeNull();
  });

  it('is empty both ways when no round was complete', () => {
    const nine = flatRound(4).slice(0, 9);
    const rounds = threeRounds().map((g) => ({
      ...g,
      players: [player(ME, { holes: nine })],
    }));
    expect(build(rounds).personal?.formPeak).toEqual({ stretch: null, season: null });
  });
});

describe('lagrunder — som lag, aldri på kapteinen', () => {
  const CAPTAIN = 'user-a-kaptein'; // lex-min, så denne eier scores-radene
  const MATE = 'user-b-makker';

  /**
   * Én scramble-runde: kapteinen eier lagets 18 rader, makkeren har ingen egne.
   * Det er slik basen faktisk lagrer en én-ball-runde (`teamScoreOwnerId`).
   */
  function scramble(
    opts: { teamStrokes?: number; playedAt?: Date; birdieHoles?: number[] } = {},
  ): KavalkadeGame {
    const strokes = opts.teamStrokes ?? 4;
    const birdies = Object.fromEntries(
      (opts.birdieHoles ?? []).map((h) => [h, PAR - 1]),
    );
    return game({
      gameMode: 'texas_scramble',
      gameName: 'Scramble',
      playedAt: opts.playedAt,
      players: [
        player(CAPTAIN, {
          teamNumber: 1,
          holes: holes({ ...Object.fromEntries(
            Array.from({ length: 18 }, (_, i) => [i + 1, strokes]),
          ), ...birdies }),
        }),
        player(MATE, { teamNumber: 1, holes: [] }),
        player(ME, { teamNumber: 1, holes: [] }),
      ],
    });
  }

  it('never lets a team round reach the personal numbers', () => {
    const facts = build([
      ...threeRounds(), // tre solo-runder à 72
      scramble({ teamStrokes: 3 }), // lagets 54 ville vært årets «beste runde»
    ]);
    expect(facts.rounds).toBe(4);
    expect(facts.soloRounds).toBe(3);
    expect(facts.teamRounds).toBe(1);
    expect(facts.personal?.rounds).toBe(3);
    expect(facts.personal?.bestRound?.brutto).toBe(72);
    expect(facts.personal?.season?.rounds).toBe(3);
    expect(facts.personal?.season?.bestRound).toBe(72);
  });

  it('does not let the captain bank the team ball as a personal record', () => {
    const facts = build(
      [
        game({ playedAt: new Date('2026-05-01T08:00:00Z'), players: [player(CAPTAIN, { holes: flatRound(5) })] }),
        game({ playedAt: new Date('2026-06-01T08:00:00Z'), players: [player(CAPTAIN, { holes: flatRound(5) })] }),
        game({ playedAt: new Date('2026-07-01T08:00:00Z'), players: [player(CAPTAIN, { holes: flatRound(5) })] }),
        scramble({ teamStrokes: 3, playedAt: new Date('2026-08-01T08:00:00Z') }),
      ],
      CAPTAIN,
    );
    expect(facts.personal?.bestRound?.brutto).toBe(90);
    expect(facts.personal?.rounds).toBe(3);
  });

  it('keeps the team ball out of the personal nemesis hole', () => {
    // Hull 7 går på 10 slag i hver lagrunde, men laget slo den ballen. Mine
    // egne runder har hull 3 som versting, og det er hullet kortet skal nevne.
    const teamRound = () =>
      game({
        gameMode: 'texas_scramble',
        players: [
          player(CAPTAIN, { teamNumber: 1, holes: holes({ 7: 10 }) }),
          player(ME, { teamNumber: 1, holes: [] }),
        ],
      });
    const soloRound = () =>
      game({ players: [player(CAPTAIN, { holes: holes({ 3: 6 }) })] });

    const facts = build(
      [soloRound(), soloRound(), soloRound(), teamRound(), teamRound(), teamRound()],
      CAPTAIN,
    );
    expect(facts.personal?.nemesisHole).toMatchObject({
      holeNumber: 3,
      played: 3,
      averageToPar: 2,
    });
  });

  it('gives the round to every team member, not only the row owner', () => {
    const asMate = build([scramble({ teamStrokes: 3 })], MATE);
    expect(asMate.team).toMatchObject({ rounds: 1 });
    expect(asMate.team?.bestRound).toMatchObject({
      gameName: 'Scramble',
      brutto: 54,
    });
    expect(asMate.team?.bestRound?.teammates.map((t) => t.userId).sort()).toEqual(
      [CAPTAIN, ME].sort(),
    );
  });

  it('reads the same team gross whoever opens the cavalcade', () => {
    const rounds = [scramble({ teamStrokes: 3 })];
    expect(build(rounds, CAPTAIN).team?.bestRound?.brutto).toBe(
      build(rounds, MATE).team?.bestRound?.brutto,
    );
  });

  it('has no team section when the year held no team rounds', () => {
    expect(build(threeRounds()).team).toBeNull();
  });

  it('counts the team rounds a player actually played', () => {
    const facts = build([scramble(), scramble(), ...threeRounds()]);
    expect(facts.team?.rounds).toBe(2);
    expect(facts.teamRounds).toBe(2);
  });

  it('names the team-mates you scored best with, over at least two rounds', () => {
    const withMate = (mate: string, teamStrokes: number, playedAt: string) =>
      game({
        gameMode: 'texas_scramble',
        playedAt: new Date(playedAt),
        players: [
          player(mate, {
            teamNumber: 1,
            holes: flatRound(teamStrokes),
          }),
          player(ME, { teamNumber: 1, holes: [] }),
        ],
      });
    const facts = build([
      withMate('user-a', 4, '2026-05-01T08:00:00Z'), // 72
      withMate('user-a', 4, '2026-06-01T08:00:00Z'), // 72
      withMate('user-b', 3, '2026-07-01T08:00:00Z'), // 54, men bare én runde
      withMate('user-b', 3, '2026-08-01T08:00:00Z'), // 54 — nå to
    ]);
    expect(facts.team?.bestTeammates.map((t) => t.userId)).toEqual(['user-b']);
    expect(facts.team?.bestTeammates[0]).toMatchObject({
      rounds: 2,
      scoredRounds: 2,
      averageBrutto: 54,
    });
  });

  it('leaves the best-team-mate card empty below two shared rounds', () => {
    const facts = build([scramble({ teamStrokes: 3 })]);
    expect(facts.team?.rounds).toBe(1);
    expect(facts.team?.bestTeammates).toEqual([]);
    expect(facts.team?.teammates).toHaveLength(2);
  });

  it('lists both team-mates when they are genuinely tied', () => {
    const withMate = (mate: string, playedAt: string) =>
      game({
        gameMode: 'texas_scramble',
        playedAt: new Date(playedAt),
        players: [
          player(mate, { teamNumber: 1, holes: flatRound(4) }),
          player(ME, { teamNumber: 1, holes: [] }),
        ],
      });
    const facts = build([
      withMate('user-a', '2026-05-01T08:00:00Z'),
      withMate('user-a', '2026-06-01T08:00:00Z'),
      withMate('user-b', '2026-07-01T08:00:00Z'),
      withMate('user-b', '2026-08-01T08:00:00Z'),
    ]);
    expect(facts.team?.bestTeammates.map((t) => t.userId)).toEqual([
      'user-a',
      'user-b',
    ]);
  });

  it('never calls an opponent a team-mate', () => {
    const facts = build([
      game({
        gameMode: 'texas_scramble',
        players: [
          player(ME, { teamNumber: 1, holes: flatRound(4) }),
          player('user-motstander', { teamNumber: 2, holes: flatRound(5) }),
        ],
      }),
    ]);
    expect(facts.team?.bestRound?.teammates).toEqual([]);
    expect(facts.team?.bestRound?.brutto).toBe(72);
  });

  it('keeps the team ball out of the gang birdie and snowman cards', () => {
    const facts = build([
      scramble({ teamStrokes: 4, birdieHoles: [1, 2, 3] }),
      game({
        players: [
          player(ME, { holes: holes({ 5: 3 }) }), // én ekte egen birdie
          player(CAPTAIN),
        ],
      }),
    ]);
    expect(facts.gang?.mostBirdies).toMatchObject({ userId: ME, count: 1 });
    expect(facts.gang?.mostSnowmen).toBeNull();
  });

  it('keeps the team ball out of the tightest finish', () => {
    const facts = build([
      game({
        gameMode: 'texas_scramble',
        gameName: 'Scramble',
        players: [
          player(CAPTAIN, { teamNumber: 1, holes: flatRound(4) }), // 72
          player(ME, { teamNumber: 1, holes: [] }),
          player('user-c', { teamNumber: 2, holes: holes({ 1: 5 }) }), // 73
        ],
      }),
    ]);
    expect(facts.gang?.tightestFinish).toBeNull();
  });

  it('still counts a team win for every member of the team', () => {
    const facts = build([
      game({
        gameMode: 'texas_scramble',
        players: [
          player(CAPTAIN, {
            teamNumber: 1,
            holes: flatRound(4),
            resultSummary: { kind: 'placement', rank: 1, fieldSize: 2, isTeam: true },
          }),
          player(ME, {
            teamNumber: 1,
            holes: [],
            resultSummary: { kind: 'placement', rank: 1, fieldSize: 2, isTeam: true },
          }),
        ],
      }),
    ]);
    // Begge vant, så begge står på kortet (#3020). Den som åpner, står først.
    expect(facts.gang?.topWinner).toEqual({
      userId: ME,
      name: ME,
      count: 1,
      tiedWith: [{ userId: CAPTAIN, name: CAPTAIN }],
    });
  });

  it('treats a patsome round as a team round — it ends as foursomes', () => {
    const facts = build([
      game({
        gameMode: 'patsome',
        players: [
          player(CAPTAIN, { teamNumber: 1, holes: flatRound(4) }),
          player(ME, { teamNumber: 1, holes: holes().slice(0, 6) }),
        ],
      }),
    ]);
    expect(facts.teamRounds).toBe(1);
    expect(facts.soloRounds).toBe(0);
    expect(facts.personal).toBeNull();
  });
});

describe('gjengen', () => {
  it('counts the circle as everyone who finished a round with you', () => {
    const facts = build([
      game({ players: [player(ME), player('user-a')] }),
      game({ players: [player(ME), player('user-b'), player('user-c')] }),
    ]);
    expect(facts.gang).toMatchObject({ members: 4, games: 2 });
  });

  it('crowns the player with the most wins', () => {
    const facts = build([
      game({
        players: [
          player(ME, { resultSummary: placement(2) }),
          player('user-a', { resultSummary: placement(1) }),
        ],
      }),
      game({
        players: [
          player(ME, { resultSummary: placement(2) }),
          player('user-a', { resultSummary: placement(1) }),
        ],
      }),
      game({
        players: [
          player(ME, { resultSummary: placement(1) }),
          player('user-a', { resultSummary: placement(2) }),
        ],
      }),
    ]);
    expect(facts.gang?.topWinner).toEqual({
      userId: 'user-a',
      name: 'user-a',
      count: 2,
    });
  });

  it('leaves the winner card empty when nobody has a stored result', () => {
    expect(build(threeRounds()).gang?.topWinner).toBeNull();
  });

  // #2712 (owner 31.10): a league round played alone is no win.
  it('counts no win for a league round played alone', () => {
    const solo = () =>
      game({ leagueFlight: true, players: [player(ME, { resultSummary: placement(1, 1) })] });
    expect(build([solo(), solo(), solo()]).gang?.topWinner).toBeNull();
    // The same placement outside a league is still a win.
    expect(
      build([game({ players: [player(ME, { resultSummary: placement(1, 1) })] })]).gang?.topWinner?.count,
    ).toBe(1);
  });

  it('counts birdies across the circle', () => {
    // user-a får tre birdier per runde, jeg får én.
    const facts = build([
      game({
        players: [
          player(ME, { holes: holes({ 1: 3 }) }),
          player('user-a', { holes: holes({ 1: 3, 2: 3, 3: 3 }) }),
        ],
      }),
    ]);
    expect(facts.gang?.mostBirdies).toEqual({
      userId: 'user-a',
      name: 'user-a',
      count: 3,
    });
  });

  it('crowns the snowman of the year', () => {
    const facts = build([
      game({
        players: [
          player(ME, { holes: holes({ 4: 8 }) }),
          player('user-a', { holes: holes({ 4: 8, 5: 8 }) }),
        ],
      }),
    ]);
    expect(facts.gang?.mostSnowmen).toMatchObject({ userId: 'user-a', count: 2 });
  });

  it('leaves the snowman card empty when nobody blew up', () => {
    expect(build(threeRounds()).gang?.mostSnowmen).toBeNull();
  });

  it('finds the tightest finish by stroke margin', () => {
    const facts = build([
      game({
        gameName: 'Blowout',
        playedAt: new Date('2026-05-01T08:00:00Z'),
        players: [
          player(ME, { holes: flatRound(4) }), // 72
          player('user-a', { holes: flatRound(6) }), // 108
        ],
      }),
      game({
        gameName: 'Thriller',
        playedAt: new Date('2026-06-01T08:00:00Z'),
        players: [
          player(ME, { holes: flatRound(5) }), // 90
          player('user-a', { holes: holes({ 1: 6 }) }), // 74
        ],
      }),
      game({
        gameName: 'Fotofinish',
        playedAt: new Date('2026-07-01T08:00:00Z'),
        players: [
          player(ME, { holes: flatRound(4) }), // 72
          player('user-a', { holes: holes({ 1: 5 }) }), // 73
        ],
      }),
    ]);
    expect(facts.gang?.tightestFinish).toMatchObject({
      gameName: 'Fotofinish',
      strokeMargin: 1,
      leader: { userId: ME, brutto: 72 },
      runnerUp: { userId: 'user-a', brutto: 73 },
    });
  });

  it('reports a shared lead as a margin of zero', () => {
    const facts = build([
      game({
        players: [
          player(ME, { holes: flatRound(4) }),
          player('user-a', { holes: flatRound(4) }),
        ],
      }),
    ]);
    expect(facts.gang?.tightestFinish?.strokeMargin).toBe(0);
  });

  it('needs two complete rounds in the same game', () => {
    const facts = build([
      game({
        players: [
          player(ME, { holes: flatRound(4) }),
          player('user-a', { holes: flatRound(4).slice(0, 9) }),
        ],
      }),
    ]);
    expect(facts.gang?.tightestFinish).toBeNull();
  });

  it('leaves out players who withdrew', () => {
    const facts = build([
      game({
        players: [
          player(ME),
          player('user-a', { withdrawnAt: '2026-06-01T09:00:00Z' }),
        ],
      }),
    ]);
    expect(facts.gang?.members).toBe(1);
  });

  it('names both players in a birdie tie, the one with more rounds first', () => {
    // user-a og user-b har én birdie hver; user-a spilte begge rundene.
    const birdie = holes({ 1: 3 });
    const facts = build([
      game({
        players: [player(ME), player('user-a', { holes: birdie })],
      }),
      game({
        players: [
          player(ME),
          player('user-a'),
          player('user-b', { holes: birdie }),
        ],
      }),
    ]);
    expect(facts.gang?.mostBirdies).toEqual({
      userId: 'user-a',
      name: 'user-a',
      count: 1,
      tiedWith: [{ userId: 'user-b', name: 'user-b' }],
    });
  });

  it('breaks an equal-margin tie with the more recent round', () => {
    const tightPair = () => [
      player(ME, { holes: flatRound(4) }), // 72
      player('user-a', { holes: holes({ 1: 5 }) }), // 73
    ];
    const facts = build([
      game({
        gameName: 'Mai',
        playedAt: new Date('2026-05-01T08:00:00Z'),
        players: tightPair(),
      }),
      game({
        gameName: 'Juli',
        playedAt: new Date('2026-07-01T08:00:00Z'),
        players: tightPair(),
      }),
    ]);
    expect(facts.gang?.tightestFinish).toMatchObject({
      gameName: 'Juli',
      strokeMargin: 1,
    });
  });

  it('ignores a game the viewer was not part of', () => {
    const facts = build([
      game({ players: [player('user-a'), player('user-b')] }),
    ]);
    expect(facts.rounds).toBe(0);
    expect(facts.gang).toBeNull();
  });

  it('ignores a game the viewer withdrew from', () => {
    const facts = build([
      game({
        players: [
          player(ME, { withdrawnAt: '2026-06-01T09:00:00Z' }),
          player('user-a'),
        ],
      }),
    ]);
    expect(facts.rounds).toBe(0);
    expect(facts.gang).toBeNull();
  });
});

describe('likt antall på gjengekortene (#3020)', () => {
  // Owner 28.11: when several share the top number, the card names them all.
  // The order: the viewer first when they are in the tie, then most rounds
  // played, then the name, then the id. Nobody ties at 0.
  const winner = (userId: string, name: string | null) =>
    player(userId, { name, resultSummary: placement(1) });
  const loser = (userId: string, name: string | null) =>
    player(userId, { name, resultSummary: placement(2) });

  it('names two players with the same number of wins', () => {
    const facts = build([
      game({ players: [loser(ME, 'Meg'), winner('user-a', 'Ola Nordmann'), loser('user-b', 'Kari Hansen')] }),
      game({ players: [loser(ME, 'Meg'), loser('user-a', 'Ola Nordmann'), winner('user-b', 'Kari Hansen')] }),
    ]);
    // Both played two rounds, so the name decides: «Kari H.» before «Ola N.».
    expect(facts.gang?.topWinner).toEqual({
      userId: 'user-b',
      name: 'Kari H.',
      count: 1,
      tiedWith: [{ userId: 'user-a', name: 'Ola N.' }],
    });
  });

  it('names three tied players, most rounds first and then by name', () => {
    const birdie = holes({ 1: 3 });
    const facts = build([
      game({
        players: [
          player(ME),
          player('user-c', { name: 'Aase', holes: birdie }),
          player('user-b', { name: 'Bo' }),
          player('user-a', { name: 'Ada' }),
        ],
      }),
      game({
        players: [
          player(ME),
          player('user-b', { name: 'Bo', holes: birdie }),
          player('user-a', { name: 'Ada', holes: birdie }),
        ],
      }),
    ]);
    // Aase sorts first by name, but played one round to the others' two.
    expect(facts.gang?.mostBirdies).toEqual({
      userId: 'user-a',
      name: 'Ada',
      count: 1,
      tiedWith: [
        { userId: 'user-b', name: 'Bo' },
        { userId: 'user-c', name: 'Aase' },
      ],
    });
  });

  it('keeps all four in the facts and puts the viewer first, even when their name sorts last', () => {
    const snowman = holes({ 4: 8 });
    const facts = build([
      game({
        players: [
          player(ME, { name: 'Åse', holes: snowman }),
          player('user-c', { name: 'Cato', holes: snowman }),
          player('user-a', { name: 'Ada', holes: snowman }),
          player('user-b', { name: 'Bo', holes: snowman }),
        ],
      }),
    ]);
    expect(facts.gang?.mostSnowmen).toEqual({
      userId: ME,
      name: 'Åse',
      count: 1,
      tiedWith: [
        { userId: 'user-a', name: 'Ada' },
        { userId: 'user-b', name: 'Bo' },
        { userId: 'user-c', name: 'Cato' },
      ],
    });
  });

  it('sorts a player without a name after the named ones', () => {
    const birdie = holes({ 1: 3 });
    const facts = build([
      game({
        players: [
          player(ME),
          player('user-a', { name: null, nickname: null, holes: birdie }),
          player('user-b', { name: 'Bo', holes: birdie }),
        ],
      }),
    ]);
    expect(facts.gang?.mostBirdies).toEqual({
      userId: 'user-b',
      name: 'Bo',
      count: 1,
      tiedWith: [{ userId: 'user-a', name: null }],
    });
  });

  it('leaves tiedWith out when one player is alone at the top', () => {
    const facts = build([game({ players: [loser(ME, 'Meg'), winner('user-a', 'Ada')] })]);
    expect(facts.gang?.topWinner).toEqual({ userId: 'user-a', name: 'Ada', count: 1 });
    expect(facts.gang?.topWinner).not.toHaveProperty('tiedWith');
  });

  it('gives no card when everyone is tied at 0', () => {
    const facts = build([game({ players: [player(ME), player('user-a'), player('user-b')] })]);
    expect(facts.gang?.mostSnowmen).toBeNull();
  });
});

describe('navn på kortene — fornavn og forbokstav i etternavnet', () => {
  // Audit 20.11: the share cards printed other players' full names. Every
  // name a card can show is set here, once, so the web image, the in-app deck
  // and the app's share card all get the short form from the stored facts.
  // Owner 20.11: always «Fornavn E.» when there is a last name, so two Martes
  // differ; the first name alone for a one-word name; the nickname only when
  // there is no name (the house rule, lib/names, #2813).
  const KARI = player('user-kari', {
    name: 'Kari Nordmann',
    nickname: 'Kikki',
    resultSummary: placement(1),
    holes: holes({ 1: 3, 2: 3 }),
  });
  const OLA = player('user-ola', {
    name: '  Ola   Normann  ',
    nickname: null,
    resultSummary: placement(2),
    holes: holes({ 1: 8, 2: 8, 3: 8 }),
  });
  const rounds = () => [
    game({ players: [player(ME, { resultSummary: placement(3), holes: holes({ 1: 6 }) }), KARI, OLA] }),
    game({ players: [player(ME, { resultSummary: placement(3), holes: holes({ 1: 6 }) }), KARI, OLA] }),
    game({ players: [player(ME, { resultSummary: placement(3), holes: holes({ 1: 6 }) }), KARI, OLA] }),
  ];

  /** The name the gang winner card stores for one player who wins one round. */
  function storedName(opts: Partial<KavalkadePlayerRound>): string | null | undefined {
    const winner = player('user-x', { resultSummary: placement(1), ...opts });
    const facts = build([game({ players: [player(ME, { resultSummary: placement(2) }), winner] })]);
    return facts.gang?.topWinner?.name;
  }

  it('never stores a full name anywhere in the facts', () => {
    const json = JSON.stringify(build(rounds()));
    expect(json).not.toContain('Nordmann');
    expect(json).not.toContain('Normann');
  });

  it('shows the first name and the last-name initial on the gang cards, also with a nickname', () => {
    const facts = build(rounds());
    expect(facts.gang?.topWinner).toMatchObject({ userId: 'user-kari', name: 'Kari N.' });
    expect(facts.gang?.mostBirdies).toMatchObject({ userId: 'user-kari', name: 'Kari N.' });
    expect(facts.gang?.tightestFinish?.leader).toMatchObject({ name: 'Kari N.' });
    expect(facts.gang?.mostSnowmen).toMatchObject({ userId: 'user-ola', name: 'Ola N.' });
  });

  it('tells two players with the same first name apart', () => {
    expect(storedName({ name: 'Marte Hansen' })).toBe('Marte H.');
    expect(storedName({ name: 'Marte Lie' })).toBe('Marte L.');
  });

  it('takes the initial of the last part of a multi-part name (as nameInitials does)', () => {
    expect(storedName({ name: 'Kari Anne Nordmann' })).toBe('Kari N.');
    expect(storedName({ name: 'Per von Ødegård' })).toBe('Per Ø.');
    expect(storedName({ name: 'ola hansen-berg' })).toBe('ola H.');
  });

  it('takes the initial from the last name itself, not from the upper-cased initials', () => {
    // 'ß'.toUpperCase() is 'SS', which shifted the old index onto the wrong letter.
    expect(storedName({ name: 'ßtefan Berg' })).toBe('ßtefan B.');
  });

  it('normalises a decomposed (NFD) name, so Å stays Å', () => {
    const nfd = 'A\u030Ase A\u030As';
    expect(storedName({ name: nfd })).toBe('\u00C5se \u00C5.');
  });

  it('shows the first name alone for a one-word name', () => {
    expect(storedName({ name: 'Cher', nickname: 'C' })).toBe('Cher');
  });

  it('falls back to the nickname for a player without a name, else null', () => {
    expect(storedName({ name: null, nickname: 'Kikki' })).toBe('Kikki');
    expect(storedName({ name: '   ', nickname: null })).toBeNull();
  });

  it('shortens the rival and the teammates too', () => {
    const facts = build(rounds());
    expect(facts.personal?.rival?.name).toMatch(/^(Kari N\.|Ola N\.)$/);

    const teamRound = () =>
      game({
        gameMode: 'texas_scramble',
        players: [
          player(ME, { teamNumber: 1 }),
          player('user-kari', { teamNumber: 1, name: 'Kari Nordmann', nickname: 'Kikki', holes: [] }),
        ],
      });
    const team = build([teamRound(), teamRound()]).team;
    expect(team?.teammates.map((m) => m.name)).toEqual(['Kari N.']);
    expect(team?.bestRound?.teammates.map((m) => m.name)).toEqual(['Kari N.']);
  });
});
