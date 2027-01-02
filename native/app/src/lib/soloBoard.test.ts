// #2579 (Type A): tavla i appen. Tallene er motorens og tavlas (testet i
// `lib/`); her låses hva appen setter sammen av dem: når tavla finnes, båndets
// linje, pillen, radene og stripa, og «Likt med X · avgjort på siste ni».
// Par 4 og banehandicap 0 overalt: 3 slag gir 3 poeng, 4 gir 2 og 5 gir 1.
import { holeScores, homeBundle, homePlayer } from '../test/homeFixtures';
import { boardBand, hasSoloBoard, soloBoardFor } from './soloBoard';

const ME = 'me';
const players = [
  homePlayer({ userId: 'marte', name: 'Marte Lie' }),
  homePlayer({ userId: ME, name: 'Sigrid Aas', flightNumber: 2 }),
  homePlayer({ userId: 'jonas', name: 'Jonas Berg', flightNumber: 3 }),
];

describe('hasSoloBoard', () => {
  it.each([
    ['solo_strokeplay', { kind: 'solo_strokeplay', team_size: 1 }, true],
    ['stableford', { kind: 'stableford', team_size: 1, points_table: 'standard' }, true],
    ['modified_stableford', { kind: 'modified_stableford', team_size: 1, points_table: 'modified' }, true],
    ['stableford', {}, true],
    ['stableford', { kind: 'stableford', team_size: 2, points_table: 'standard' }, false],
    ['best_ball', { kind: 'best_ball', team_size: 2, teams_count: 2 }, false],
    ['wolf', { kind: 'wolf', team_size: 1 }, false],
  ])('%s %o → %s', (gameMode, modeConfig, expected) => {
    expect(hasSoloBoard({ gameMode, modeConfig })).toBe(expected);
  });
});

describe('boardBand', () => {
  it('gives the game and course, and the format with players and flights', () => {
    expect(boardBand(homeBundle({ players }))).toEqual({
      kicker: 'Torsdagsrunden · Losby',
      subtitle: 'Stableford · 3 spillere · 3 flighter',
    });
  });

  it('leaves out one flight and a withdrawn player', () => {
    const band = boardBand(
      homeBundle({
        game: { gameMode: 'solo_strokeplay' },
        players: [
          homePlayer({ userId: 'a' }),
          homePlayer({ userId: 'b', withdrawnAt: '2026-09-29T10:00:00.000Z', flightNumber: 2 }),
        ],
      }),
    );
    expect(band.subtitle).toBe('Slagspill · 1 spiller');
  });
});

describe('soloBoardFor — live', () => {
  const scores = [
    ...holeScores('g-live', 'marte', 7, 3),
    ...holeScores('g-live', ME, 7, 4),
    ...holeScores('g-live', 'jonas', 7, 5),
  ];
  const model = soloBoardFor({ bundle: homeBundle({ players }), scores, userId: ME })!;

  it('reads the board: place, leader, you, number and the last five holes', () => {
    expect(model).toMatchObject({
      variant: 'live',
      pill: { text: 'Live · etter 7 hull', live: true },
      totalHeading: 'Poeng',
      showHoles: true,
      viewerId: ME,
    });
    expect(model.rows.map((r) => [r.userId, r.place, r.leader, r.you, r.total, r.recent.length])).toEqual([
      ['marte', '1', true, false, '21', 5],
      [ME, '2', false, true, '14', 5],
      ['jonas', '3', false, false, '7', 5],
    ]);
  });

  it('reads each row aloud as one line, like the web board', () => {
    expect(model.rows.find((r) => r.userId === ME)?.a11y).toBe(
      'Sigrid Aas. 2. plass. 14 poeng. Uendret siden forrige hull. Siste hull: par, par, par, par, par. 7 hull spilt. Dette er deg',
    );
    expect(model.rows[0].a11y).toBe(
      'Marte Lie. 1. plass. 21 poeng. Uendret siden forrige hull. Siste hull: under par, under par, under par, under par, under par. 7 hull spilt',
    );
  });

  it('gives the strip the place, the gap to the leader by first name, and the next hole', () => {
    expect(model.strip).toEqual({
      kicker: 'Din runde',
      text: '2. plass · 7 poeng bak Marte',
      action: { kind: 'hole', holeNumber: 8, label: 'Hull 8' },
    });
  });

  it('says «Planlagt» without the dot on a scheduled game, as the web board does', () => {
    const scheduled = soloBoardFor({
      bundle: homeBundle({ game: { status: 'scheduled' }, players }),
      scores,
      userId: ME,
    })!;
    expect(scheduled.pill).toEqual({ text: 'Planlagt', live: false });
  });

  it('has only the place for the leader, and no strip for someone not on the board', () => {
    const leader = soloBoardFor({ bundle: homeBundle({ players }), scores, userId: 'marte' })!;
    expect(leader.strip?.text).toBe('1. plass');
    expect(soloBoardFor({ bundle: homeBundle({ players }), scores, userId: 'organiser' })?.strip).toBeNull();
  });
});

describe('soloBoardFor — stableford with the #2625 flag shows the points (#2738)', () => {
  // Marte 9 poeng etter 3 hull (tre birdier), du 15 etter 7 (én birdie),
  // Jonas 7 etter 7. Mot par-tempo ville satt Marte øverst; på poeng leder du.
  const FLAGGED = { kind: 'stableford', team_size: 1, points_table: 'standard', ranking: 'net_to_par' };
  const scores = [
    ...holeScores('g-live', 'marte', 3, 3),
    ...holeScores('g-live', ME, 6, 4),
    ...holeScores('g-live', ME, 7, 3, 7),
    ...holeScores('g-live', 'jonas', 7, 5),
  ];
  const bundle = homeBundle({ game: { modeConfig: FLAGGED }, players });
  const model = soloBoardFor({ bundle, scores, userId: ME })!;

  it('heads the column «Poeng» and ranks on the points', () => {
    expect(model.totalHeading).toBe('Poeng');
    expect(model.rows.map((r) => [r.userId, r.place, r.total])).toEqual([
      [ME, '1', '15'],
      ['marte', '2', '9'],
      ['jonas', '3', '7'],
    ]);
  });

  it('reads the number aloud as points, never against par', () => {
    // The number follows the place: «1. plass. 15 poeng.»
    expect(model.rows.map((r) => r.a11y.match(/plass\. ([^.]+)\./)?.[1])).toEqual(['15 poeng', '9 poeng', '7 poeng']);
    expect(model.strip?.text).toBe('1. plass');
  });
});

describe('soloBoardFor — names, as the web board writes them', () => {
  // The web board and the side tournament card write a row as
  // formatRevealName(name, nickname), with «(ukjent spiller)» for a missing
  // name; a sentence still names the leader by first name.
  const named = [
    homePlayer({ userId: 'marte', name: 'Marte Lie', nickname: 'Mart' }),
    homePlayer({ userId: ME, name: 'Sigrid Aas' }),
    homePlayer({ userId: 'ghost', name: null }),
    homePlayer({ userId: 'nick', name: null, nickname: 'Knølkis' }),
  ];
  const scores = [
    ...holeScores('g-live', 'marte', 3, 3),
    ...holeScores('g-live', ME, 3, 4),
    ...holeScores('g-live', 'ghost', 3, 5),
    ...holeScores('g-live', 'nick', 3, 6),
  ];
  const model = soloBoardFor({ bundle: homeBundle({ players: named }), scores, userId: ME })!;

  it('writes the nickname between first and last name, and the unknown-player fallback', () => {
    expect(model.rows.map((r) => r.name)).toEqual([
      'Marte "Mart" Lie',
      'Sigrid Aas',
      '(ukjent spiller)',
      // #2813: without a name the nickname stands alone, as on the web board.
      '"Knølkis"',
    ]);
  });

  it('still names the leader by first name in the strip', () => {
    expect(model.strip?.text).toBe('2. plass · 3 poeng bak Marte');
  });
});

describe('soloBoardFor — regelbokas tilbaketelling (#2940)', () => {
  // Sigrid og Jonas har 33 poeng hver og er like på siste ni, seks, tre og
  // hull 18. Sigrid tar flere poeng på hull 4–9.
  const scores = [
    ...holeScores('g-live', ME, 3, 5),
    ...holeScores('g-live', ME, 18, 4, 4),
    ...holeScores('g-live', 'jonas', 6, 4),
    ...holeScores('g-live', 'jonas', 9, 5, 7),
    ...holeScores('g-live', 'jonas', 18, 4, 10),
  ];
  const finished = (modeConfig: Record<string, unknown>) =>
    soloBoardFor({
      bundle: homeBundle({ game: { status: 'finished', modeConfig }, players: players.slice(1) }),
      scores,
      userId: ME,
    })!;
  const config = { kind: 'stableford', team_size: 1, points_table: 'standard' };

  it('names holes 4–9 under the lower row on a stamped game', () => {
    expect(finished({ ...config, countback: 'rulebook' }).rows.map((r) => [r.userId, r.place, r.total, r.note])).toEqual([
      [ME, '1', '33', null],
      ['jonas', '2', '33', 'Likt med Sigrid · avgjort på hull 4–9'],
    ]);
  });

  it('shares the place without a note on a game without the stamp', () => {
    const rows = finished(config).rows;
    expect(rows.map((r) => r.note)).toEqual([null, null]);
    expect(rows[0]!.place).toBe(rows[1]!.place);
  });
});

describe('soloBoardFor — finished', () => {
  // Marte 54 poeng. Sigrid og Jonas har 36 hver; Jonas tok sine på siste ni.
  const scores = [
    ...holeScores('g-live', 'marte', 18, 3),
    ...holeScores('g-live', ME, 9, 3),
    ...holeScores('g-live', ME, 18, 5, 10),
    ...holeScores('g-live', 'jonas', 9, 5),
    ...holeScores('g-live', 'jonas', 18, 3, 10),
  ];
  const model = soloBoardFor({
    bundle: homeBundle({ game: { status: 'finished' }, players }),
    scores,
    userId: ME,
  })!;

  it('crowns the winner and says what split the tie, on the lower row', () => {
    expect(model).toMatchObject({
      variant: 'finished',
      pill: { text: 'Sluttresultat · 18 hull', live: false },
      showHoles: false,
    });
    expect(model.rows.map((r) => [r.userId, r.place, r.leader, r.total, r.note])).toEqual([
      ['marte', '1', true, '54', null],
      ['jonas', '2', false, '36', null],
      [ME, '3', false, '36', 'Likt med Jonas · avgjort på siste ni'],
    ]);
  });

  it('reads the winner, the tie note and you aloud', () => {
    expect(model.rows.map((r) => r.a11y)).toEqual([
      'Marte Lie. 1. plass. Vinner. 54 poeng. 18 hull spilt',
      'Jonas Berg. 2. plass. 36 poeng. 18 hull spilt',
      'Sigrid Aas. 3. plass. 36 poeng. 18 hull spilt. Likt med Jonas · avgjort på siste ni. Dette er deg',
    ]);
  });

  it('gives the short gap and the scorecard', () => {
    expect(model.strip).toEqual({
      kicker: 'Ditt resultat',
      text: '3. plass · 18 bak Marte',
      action: { kind: 'scorecard', label: 'Scorekortet' },
    });
  });

  it('has only the place when level on total with the row ahead', () => {
    const level = soloBoardFor({
      bundle: homeBundle({ game: { status: 'finished' }, players: players.slice(1) }),
      scores: scores.filter((s) => s.userId !== 'marte'),
      userId: ME,
    })!;
    expect(level.strip?.text).toBe('2. plass');
  });
});

describe('soloBoardFor — when the screen shows something else', () => {
  const scores = holeScores('g-live', ME, 3, 4);
  it.each([
    ['no strokes yet', homeBundle({ players }), []],
    ['team stableford', homeBundle({ game: { modeConfig: { kind: 'stableford', team_size: 2 } }, players }), scores],
    ['a format the app does not run', homeBundle({ game: { gameMode: 'patsome' }, players }), scores],
    ['a reveal round still hiding net', homeBundle({ game: { scoreVisibility: 'reveal' }, players }), scores],
  ])('%s → null', (_name, bundle, rows) => {
    expect(soloBoardFor({ bundle, scores: rows, userId: ME })).toBeNull();
  });
});

// #2712, #2850 (eieren 12.11): en ligaflight har ingen plass og ingen seier,
// alene eller med andre, så tavla viser poengene og «Godkjent».
describe('soloBoardFor — ligaflight (#2712, #2850)', () => {
  const alone = (leagueRoundId: string | null) =>
    soloBoardFor({
      bundle: homeBundle({ game: { status: 'finished', leagueRoundId }, players: [players[1]] }),
      scores: holeScores('g-live', ME, 18, 4),
      userId: ME,
    })!;

  it('ingen plass, ingen vinner, «Godkjent» i stripa', () => {
    const model = alone('round-1');
    expect(model.rows.map((r) => [r.userId, r.place, r.leader, r.total])).toEqual([[ME, '–', false, '36']]);
    expect(model.rows[0].a11y).not.toMatch(/plass|Vinner/);
    expect(model.strip).toEqual({
      kicker: 'Ditt resultat',
      text: 'Godkjent',
      action: { kind: 'scorecard', label: 'Scorekortet' },
    });
  });

  it('samme runde utenfor en liga er en seier', () => {
    const model = alone(null);
    expect(model.rows[0]).toMatchObject({ place: '1', leader: true });
    expect(model.strip?.text).toBe('1. plass');
  });

  const several = (leagueRoundId: string | null) =>
    soloBoardFor({
      bundle: homeBundle({ game: { status: 'finished', leagueRoundId }, players }),
      scores: [
        ...holeScores('g-live', 'marte', 18, 3),
        ...holeScores('g-live', ME, 18, 4),
        ...holeScores('g-live', 'jonas', 18, 5),
      ],
      userId: ME,
    })!;

  it('flere i flighten: ingen plass, vinner, medalje eller notat, og «Godkjent»', () => {
    const model = several('round-1');
    expect(model.rows).toHaveLength(3);
    expect(model.rows.every((r) => r.place === '–' && !r.leader && r.medal === null && r.note === null)).toBe(true);
    expect(model.rows.every((r) => !/plass|Vinner/.test(r.a11y))).toBe(true);
    expect(model.strip?.text).toBe('Godkjent');
  });

  it('flere utenfor en liga beholder plassene', () => {
    const model = several(null);
    expect(model.rows.map((r) => r.place)).toEqual(['1', '2', '3']);
    expect(model.rows[0].leader).toBe(true);
    expect(model.strip?.text).toMatch(/^2\. plass/);
  });
});

// #2712, #2850 (eieren 12.11): under runden har en ligaflight heller ingen
// plass; stripa sier poengene.
describe('soloBoardFor — live, ligaflight (#2712, #2850)', () => {
  const live = (leagueRoundId: string | null) =>
    soloBoardFor({
      bundle: homeBundle({ game: { leagueRoundId }, players: [players[1]] }),
      scores: holeScores('g-live', ME, 7, 4),
      userId: ME,
    })!;

  it('ingen plass, ingen ledergull, og stripa sier poengene', () => {
    const model = live('round-1');
    expect(model.rows.map((r) => [r.userId, r.place, r.leader, r.total])).toEqual([[ME, '–', false, '14']]);
    expect(model.rows[0].a11y).not.toMatch(/plass/);
    expect(model.strip?.text).toBe('14 poeng');
  });

  it('alene utenfor en liga: stripa sier poengene, og raden står som før (#3209)', () => {
    const model = live(null);
    expect(model.rows[0]).toMatchObject({ place: '1', leader: true });
    expect(model.strip?.text).toBe('14 poeng');
  });

  const withMate = (mate: Parameters<typeof homePlayer>[0]) =>
    soloBoardFor({
      bundle: homeBundle({ players: [players[1], homePlayer(mate)] }),
      scores: holeScores('g-live', ME, 7, 4),
      userId: ME,
    })!.strip?.text;

  it('er det flere i runden, står plassen, også før de andre har startet (#3209)', () => {
    expect(withMate({ userId: 'marte', name: 'Marte Lie' })).toBe('1. plass');
  });

  it('har alle de andre trukket seg, er du alene (#3209)', () => {
    expect(withMate({ userId: 'marte', name: 'Marte Lie', withdrawnAt: '2026-10-01T10:00:00.000Z' })).toBe('14 poeng');
  });

  it('alene i modifisert stableford: poeng under null har langt minus (#3209)', () => {
    const model = soloBoardFor({
      bundle: homeBundle({
        game: { gameMode: 'modified_stableford', modeConfig: { kind: 'modified_stableford', team_size: 1, points_table: 'modified' } },
        players: [players[1]],
      }),
      scores: holeScores('g-live', ME, 2, 9),
      userId: ME,
    })!;
    expect(model.strip?.text).toMatch(/^−\d+ poeng$/);
  });
});
