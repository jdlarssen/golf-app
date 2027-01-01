import { describe, expect, it } from 'vitest';
import { buildCupMatchEntry, type CupMatchEntryInput, type CupMatchPlayerRow } from './cupMatchEntry';
import { computeSubmissionStatusByGame } from './matchSubmissionStatus';
import { buildAppCupManageView } from './buildAppCupManageView';
import type { CupSnapshot } from './getCupSnapshot';
import en from '@/messages/en.json';
import { createTranslator } from 'next-intl';
import { undecidedMatches } from './undecidedMatches';
import { undecidedNote } from './undecidedNote';

/**
 * Type A (#3174): the started matches without a result, and the holes they lack.
 * Built through `buildCupMatchEntry`, so the rule reads the same sides and rows
 * as the result does.
 */

const DELIVERED = '2026-12-26T14:00:00Z';
const WITHDRAWN = '2026-12-26T11:00:00Z';
const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));

type Card = Record<string, Record<number, number>>;
const on = (from: number, to: number, strokes: number, but: Record<number, number | null> = {}): Record<number, number> =>
  Object.fromEntries(
    holes
      .filter(({ number }) => number >= from && number <= to)
      .map(({ number }) => [number, number in but ? but[number] : strokes])
      .filter(([, value]) => value !== null),
  );

function entry(card: Card, sides: [string[], string[]], game: Partial<CupMatchEntryInput['game']>, withdrawn: Record<string, 'match' | 'round'> = {}) {
  const row = (user_id: string, team_number: number, where: 'match' | 'round'): CupMatchPlayerRow & { submitted_at: string } => ({
    user_id,
    team_number,
    course_handicap: 0,
    users: { name: user_id, nickname: null },
    withdrawn_at: withdrawn[user_id] === where ? WITHDRAWN : null,
    submitted_at: DELIVERED,
  });
  const rows = (where: 'match' | 'round') => sides.flatMap((side, i) => side.map((id) => row(id, i + 1, where)));
  const submission = computeSubmissionStatusByGame([
    { gameId: 'round', sourceGameId: null, players: rows('round') },
    { gameId: 'match', sourceGameId: 'round', players: rows('match') },
  ]).get('match')!;
  return buildCupMatchEntry({
    game: {
      id: 'match', status: 'active', game_mode: 'singles_matchplay', mode_config: null, tournament_match_label: 'Singel 1',
      hole_from: 13, hole_to: 18, source_game_id: 'round', score_visibility: 'live', scheduled_tee_off_at: null, ...game,
    },
    players: rows('match'),
    scores: Object.entries(card).flatMap(([user_id, strokes]) =>
      Object.entries(strokes).map(([hole, value]) => ({ user_id, hole_number: Number(hole), strokes: value })),
    ),
    courseHoles: holes,
    submission,
    unknownLabel: 'Ukjent',
  }).match;
}

describe('the holes that keep a match undecided', () => {
  const EMPTY_18 = { 18: null };
  it.each<[string, Card, number[] | null]>([
    ['level after 17, 18 empty', { tuva: on(13, 18, 4, EMPTY_18), even: on(13, 18, 4) }, [18]],
    ['1 up, 18 empty', { tuva: on(13, 18, 4, EMPTY_18), even: on(13, 18, 4, { 13: 5 }) }, [18]],
    ['2 up, 18 empty', { tuva: on(13, 18, 4, EMPTY_18), even: on(13, 18, 4, { 13: 5, 14: 5 }) }, null],
    ['level, a score on 18', { tuva: on(13, 18, 4), even: on(13, 18, 4) }, null],
  ])('singles 13–18, %s', (_what, card, expected) => {
    expect(entry(card, [['tuva'], ['even']], {}).undecidedHoles).toEqual(expected);
  });

  const others = { jon: on(10, 18, 5), nina: on(10, 18, 5) };
  it.each<[string, Card, number[] | null]>([
    ['one of them has a score on 15', { selma: on(10, 18, 4, { 15: null }), aksel: on(10, 18, 4), ...others }, null],
    ['neither has a score on 15, and the team is far ahead', { selma: on(10, 18, 3, { 15: null }), aksel: on(10, 18, 3, { 15: null }), ...others }, [15]],
  ])('best ball 10–18, %s', (_what, card, expected) => {
    const match = entry(card, [['selma', 'aksel'], ['jon', 'nina']], { game_mode: 'best_ball', hole_from: 10 });
    expect(match.undecidedHoles).toEqual(expected);
  });

  it.each<[string, Card, number[] | null]>([
    ["the number is on the partner's row", { selma: on(1, 8, 4), aksel: on(9, 9, 4), jon: on(1, 9, 5) }, null],
    ['both teams empty on 9, level', { selma: on(1, 8, 4), jon: on(1, 8, 4) }, [9]],
  ])('foursomes on a round card, %s', (_what, card, expected) => {
    const match = entry(card, [['selma', 'aksel'], ['jon', 'nina']], { game_mode: 'foursomes_matchplay', hole_from: 1, hole_to: 9 });
    expect(match.undecidedHoles).toEqual(expected);
  });

  const oneUp = { tuva: on(13, 18, 4, EMPTY_18), even: on(13, 18, 4, { 13: 5 }) };
  it('a hidden match has its holes, and still no result', () => {
    expect(entry(oneUp, [['tuva'], ['even']], { score_visibility: 'reveal' })).toMatchObject({ undecidedHoles: [18], result: null });
  });

  it.each<['match' | 'round']>([['match'], ['round']])('a player withdrew during it, on the %s: no hole helps', (where) => {
    expect(entry(oneUp, [['tuva'], ['even']], {}, { tuva: where }).undecidedHoles).toEqual([]);
  });

  it.each<[string, Record<string, 'match' | 'round'>, number[]]>([
    ['can still enter the hole', {}, [18]],
    ['withdrew during it too: no hole helps', { aksel: 'round' }, []],
    ['met a pair where one withdrew during it: no hole helps', { jon: 'round' }, []],
  ])('a partner who plays on alone %s', (_what, during, undecidedHoles) => {
    const match = entry(
      { aksel: on(10, 18, 4, EMPTY_18), jon: on(10, 18, 4, EMPTY_18), nina: on(10, 18, 5, EMPTY_18) },
      [['selma', 'aksel'], ['jon', 'nina']],
      { game_mode: 'fourball_matchplay', hole_from: 10, mode_config: { allowance_pct: 100, withdrawal_play_on: true } },
      { selma: 'match', ...during },
    );
    expect(match).toMatchObject({ soloPlayOn: { partnerName: 'aksel' }, undecidedHoles });
  });

  it.each([
    ['a round card', { is_round_card: true, source_game_id: null }],
    ['a match that has not started', { status: 'scheduled' as const }],
  ])('%s has none', (_what, game) => {
    expect(entry(oneUp, [['tuva'], ['even']], game).undecidedHoles).toBeNull();
  });
});

describe('the matches to name', () => {
  const match = (matchLabel: string, status: string, allScorecardsSubmitted: boolean, undecidedHoles: number[] | null = [18]) => ({
    matchLabel, status, allScorecardsSubmitted, undecidedHoles,
  });
  const matches = [
    match('delivered', 'active', true),
    match('still playing', 'active', false),
    // «Avslutt likevel» stopped it, so the cards never came in.
    match('finished', 'finished', false),
    match('decided', 'active', true, null),
    match('not started', 'scheduled', true),
  ];

  it.each([
    [false, ['delivered', 'finished']],
    [true, ['delivered', 'still playing', 'finished']],
  ])('all: %s', (all, expected) => {
    expect(undecidedMatches(matches, { all, versus: 'mot' }).map(({ label }) => label)).toEqual(expected);
  });
});

it('the app is told the same matches and holes as the web', () => {
  const singles = (id: string, card: Card) => entry(card, [['tuva'], ['even']], { id, tournament_match_label: id });
  const matches = [
    singles('Singel 1', { tuva: on(13, 18, 4, { 18: null }), even: on(13, 18, 4) }),
    entry(
      { selma: on(10, 18, 3, { 15: null }), jon: on(10, 18, 5) },
      [['selma', 'aksel'], ['jon', 'nina']],
      { id: 'Best ball', tournament_match_label: 'Best ball', game_mode: 'best_ball', hole_from: 10, source_game_id: null },
    ),
    singles('Singel 2', { tuva: on(13, 18, 3), even: on(13, 18, 4) }),
  ];
  const snapshot = {
    tournament: { id: 'cup', name: 'Vårcupen', status: 'active', team_1_name: 'Furu', team_2_name: 'Gran' },
    leaderboard: { matches },
    roundCards: [{ ...matches[0], gameId: 'round', sourceGameId: null, matchLabel: 'Gruppe 1' }],
    roster: { team1: [], team2: [] },
    sideAwards: [],
  } as unknown as CupSnapshot;
  const { finish } = buildAppCupManageView(snapshot, {
    unknownLabel: 'Ukjent',
    sideReports: null,
    viewer: { id: 'sjef', isAdmin: false },
  });

  const singel = { label: 'tuva mot even · Singel 1', holes: [18], finished: false };
  const bestBall = { label: 'selma/aksel mot jon/nina · Best ball', holes: [15], finished: false };
  expect(finish.undecided).toEqual([singel, bestBall]);
  expect(undecidedMatches(matches, { all: true, versus: 'mot' })).toEqual(finish.undecided);
  expect(finish.activeMatches.map(({ label, undecided }) => [label, undecided])).toEqual([
    ['Gruppe 1', [singel]],
    ['Best ball', [bestBall]],
  ]);
});

describe('two matches with the same name', () => {
  const singles = (sides: [string[], string[]], card: Card, game: Partial<CupMatchEntryInput['game']> = {}) =>
    entry(card, sides, { tournament_match_label: 'Singel · hull 10–18', hole_from: 10, ...game });
  const cards = { kari: on(10, 18, 4), per: on(10, 18, 5), selma: on(10, 18, 4), nina: on(10, 18, 4, { 18: null }) };
  const namesOf = (...matches: ReturnType<typeof singles>[]) =>
    undecidedMatches(matches, { all: true, versus: 'mot' }).map(({ label }) => label);

  it.each(['live', 'reveal'] as const)('the players say which one lacks a score (%s)', (score_visibility) => {
    const matches = [singles([['kari'], ['per']], cards, { score_visibility }), singles([['selma'], ['nina']], cards, { score_visibility })];
    expect(namesOf(...matches)).toEqual(['selma mot nina · Singel · hull 10–18']);
  });

  it.each<[string, [string[], string[]], string | null, string | null]>([
    ['a side has no name', [['selma'], ['']], 'Singel', 'Singel'],
    ['one of two has no name', [['selma', ''], ['nina', 'per']], 'Singel', 'Singel'],
    ['a side has no player', [['selma'], []], 'Singel', 'Singel'],
    ['the match has no name', [['selma'], ['nina']], null, 'selma mot nina'],
    ['neither has', [['selma'], ['']], null, null],
  ])('%s', (_what, sides, tournament_match_label, expected) => {
    expect(namesOf(singles(sides, {}, { tournament_match_label }))).toEqual([expected]);
  });
});

it.each([
  [[18], 'Singel 1 (no score on hole 18)'],
  [[17, 18], 'Singel 1 (no score on holes 17, 18)'],
])('the English text for the holes %j', (missing, text) => {
  const say = createTranslator({ locale: 'en', messages: en, namespace: 'cup.undecided' });
  expect(undecidedNote([{ label: 'Singel 1', holes: missing, finished: false }], 'Match', say)).toContain(text);
});
