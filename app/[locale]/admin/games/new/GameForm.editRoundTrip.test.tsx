import { describe, it, expect } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { GameForm, type CourseOption, type GameFormMode, type PlayerOption } from './GameForm';
import { useGameFormState } from './useGameFormState';
import {
  buildEditFormInitialValues,
  type EditGamePlayerRow,
  type EditGameRow,
} from '@/lib/games/editGameInitialValues';
import { buildGameInsertPayload } from '@/lib/games/gamePayload';
import { editedModeConfig } from '@/lib/games/modeConfigEdit';
import { buildKnockoutBallConfig, buildMiniCupConfig } from '@/lib/games/miniCup';
import { MIXED_ROUND_SETUP } from '@/lib/games/__fixtures__/mixedRound';
import { MODE_LABELS, type GameMode, type GameModeConfig } from '@/lib/scoring/modes/types';

// Audit 20.11 (p11): «Rediger spill» on a scheduled game locks the format, and
// a disabled control posts nothing. Every format is saved here as it stands,
// with choices off the default (gross, a stake, a variant, a team size), and
// the save must write back exactly what is stored. The test runs the real
// chain: stored row → edit form → FormData → payload → editedModeConfig.

const COURSES: CourseOption[] = [
  {
    id: 'course-1',
    name: 'Stiklestad GK',
    tee_boxes: [
      { id: 'tee-1', name: 'Gul', has_mens: true, has_ladies: true, has_juniors: false },
    ],
  },
];

const PLAYERS: PlayerOption[] = Array.from({ length: 8 }, (_, i) => ({
  id: `u${i}`,
  name: `Spiller ${i + 1}`,
  nickname: null,
  hcp_index: 18,
  email: `u${i}@example.com`,
  pending: false,
  gender: null,
  level: 'normal',
}));

// 7 days out, so the past-tee-off guard never refuses the save.
const TEE_OFF_ISO = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

type Fixture = {
  mode: GameMode;
  config: GameModeConfig;
  hcp: number;
  /** team_number per player; null = solo. The roster length is the array's. */
  teams: (number | null)[];
};

const solo = (n: number) => Array.from({ length: n }, () => null);

const FIXTURES: Fixture[] = [
  { mode: 'best_ball', config: { kind: 'best_ball', team_size: 2, teams_count: 2 }, hcp: 85, teams: [1, 1, 2, 2] },
  {
    mode: 'stableford',
    config: { kind: 'stableford', team_size: 1, points_table: 'standard' },
    hcp: 90,
    teams: solo(3),
  },
  {
    mode: 'stableford',
    config: { kind: 'stableford', team_size: 2, points_table: 'standard' },
    hcp: 0,
    teams: [1, 1, 2, 2],
  },
  {
    mode: 'modified_stableford',
    config: { kind: 'modified_stableford', team_size: 1, points_table: 'modified' },
    hcp: 0,
    teams: solo(3),
  },
  {
    mode: 'singles_matchplay',
    config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
    hcp: 0,
    teams: [1, 2],
  },
  { mode: 'solo_strokeplay', config: { kind: 'solo_strokeplay', team_size: 1 }, hcp: 0, teams: solo(3) },
  {
    mode: 'texas_scramble',
    config: { kind: 'texas_scramble', team_size: 2, teams_count: 2, team_handicap_pct: 0 },
    hcp: 100,
    teams: [1, 1, 2, 2],
  },
  {
    mode: 'ambrose',
    config: { kind: 'ambrose', team_size: 4, teams_count: 2, team_handicap_pct: 20 },
    hcp: 100,
    teams: [1, 1, 1, 1, 2, 2, 2, 2],
  },
  {
    mode: 'florida_scramble',
    config: { kind: 'florida_scramble', team_size: 3, teams_count: 2, team_handicap_pct: 0 },
    hcp: 100,
    teams: [1, 1, 1, 2, 2, 2],
  },
  {
    mode: 'fourball_matchplay',
    config: { kind: 'fourball_matchplay', team_size: 2, teams_count: 2, allowance_pct: 0 },
    hcp: 100,
    teams: [1, 1, 2, 2],
  },
  {
    mode: 'foursomes_matchplay',
    config: { kind: 'foursomes_matchplay', team_size: 2, teams_count: 2, allowance_pct: 0 },
    hcp: 100,
    teams: [1, 1, 2, 2],
  },
  {
    mode: 'greensome_matchplay',
    config: { kind: 'greensome_matchplay', team_size: 2, teams_count: 2, allowance_pct: 0 },
    hcp: 100,
    teams: [1, 1, 2, 2],
  },
  {
    mode: 'chapman_matchplay',
    config: { kind: 'chapman_matchplay', team_size: 2, teams_count: 2, allowance_pct: 0 },
    hcp: 100,
    teams: [1, 1, 2, 2],
  },
  {
    mode: 'gruesome_matchplay',
    config: { kind: 'gruesome_matchplay', team_size: 2, teams_count: 2, allowance_pct: 0 },
    hcp: 100,
    teams: [1, 1, 2, 2],
  },
  {
    mode: 'wolf',
    config: {
      kind: 'wolf',
      team_size: 1,
      teams_count: 4,
      wolf_scoring: 'gross',
      kr_per_unit: 20,
      wolf_rotation: 'catch_up',
    },
    hcp: 100,
    teams: solo(4),
  },
  {
    mode: 'nassau',
    config: { kind: 'nassau', team_size: 1, nassau_scoring: 'gross', kr_per_unit: 50 },
    hcp: 100,
    teams: solo(2),
  },
  {
    mode: 'skins',
    config: { kind: 'skins', team_size: 1, skins_scoring: 'gross', kr_per_unit: 10 },
    hcp: 100,
    teams: solo(4),
  },
  {
    mode: 'bingo_bango_bongo',
    config: { kind: 'bingo_bango_bongo', team_size: 1, kr_per_unit: 5 },
    hcp: 100,
    teams: solo(4),
  },
  {
    mode: 'nines',
    config: {
      kind: 'nines',
      team_size: 1,
      nines_variant: 'split_sixes',
      nines_scoring: 'gross',
      kr_per_unit: 10,
    },
    hcp: 100,
    teams: solo(3),
  },
  {
    mode: 'round_robin',
    config: { kind: 'round_robin', team_size: 1, teams_count: 4, allowance_pct: 0 },
    hcp: 100,
    teams: solo(4),
  },
  {
    // The draw and the tie rule are set in the app; this form shows neither.
    mode: 'mini_cup',
    config: {
      ...buildMiniCupConfig({ pairing: '14-23', tie: 'fewest_strokes' }),
      match_strokes: 'difference',
      par_strokes: 'difference',
    },
    hcp: 85,
    teams: [3, 1, 4, 2],
  },
  {
    // The setup is made in the app; this form only sends it on (#3209).
    mode: 'mixed_round',
    config: MIXED_ROUND_SETUP,
    hcp: 100,
    teams: [3, 1, 4, 2],
  },
  {
    mode: 'acey_deucey',
    config: { kind: 'acey_deucey', team_size: 1, acey_deucey_scoring: 'gross', kr_per_unit: 10 },
    hcp: 100,
    teams: solo(4),
  },
  {
    mode: 'shamble',
    config: {
      kind: 'shamble',
      team_size: 3,
      teams_count: 2,
      shamble_variant: 'champagne',
      shamble_count: 3,
      shamble_scoring: 'gross',
    },
    hcp: 100,
    teams: [1, 1, 1, 2, 2, 2],
  },
  {
    mode: 'patsome',
    config: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'gross' },
    hcp: 100,
    teams: [1, 1, 2, 2],
  },
];

function storedRow(f: Fixture): EditGameRow {
  return {
    id: 'game-1',
    name: 'Lørdagsrunden',
    courses: { name: 'Stiklestad GK' },
    status: 'scheduled',
    course_id: 'course-1',
    tee_box_id: 'tee-1',
    scheduled_tee_off_at: TEE_OFF_ISO,
    start_type: 'first_tee',
    hcp_allowance_pct: f.hcp,
    require_peer_approval: true,
    score_visibility: 'live',
    side_tournament_enabled: false,
    side_ld_count: 0,
    side_ctp_count: 0,
    side_ld_holes: null,
    side_ctp_holes: null,
    side_disabled_categories: [],
    game_mode: f.mode,
    mode_config: f.config,
    registration_mode: 'invite_only',
    registration_type: 'solo',
    let_friends_skip_gate: false,
    entry_fee_kr: 0,
    payment_link: null,
    registration_cap: null,
    signup_deadline: null,
    waitlist_enabled: true,
    prizes: [],
    repeat_weekly: false,
    tee_interval_minutes: null,
    group_id: null,
    tournament_id: null,
    league_round_id: null,
    source_game_id: null,
  };
}

function storedRoster(f: Fixture): EditGamePlayerRow[] {
  return f.teams.map((team, i) => ({
    user_id: `u${i}`,
    team_number: team,
    flight_number: 1,
    tee_gender: 'mens',
  }));
}

type UpdateAction = Extract<GameFormMode, { kind: 'edit-scheduled' }>['updateAction'];

function saveAsItStands(
  f: Fixture,
  changed: Partial<ReturnType<typeof buildEditFormInitialValues>> = {},
  updateAction: UpdateAction = async () => {},
) {
  const row = storedRow(f);
  const { container } = render(
    <GameForm
      courses={COURSES}
      players={PLAYERS}
      initialValues={{ ...buildEditFormInitialValues(row, storedRoster(f)), ...changed }}
      mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction }}
    />,
  );
  const form = container.querySelector('form') as HTMLFormElement;
  const payload = buildGameInsertPayload(new FormData(form), 'publish', {
    clubScoped: false,
    repeatAllowed: true,
    teeIntervalAllowed: true,
  });
  return { row, payload, container };
}

describe('«Rediger spill» keeps a scheduled game as it is (audit 20.11, p11)', () => {
  it('covers every format', () => {
    const covered = new Set(FIXTURES.map((f) => f.mode));
    // MODE_LABELS is a Record<GameMode, string>, so the compiler keeps it
    // complete: a new format without a fixture here turns this test red.
    const all = Object.keys(MODE_LABELS) as GameMode[];
    expect(all.filter((m) => !covered.has(m))).toEqual([]);
  });

  it.each(FIXTURES.map((f) => [`${f.mode} (team ${f.config.team_size})`, f] as const))(
    '%s: a save without changes writes back the stored format and handicap',
    (_label, f) => {
      const { row, payload } = saveAsItStands(f);
      expect(payload.errorCode).toBeUndefined();
      expect(payload.game_mode).toBe(row.game_mode);
      expect(editedModeConfig(row.mode_config, payload.mode_config)).toEqual(row.mode_config);
      expect(payload.hcp_allowance_pct).toBe(row.hcp_allowance_pct);
    },
  );

  it.each(['mini_cup', 'mixed_round'])('%s: the seats come back as they were (#3199, #3209)', (seated) => {
    const f = FIXTURES.find(({ mode }) => mode === seated)!;
    expect(saveAsItStands(f).payload.players.map((p) => p.team_number)).toEqual(f.teams);
  });

  it('a ball in a knockout shows the share of the handicap and has no field for it (#3199)', () => {
    const minicup = FIXTURES.find(({ mode }) => mode === 'mini_cup')!;
    const ball = { ...minicup, hcp: 85, config: buildKnockoutBallConfig({ bracket: { size: 8, round: 2, ball: 1 } }) };
    const field = (c: HTMLElement) => c.querySelectorAll('#hcp_allowance_pct__input').length;
    const { payload, container } = saveAsItStands(ball);
    expect(payload.hcp_allowance_pct).toBe(85);
    expect(container.textContent).toContain('Alle ballene i sluttspillet bruker 85 % av handicapet.');
    expect(field(container)).toBe(0);
    // The control: four players alone keep the field.
    const alone = saveAsItStands({ ...minicup, hcp: 85 }).container;
    expect(field(alone)).toBe(1);
    expect(alone.textContent).not.toContain('Alle ballene');
    // No handicap at all is said in words, not as «0 %».
    expect(saveAsItStands({ ...ball, hcp: 0 }).container.textContent).toContain('Alle ballene i sluttspillet spilles brutto.');
    // Another format gets its own field, and the share is posted once.
    const other = saveAsItStands(ball, { game_mode: 'stableford' }).container;
    expect(other.textContent).not.toContain('Alle ballene');
    expect(other.querySelectorAll('input[name="hcp_allowance_pct"]')).toHaveLength(1);
    expect(field(other)).toBe(1);
  });

  it('a ball in a knockout has no sign-up, waiting list or weekly repeat, and saves what is stored (#3199)', () => {
    const minicup = FIXTURES.find(({ mode }) => mode === 'mini_cup')!;
    const ball = { ...minicup, config: buildKnockoutBallConfig({ bracket: { size: 8, round: 1, ball: 1 } }) };
    // Every stored value is off the default, so a field that is not posted shows.
    // The type has one choice here: nobody plays a knockout in a team.
    const both = { registration_type: 'solo', registration_cap: 4 } as const;
    const stored = { ...both, registration_mode: 'open', waitlist_enabled: true, let_friends_skip_gate: false } as const;
    const { container, payload } = saveAsItStands(ball, { ...stored, signup_deadline: '2099-06-01T18:00' });
    expect(payload).toMatchObject({ ...stored, signup_deadline: '2099-06-01T16:00:00.000Z' });
    // Friends go straight in only where the organiser says yes to the others.
    const asked = { ...both, registration_mode: 'manual_approval', let_friends_skip_gate: true } as const;
    expect(saveAsItStands(ball, asked).payload).toMatchObject(asked);
    expect(container.textContent).not.toMatch(/Påmelding|Venteliste|Gjenta hver uke/);
    // The control: four players alone have all three.
    const alone = saveAsItStands(minicup, stored).container.textContent;
    for (const word of ['Påmelding', 'Venteliste', 'Gjenta hver uke']) expect(alone).toContain(word);
  });

  it('a refused save of a ball in a knockout says why, and what was typed stands (#3199)', async () => {
    const minicup = FIXTURES.find(({ mode }) => mode === 'mini_cup')!;
    const ball = { ...minicup, config: buildKnockoutBallConfig({ bracket: { size: 8, round: 1, ball: 1 } }) };
    const sent: string[][] = [];
    const { container } = saveAsItStands(ball, {}, async (_id, data) => {
      sent.push([...data].map(([name, value]) => `${name}=${value}`));
      return { error: 'knockout_setup_locked' };
    });
    fireEvent.change(container.querySelector('input[name="name"]')!, { target: { value: 'Ball 1, ny tid' } });
    const save = () => act(async () => void fireEvent.click(screen.getByTestId('save-changes')));
    await save();
    expect(screen.getByTestId('game-form-error')).toHaveTextContent('de samme i hele sluttspillet');
    await save();
    expect(sent[1]).toContain('name=Ball 1, ny tid');
    expect(sent[1]).toEqual(sent[0]);
  });

  it.each(['mini_cup', 'mixed_round'])('%s: a player taken off the list and put back keeps the seat (#3199, #3209)', (seated) => {
    const f = FIXTURES.find(({ mode }) => mode === seated)!;
    const { result } = renderHook(() =>
      useGameFormState({
        courses: COURSES,
        players: PLAYERS,
        initialValues: buildEditFormInitialValues(storedRow(f), storedRoster(f)),
      }),
    );
    const seats = () => new Map(result.current.orderedPayload.map((p) => [p.user_id, p.team_number]));
    const before = seats();
    const [first, second] = [...before.keys()];
    act(() => {
      result.current.togglePlayer(first);
      result.current.togglePlayer(second);
    });
    expect([...seats().values()]).toEqual([4, 2]);
    act(() => {
      result.current.togglePlayer(second);
      result.current.togglePlayer(first);
    });
    expect(Object.fromEntries(seats())).toEqual(Object.fromEntries(before));
  });
});

// #3002: a stored rule and share come back from the form itself, not only
// through the carry (`PRESERVED_MODE_CONFIG_KEYS`), so the edit shows what it
// writes. A game without them posts neither (the fixtures above).
describe('GameForm edit round trip — scramble rule and patsome share (#3002)', () => {
  const FIXTURES_3002: Fixture[] = [
    {
      mode: 'texas_scramble',
      config: { kind: 'texas_scramble', team_size: 4, teams_count: 2, team_handicap_pct: 10, team_handicap_rule: 'ngf_weighted' },
      hcp: 100,
      teams: [1, 1, 1, 1, 2, 2, 2, 2],
    },
    {
      mode: 'florida_scramble',
      config: { kind: 'florida_scramble', team_size: 3, teams_count: 2, team_handicap_pct: 20, team_handicap_rule: 'sum_pct' },
      hcp: 100,
      teams: [1, 1, 1, 2, 2, 2],
    },
    {
      mode: 'patsome',
      config: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net', fourball_allowance_pct: 85 },
      hcp: 100,
      teams: [1, 1, 2, 2],
    },
  ];

  // The edit shows PatsomeSetup, and the hidden mirror carries the value for
  // a locked game (disabled radios post nothing): the radios must not post
  // `patsome_scoring` a second time.
  it.each([true, false])('patsome, locked %s: the edit posts patsome_scoring once', (locked) => {
    const f = FIXTURES_3002[2];
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={PLAYERS}
        initialValues={{ ...buildEditFormInitialValues(storedRow(f), storedRoster(f)), lock_game_mode: locked }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
      />,
    );
    const data = new FormData(container.querySelector('form') as HTMLFormElement);
    expect(data.getAll('patsome_scoring')).toEqual(['net']);
    expect(data.getAll('patsome_fourball_allowance_pct')).toEqual(['85']);
  });

  it.each(FIXTURES_3002.map((f) => [f.mode, f] as const))(
    '%s: the form posts the stored keys itself',
    (_label, f) => {
      const { row, payload } = saveAsItStands(f);
      expect(payload.errorCode).toBeUndefined();
      expect(payload.mode_config).toEqual(row.mode_config);
    },
  );
});
