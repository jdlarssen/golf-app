// #3113 (Type A): navneraden over kortet og porten foran den.
//
// Hvem som får en brikke og i hvilken rekkefølge, hvilket kort som er valgt når
// skjermen åpnes, og når kortene i det hele tatt vises.
import { homeBundle, homePlayer } from '../test/homeFixtures';
import {
  roundCardAwaitsAdmin,
  roundCardBlock,
  roundCardChoices,
  roundCardFromTile,
  roundCardOpen,
  roundCardStart,
} from './roundCardChoices';

const finished = { status: 'finished' } as const;
const SCRAMBLE = {
  gameMode: 'texas_scramble',
  modeConfig: { kind: 'texas_scramble', team_size: 2, teams_count: 3, team_handicap_pct: 25 },
} as const;

describe('roundCardChoices', () => {
  it('deg først, så de andre alfabetisk på fornavnet, uten dem som har trukket seg', () => {
    const bundle = homeBundle({
      game: finished,
      players: [
        homePlayer({ userId: 'u-per', name: 'Per Sand' }),
        homePlayer({ userId: 'u-ola', name: 'Ola Hauge' }),
        homePlayer({ userId: 'me', name: 'Sigrid Aas' }),
        homePlayer({ userId: 'u-aase', name: 'Åse Vik' }),
        homePlayer({ userId: 'u-kari', name: 'Kari Nord' }),
        homePlayer({ userId: 'u-borte', name: 'Anne Borte', withdrawnAt: '2026-09-29T10:00:00.000Z' }),
      ],
    });
    const choices = roundCardChoices(bundle, 'me');
    expect(choices.map((c) => c.label)).toEqual(['Sigrid', 'Kari', 'Ola', 'Per', 'Åse']);
    expect(choices[0]).toEqual({ ownerId: 'me', memberIds: ['me'], label: 'Sigrid', name: 'Sigrid Aas' });
  });

  it('to med samme fornavn får fullt navn, og like navn står i id-rekkefølge', () => {
    const bundle = homeBundle({
      game: finished,
      players: [
        homePlayer({ userId: 'me', name: 'Meg' }),
        homePlayer({ userId: 'b', name: 'Ola Dahl' }),
        homePlayer({ userId: 'a', name: 'Ola Berg' }),
        homePlayer({ userId: 'd', name: 'Kim' }),
        homePlayer({ userId: 'c', name: 'Kim' }),
      ],
    });
    expect(roundCardChoices(bundle, 'me').map((c) => [c.ownerId, c.label])).toEqual([
      ['me', 'Meg'],
      ['c', 'Kim'],
      ['d', 'Kim'],
      ['a', 'Ola Berg'],
      ['b', 'Ola Dahl'],
    ]);
  });

  it('ett lagkort: én brikke per lag, ditt lag først', () => {
    const bundle = homeBundle({
      game: { ...finished, ...SCRAMBLE },
      players: [
        homePlayer({ userId: 'a1', name: 'Anna Berg', teamNumber: 1 }),
        homePlayer({ userId: 'a2', name: 'Bjørn Dahl', teamNumber: 1 }),
        homePlayer({ userId: 'me', name: 'Cato Eik', teamNumber: 2 }),
        homePlayer({ userId: 'b2', name: 'Dina Fjell', teamNumber: 2 }),
        homePlayer({ userId: 'c1', name: 'Eva Gran', teamNumber: 3 }),
        homePlayer({ userId: 'c2', name: 'Finn Hol', teamNumber: 3, withdrawnAt: '2026-09-29T10:00:00.000Z' }),
      ],
    });
    expect(roundCardChoices(bundle, 'me')).toEqual([
      { ownerId: 'b2', memberIds: ['b2', 'me'], label: 'Lag 2 · Dina, Cato', name: 'Lag 2 · Dina, Cato' },
      { ownerId: 'a1', memberIds: ['a1', 'a2'], label: 'Lag 1 · Anna, Bjørn', name: 'Lag 1 · Anna, Bjørn' },
      { ownerId: 'c1', memberIds: ['c1'], label: 'Lag 3 · Eva', name: 'Lag 3 · Eva' },
    ]);
  });

  it('Patsome: én brikke per spiller, for hver leverer sitt eget kort', () => {
    const bundle = homeBundle({
      game: {
        ...finished,
        gameMode: 'patsome',
        modeConfig: { kind: 'patsome', team_size: 2, teams_count: 1, patsome_scoring: 'net' },
      },
      players: [
        homePlayer({ userId: 'me', name: 'Meg', teamNumber: 1 }),
        homePlayer({ userId: 'm', name: 'Makker', teamNumber: 1 }),
      ],
    });
    expect(roundCardChoices(bundle, 'me').map((c) => c.ownerId)).toEqual(['me', 'm']);
  });

  it('16 spillere gir 16 brikker, og en som ikke spiller, får ingen egen brikke', () => {
    const players = Array.from({ length: 16 }, (_, i) =>
      homePlayer({ userId: `p${String(i).padStart(2, '0')}`, name: `Spiller ${String(i).padStart(2, '0')}` }),
    );
    const bundle = homeBundle({ game: finished, players });
    expect(roundCardChoices(bundle, 'p07')).toHaveLength(16);
    expect(roundCardChoices(bundle, 'p07')[0].ownerId).toBe('p07');
    expect(roundCardChoices(bundle, 'admin').map((c) => c.ownerId)).toEqual(players.map((p) => p.userId));
  });

  it('ingen spillere gir ingen brikker', () => {
    expect(roundCardChoices(homeBundle({ game: finished, players: [] }), 'me')).toEqual([]);
  });
});

describe('roundCardStart', () => {
  const bundle = homeBundle({
    game: { ...finished, ...SCRAMBLE },
    players: [
      homePlayer({ userId: 'a1', name: 'Anna', teamNumber: 1 }),
      homePlayer({ userId: 'a2', name: 'Bjørn', teamNumber: 1 }),
      homePlayer({ userId: 'me', name: 'Cato', teamNumber: 2 }),
    ],
  });
  const choices = roundCardChoices(bundle, 'me');

  it('spilleren i ruta, også når hen er makker på et lagkort', () => {
    expect(roundCardStart(choices, 'a2', 'me')).toBe('a1');
  });

  it('deg selv uten spiller i ruta, eller når spilleren ikke har brikke', () => {
    expect(roundCardStart(choices, undefined, 'me')).toBe('me');
    expect(roundCardStart(choices, 'ukjent', 'me')).toBe('me');
  });

  it('første brikke når du ikke står på lista, og ingenting uten brikker', () => {
    expect(roundCardStart(roundCardChoices(bundle, 'admin'), undefined, 'admin')).toBe('a1');
    expect(roundCardStart([], undefined, 'me')).toBeNull();
  });

  // #3042 K16-4: en admin utenfor spillet får brikkene alfabetisk og den
  // første valgt, eller spilleren tavla åpnet.
  it('en seer utenfor lista i et spill med eget kort: alfabetisk, første valgt', () => {
    const solo = homeBundle({
      game: finished,
      players: [
        homePlayer({ userId: 'u-per', name: 'Per Sand' }),
        homePlayer({ userId: 'u-kari', name: 'Kari Nord' }),
        homePlayer({ userId: 'u-ola', name: 'Ola Hauge' }),
      ],
    });
    const outside = roundCardChoices(solo, 'admin');
    expect(outside.map((c) => c.label)).toEqual(['Kari', 'Ola', 'Per']);
    expect(roundCardStart(outside, undefined, 'admin')).toBe('u-kari');
    expect(roundCardStart(outside, 'u-per', 'admin')).toBe('u-per');
  });
});

describe('roundCardOpen', () => {
  const players = [homePlayer({ userId: 'me' }), homePlayer({ userId: 'kari', flightNumber: 2 })];

  it('åpen når runden er avsluttet og du er med', () => {
    expect(roundCardOpen(homeBundle({ game: finished, players }), 'me')).toBe(true);
    expect(roundCardBlock(homeBundle({ game: finished, players }), 'me')).toBeNull();
  });

  it('også for en som har trukket seg: hen står i spillet, og RLS gir hen slagene', () => {
    const withdrawn = [homePlayer({ userId: 'me', withdrawnAt: '2026-09-29T10:00:00.000Z' }), players[1]];
    expect(roundCardOpen(homeBundle({ game: finished, players: withdrawn }), 'me')).toBe(true);
  });

  it('stengt mens runden pågår eller ikke har startet', () => {
    expect(roundCardBlock(homeBundle({ players }), 'me')).toBe('not-finished');
    expect(roundCardBlock(homeBundle({ game: { status: 'scheduled' }, players }), 'me')).toBe('not-finished');
  });

  it('stengt for en som ikke spiller og ikke er admin (arrangøren uten adminrett)', () => {
    const bundle = homeBundle({ game: finished, players });
    expect(roundCardBlock(bundle, 'organiser')).toBe('not-player');
    expect(roundCardBlock(bundle, 'organiser', { isAdmin: false })).toBe('not-player');
    expect(roundCardOpen(bundle, 'organiser', { isAdmin: false })).toBe(false);
  });

  // #3042 K16-4: RLS gir admin alle slag (`is_admin()`, første gren).
  it('åpen for en admin som ikke spiller, når runden er avsluttet', () => {
    const bundle = homeBundle({ game: finished, players });
    expect(roundCardBlock(bundle, 'admin', { isAdmin: true })).toBeNull();
    expect(roundCardOpen(bundle, 'admin', { isAdmin: true })).toBe(true);
  });

  it('stengt for en admin mens svaret hentes: ukjent er ikke admin', () => {
    expect(roundCardBlock(homeBundle({ game: finished, players }), 'admin', { isAdmin: null })).toBe('not-player');
  });

  it('en admin får fortsatt vente til runden er avsluttet, og et avledet spill er stengt', () => {
    expect(roundCardBlock(homeBundle({ players }), 'admin', { isAdmin: true })).toBe('not-finished');
    expect(
      roundCardBlock(homeBundle({ game: { ...finished, sourceGameId: 'vert' }, players }), 'admin', { isAdmin: true }),
    ).toBe('unsupported');
  });

  it('adminrett endrer ingenting for en som spiller', () => {
    const bundle = homeBundle({ game: finished, players });
    expect(roundCardBlock(bundle, 'me', { isAdmin: false })).toBeNull();
    expect(roundCardBlock(bundle, 'me', { isAdmin: null })).toBeNull();
  });

  // Formatporten (`isScoringSupported`) står tom i dag, så bare den avledede
  // kampen kan prøves: den har ingen slag selv, som eget kort (#2752).
  it('stengt for en avledet kamp', () => {
    expect(
      roundCardBlock(homeBundle({ game: { ...finished, sourceGameId: 'vert' }, players }), 'me'),
    ).toBe('unsupported');
  });
});

describe('roundCardAwaitsAdmin', () => {
  const players = [homePlayer({ userId: 'me' }), homePlayer({ userId: 'kari', flightNumber: 2 })];

  it('bare en som ikke spiller, i en avsluttet runde, venter på adminsvaret', () => {
    expect(roundCardAwaitsAdmin(homeBundle({ game: finished, players }), 'admin')).toBe(true);
    expect(roundCardAwaitsAdmin(homeBundle({ game: finished, players }), 'me')).toBe(false);
    expect(roundCardAwaitsAdmin(homeBundle({ players }), 'admin')).toBe(false);
    expect(roundCardAwaitsAdmin(homeBundle({ game: { ...finished, sourceGameId: 'vert' }, players }), 'admin')).toBe(
      false,
    );
  });
});

describe('roundCardFromTile', () => {
  const players = [homePlayer({ userId: 'me' }), homePlayer({ userId: 'kari', flightNumber: 2 })];
  const bundle = homeBundle({ game: finished, players });

  it('til kortene for en spiller og en admin, og mens adminsvaret hentes', () => {
    expect(roundCardFromTile(bundle, 'me', { isAdmin: null })).toBe(true);
    expect(roundCardFromTile(bundle, 'admin', { isAdmin: true })).toBe(true);
    expect(roundCardFromTile(bundle, 'admin', { isAdmin: null })).toBe(true);
  });

  it('til eget kort for en som ikke spiller og ikke er admin, og mens runden pågår', () => {
    expect(roundCardFromTile(bundle, 'organiser', { isAdmin: false })).toBe(false);
    expect(roundCardFromTile(homeBundle({ players }), 'admin', { isAdmin: null })).toBe(false);
    expect(roundCardFromTile(homeBundle({ players }), 'admin', { isAdmin: true })).toBe(false);
  });
});
