import { describe, it, expect } from 'vitest';
import { buildCupMatchEntry, type CupMatchEntryInput } from './cupMatchEntry';
import { MIXED_PAR_18 } from '@/lib/scoring/__fixtures__/mixedPar';

// Type-A unit-test for én cup-kamps utledning, trukket ut av getCupSnapshot
// (#1522). Låser wiringen rundt kampen: segment-filtrering (#1441 D1/D2),
// side-splitt + navne-labels, leverings-flaggene (#1488/#1502), spiller-ID-ene
// per side (#1497) og hvilke spill som havner i prestasjons-inputen (#1508).

const UNKNOWN = 'Ukjent spiller';

function courseHoles(count = 18) {
  return Array.from({ length: count }, (_, i) => ({
    number: i + 1,
    par: 4,
    strokeIndex: i + 1,
  }));
}

/** a1/a2 scorer 4 på alle 18 hull, b1/b2 scorer 5 → side 1 vinner. */
function scores() {
  return Array.from({ length: 18 }, (_, i) => i + 1).flatMap((hole) => [
    { user_id: 'a1', hole_number: hole, strokes: 4 },
    { user_id: 'a2', hole_number: hole, strokes: 4 },
    { user_id: 'b1', hole_number: hole, strokes: 5 },
    { user_id: 'b2', hole_number: hole, strokes: 5 },
  ]);
}

function entryInput(overrides: Partial<CupMatchEntryInput> = {}): CupMatchEntryInput {
  return {
    game: {
      id: 'g1',
      status: 'finished',
      game_mode: 'fourball_matchplay',
      mode_config: null,
      tournament_match_label: 'Kamp 1',
      hole_from: 1,
      hole_to: 18,
      source_game_id: null,
      score_visibility: 'live',
      scheduled_tee_off_at: null,
    },
    players: [
      { user_id: 'a1', team_number: 1, course_handicap: 0, users: { name: 'Per', nickname: null }, withdrawn_at: null },
      { user_id: 'a2', team_number: 1, course_handicap: 0, users: { name: 'Kari', nickname: null }, withdrawn_at: null },
      { user_id: 'b1', team_number: 2, course_handicap: 0, users: { name: 'Ola', nickname: null }, withdrawn_at: null },
      { user_id: 'b2', team_number: 2, course_handicap: 0, users: { name: 'Ida', nickname: null }, withdrawn_at: null },
    ],
    scores: scores(),
    courseHoles: courseHoles(),
    submission: { allScorecardsSubmitted: true, allPlayersWithdrawn: false },
    unknownLabel: UNKNOWN,
    ...overrides,
  };
}

describe('buildCupMatchEntry — match-input', () => {
  it('bygger kampens leaderboard-input med labels, sider og status', () => {
    const { match } = buildCupMatchEntry(entryInput());
    expect(match).toMatchObject({
      gameId: 'g1',
      matchLabel: 'Kamp 1',
      team1PlayerName: 'Per/Kari',
      team2PlayerName: 'Ola/Ida',
      gameMode: 'fourball_matchplay',
      status: 'finished',
      sourceGameId: null,
      holes: { from: 1, to: 18 },
      allScorecardsSubmitted: true,
      allPlayersWithdrawn: false,
      team1UserIds: ['a1', 'a2'],
      team2UserIds: ['b1', 'b2'],
    });
    expect(match.result?.winnerSide).toBe(1);
  });

  it('leverings-flaggene kommer rått fra submission-statusen (#1488 K4/K5)', () => {
    const { match } = buildCupMatchEntry(
      entryInput({ submission: { allScorecardsSubmitted: false, allPlayersWithdrawn: true } }),
    );
    expect(match).toMatchObject({
      allScorecardsSubmitted: false,
      allPlayersWithdrawn: true,
    });
  });

  it('tom side rendres som unknownLabel (defensivt, #217)', () => {
    const { match } = buildCupMatchEntry(entryInput({ players: [] }));
    expect(match).toMatchObject({
      team1PlayerName: UNKNOWN,
      team2PlayerName: UNKNOWN,
      team1UserIds: [],
      team2UserIds: [],
      result: null,
    });
  });

  it('ukjent game_mode faller til singles-stil i visningen', () => {
    const { match } = buildCupMatchEntry(
      entryInput({ game: { ...entryInput().game, game_mode: 'stableford' } }),
    );
    expect(match.gameMode).toBe('singles_matchplay');
    expect(match.result).toBeNull();
  });

  it('blind kamp som pågår viser ikke resultat (#1441 D12)', () => {
    const { match } = buildCupMatchEntry(
      entryInput({
        game: { ...entryInput().game, score_visibility: 'reveal', status: 'active' },
      }),
    );
    expect(match.result).toBeNull();
  });
});

describe('buildCupMatchEntry — segment-filtrering (#1441 D1/D2)', () => {
  it.each<[number, number, number]>([
    [1, 18, 18],
    [1, 9, 9],
    [10, 18, 9],
    [7, 12, 6],
    [5, 5, 1],
  ])('hull %s–%s gir %s hull i prestasjons-inputen', (from, to, expectedHoles) => {
    const { performance } = buildCupMatchEntry(
      entryInput({ game: { ...entryInput().game, hole_from: from, hole_to: to } }),
    );
    expect(performance?.holes).toHaveLength(expectedHoles);
  });

  it('back9 scorer kun hull 10–18', () => {
    const { performance } = buildCupMatchEntry(
      entryInput({ game: { ...entryInput().game, hole_from: 10, hole_to: 18 } }),
    );
    expect(performance?.holes.map((h) => h.number)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
  });

  // Arvet matchplay-oppførsel: null spilte hull = «all square». Ikke innført
  // her — samme resultat som før utdraget. Et spill uten bane finnes ikke i
  // praksis (banen er påkrevd ved oppretting).
  it('spill uten bane gir tom hull-liste og AS-resultat', () => {
    const { match, performance } = buildCupMatchEntry(entryInput({ courseHoles: [] }));
    expect(performance?.holes).toEqual([]);
    expect(match.result).toEqual({ winnerSide: 'tied', formatted: 'AS' });
  });
});

describe('buildCupMatchEntry — prestasjons-input (#1508)', () => {
  it.each<[string, boolean]>([
    ['singles_matchplay', true],
    ['fourball_matchplay', true],
    ['best_ball', true],
    ['foursomes_matchplay', false],
    ['greensome_matchplay', false],
    ['chapman_matchplay', false],
    ['gruesome_matchplay', false],
  ])('%s → personlig ført: %s', (gameMode, included) => {
    const { performance } = buildCupMatchEntry(
      entryInput({ game: { ...entryInput().game, game_mode: gameMode } }),
    );
    expect(performance !== null).toBe(included);
  });

  it('en AVLEDET kamp gir ingen prestasjons-input (unngår dobbeltelling, #1441 D3)', () => {
    const { performance } = buildCupMatchEntry(
      entryInput({ game: { ...entryInput().game, source_game_id: 'host-game' } }),
    );
    expect(performance).toBeNull();
  });

  it('prestasjons-inputen bærer banehandicap og rå slag', () => {
    const { performance } = buildCupMatchEntry(
      entryInput({
        players: [
          {
            user_id: 'a1',
            team_number: 1,
            course_handicap: 12,
            users: { name: 'Per', nickname: null },
            withdrawn_at: null,
          },
          { user_id: 'a2', team_number: 2, course_handicap: null, users: null, withdrawn_at: null },
        ],
        scores: [
          { user_id: 'a1', hole_number: 1, strokes: 5 },
          { user_id: 'a2', hole_number: 1, strokes: null },
        ],
      }),
    );
    expect(performance?.players).toEqual([
      { userId: 'a1', courseHandicap: 12, teeGender: null },
      // Manglende banehandicap leses som 0 — aldri null videre i kjeden.
      { userId: 'a2', courseHandicap: 0, teeGender: null },
    ]);
    expect(performance?.scores).toEqual([
      { userId: 'a1', holeNumber: 1, strokes: 5 },
      { userId: 'a2', holeNumber: 1, strokes: null },
    ]);
  });
});

describe('buildCupMatchEntry — avledet kamp leser host-ens scores', () => {
  // #3174: Kari og Per har startet singelen sin uten best ballen. Den og singelen
  // til Ola og Nina står planlagt, og poengene deres er de samme.
  it.each([
    ['best ballen', { game_mode: 'best_ball' }],
    ['singelen til den som trakk seg', { game_mode: 'singles_matchplay', source_game_id: 'best-ball' }],
  ])('%s gir de samme poengene også når den andre singelen er i gang', (_what, over) => {
    const base = entryInput();
    const players = [base.players[0]!, { ...base.players[2]!, withdrawn_at: '2026-09-09T20:00:00.000Z' }];
    const input = entryInput({ game: { ...base.game, hole_from: 10, status: 'scheduled', ...over }, players, scores: [] });
    const before = buildCupMatchEntry(input).match;
    expect(before.withdrawal).toMatchObject({ outcome: 'halved' });
    expect(buildCupMatchEntry({ ...input, neverPlayed: false }).match).toEqual(before);
  });

  it('singles på back9 av host-ens scorer bygger et resultat', () => {
    const { match } = buildCupMatchEntry(
      entryInput({
        game: {
          ...entryInput().game,
          id: 'derived',
          game_mode: 'singles_matchplay',
          hole_from: 10,
          hole_to: 18,
          source_game_id: 'host-game',
        },
        players: [
          {
            user_id: 'a1',
            team_number: 1,
            course_handicap: 0,
            users: { name: 'Per', nickname: null },
            withdrawn_at: null,
          },
          {
            user_id: 'b1',
            team_number: 2,
            course_handicap: 0,
            users: { name: 'Ola', nickname: null },
            withdrawn_at: null,
          },
        ],
      }),
    );
    expect(match).toMatchObject({
      gameId: 'derived',
      sourceGameId: 'host-game',
      gameMode: 'singles_matchplay',
      team1PlayerName: 'Per',
      team2PlayerName: 'Ola',
    });
    expect(match.result?.winnerSide).toBe(1);
  });
});

// #1814: scoring-inputen lukes IKKE for trukne rader. To grunner, begge
// observerbare her: en fourball med «makkeren spiller alene» scorer riktig
// uansett (en ball uten gross bidrar ikke til lag-besten), og en FERDIG
// best-ball-kamp der noen soft-trakk seg midtveis må beholde cup-poenget sitt
// — `computeCupBestBallAward` krever eksakt to spillere per side (E3).
describe('buildCupMatchEntry — trukne rader og scoring (#1814)', () => {
  it('scorer en fourball 1-mot-2 riktig når makkeren spiller alene', () => {
    const { match } = buildCupMatchEntry(
      entryInput({
        game: {
          id: 'g1',
          status: 'finished',
          game_mode: 'fourball_matchplay',
          mode_config: {
            kind: 'fourball_matchplay',
            team_size: 2,
            teams_count: 2,
            allowance_pct: 100,
            withdrawal_play_on: true,
          },
          tournament_match_label: 'Kamp 1',
          hole_from: 1,
          hole_to: 18,
          source_game_id: null,
          score_visibility: 'live',
          scheduled_tee_off_at: '2026-09-10T08:00:00.000Z',
        },
        players: [
          {
            user_id: 'a1',
            team_number: 1,
            course_handicap: 0,
            users: { name: 'Per', nickname: null },
            withdrawn_at: '2026-09-09T20:00:00.000Z',
          },
          {
            user_id: 'a2',
            team_number: 1,
            course_handicap: 0,
            users: { name: 'Kari', nickname: null },
            withdrawn_at: null,
          },
          {
            user_id: 'b1',
            team_number: 2,
            course_handicap: 0,
            users: { name: 'Ola', nickname: null },
            withdrawn_at: null,
          },
          {
            user_id: 'b2',
            team_number: 2,
            course_handicap: 0,
            users: { name: 'Ida', nickname: null },
            withdrawn_at: null,
          },
        ],
        // Kun de tre aktive har scores — den trukne slo aldri en ball.
        scores: Array.from({ length: 18 }, (_, i) => i + 1).flatMap((hole) => [
          { user_id: 'a2', hole_number: hole, strokes: 4 },
          { user_id: 'b1', hole_number: hole, strokes: 5 },
          { user_id: 'b2', hole_number: hole, strokes: 5 },
        ]),
      }),
    );

    // Kampen spilles (ingen avgjørelse ved trekk), og alenespilleren vinner.
    expect(match.withdrawal).toBeNull();
    expect(match.result?.winnerSide).toBe(1);
    // Kortet forklarer hvorfor det står én mot to.
    expect(match.soloPlayOn).toEqual({ partnerName: 'Kari' });
    // Den trukne blir stående i navne-labelen (E5).
    expect(match.team1PlayerName).toBe('Per/Kari');
  });

  // E4: fravær av `withdrawal_play_on` = ingen har bestemt seg, og kampen
  // venter på arrangøren. En eksplisitt `true`/`false` er et valg.
  it.each([
    ['ingen nøkkel — valget venter', undefined, true, false],
    ['ingen nøkkel, men rundekortet er ferdig (#3174)', undefined, false, true],
    ['eksplisitt nei — arrangøren har valgt regelen', false, false, false],
    ['eksplisitt ja — makkeren spiller alene', true, false, false],
  ] as const)('playOnChoicePending: %s', (_name, flag, expected, neverPlayed) => {
    const { match } = buildCupMatchEntry(
      entryInput({
        neverPlayed,
        game: {
          id: 'g1',
          status: 'scheduled',
          game_mode: 'fourball_matchplay',
          mode_config: {
            kind: 'fourball_matchplay',
            team_size: 2,
            teams_count: 2,
            ...(flag === undefined ? {} : { withdrawal_play_on: flag }),
          },
          tournament_match_label: 'Kamp 1',
          hole_from: 1,
          hole_to: 18,
          source_game_id: null,
          score_visibility: 'live',
          scheduled_tee_off_at: '2026-09-10T08:00:00.000Z',
        },
        players: [
          { user_id: 'a1', team_number: 1, course_handicap: 0, users: { name: 'Per', nickname: null }, withdrawn_at: '2026-09-09T20:00:00.000Z' },
          { user_id: 'a2', team_number: 1, course_handicap: 0, users: { name: 'Kari', nickname: null }, withdrawn_at: null },
          { user_id: 'b1', team_number: 2, course_handicap: 0, users: { name: 'Ola', nickname: null }, withdrawn_at: null },
          { user_id: 'b2', team_number: 2, course_handicap: 0, users: { name: 'Ida', nickname: null }, withdrawn_at: null },
        ],
        scores: [],
      }),
    );

    expect(match.playOnChoicePending).toBe(expected);
  });

  it('playOnChoicePending: false når hele siden har trukket seg', () => {
    const { match } = buildCupMatchEntry(
      entryInput({
        game: {
          id: 'g1',
          status: 'scheduled',
          game_mode: 'fourball_matchplay',
          mode_config: { kind: 'fourball_matchplay', team_size: 2, teams_count: 2 },
          tournament_match_label: 'Kamp 1',
          hole_from: 1,
          hole_to: 18,
          source_game_id: null,
          score_visibility: 'live',
          scheduled_tee_off_at: '2026-09-10T08:00:00.000Z',
        },
        players: [
          { user_id: 'a1', team_number: 1, course_handicap: 0, users: { name: 'Per', nickname: null }, withdrawn_at: '2026-09-09T20:00:00.000Z' },
          { user_id: 'a2', team_number: 1, course_handicap: 0, users: { name: 'Kari', nickname: null }, withdrawn_at: '2026-09-09T20:00:00.000Z' },
          { user_id: 'b1', team_number: 2, course_handicap: 0, users: { name: 'Ola', nickname: null }, withdrawn_at: null },
          { user_id: 'b2', team_number: 2, course_handicap: 0, users: { name: 'Ida', nickname: null }, withdrawn_at: null },
        ],
        scores: [],
      }),
    );

    expect(match.playOnChoicePending).toBe(false);
  });

  it('beholder cup-poenget på en ferdig best-ball der noen soft-trakk seg', () => {
    const { match } = buildCupMatchEntry(
      entryInput({
        game: {
          id: 'g1',
          status: 'finished',
          game_mode: 'best_ball',
          mode_config: null,
          tournament_match_label: 'Kamp 1',
          hole_from: 1,
          hole_to: 18,
          source_game_id: null,
          score_visibility: 'live',
          scheduled_tee_off_at: null,
        },
        players: [
          {
            user_id: 'a1',
            team_number: 1,
            course_handicap: 0,
            users: { name: 'Per', nickname: null },
            // Trakk seg MIDT i runden (#386-mekanikken; best_ball er i
            // `supportsWithdrawal`) — men rakk å levere alle hullene.
            withdrawn_at: '2026-09-10T12:00:00.000Z',
          },
          {
            user_id: 'a2',
            team_number: 1,
            course_handicap: 0,
            users: { name: 'Kari', nickname: null },
            withdrawn_at: null,
          },
          {
            user_id: 'b1',
            team_number: 2,
            course_handicap: 0,
            users: { name: 'Ola', nickname: null },
            withdrawn_at: null,
          },
          {
            user_id: 'b2',
            team_number: 2,
            course_handicap: 0,
            users: { name: 'Ida', nickname: null },
            withdrawn_at: null,
          },
        ],
        scores: Array.from({ length: 18 }, (_, i) => i + 1).flatMap((hole) => [
          { user_id: 'a1', hole_number: hole, strokes: 4 },
          { user_id: 'a2', hole_number: hole, strokes: 4 },
          { user_id: 'b1', hole_number: hole, strokes: 5 },
          { user_id: 'b2', hole_number: hole, strokes: 5 },
        ]),
      }),
    );

    // E3: en ferdig kamp røres aldri av trekk-regelen, og lagtotalen regnes
    // fortsatt over BEGGE spillerne — resultatet forsvinner ikke.
    expect(match.withdrawal).toBeNull();
    expect(match.result).not.toBeNull();
    expect(match.result?.winnerSide).toBe(1);
  });
});

// #2997 (F15): a new four-ball match gives the strokes from the lowest in the
// match. The match's own board leaves a withdrawn player out
// (`buildUniformContext`), so the cup point must too, or the two find a
// different lowest. Four-ball has no withdrawal mid-round
// (`supportsWithdrawal`), so the withdrawn player has no scores to lose.
describe('buildCupMatchEntry — four-ball med trukket makker og forskjellen (#2997)', () => {
  // A (withdrawn, CH 0) and B (10) against C (10) and D (13) at 85 %, play on.
  // Without A the lowest is 10: D gets 85 % of 3 = 2,55 → 3 strokes, SI 1–3,
  // and side 2 closes it out 3&2. With A the lowest would be 0: B and C 9, D
  // 11, two holes apart (SI 10–11), 2&1.
  const holes = Array.from({ length: 18 }, (_, i) => i + 1);
  const input = entryInput({
    game: {
      id: 'g-fb',
      status: 'finished',
      game_mode: 'fourball_matchplay',
      mode_config: {
        kind: 'fourball_matchplay',
        team_size: 2,
        teams_count: 2,
        allowance_pct: 85,
        match_strokes: 'difference',
        withdrawal_play_on: true,
      },
      tournament_match_label: 'Kamp 1',
      hole_from: 1,
      hole_to: 18,
      source_game_id: null,
      score_visibility: 'live',
      scheduled_tee_off_at: null,
    },
    players: [
      { user_id: 'a', team_number: 1, course_handicap: 0, users: { name: 'A', nickname: null }, withdrawn_at: '2026-11-26T08:00:00Z' },
      { user_id: 'b', team_number: 1, course_handicap: 10, users: { name: 'B', nickname: null }, withdrawn_at: null },
      { user_id: 'c', team_number: 2, course_handicap: 10, users: { name: 'C', nickname: null }, withdrawn_at: null },
      { user_id: 'd', team_number: 2, course_handicap: 13, users: { name: 'D', nickname: null }, withdrawn_at: null },
    ],
    scores: holes.flatMap((hole) =>
      ['b', 'c', 'd'].map((user_id) => ({ user_id, hole_number: hole, strokes: 5 })),
    ),
  });

  it('the cup point finds the same lowest as the match page: 3&2', () => {
    expect(buildCupMatchEntry(input).match.result).toEqual({ winnerSide: 2, formatted: '3&2' });
  });
});

describe('buildCupMatchEntry — ulik par (#2941, F17)', () => {
  // The cup point reads the same tees and par per gender as the match page: a
  // man against a lady, both on 0; her 5 on her par-5 holes 1 and 2 halves his 4.
  const holes = MIXED_PAR_18.map((h) => h.number);
  const input = (modeConfig: Record<string, unknown>) =>
    entryInput({
      game: {
        id: 'g-sp',
        status: 'finished',
        game_mode: 'singles_matchplay',
        mode_config: { kind: 'singles_matchplay', team_size: 1, match_strokes: 'difference', ...modeConfig },
        tournament_match_label: 'Kamp 1',
        hole_from: 1,
        hole_to: 18,
        source_game_id: null,
        score_visibility: 'live',
        scheduled_tee_off_at: null,
      },
      players: [
        { user_id: 'a', team_number: 1, course_handicap: 0, users: { name: 'A', nickname: null }, withdrawn_at: null, tee_gender: 'mens' },
        { user_id: 'b', team_number: 2, course_handicap: 0, users: { name: 'B', nickname: null }, withdrawn_at: null, tee_gender: 'ladies' },
      ],
      scores: holes.flatMap((hole) => [
        { user_id: 'a', hole_number: hole, strokes: 4 },
        { user_id: 'b', hole_number: hole, strokes: hole <= 2 ? 5 : 4 },
      ]),
      courseHoles: MIXED_PAR_18,
    });

  it('a new cup match gives her the par strokes, as the match page: AS', () => {
    expect(buildCupMatchEntry(input({ par_strokes: 'difference' })).match.result).toEqual({
      winnerSide: 'tied',
      formatted: 'AS',
    });
  });

  it('a cup match created before keeps today\'s result: 2&1', () => {
    expect(buildCupMatchEntry(input({})).match.result).toEqual({ winnerSide: 1, formatted: '2&1' });
  });
});

describe('buildCupMatchEntry — rundekortet (#3174)', () => {
  it('bærer slagene til «dro ned mest»; matchene som leser det, gjør ikke', () => {
    const base = entryInput();
    const card = buildCupMatchEntry({
      ...base,
      game: { ...base.game, id: 'card', game_mode: 'solo_strokeplay', is_round_card: true },
    });
    const derived = buildCupMatchEntry({
      ...base,
      game: { ...base.game, id: 'match', source_game_id: 'card' },
    });
    expect(card.performance?.scores).toHaveLength(72);
    expect(derived.performance).toBeNull();
  });

  it('lagball-hullene er lagets slag, og teller ikke for hver spiller', () => {
    const base = entryInput();
    const { performance } = buildCupMatchEntry({
      ...base,
      game: {
        ...base.game,
        id: 'card',
        game_mode: 'solo_strokeplay',
        is_round_card: true,
        mode_config: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 6, format: 'foursomes_matchplay' }] },
      },
    });
    expect(performance?.holes.map((h) => h.number)).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(performance?.scores).toHaveLength(48);
  });

  // Kapteinen `a` trakk seg, makkeren `b` førte, og trekket er angret: ingen er trukket.
  it.each([
    ['en match som leser kortet, regner makkerens slag som lagets', 'card', { winnerSide: 1, formatted: '10&8' }],
    ['en vanlig foursomes gjør det ikke', null, null],
  ])('%s', (_name, sourceGameId, expected) => {
    const side = (user_id: string, team_number: number) => ({
      user_id,
      team_number,
      course_handicap: 0,
      users: { name: user_id, nickname: null },
      withdrawn_at: null,
    });
    const { match } = buildCupMatchEntry(
      entryInput({
        game: {
          ...entryInput().game,
          status: 'finished',
          game_mode: 'foursomes_matchplay',
          mode_config: { kind: 'foursomes_matchplay', team_size: 2, teams_count: 2, allowance_pct: 50 },
          source_game_id: sourceGameId,
        },
        players: [side('a', 1), side('b', 1), side('c', 2), side('d', 2)],
        scores: Array.from({ length: 18 }, (_, i) => i + 1).flatMap((hole) => [
          { user_id: 'b', hole_number: hole, strokes: 4 },
          { user_id: 'c', hole_number: hole, strokes: 5 },
        ]),
      }),
    );
    expect(match.result).toEqual(expected);
  });

  it('et vanlig slagspill er fortsatt utenfor', () => {
    const base = entryInput();
    const { performance } = buildCupMatchEntry({
      ...base,
      game: { ...base.game, game_mode: 'solo_strokeplay' },
    });
    expect(performance).toBeNull();
  });
});
