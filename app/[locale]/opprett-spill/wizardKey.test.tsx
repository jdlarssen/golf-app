import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findMount, readsByTable } from '@/tests/pageMount';

// Next keeps one page per path, whatever the search says. The wizard reads the club
// and the intent of the link only when it is mounted, so they are part of its key.

const { state } = vi.hoisted(() => ({ state: { client: null as unknown, extra: null as unknown } }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({
  getGameWithPlayers: async (id: string) => ({
    game: {
      id, name: 'Lørdagsrunden', status: 'finished', tournament_id: null, league_round_id: null, group_id: 'c1',
      course_id: 'course-1', tee_box_id: 'tee-1', tee_box: { name: 'Gul' }, game_mode: 'stableford', mode_config: {},
      scheduled_tee_off_at: null, score_visibility: 'live', side_tournament_enabled: false, side_ld_count: 0, side_ctp_count: 0,
    },
    players: [{ user_id: 'kari', team_number: null, flight_number: null, withdrawn_at: null, tee_gender: 'mens', tee_box_id: 'tee-57', users: { name: 'Kari' } }],
  }),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no', getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => state.client }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => state.client }));
vi.mock('@/lib/admin/auth', () => ({ getRoleContext: async () => ({ isAdmin: true }) }));
vi.mock('@/lib/wizard/getWizardMountData', () => ({
  getOrganiserWizardMountData: async () => ({}),
  getWizardMountData: async () => ({}),
}));
vi.mock('@/app/[locale]/admin/games/new/GameWizard', () => ({ GameWizard: () => null }));
vi.mock('@/app/[locale]/admin/games/new/actions', () => ({ createGameDraft: vi.fn(), createAndPublishGame: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({
  redirect: (to: { href: string }) => { throw new Error(to.href); },
  Link: () => null, useRouter: () => ({}), usePathname: () => '/',
}));

import { GameWizard } from '@/app/[locale]/admin/games/new/GameWizard';
import NewGamePage from '@/app/[locale]/admin/games/new/page';
import OpprettSpillPage from './page';

const COURSE = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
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

// Without the own tee, Kari's «Herre» is read against the round's tee and looks like a choice.
it.each(['fra', 'sist'])('?%s=: a player keeps the tee they played from', async (param) => {
  const wizard = await findMount(await OpprettSpillPage({ searchParams: Promise.resolve({ [param]: COURSE }) }), GameWizard, 'GameFormBody');
  expect(wizard!.props.initialValues).toMatchObject({
    player_genders: { kari: 'M' },
    player_tee_boxes: { kari: 'tee-57' },
  });
});

describe('a round started from «Revansje» or «Som sist» has a draft of its own', () => {
  const ID = '33333333-3333-4333-8333-333333333333';
  const OTHER = '44444444-4444-4444-8444-444444444444';
  const open = (search: Record<string, string>) => OpprettSpillPage({ searchParams: Promise.resolve(search) });
  const sentTo = async (search: Record<string, string>) =>
    new URL(await open(search).then(() => 'no redirect', (e: Error) => e.message), 'https://x.test');
  const wizardOf = async (search: Record<string, string>) => (await findMount(await open(search), GameWizard, 'GameFormBody'))!;

  it.each<[string, Record<string, string>, string]>([
    ['Revansje', { fra: COURSE, ny: '1' }, `fra=${COURSE}`],
    ['Endre', { sist: COURSE, ny: '1' }, `sist=${COURSE}`],
    ['Bruk samme oppsett', { sist: COURSE, ny: '1', step: '5' }, `sist=${COURSE}&step=5`],
    ['an id that was there', { fra: COURSE, ny: '1', utkast: ID }, `fra=${COURSE}`],
  ])('%s: each press gets a new id', async (_name, search, kept) => {
    const ids = [];
    for (let i = 0; i < 2; i++) {
      const to = await sentTo(search);
      expect(to.pathname).toBe('/opprett-spill');
      ids.push(to.searchParams.get('utkast'));
      to.searchParams.delete('utkast');
      expect(to.searchParams.toString()).toBe(kept);
    }
    expect(ids[0]).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(new Set([...ids, ID]).size).toBe(3);
  });

  it('the id follows the round, and another id starts the wizard over', async () => {
    const one = await wizardOf({ fra: COURSE, utkast: ID });
    expect(one.props.draftId).toBe(ID);
    expect((await wizardOf({ fra: COURSE, utkast: ID, step: '4' })).key).toBe(one.key);
    expect((await wizardOf({ fra: COURSE, utkast: OTHER })).key).not.toBe(one.key);
  });

  it.each<Record<string, string>>([{ utkast: 'abc' }, { ny: '1' }, {}])('%o: as an ordinary new game', async (extra) => {
    const wizard = await wizardOf(extra);
    expect(wizard.props.draftId).toBeUndefined();
    expect(wizard.key).toBe((await wizardOf({})).key);
  });
});
