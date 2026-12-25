import { describe, expect, it } from 'vitest';
import {
  MINI_CUP_DEFAULT_TIE,
  MINI_CUP_PAIRINGS,
  buildMiniCupConfig,
  miniCupPairingOf,
  readMiniCupConfig,
  seatMiniCupPlayers,
  type MiniCupConfig,
} from './miniCup';
import { stampNewGameModeConfig } from './modeConfigEdit';

/** A valid config as plain JSON, changed by `edit` before it is read back. */
function edited(edit: (config: MiniCupConfig) => void): unknown {
  const config = structuredClone(buildMiniCupConfig());
  edit(config);
  return config;
}

describe('buildMiniCupConfig', () => {
  it('uten valg: 1 mot 2, 3 mot 4 og sist vunnet hull', () => {
    expect(buildMiniCupConfig()).toEqual({
      kind: 'mini_cup',
      team_size: 1,
      teams_count: 4,
      tie: 'last_hole_won',
      match_strokes: 'difference',
      matches: [
        { id: 'sf1', from: 1, to: 9, sides: [{ seat: 1 }, { seat: 2 }] },
        { id: 'sf2', from: 1, to: 9, sides: [{ seat: 3 }, { seat: 4 }] },
        { id: 'final', from: 10, to: 18, sides: [{ winner_of: 'sf1' }, { winner_of: 'sf2' }] },
        { id: 'bronze', from: 10, to: 18, sides: [{ loser_of: 'sf1' }, { loser_of: 'sf2' }] },
      ],
    });
    expect(MINI_CUP_DEFAULT_TIE).toBe('last_hole_won');
  });

  it.each([
    ['12-34', [1, 2], [3, 4]],
    ['13-24', [1, 3], [2, 4]],
    ['14-23', [1, 4], [2, 3]],
  ] as const)('oppsettet %s', (pairing, first, second) => {
    const config = buildMiniCupConfig({ pairing });
    expect(config.matches[0].sides).toEqual(first.map((seat) => ({ seat })));
    expect(config.matches[1].sides).toEqual(second.map((seat) => ({ seat })));
    expect(miniCupPairingOf(config)).toBe(pairing);
  });

  it('gir alle de tre måtene fire spillere kan møtes på', () => {
    expect(MINI_CUP_PAIRINGS).toEqual(['12-34', '13-24', '14-23']);
  });

  it('gir et nytt objekt hver gang', () => {
    buildMiniCupConfig().matches[0].sides = [{ seat: 4 }, { seat: 4 }];
    expect(readMiniCupConfig(buildMiniCupConfig())).not.toBeNull();
  });
});

describe('miniCupPairingOf', () => {
  it('kjenner oppsettet igjen når sidene eller semifinalene er byttet om', () => {
    const swapped = buildMiniCupConfig();
    swapped.matches[0].sides = [{ seat: 4 }, { seat: 2 }];
    swapped.matches[1].sides = [{ seat: 3 }, { seat: 1 }];
    expect(miniCupPairingOf(swapped)).toBe('13-24');
  });
});

describe('readMiniCupConfig', () => {
  it.each(MINI_CUP_PAIRINGS)('godtar oppsettet %s med begge reglene', (pairing) => {
    for (const tie of ['last_hole_won', 'fewest_strokes'] as const) {
      const config = buildMiniCupConfig({ pairing, tie });
      expect(readMiniCupConfig(JSON.parse(JSON.stringify(config)))).toEqual(config);
    }
  });

  it('beholder stemplene for nye matcher', () => {
    const stamped = {
      ...buildMiniCupConfig(),
      match_strokes: 'difference',
      par_strokes: 'difference',
    };
    expect(readMiniCupConfig(stamped)).toEqual(stamped);
  });

  // Red the day a new stamp is added that the reader does not know: every new
  // minicup would then be unreadable.
  it('leser oppsettet et nytt spill faktisk får', () => {
    const created = stampNewGameModeConfig(buildMiniCupConfig());
    expect(readMiniCupConfig(created)).toEqual(created);
  });

  it.each([
    ['null', null],
    ['en liste', []],
    ['et annet format', { kind: 'round_robin', team_size: 1, teams_count: 4 }],
    ['uten matcher', { ...buildMiniCupConfig(), matches: undefined }],
    ['en plass står to ganger', edited((c) => { c.matches[1].sides = [{ seat: 1 }, { seat: 4 }]; })],
    ['en plass utenfor 1–4', edited((c) => { c.matches[1].sides = [{ seat: 3 }, { seat: 5 as 4 }]; })],
    ['en semifinale med én side', edited((c) => { c.matches[0].sides = [{ seat: 1 }] as never; })],
    ['semifinalen går til hull 10', edited((c) => { c.matches[0].to = 10; })],
    ['finalen starter på hull 9', edited((c) => { c.matches[2].from = 9; })],
    ['bronsefinalen stopper på hull 17', edited((c) => { c.matches[3].to = 17; })],
    ['ukjent regel ved likt', edited((c) => { c.tie = 'coin_toss' as never; })],
    ['regelen ved likt mangler', { ...buildMiniCupConfig(), tie: undefined }],
    ['tre matcher', edited((c) => { c.matches.pop(); })],
    ['fem matcher', edited((c) => { c.matches.push(structuredClone(c.matches[3])); })],
    ['finalen mellom to tapere', edited((c) => { c.matches[2].sides = [{ loser_of: 'sf1' }, { loser_of: 'sf2' }]; })],
    ['finalen med samme semifinale to ganger', edited((c) => { c.matches[2].sides = [{ winner_of: 'sf1' }, { winner_of: 'sf1' }]; })],
    ['matchene i feil rekkefølge', edited((c) => { c.matches.reverse(); })],
    ['feil antall spillere', { ...buildMiniCupConfig(), teams_count: 3 }],
    // An app build in the shops must be able to tell when it meets a setup from
    // after its time, instead of leaving out the part it does not know.
    ['ukjent nøkkel på toppnivå', { ...buildMiniCupConfig(), advance: 'sudden_death' }],
    ['ukjent nøkkel i en match', edited((c) => { Object.assign(c.matches[2], { points: 2 }); })],
    ['en side med to nøkler', edited((c) => { Object.assign(c.matches[2].sides[0], { seat: 1 }); })],
    ['en plass med to nøkler', edited((c) => { Object.assign(c.matches[0].sides[0], { team: 1 }); })],
    ['slagstempelet mangler', { ...buildMiniCupConfig(), match_strokes: undefined }],
    ['ukjent verdi i slagstempelet', { ...buildMiniCupConfig(), match_strokes: 'full' }],
    ['ukjent verdi i parstempelet', { ...buildMiniCupConfig(), par_strokes: 'none' }],
  ])('avviser: %s', (_name, raw) => {
    expect(readMiniCupConfig(raw)).toBeNull();
  });
});

describe('seatMiniCupPlayers', () => {
  const seats = (numbers: (number | null)[]) =>
    seatMiniCupPlayers(numbers.map((team_number, i) => ({ user_id: `u${i}`, team_number }))).map(
      (p) => [p.team_number, p.flight_number],
    );

  it('uten plasser: rekkefølgen i lista er plass 1 til 4, alle i samme flight', () => {
    expect(seats([null, null, null, null])).toEqual([[1, 1], [2, 1], [3, 1], [4, 1]]);
  });

  it('plassene som er satt, står, og resten får de ledige', () => {
    expect(seats([4, 3, 2, 1])).toEqual([[4, 1], [3, 1], [2, 1], [1, 1]]);
    expect(seats([null, 1, null, 2])).toEqual([[3, 1], [1, 1], [4, 1], [2, 1]]);
  });

  it('samme plass to ganger og et tall utenfor 1–4: den første beholder, resten får en ledig', () => {
    expect(seats([2, 2, 7, 0])).toEqual([[2, 1], [1, 1], [3, 1], [4, 1]]);
  });

  it('en femte spiller får ingen plass, og da heller ingen flight', () => {
    expect(seats([null, null, null, null, null]).at(-1)).toEqual([null, null]);
  });
});
