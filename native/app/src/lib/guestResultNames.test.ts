// «Send resultatet til gjesten»: hva som står under to like navn.
import type { BundleGame, BundlePlayer } from '../data/gameBundle';
import { holeScores, homeBundle, homePlayer } from '../test/homeFixtures';
import { linesForSameName } from './guestResultNames';

const guest = (userId: string, over: Partial<BundlePlayer> = {}) =>
  homePlayer({ userId, name: 'Ola', isGuest: true, courseHandicap: 18, ...over });

function lines(
  players: BundlePlayer[],
  game: Partial<BundleGame> = {},
  strokes: Record<string, number> = {},
) {
  const bundle = homeBundle({ game: { id: 'g', status: 'finished', ...game }, players });
  const scores = Object.entries(strokes).flatMap(([id, each]) => holeScores('g', id, 18, each));
  return Object.fromEntries(linesForSameName(bundle, scores, players.map((p) => ({ userId: p.userId, name: p.name ?? '' }))));
}

const CUP = { gameMode: 'fourball_matchplay', cupTeamNames: { 1: 'Rød', 2: 'Blå' } } as const;

describe('linesForSameName', () => {
  it('ulike navn får ingen linje', () => {
    expect(lines([guest('a'), guest('b', { name: 'Ola Nordmann' })])).toEqual({});
  });

  it('to like navn: laget og banehandicapet', () => {
    expect(
      lines([guest('a', { teamNumber: 1 }), guest('b', { name: 'ola ', teamNumber: 2, courseHandicap: -2 }), guest('c', { name: 'Per' })], CUP),
    ).toEqual({ a: 'Rød · banehandicap 18', b: 'Blå · banehandicap +2' });
  });

  it('laget uten navn, og et format uten lag', () => {
    const teams = [guest('a', { teamNumber: 1 }), guest('b', { teamNumber: 3 })];
    expect(lines(teams, { gameMode: 'texas_scramble', modeConfig: { team_size: 2 } as never })).toEqual({
      a: 'Lag 1 · banehandicap 18',
      b: 'Lag 3 · banehandicap 18',
    });
    expect(lines([guest('a'), guest('b', { courseHandicap: 24 })])).toEqual({ a: 'Banehandicap 18', b: 'Banehandicap 24' });
  });

  it('er laget og handicapet også likt, kommer bruttoslagene, men ikke på den tredje', () => {
    const players = [guest('a'), guest('b'), guest('c', { courseHandicap: 24 })];
    expect(lines(players, {}, { a: 5, b: 6, c: 5 })).toEqual({
      a: 'Banehandicap 18 · 90 slag brutto',
      b: 'Banehandicap 18 · 108 slag brutto',
      c: 'Banehandicap 24',
    });
  });

  it('en runde uten tildelte slag: det fulle banehandicapet, ikke «spillehandicap 0»', () => {
    const skins = { gameMode: 'skins' } as const;
    const players = [
      guest('a', { courseHandicap: 9, fullCourseHandicap: 18 }),
      guest('b', { courseHandicap: 12, fullCourseHandicap: 24 }),
    ];
    expect(lines(players, skins)).toEqual({ a: 'Banehandicap 18', b: 'Banehandicap 24' });
    expect(lines([guest('a'), guest('b', { courseHandicap: 24 })], skins)).toEqual({ a: 'Banehandicap 18', b: 'Banehandicap 24' });
  });

  it('deler laget ball på noen av hullene, sier slagene ikke hvem som er hvem, og de står ikke', () => {
    const players = [guest('a', { teamNumber: 1 }), guest('b', { teamNumber: 1 })];
    const strokes = { a: 5, b: 4 };
    const gross = (game: Partial<BundleGame>) => Object.values(lines(players, game, strokes)).filter((line) => /brutto/.test(line));
    const teamBall = { kind: 'solo_strokeplay', team_ball: [{ from: 13, to: 18, format: 'greensome_matchplay' }] } as never;
    expect(gross({ gameMode: 'texas_scramble' })).toEqual([]);
    expect(gross({ gameMode: 'foursomes_matchplay' })).toEqual([]);
    expect(gross({ gameMode: 'patsome' })).toEqual([]);
    expect(gross({ gameMode: 'solo_strokeplay', modeConfig: teamBall })).toEqual([]);
    expect(gross({ gameMode: 'best_ball' })).toHaveLength(2);
  });

  it('uten slag på telefonen står det ikke «0 slag»', () => {
    expect(lines([guest('a'), guest('b')])).toEqual({ a: 'Banehandicap 18', b: 'Banehandicap 18' });
  });

  it('uten lag og handicap står bare slagene', () => {
    const none = { courseHandicap: null };
    expect(lines([guest('a', none), guest('b', none)], {}, { a: 5 })).toEqual({ a: '90 slag brutto' });
  });
});
