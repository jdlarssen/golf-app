import { describe, it, expect } from 'vitest';
import {
  carryPreservedModeConfigKeys,
  editedModeConfig,
  stampNewGameModeConfig,
  stampNewMatchConfig,
} from './modeConfigEdit';
import { buildKnockoutBallConfig, buildMiniCupConfig } from './miniCup';
import { MIXED_ROUND_SETUP } from './__fixtures__/mixedRound';
import { readMixedRoundConfig } from './mixedRound';
import type { GameModeConfig } from '@/lib/scoring/modes/types';

/**
 * #1677: edit-skjemaet bygger `mode_config` fra bunnen av, så nøkler ingen
 * skjemafelt eier (cup-generatorens `team_strokes_override`) forsvant ved hver
 * lagring. Denne helperen bærer dem over — og bare dem.
 */

const greensome = (
  extra: Record<string, unknown> = {},
): GameModeConfig =>
  ({
    kind: 'greensome_matchplay',
    team_size: 2,
    teams_count: 2,
    allowance_pct: 100,
    ...extra,
  }) as GameModeConfig;

describe('carryPreservedModeConfigKeys', () => {
  it('bærer over en bevart nøkkel når kind er lik og skjemaet mangler den', () => {
    const existing = greensome({ team_strokes_override: { team1: 8, team2: 3 } });

    expect(carryPreservedModeConfigKeys(existing, greensome())).toEqual(
      greensome({ team_strokes_override: { team1: 8, team2: 3 } }),
    );
  });

  it('bærer ingenting over når modusen er byttet (draft kan skifte format)', () => {
    const existing = greensome({ team_strokes_override: { team1: 8, team2: 3 } });
    const next = {
      kind: 'best_ball',
      team_size: 2,
      teams_count: 2,
    } as GameModeConfig;

    expect(carryPreservedModeConfigKeys(existing, next)).toEqual(next);
  });

  it('returnerer next uendret når existing er null eller ikke et objekt', () => {
    const next = greensome();

    expect(carryPreservedModeConfigKeys(null, next)).toEqual(next);
    expect(carryPreservedModeConfigKeys(undefined, next)).toEqual(next);
    expect(carryPreservedModeConfigKeys('greensome_matchplay', next)).toEqual(
      next,
    );
    expect(carryPreservedModeConfigKeys([], next)).toEqual(next);
  });

  it('lar skjemaets verdi vinne når nøkkelen finnes begge steder', () => {
    const existing = greensome({ team_strokes_override: { team1: 8, team2: 3 } });
    const next = greensome({ team_strokes_override: { team1: 1, team2: 2 } });

    expect(carryPreservedModeConfigKeys(existing, next)).toEqual(next);
  });

  it('bærer over fourball-ens withdrawal_play_on (#1814)', () => {
    const fourball = (extra: Record<string, unknown> = {}): GameModeConfig =>
      ({
        kind: 'fourball_matchplay',
        team_size: 2,
        teams_count: 2,
        allowance_pct: 85,
        ...extra,
      }) as GameModeConfig;
    const existing = fourball({ withdrawal_play_on: true });

    const result = carryPreservedModeConfigKeys(existing, fourball()) as Record<
      string,
      unknown
    >;
    expect(result.withdrawal_play_on).toBe(true);
  });

  it('keeps the team-ball holes of a round card (#3174)', () => {
    const card = (extra: object) =>
      ({ kind: 'solo_strokeplay', team_size: 1, ...extra }) as GameModeConfig;
    const team_ball = [{ from: 1, to: 9, format: 'greensome_matchplay' }];
    expect(editedModeConfig(card({ team_ball }), card({}))).toEqual(card({ team_ball }));
  });

  it('bærer ikke over nøkler utenfor lista (skjemaet eier resten)', () => {
    const existing = greensome({
      allowance_pct: 60,
      kr_per_unit: 50,
      team_strokes_override: { team1: 8, team2: 3 },
    });
    const next = greensome({ allowance_pct: 100 });

    const result = carryPreservedModeConfigKeys(existing, next) as Record<
      string,
      unknown
    >;
    expect(result.kr_per_unit).toBeUndefined();
    expect(result.allowance_pct).toBe(100);
    expect(result.team_strokes_override).toEqual({ team1: 8, team2: 3 });
  });
});

describe('stampNewGameModeConfig (#2253)', () => {
  const strokeplay = { kind: 'solo_strokeplay', team_size: 1 } as GameModeConfig;
  const flagged = {
    kind: 'solo_strokeplay',
    team_size: 1,
    ranking: 'net_to_par',
  } as GameModeConfig;

  it('stamps net-to-par ranking on a new solo strokeplay game', () => {
    expect(stampNewGameModeConfig(strokeplay)).toEqual({ ...flagged, countback: 'rulebook' });
  });

  it.each<GameModeConfig>([
    { kind: 'skins', team_size: 1, skins_scoring: 'net' },
  ])('leaves every other format unchanged ($kind)', (config) => {
    expect(stampNewGameModeConfig(config)).toBe(config);
  });

  it('gives a new greensome match only the par rule (#2941), and keeps its override', () => {
    const config = greensome({ team_strokes_override: { team1: 8, team2: 3 } });
    expect(stampNewGameModeConfig(config)).toEqual({ ...config, par_strokes: 'difference' });
  });

  it('an edit of a game without the flag does not add it', () => {
    expect(carryPreservedModeConfigKeys(strokeplay, strokeplay)).toEqual(strokeplay);
  });

  it('an edit of a game with the flag keeps it', () => {
    expect(carryPreservedModeConfigKeys(flagged, strokeplay)).toEqual(flagged);
  });

  it('an edit that switches a flagged game to another format drops it', () => {
    const stableford = {
      kind: 'stableford',
      team_size: 1,
      points_table: 'standard',
    } as GameModeConfig;

    expect(carryPreservedModeConfigKeys(flagged, stableford)).toEqual(stableford);
  });
});

describe('stampNewGameModeConfig (#2625)', () => {
  // The team strokeplay formats rank on net to par from #2625 — on new games
  // only, so they are stamped at creation like solo strokeplay.
  it.each<GameModeConfig>([
    { kind: 'best_ball', team_size: 2, teams_count: 2 },
    { kind: 'texas_scramble', team_size: 4, teams_count: 2, team_handicap_pct: 10 },
    { kind: 'ambrose', team_size: 4, teams_count: 2, team_handicap_pct: 12.5 },
    { kind: 'florida_scramble', team_size: 3, teams_count: 2, team_handicap_pct: 15 },
    {
      kind: 'shamble',
      team_size: 4,
      teams_count: 2,
      shamble_variant: 'shamble',
      shamble_count: 2,
      shamble_scoring: 'net',
    },
  ])('stamps net-to-par ranking on a new $kind game', (config) => {
    expect(stampNewGameModeConfig(config)).toEqual({ ...config, ranking: 'net_to_par', countback: 'rulebook' });
  });
});

describe('stampNewGameModeConfig (#2625, part 2)', () => {
  // Nassau ranks on net to par from #2625 part 2 — on new games only, so it is
  // stamped at creation too.
  it('stamps net-to-par ranking on a new nassau game', () => {
    const nassau = { kind: 'nassau', team_size: 1, nassau_scoring: 'gross' } as GameModeConfig;
    expect(stampNewGameModeConfig(nassau)).toEqual({ ...nassau, ranking: 'net_to_par', countback: 'rulebook' });
  });
});

describe('stampNewGameModeConfig (#2738)', () => {
  // The points formats rank on points only, so a new points game is never
  // stamped with the net-to-par flag. It counts back by the rule book (#2940).
  it.each<GameModeConfig>([
    { kind: 'stableford', team_size: 1, points_table: 'standard' },
    { kind: 'stableford', team_size: 2, points_table: 'standard' },
    { kind: 'modified_stableford', team_size: 1, points_table: 'modified' },
    { kind: 'modified_stableford', team_size: 2, points_table: 'modified' },
    { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' },
  ])('stamps no net-to-par flag on a new $kind game (team size $team_size)', (config) => {
    expect(stampNewGameModeConfig(config)).toEqual({ ...config, countback: 'rulebook' });
  });
});

describe('editedModeConfig (#2625)', () => {
  const texas = {
    kind: 'texas_scramble',
    team_size: 4,
    teams_count: 2,
    team_handicap_pct: 10,
  } as GameModeConfig;
  const stableford = { kind: 'stableford', team_size: 1, points_table: 'standard' } as GameModeConfig;

  it('a draft that switches format is still a new game: the new format is stamped', () => {
    expect(editedModeConfig(stableford, texas)).toEqual({ ...texas, ranking: 'net_to_par', countback: 'rulebook' });
  });

  it('the same format keeps the rule the game was created with', () => {
    expect(editedModeConfig(texas, texas)).toEqual(texas);
    expect(editedModeConfig({ ...texas, ranking: 'net_to_par' }, texas)).toEqual({
      ...texas,
      ranking: 'net_to_par',
    });
  });

  it('a draft that switches to Nassau is stamped too, one that switches to stableford is not (#2738)', () => {
    const nassau = { kind: 'nassau', team_size: 1, nassau_scoring: 'net' } as GameModeConfig;
    expect(editedModeConfig(texas, nassau)).toEqual({ ...nassau, ranking: 'net_to_par', countback: 'rulebook' });
    expect(editedModeConfig(texas, stableford)).toEqual({ ...stableford, countback: 'rulebook' });
  });

  it('a stableford game created without the flag keeps its rule through an edit', () => {
    expect(editedModeConfig(stableford, stableford)).toEqual(stableford);
  });

  it('a stored config that is not an object is passed through as before', () => {
    expect(editedModeConfig(null, texas)).toBe(texas);
  });
});

describe('stampNewGameModeConfig (#2940)', () => {
  // A new game of a format that ranks through rankTeams counts a tie back by
  // the rule book (`countback: 'rulebook'`). An edit carries the stamp and
  // never adds it, so a game played under the old countback keeps it.
  const stableford = { kind: 'stableford', team_size: 2, points_table: 'standard' } as GameModeConfig;
  const stamped = { ...stableford, countback: 'rulebook' } as GameModeConfig;

  it('an edit of a game with the stamp keeps it', () => {
    expect(editedModeConfig(stamped, stableford)).toEqual(stamped);
  });

  it('an edit of a game without the stamp does not add it', () => {
    expect(editedModeConfig(stableford, stableford)).not.toHaveProperty('countback');
  });

  it('a draft that switches away to a format without the stamp drops it', () => {
    const skins = { kind: 'skins', team_size: 1, skins_scoring: 'net' } as GameModeConfig;
    expect(editedModeConfig(stamped, skins)).toEqual(skins);
  });

  it.each<GameModeConfig>([
    { kind: 'skins', team_size: 1, skins_scoring: 'net' },
    { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
    { kind: 'wolf', team_size: 1, teams_count: 4, wolf_scoring: 'net' },
  ])('stamps no countback on a new $kind game', (config) => {
    expect(stampNewGameModeConfig(config)).not.toHaveProperty('countback');
  });
});

describe('stampNewGameModeConfig (#2314)', () => {
  // A new wolf game goes by the catch-up rule for the last holes; a game
  // created before #2314 keeps the rule it was played under.
  const wolf = { kind: 'wolf', team_size: 1, teams_count: 4, wolf_scoring: 'net' } as GameModeConfig;
  const flaggedWolf = { ...wolf, wolf_rotation: 'catch_up' } as GameModeConfig;

  it('stamps the catch-up rule on a new wolf game', () => {
    expect(stampNewGameModeConfig(wolf)).toEqual(flaggedWolf);
  });

  it('an edit of a wolf game without the flag does not add it', () => {
    expect(editedModeConfig(wolf, wolf)).toEqual(wolf);
    expect(editedModeConfig(wolf, wolf)).not.toHaveProperty('wolf_rotation');
  });

  it('an edit of a wolf game with the flag keeps it', () => {
    expect(editedModeConfig(flaggedWolf, wolf)).toEqual(flaggedWolf);
  });

  it('a draft that switches to wolf is stamped as the new game it is', () => {
    const stableford = { kind: 'stableford', team_size: 1, points_table: 'standard' } as GameModeConfig;
    expect(editedModeConfig(stableford, wolf)).toEqual(flaggedWolf);
  });

  it('a draft that switches away from wolf drops the flag', () => {
    const skins = { kind: 'skins', team_size: 1, skins_scoring: 'net' } as GameModeConfig;
    expect(carryPreservedModeConfigKeys(flaggedWolf, skins)).toEqual(skins);
  });
});

describe('stampNewGameModeConfig (four-ball og Round Robin, #2997)', () => {
  // F15: a new four-ball or Round Robin match gives the lowest 0 and the
  // others the share of the difference; one created before keeps each
  // player's own share and is never recalculated.
  const fourball = { kind: 'fourball_matchplay', team_size: 2, teams_count: 2, allowance_pct: 90 } as GameModeConfig;
  const roundRobin = { kind: 'round_robin', team_size: 1, teams_count: 4, allowance_pct: 90 } as GameModeConfig;

  it.each([
    ['four-ball', fourball],
    ['Round Robin', roundRobin],
  ])('stamps the difference rule on a new %s match', (_label, config) => {
    const stamped = { ...config, match_strokes: 'difference', par_strokes: 'difference' };
    expect(stampNewGameModeConfig(config)).toEqual(stamped);
    expect(stampNewMatchConfig(config)).toEqual(stamped);
  });

  it.each([
    ['four-ball', fourball],
    ['Round Robin', roundRobin],
  ])('an edit of a %s match without the flag does not add it, and one with it keeps it', (_label, config) => {
    expect(editedModeConfig(config, config)).not.toHaveProperty('match_strokes');
    const flagged = { ...config, match_strokes: 'difference' } as GameModeConfig;
    expect(editedModeConfig(flagged, config)).toEqual(flagged);
  });

  it('stampNewMatchConfig leaves every format outside match play unchanged', () => {
    const bestBall = { kind: 'best_ball', team_size: 2, teams_count: 2 } as GameModeConfig;
    expect(stampNewMatchConfig(bestBall)).toBe(bestBall);
  });
});

describe('stampNewGameModeConfig (singles, audit 2026-11-20)', () => {
  // A new singles match gives the higher handicap the difference; a match
  // created before keeps each side's own handicap and is never recalculated.
  const singles = { kind: 'singles_matchplay', team_size: 1, teams_count: 2 } as GameModeConfig;
  const flaggedSingles = { ...singles, match_strokes: 'difference', par_strokes: 'difference' } as GameModeConfig;

  it('stamps the difference rule on a new singles match', () => {
    expect(stampNewGameModeConfig(singles)).toEqual(flaggedSingles);
  });

  it('an edit of a singles match without the flag does not add it', () => {
    expect(editedModeConfig(singles, singles)).toEqual(singles);
    expect(editedModeConfig(singles, singles)).not.toHaveProperty('match_strokes');
  });

  it('an edit of a singles match with the flag keeps it', () => {
    expect(editedModeConfig(flaggedSingles, singles)).toEqual(flaggedSingles);
  });

  it('a draft that switches to singles is stamped as the new match it is', () => {
    const skins = { kind: 'skins', team_size: 1, skins_scoring: 'net' } as GameModeConfig;
    expect(editedModeConfig(skins, singles)).toEqual(flaggedSingles);
  });

  it('a draft that switches away from singles drops the flag', () => {
    const skins = { kind: 'skins', team_size: 1, skins_scoring: 'net' } as GameModeConfig;
    expect(carryPreservedModeConfigKeys(flaggedSingles, skins)).toEqual(skins);
  });
});

describe('stampNewMatchConfig (ulik par, #2941)', () => {
  // F17: a new match gives the higher par extra strokes; one created before
  // gives none and is never recalculated.
  const ALTERNATE_SHOT = [
    { kind: 'foursomes_matchplay', team_size: 2, teams_count: 2, allowance_pct: 50 },
    { kind: 'greensome_matchplay', team_size: 2, teams_count: 2, allowance_pct: 100 },
    { kind: 'chapman_matchplay', team_size: 2, teams_count: 2, allowance_pct: 100 },
    { kind: 'gruesome_matchplay', team_size: 2, teams_count: 2, allowance_pct: 50 },
  ] as GameModeConfig[];

  it.each(ALTERNATE_SHOT.map((c) => [c.kind, c] as const))(
    'a new %s match gets par_strokes and nothing else',
    (_kind, config) => {
      expect(stampNewGameModeConfig(config)).toEqual({ ...config, par_strokes: 'difference' });
      expect(stampNewMatchConfig(config)).toEqual({ ...config, par_strokes: 'difference' });
    },
  );

  it.each(ALTERNATE_SHOT.map((c) => [c.kind, c] as const))(
    'an edit of a %s match without the key does not add it, and one with it keeps it',
    (_kind, config) => {
      expect(editedModeConfig(config, config)).not.toHaveProperty('par_strokes');
      const flagged = { ...config, par_strokes: 'difference' } as GameModeConfig;
      expect(editedModeConfig(flagged, config)).toEqual(flagged);
    },
  );

  it('an edit of a singles match stamped before #2941 keeps match_strokes and gets no par_strokes', () => {
    const before = { kind: 'singles_matchplay', team_size: 1, teams_count: 2, match_strokes: 'difference' } as GameModeConfig;
    const formOutput = { kind: 'singles_matchplay', team_size: 1, teams_count: 2 } as GameModeConfig;
    expect(editedModeConfig(before, formOutput)).toEqual(before);
  });
});

// #3002: `team_handicap_rule` (scramble) and `fourball_allowance_pct`
// (patsome) are written by the forms that show them. An edit from a client
// without the field (an app build from before #3002) must not drop the
// choice, and an edit never adds it to a game created without it.
describe('carryPreservedModeConfigKeys (#3002)', () => {
  const texas = (extra: Record<string, unknown> = {}): GameModeConfig =>
    ({ kind: 'texas_scramble', team_size: 4, teams_count: 2, team_handicap_pct: 10, ...extra }) as GameModeConfig;
  const patsome = (extra: Record<string, unknown> = {}): GameModeConfig =>
    ({ kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net', ...extra }) as GameModeConfig;

  it('bærer team_handicap_rule når skjemaet ikke sender den', () => {
    expect(editedModeConfig(texas({ team_handicap_rule: 'ngf_weighted' }), texas())).toEqual(
      texas({ team_handicap_rule: 'ngf_weighted' }),
    );
  });

  it('lar skjemaets valg vinne', () => {
    expect(
      editedModeConfig(texas({ team_handicap_rule: 'ngf_weighted' }), texas({ team_handicap_rule: 'sum_pct' })),
    ).toEqual(texas({ team_handicap_rule: 'sum_pct' }));
  });

  it('bærer fourball_allowance_pct når skjemaet ikke sender den', () => {
    expect(editedModeConfig(patsome({ fourball_allowance_pct: 85 }), patsome())).toEqual(
      patsome({ fourball_allowance_pct: 85 }),
    );
  });

  it('et spill uten nøklene får dem aldri fra en redigering uten feltene', () => {
    expect(editedModeConfig(texas(), texas())).toEqual(texas());
    expect(editedModeConfig(patsome(), patsome())).toEqual(patsome());
  });
});

describe('mini_cup (#3199)', () => {
  const stamps = { match_strokes: 'difference', par_strokes: 'difference' } as const;

  it('a new minicup gives strokes and par like a new singles match', () => {
    expect(stampNewGameModeConfig(buildMiniCupConfig())).toEqual({ ...buildMiniCupConfig(), ...stamps });
  });

  // The form posts the draw and the tie rule (the web as hidden fields), so a
  // change made there wins; only the stamps are carried.
  it('an edit saves the draw and the tie rule it was sent, with the stamps', () => {
    const stored = { ...buildMiniCupConfig({ pairing: '14-23' }), ...stamps };
    const sent = buildMiniCupConfig({ pairing: '13-24', tie: 'fewest_strokes' });
    expect(editedModeConfig(stored, sent)).toEqual({ ...sent, ...stamps });
  });

  // The form knows four players only: it always sends the four matches.
  it.each([
    { size: 8, round: 1, ball: 2 },
    { size: 8, round: 2, ball: 1 },
    { size: 16, round: 2, ball: 4 },
  ] as const)('an edit never changes the setup of a ball in a bracket: %o', (bracket) => {
    const stored = {
      ...buildKnockoutBallConfig({ bracket, tie: 'fewest_strokes' }),
      ...stamps,
      awarded: [{ match: 'final', seat: 1 }],
    };
    expect(editedModeConfig(stored, buildMiniCupConfig({ pairing: '13-24' }))).toEqual(stored);
  });

  it('a draft that switches to minicup is stamped', () => {
    const stableford = { kind: 'stableford', team_size: 1, points_table: 'standard' } as GameModeConfig;
    expect(editedModeConfig(stableford, buildMiniCupConfig())).toEqual({ ...buildMiniCupConfig(), ...stamps });
  });
});

describe('mixed_round (#3209)', () => {
  // The reader refuses a key it does not know, so a stamp here would make every
  // new round unreadable.
  it('a new round has no stamps, and can be read', () => {
    const created = stampNewGameModeConfig(MIXED_ROUND_SETUP);
    expect(created).toEqual(MIXED_ROUND_SETUP);
    expect(readMixedRoundConfig(created)).not.toBeNull();
  });

  it('an edit saves the setup it was sent, and it can still be read', () => {
    const sent = { ...MIXED_ROUND_SETUP, withdrawal: 'stop' } as const;
    const saved = editedModeConfig(MIXED_ROUND_SETUP, sent);
    expect(saved).toEqual(sent);
    expect(readMixedRoundConfig(saved)).not.toBeNull();
  });
});
