// #2204: hvorfor runden ikke starter, slik appens venterom ser det (Type A
// mot supabase-mocken). Bundelen bygges om til samme input som serveren gir
// `startBlockReason`, og svaret blir det venterommet skal si.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import { useFreshModules } from '../test/harness';
import { homeBundle, homePlayer } from '../test/homeFixtures';
import { startBlockReason } from '../../../../lib/games/startBlockReason';
import type { RoundCardMatch } from '../../../../lib/cup/matchStanding';
import type { BundleTeeRatings, GameBundle } from './gameBundle';

jest.mock('../supabase', () => require('../test/supabaseMock'));

type Mocks = typeof import('../test/supabaseMock');
type StartBlockModule = typeof import('./startBlock');

function mocks(): Mocks {
  return require('../test/supabaseMock') as Mocks;
}

function subject(): StartBlockModule {
  return require('./startBlock') as StartBlockModule;
}

const TEE: BundleTeeRatings = {
  lengthMeters: 5800,
  slopeMens: 130,
  courseRatingMens: 72.1,
  parTotalMens: 72,
  slopeLadies: null,
  courseRatingLadies: null,
  parTotalLadies: null,
  slopeJuniors: 120,
  courseRatingJuniors: 70.2,
  parTotalJuniors: 72,
};

const TEE_OFF = '2026-09-10T08:00:00.000Z';
const WITHDREW_EARLY = '2026-09-09T20:00:00.000Z';

function scheduled(opts: Parameters<typeof homeBundle>[0], tee: BundleTeeRatings | null = TEE): GameBundle {
  return {
    ...homeBundle({
      ...opts,
      game: { status: 'scheduled', teeBoxId: 'tee-1', scheduledTeeOffAt: TEE_OFF, ...opts.game },
    }),
    teeRatings: tee,
  };
}

describe('startBlockInput', () => {
  it('gir serverens input: alle ni rating-feltene, hasUser på hver rad, cupens status når den er kjent', () => {
    const bundle = scheduled({
      players: [
        homePlayer({ userId: 'u1', teeGender: 'mens' }),
        homePlayer({ userId: 'u2', name: null, teeGender: 'ladies', withdrawnAt: WITHDREW_EARLY }),
      ],
    });

    expect(subject().startBlockInput(bundle, ['u1'])).toEqual({
      gameMode: 'stableford',
      modeConfig: {},
      isRoundCard: false,
      teeBoxId: 'tee-1',
      tee: {
        slope_mens: 130,
        course_rating_mens: 72.1,
        par_total_mens: 72,
        slope_ladies: null,
        course_rating_ladies: null,
        par_total_ladies: null,
        slope_juniors: 120,
        course_rating_juniors: 70.2,
        par_total_juniors: 72,
      },
      tournamentId: null,
      tournamentStatus: null,
      scheduledTeeOffAt: TEE_OFF,
      roster: [
        // #3105: ingen egen tee = null, så kjernen bruker rundens.
        { userId: 'u1', teeGender: 'mens', tee: null, teamNumber: null, flightNumber: 1, withdrawnAt: null, hasUser: true },
        {
          userId: 'u2',
          teeGender: 'ladies',
          tee: null,
          teamNumber: null,
          flightNumber: 1,
          withdrawnAt: WITHDREW_EARLY,
          hasUser: true,
        },
      ],
      pendingUserIds: ['u1'],
    });
    const inCup = scheduled({ game: { tournamentId: 'cup-1', cupStatus: 'finished' }, players: [] });
    expect(subject().startBlockInput(inCup, []).tournamentStatus).toBe('finished');
  });

  // #3105: spillerens egen tee går til kjernen som rating-sett på raden.
  it('en spiller med egen tee får teens ni rating-felter på raden', () => {
    const bundle = scheduled({
      players: [
        homePlayer({ userId: 'u1' }),
        homePlayer({
          userId: 'u2',
          teeBoxId: 'tee-red',
          teeBoxName: 'Rød',
          teeRatings: { ...TEE, slopeMens: 112, courseRatingMens: 64.6 },
        }),
      ],
    });

    const roster = subject().startBlockInput(bundle, []).roster;

    expect(roster[0]!.tee).toBeNull();
    expect(roster[1]!.tee).toEqual({
      slope_mens: 112,
      course_rating_mens: 64.6,
      par_total_mens: 72,
      slope_ladies: null,
      course_rating_ladies: null,
      par_total_ladies: null,
      slope_juniors: 120,
      course_rating_juniors: 70.2,
      par_total_juniors: 72,
    });
  });

  // #3174: i en cup og en liga kommer kategorien fra profilen, og starten klemmer den
  // mot teen spilleren går fra. I andre runder har arrangøren valgt den.
  describe('en kvinne på en tee med bare herretall', () => {
    const ladiesToo = { ...TEE, slopeLadies: 125, courseRatingLadies: 73.4, parTotalLadies: 72 };
    const reason = (game: object, tee = TEE, own: object = {}) =>
      startBlockReason(
        subject().startBlockInput(
          scheduled(
            {
              game: { gameMode: 'singles_matchplay', ...game },
              players: [
                homePlayer({ userId: 'kari', teeGender: 'ladies', teamNumber: 1, flightNumber: 1, ...own }),
                homePlayer({ userId: 'ola', teamNumber: 2, flightNumber: 2 }),
              ],
            },
            tee,
          ),
          [],
        ),
      )?.reason;

    it('en cup og en liga: ingen sperre', () => {
      expect(reason({ tournamentId: 'cup-1' })).toBeUndefined();
      expect(reason({ leagueRoundId: 'runde-1' })).toBeUndefined();
    });

    it('hennes egen tee avgjør, ikke rundens', () => {
      expect(reason({ tournamentId: 'cup-1' }, ladiesToo, { teeBoxId: 'rod', teeRatings: TEE })).toBeUndefined();
    });

    it('en vanlig runde: sperren står', () => {
      expect(reason({})).toBe('tee_missing_rating');
    });
  });

  // #3174: samme svar som serveren (`playersOutsideMatches`) på et rundekort.
  describe('en spiller på runden som ikke er med i noen match', () => {
    const match = (...ids: string[]) =>
      ({ players: ids.map((userId) => ({ userId, withdrawnAt: WITHDREW_EARLY })) }) as unknown as RoundCardMatch;
    const card = (jonWithdrew: string | null, matches: RoundCardMatch[] | null): GameBundle => ({
      ...scheduled({
        game: { isRoundCard: true, tournamentId: 'cup-1' },
        players: [homePlayer({ userId: 'kari' }), homePlayer({ userId: 'jon', withdrawnAt: jonWithdrew })],
      }),
      roundMatches: matches && { cupName: 'Vårcupen', matches },
    });

    it.each<[string, string | null, RoundCardMatch[] | null, boolean | undefined]>([
      ['Jon er ikke med i noen match', null, [match('kari')], true],
      ['alle er med, også den som er trukket fra matchen', null, [match('kari'), match('jon')], false],
      ['Jon er trukket fra runden', WITHDREW_EARLY, [match('kari')], false],
      ['matchene er ikke lest', null, null, undefined],
    ])('%s', (_what, jonWithdrew, matches, expected) => {
      expect(subject().startBlockInput(card(jonWithdrew, matches), []).playerOutsideMatches).toBe(expected);
    });
  });

  it('uten tee-rating i bundelen er teen null', () => {
    expect(subject().startBlockInput(scheduled({ players: [] }, null), []).tee).toBeNull();
  });
});

describe('fetchStartBlock', () => {
  useFreshModules();

  it('#3174: Jon på rundekortet er ikke med i noen match: oppsettet må ordnes', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: [], error: null });
    const bundle: GameBundle = {
      ...scheduled({ game: { isRoundCard: true, tournamentId: 'cup-1' }, players: [homePlayer({ userId: 'jon' })] }),
      roundMatches: { cupName: 'Vårcupen', matches: [{ players: [{ userId: 'kari' }] } as unknown as RoundCardMatch] },
    };
    expect(await subject().fetchStartBlock(bundle)).toBe('structural');
  });

  it('en dame på en tee uten damerating stopper runden: oppsettet må ordnes', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: [], error: null });
    const bundle = scheduled({
      players: [homePlayer({ userId: 'u1' }), homePlayer({ userId: 'u2', teeGender: 'ladies' })],
    });

    const { startBlockReason } = require('../../../../lib/games/startBlockReason') as typeof import('../../../../lib/games/startBlockReason');
    expect({
      reason: startBlockReason(subject().startBlockInput(bundle, []))?.reason,
      view: await subject().fetchStartBlock(bundle),
    }).toEqual({ reason: 'tee_missing_rating', view: 'structural' });
    expect(mocks().supabase.rpc).toHaveBeenCalledWith('incomplete_profile_ids', {
      p_user_ids: ['u1', 'u2'],
    });
  });

  // #3105: kjernen sjekker ratingen på teen spilleren spiller fra.
  it('en dame fra en tee som rater damer, stopper ikke runden selv om rundens tee ikke gjør det', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: [], error: null });
    const bundle = scheduled({
      players: [
        homePlayer({ userId: 'u1' }),
        homePlayer({
          userId: 'u2',
          teeGender: 'ladies',
          teeBoxId: 'tee-red',
          teeBoxName: 'Rød',
          teeRatings: { ...TEE, slopeLadies: 118, courseRatingLadies: 66.4, parTotalLadies: 72 },
        }),
      ],
    });

    expect(await subject().fetchStartBlock(bundle)).toBeNull();
  });

  it('en spiller fra en tee uten rating for kategorien hens stopper runden, selv om rundens tee har den', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: [], error: null });
    const bundle = scheduled({
      players: [
        homePlayer({
          userId: 'u1',
          teeBoxId: 'tee-red',
          teeBoxName: 'Rød',
          teeRatings: { ...TEE, slopeMens: null, courseRatingMens: null, parTotalMens: null },
        }),
        homePlayer({ userId: 'u2' }),
      ],
    });

    expect(await subject().fetchStartBlock(bundle)).toBe('structural');
  });

  it('en spiller uten ferdig profil stopper runden', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: [{ id: 'u2' }], error: null });
    const bundle = scheduled({ players: [homePlayer({ userId: 'u1' }), homePlayer({ userId: 'u2' })] });

    expect(await subject().fetchStartBlock(bundle)).toBe('structural');
  });

  it('et spill som kan starte gir ingen sperre', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: [], error: null });
    const bundle = scheduled({ players: [homePlayer({ userId: 'u1' }), homePlayer({ userId: 'u2' })] });

    expect(await subject().fetchStartBlock(bundle)).toBeNull();
  });

  it('feil fra RPC-en gir «ukjent», ikke «ingen sperre», så venterommet beholder forrige svar', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: null, error: { message: 'nede' } });
    const bundle = scheduled({ players: [homePlayer({ userId: 'u1' }), homePlayer({ userId: 'u2' })] });

    expect(await subject().fetchStartBlock(bundle)).toBeUndefined();
  });

  // At kampen ikke blir spilt, vet `startStateOf` fra bundelen (#3174).
  it('en cup-kamp avgjort ved trekk mangler ingenting i oppsettet', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: [], error: null });
    const bundle = scheduled({
      game: {
        gameMode: 'singles_matchplay',
        modeConfig: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
        tournamentId: 'cup-1',
      },
      players: [
        homePlayer({ userId: 'a1', teamNumber: 1 }),
        homePlayer({ userId: 'b1', teamNumber: 2, withdrawnAt: WITHDREW_EARLY }),
      ],
    });

    expect(await subject().fetchStartBlock(bundle)).toBeNull();
  });

  it('et rundekort der én har trukket seg, starter for de andre (#3174)', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: [], error: null });
    const bundle = scheduled({
      game: {
        gameMode: 'solo_strokeplay',
        modeConfig: { kind: 'solo_strokeplay', team_size: 1 },
        tournamentId: 'cup-1',
        isRoundCard: true,
      },
      players: [
        homePlayer({ userId: 'a1', teamNumber: 1 }),
        homePlayer({ userId: 'b1', teamNumber: 2, withdrawnAt: WITHDREW_EARLY }),
        homePlayer({ userId: 'b2', teamNumber: 2 }),
      ],
    });

    expect(await subject().fetchStartBlock(bundle)).toBeNull();
  });

  it('en fourball der arrangøren ikke har valgt om makkeren spiller alene, mangler ingenting i oppsettet', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: [], error: null });
    const bundle = scheduled({
      game: {
        gameMode: 'fourball_matchplay',
        modeConfig: { kind: 'fourball_matchplay', team_size: 2, teams_count: 2 },
        tournamentId: 'cup-1',
      },
      players: [
        homePlayer({ userId: 'a1', teamNumber: 1 }),
        homePlayer({ userId: 'a2', teamNumber: 1, withdrawnAt: WITHDREW_EARLY }),
        homePlayer({ userId: 'b1', teamNumber: 2 }),
        homePlayer({ userId: 'b2', teamNumber: 2 }),
      ],
    });

    expect(await subject().fetchStartBlock(bundle)).toBeNull();
  });
});
