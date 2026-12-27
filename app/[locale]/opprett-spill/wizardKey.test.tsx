import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findMount, readsByTable } from '@/tests/pageMount';

// Next keeps one page per path, whatever the search says. The wizard reads the club
// and the intent of the link only when it is mounted, so they are part of its key.

const { state } = vi.hoisted(() => ({ state: { client: null as unknown, extra: null as unknown, mode: 'stableford' } }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({
  getGameWithPlayers: async (id: string) => ({
    game: {
      id, name: 'Lørdagsrunden', status: 'finished', tournament_id: null, league_round_id: null, group_id: 'c1',
      course_id: 'course-1', tee_box_id: 'tee-1', tee_box: { name: 'Gul' }, game_mode: state.mode, mode_config: {},
      scheduled_tee_off_at: null, score_visibility: 'live', side_tournament_enabled: false, side_ld_count: 0, side_ctp_count: 0,
    },
    players: [{ user_id: 'kari', team_number: null, flight_number: null, withdrawn_at: null, users: { name: 'Kari' } }],
  }),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no', getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => state.client }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => state.client }));
vi.mock('@/lib/formats/getFormatsForIntent', () => ({ getFormatsForIntent: async () => [{ slug: 'wolf' }] }));
vi.mock('@/lib/admin/auth', () => ({ getRoleContext: async () => ({ isAdmin: true }) }));
vi.mock('@/lib/wizard/getWizardMountData', () => ({
  getOrganiserWizardMountData: async () => ({}),
  getWizardMountData: async () => ({}),
}));
vi.mock('@/app/[locale]/admin/games/new/GameWizard', () => ({ GameWizard: () => null }));
vi.mock('@/app/[locale]/admin/games/new/actions', () => ({ createGameDraft: vi.fn(), createAndPublishGame: vi.fn() }));

import { GameWizard } from '@/app/[locale]/admin/games/new/GameWizard';
import NewGamePage from '@/app/[locale]/admin/games/new/page';
import OpprettSpillPage from './page';

const COURSE = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  state.mode = 'stableford';
  state.extra = { hcp_allowance_pct: 100, registration_mode: 'invite_only', registration_type: 'solo' };
  state.client = {
    ...readsByTable((table) =>
      table === 'games' ? state.extra : table === 'tournaments' ? { id: 'cup-1', name: 'Klubbcupen', status: 'draft' } : table === 'courses' ? { id: COURSE } : [],
    ),
    auth: { getUser: async () => ({ data: { user: { id: 'kari' } } }) },
  };
});

describe.each([
  ['/opprett-spill', OpprettSpillPage, [{ klubb: 'c1' }, { klubb: 'c2' }, { intent: 'cup' }]],
  [
    '/admin/games/new',
    NewGamePage,
    [{ klubb: 'c1' }, { intent: 'cup' }, { tournament_id: 'cup-1' }, { tournament_id: 'cup-1', game_mode: 'fourball_matchplay' }],
  ],
])('%s: which links start the wizard over', (_path, Page, links) => {
  const keyOf = async (search: Record<string, string>) => {
    const wizard = await findMount(await Page({ searchParams: Promise.resolve(search) }), GameWizard, 'GameFormBody');
    expect(wizard).not.toBeNull();
    return wizard!.key;
  };

  it('another club, intent, cup or cup format', async () => {
    const keys = await Promise.all([{}, ...links].map((link) => keyOf(link as Record<string, string>)));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('a step, or a course chosen on the way, does not', async () => {
    const plain = await keyOf({});
    expect(await keyOf({ step: '3' })).toBe(plain);
    expect(await keyOf({ bane: COURSE })).toBe(plain);
    expect(await keyOf({ klubb: 'c1', step: '4' })).toBe(await keyOf({ klubb: 'c1' }));
  });
});

it.each(['fra', 'sist'])('?%s=: a lookup that fails on the way does not start the wizard over', async (param) => {
  const open = async () =>
    (await findMount(await OpprettSpillPage({ searchParams: Promise.resolve({ [param]: COURSE }) }), GameWizard, 'GameFormBody'))!;
  const first = await open();
  expect(first.props.initialIntent).toBe('klubb');
  state.extra = null;
  const second = await open();
  expect(second.props.initialIntent).toBeUndefined();
  expect(second.key).toBe(first.key);
});

// #3199: the web wizard has no controls for a minicup, so a link to one opens it empty.
it.each(['fra', 'sist'])('?%s= with a minicup: the wizard opens empty', async (param) => {
  state.mode = 'mini_cup';
  const wizard = await findMount(await OpprettSpillPage({ searchParams: Promise.resolve({ [param]: COURSE }) }), GameWizard, 'GameFormBody');
  expect(wizard!.props.initialIntent).toBeUndefined();
});

it('«Som sist» asks for the newest round the web can set up again, not a minicup', async () => {
  const filters: unknown[][] = [];
  const reads = state.client as { from: (table: string) => object };
  state.client = {
    ...reads,
    from: (table: string) =>
      table !== 'games' ? reads.from(table) : new Proxy(reads.from(table), {
        get: (query, method, self) => {
          const value: unknown = Reflect.get(query, method);
          return typeof value !== 'function' || method === 'then'
            ? value
            : (...args: unknown[]) => { filters.push([method, ...args]); return self as unknown; };
        },
      }),
  };
  await findMount(await OpprettSpillPage({ searchParams: Promise.resolve({}) }), GameWizard, 'GameFormBody');
  expect(filters).toContainEqual(['not', 'game_mode', 'in', '(mini_cup)']);
});

it('the wizard is told which round or suggestion filled it in', async () => {
  const other = COURSE.replaceAll('1', '2');
  const sourceOf = async (search: Record<string, string>) =>
    (await findMount(await OpprettSpillPage({ searchParams: Promise.resolve(search) }), GameWizard, 'GameFormBody'))!.props.prefillSource;
  expect(await sourceOf({ fra: COURSE })).toBe(COURSE);
  // «Som sist» is the round as it was, also after a rematch of the same round was changed.
  const last = await sourceOf({ sist: COURSE });
  expect(last).toBeDefined();
  expect(last).not.toBe(COURSE);
  expect(await sourceOf({ sist: COURSE, step: '5' })).toBe(last);
  expect(await sourceOf({ sist: other })).not.toBe(last);
  expect(await sourceOf({ step: '3' })).toBeUndefined();
  expect(await sourceOf({ fra: 'abc' })).toBeUndefined();
  const three = await sourceOf({ format: 'wolf', antall: '3' });
  expect(three).toBeDefined();
  expect(await sourceOf({ format: 'wolf', antall: '4' })).not.toBe(three);
});
