import { Activity, Fragment, useState, type ReactElement, type ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AddressMessage, AddressMessageScope } from '@/components/ui/AddressMessage';
import { findMount, readsByTable } from '@/tests/pageMount';
import { EarlierGuests } from '@/components/games/EarlierGuests';
import { StoredRound } from './StoredRound';
import type { EditGamePlayerRow, EditGameRow } from '@/lib/games/editGameInitialValues';

// Next keeps the last pages alive while they are hidden, with what the form held.
// Both edit pages mount their form in `StoredRound`, so a round that was changed
// meanwhile starts the form over, and so does a new player when nothing was typed.

type Values = { name: string; players: { user_id: string }[] };
const { state, Form, Wizard } = vi.hoisted(() => {
  // As the real forms: the first values stay until the form is mounted again.
  const make = () =>
    function Stub({ initialValues, view }: { initialValues: Values; view?: string }) {
      const [first] = useState(initialValues);
      const [typed, setTyped] = useState('');
      const [added, setAdded] = useState<string[]>([]);
      const [picked, setPicked] = useState(false);
      const ids = [...first.players.map((p) => p.user_id), ...added];
      const shown = <output>{typed || `${first.name}: ${ids.join(' ')}`}</output>;
      if (view === 'overview') return shown;
      return (
        <form>
          <button type="button" onClick={() => setTyped('Mine premier')}>Mine premier</button>
          <button type="button" onClick={() => setAdded(['nina'])}>Legg til Nina</button>
          <input type="hidden" name="prizes" value={typed} />
          <input aria-label="Gjest" />
          <EarlierGuests
            guests={[{ id: 'anna', name: 'Anna', hcpIndex: 9, tee: 'M' }]}
            pickedId={picked ? 'anna' : null}
            disabled={false}
            onPick={() => setPicked(true)}
          />
          <input type="search" />
          {ids.map((id, i) => <input key={id} type="hidden" name={`player_${i}_id`} value={id} />)}
          {shown}
        </form>
      );
    };
  return {
    state: { client: null as unknown, resume: null as unknown, view: 'full' },
    Form: make(),
    Wizard: make(),
  };
});

vi.mock('next-intl/server', () => ({ getLocale: async () => 'no', getTranslations: async () => Object.assign((key: string) => key, { has: () => true }) }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'org' }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: async () => ({ userId: 'org' }),
  requireAdminOrCreator: async () => ({ userId: 'org', isAdmin: false }),
}));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => state.client }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => state.client }));
vi.mock('@/app/[locale]/admin/games/new/GameForm', () => ({ GameForm: Form }));
vi.mock('@/app/[locale]/admin/games/new/GameWizard', () => ({ GameWizard: Wizard }));
vi.mock('@/app/[locale]/admin/games/[id]/actions', () => ({ startScheduledGameAction: vi.fn() }));
vi.mock('@/app/[locale]/admin/games/[id]/edit/actions', () => ({
  saveDraftAction: vi.fn(),
  publishFromDraftAction: vi.fn(),
  updateScheduledAction: vi.fn(),
}));
vi.mock('@/app/[locale]/admin/games/[id]/edit/editNav', () => ({
  editViewOf: async () => state.view,
  buildEditNav: async () => ({}),
}));
vi.mock('@/lib/wizard/getWizardMountData', () => ({
  getCourseAndTimeData: async () => ({}),
  getWizardMountData: vi.fn(),
  getOrganiserWizardMountData: vi.fn(),
}));
vi.mock('@/lib/wizard/loadDraftResume', () => ({ loadDraftResume: async () => state.resume }));
vi.mock('@/lib/games/newGameFormData', () => ({ getNewGameFormData: async () => ({ courses: [], players: [] }) }));
vi.mock('@/lib/games/getRosterPlayerOptions', () => ({ withRosterPlayerOptions: async () => [] }));

import AdminEditPage from './page';
import CreatorEditPage from '@/app/[locale]/games/[id]/rediger/page';

const GAME: EditGameRow = {
  id: 'g1',
  name: 'Kveldsrunden',
  courses: null,
  status: 'scheduled',
  course_id: 'c1',
  tee_box_id: 't1',
  scheduled_tee_off_at: '2027-05-08T08:00:00.000Z',
  hcp_allowance_pct: 100,
  require_peer_approval: false,
  score_visibility: 'live',
  side_tournament_enabled: false,
  side_ld_count: 0,
  side_ctp_count: 0,
  side_disabled_categories: [],
  game_mode: 'stableford',
  mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' },
  registration_mode: 'open',
  registration_type: 'solo',
  let_friends_skip_gate: false,
};
const seat = (user_id: string): EditGamePlayerRow => ({
  user_id,
  team_number: null,
  flight_number: null,
  tee_gender: 'mens',
  tee_box_id: `tee-${user_id}`,
});
const OLA_KARI = [seat('kari'), seat('ola')];

const FORMS = [
  ['the wizard of a draft', { status: 'draft' as const }, true],
  ['the form of a draft', { status: 'draft' as const }, false],
  ['the form of a planned round', {}, false],
] as const;

describe.each([
  ['admin', AdminEditPage],
  ['the organiser', CreatorEditPage],
])('back to the edit page Next kept hidden: %s', (_who, Page) => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.view = 'full';
  });

  async function mounted(game: Partial<EditGameRow>, players: EditGamePlayerRow[], wizard: boolean) {
    state.client = readsByTable((table) =>
      table === 'games' ? { ...GAME, ...game } : table === 'game_players' ? players : [],
    );
    state.resume = wizard ? { wizardData: { players: [] }, plan: { intent: 'solo', groupId: null }, playerRows: players } : null;
    const page = await Page({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
    const mount = await findMount(page, StoredRound, 'EditGameFormBody');
    expect((mount!.props.children as ReactElement).type).toBe(wizard ? Wizard : Form);
    return mount as ReactElement;
  }

  function leaveAndReturn(before: ReactElement, after: ReactElement, typed?: string) {
    const { rerender } = render(<Activity mode="visible">{before}</Activity>);
    if (typed) fireEvent.click(screen.getByRole('button', { name: typed }));
    rerender(<Activity mode="hidden">{before}</Activity>);
    rerender(<Activity mode="hidden">{after}</Activity>);
    rerender(<Activity mode="visible">{after}</Activity>);
    return screen.getByRole('status').textContent;
  }

  it.each(FORMS)('%s has the new name', async (_what, game, wizard) => {
    const shown = leaveAndReturn(
      await mounted(game, OLA_KARI, wizard),
      await mounted({ ...game, name: 'Lørdagsrunden' }, OLA_KARI, wizard),
    );
    expect(shown).toBe('Lørdagsrunden: kari ola');
  });

  it.each(FORMS)('%s keeps what was typed when a player signs up', async (_what, game, wizard) => {
    const before = await mounted(game, OLA_KARI, wizard);
    const after = await mounted(game, [seat('nina'), ...OLA_KARI], wizard);
    expect(leaveAndReturn(before, after, 'Mine premier')).toBe('Mine premier');
  });

  it.each(FORMS)('%s shows a player who signed up when nothing was typed', async (_what, game, wizard) => {
    const before = await mounted(game, OLA_KARI, wizard);
    const after = await mounted(game, [...OLA_KARI, seat('nina')], wizard);
    expect(leaveAndReturn(before, after)).toBe('Kveldsrunden: kari ola nina');
  });

  // Nina is ticked but not saved, and signs up on her own meanwhile.
  it.each(FORMS)('%s keeps what was typed when the player who signs up is ticked in it', async (_what, game, wizard) => {
    const { rerender } = render(await mounted(game, OLA_KARI, wizard));
    fireEvent.click(screen.getByRole('button', { name: 'Legg til Nina' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mine premier' }));
    rerender(await mounted(game, [seat('nina'), ...OLA_KARI], wizard));
    expect(screen.getByRole('status').textContent).toBe('Mine premier');
  });

  it.each(FORMS)('%s keeps a ticked player who signs up, and nothing else was chosen', async (_what, game, wizard) => {
    const before = await mounted(game, OLA_KARI, wizard);
    const after = await mounted(game, [seat('nina'), ...OLA_KARI], wizard);
    expect(leaveAndReturn(before, after, 'Legg til Nina')).toBe('Kveldsrunden: kari ola nina');
  });

  // A save that goes through redirects, and Next then mounts the page's tree again. The
  // stored order (Nina first) shows that the form has read its players again.
  it.each(FORMS)('%s starts over after a save that added a player, so the player can be removed', async (_what, game, wizard) => {
    const before = await mounted(game, OLA_KARI, wizard);
    const { rerender } = render(<Fragment key="before the save">{before}</Fragment>);
    fireEvent.click(screen.getByRole('button', { name: 'Legg til Nina' }));
    rerender(<Fragment key="after the redirect">{before}</Fragment>);
    rerender(<Fragment key="after the redirect">{await mounted(game, [seat('nina'), ...OLA_KARI], wizard)}</Fragment>);
    expect(screen.getByRole('status').textContent).toBe('Kveldsrunden: nina kari ola');
  });

  // A guest's name, before «Legg til»: the form sends nothing of it, and it is still typed.
  it.each(FORMS)('%s keeps a field that is not sent yet', async (_what, game, wizard) => {
    const { rerender } = render(await mounted(game, OLA_KARI, wizard));
    fireEvent.change(screen.getByLabelText('Gjest'), { target: { value: 'Selma' } });
    rerender(await mounted(game, [...OLA_KARI, seat('nina')], wizard));
    expect(screen.getByLabelText<HTMLInputElement>('Gjest').value).toBe('Selma');
  });

  it.each(FORMS)('%s keeps a guest from before who was tapped', async (_what, game, wizard) => {
    const { rerender } = render(await mounted(game, OLA_KARI, wizard));
    fireEvent.click(screen.getByRole('button', { name: /^Anna, handicap/ }));
    rerender(await mounted(game, [...OLA_KARI, seat('nina')], wizard));
    expect(screen.getByRole('button', { name: /^Anna, handicap/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it.each(FORMS)('%s shows a player who signed up after a search', async (_what, game, wizard) => {
    const { rerender } = render(await mounted(game, OLA_KARI, wizard));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Per' } });
    rerender(await mounted(game, [...OLA_KARI, seat('nina')], wizard));
    expect(screen.getByRole('status').textContent).toBe('Kveldsrunden: kari ola nina');
  });

  it('the overview counts a player who came to', async () => {
    state.view = 'overview';
    const before = await mounted({}, OLA_KARI, false);
    const after = await mounted({}, [...OLA_KARI, seat('nina')], false);
    expect(leaveAndReturn(before, after)).toBe('Kveldsrunden: kari ola nina');
  });

  it.each([
    ['a player who left', [seat('kari')], 'kari'],
    ['a new team', [seat('kari'), { ...seat('ola'), team_number: 2 }], 'kari ola'],
    ['a new flight', [seat('kari'), { ...seat('ola'), flight_number: 2 }], 'kari ola'],
    ['another tee for a player', [seat('kari'), { ...seat('ola'), tee_box_id: 'red' }], 'kari ola'],
    ['a new sign-up and a new team', [seat('kari'), { ...seat('ola'), team_number: 2 }, seat('nina')], 'kari ola nina'],
  ])('%s starts the form over', async (_what, players, shown) => {
    const before = await mounted({}, OLA_KARI, false);
    const after = await mounted({}, players, false);
    expect(leaveAndReturn(before, after, 'Mine premier')).toBe(`Kveldsrunden: ${shown}`);
  });

  it('a player who signed up, and then got a team while the form was open again', async () => {
    const NINA = [...OLA_KARI, seat('nina')];
    const { rerender } = render(await mounted({}, OLA_KARI, false));
    rerender(await mounted({ name: 'Lørdagsrunden' }, NINA, false));
    fireEvent.click(screen.getByRole('button', { name: 'Mine premier' }));
    expect(screen.getByRole('status').textContent).toBe('Mine premier');
    rerender(await mounted({ name: 'Lørdagsrunden' }, [...OLA_KARI, { ...seat('nina'), team_number: 2 }], false));
    expect(screen.getByRole('status').textContent).toBe('Lørdagsrunden: kari ola nina');
  });

  it.each(FORMS)('%s stands when the same players come in another order', async (_what, game, wizard) => {
    const before = await mounted(game, OLA_KARI, wizard);
    const after = await mounted(game, [...OLA_KARI].reverse(), wizard);
    expect(leaveAndReturn(before, after)).toBe('Kveldsrunden: kari ola');
  });

  // The forms report a refusal (EditOverview.test, GameWizardStepHistory.test); the page keeps its old message in here.
  it.each(FORMS)('%s: the error from the address is one a refused save takes away', async (_what, game, wizard) => {
    state.client = readsByTable((table) => (table === 'games' ? { ...GAME, ...game } : table === 'game_players' ? OLA_KARI : []));
    state.resume = wizard ? { wizardData: { players: [] }, plan: { intent: 'solo', groupId: null }, playerRows: OLA_KARI } : null;
    const page = await Page({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({ error: 'db_players' }) });
    expect(page.type).toBe(AddressMessageScope);
    const notice = wizard ? (await findMount<{ notice?: ReactNode }>(page, Wizard as never))!.props.notice : page;
    render(await findMount(notice, AddressMessage));
    expect(screen.getByTestId('edit-error-banner')).toBeInTheDocument();
  });
});
