import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import { findMount, readsByTable } from '@/tests/pageMount';
import messages from '@/messages/no.json';

// «We could not read your friends» is not «you have no friends». A failed read goes to
// the error screen, so the wizard never opens on a short list and the draft on the
// phone keeps its players.

const { state } = vi.hoisted(() => ({
  state: { failing: null as string | null, isAdmin: false, alone: false },
}));

const PERSON = { nickname: null, hcp_index: 12, profile_completed_at: '2026-01-01', gender: null, level: 'normal', is_guest: false };
const ME = { ...PERSON, id: 'meg', name: 'Mona Medlem' };
const FRIEND = { ...PERSON, id: 'venn', name: 'Vera Venn' };
const MEMBER = { ...PERSON, id: 'medlem', name: 'Mikkel Medlem' };
const GUEST = { ...PERSON, id: 'gjest', name: 'Gro Gjest', is_guest: true };

/** Each read by the columns it asks for, and the client it goes through. */
const READS: Record<string, { client: 'own' | 'admin'; table: string; columns: RegExp }> = {
  'the friendships': { client: 'admin', table: 'friendships', columns: /requester_id/ },
  'the friends and the members': { client: 'admin', table: 'users', columns: /hcp_index/ },
  'your clubs, for the members': { client: 'admin', table: 'group_members', columns: /^group_id, groups/ },
  'the members': { client: 'admin', table: 'group_members', columns: /^group_id, user_id$/ },
  'your clubs, for the club choice': { client: 'own', table: 'group_members', columns: /groups\(id, name/ },
  'whether you run a club': { client: 'admin', table: 'group_members', columns: /^role, groups\(valid_until\)$/ },
  'whether you are an admin': { client: 'own', table: 'users', columns: /^is_admin$/ },
};

function client(name: 'own' | 'admin') {
  const reads = readsByTable(
    (table, columns, ids) => {
      if (table === 'users') {
        if (columns === 'is_admin') return { is_admin: state.isAdmin };
        // The admin's own list is everyone; a player's own list is read by RLS.
        const seen = name === 'own' && !state.isAdmin ? [ME, GUEST] : [ME, FRIEND, MEMBER, GUEST];
        if (state.alone) return [ME];
        return ids ? seen.filter((person) => ids.includes(person.id)) : seen;
      }
      if (state.alone) return [];
      if (table === 'friendships') {
        return [{ id: 'f1', requester_id: 'meg', addressee_id: 'venn', status: 'accepted' }];
      }
      if (table === 'group_members') {
        const club = { id: 'klubb', name: 'Byneset GK', valid_until: null };
        if (columns === 'group_id, user_id') {
          return ['meg', 'medlem'].map((user_id) => ({ group_id: 'klubb', user_id }));
        }
        return [{ group_id: 'klubb', role: 'admin', groups: club }];
      }
      return [];
    },
    (table, columns) => {
      const read = state.failing ? READS[state.failing] : undefined;
      return read?.client === name && read.table === table && read.columns.test(columns);
    },
  );
  return {
    ...reads,
    auth: {
      getUser: async () =>
        state.failing === 'who you are' && !firstLook()
          ? { data: { user: null }, error: new Error('read failed: auth') }
          : { data: { user: { id: 'meg' } }, error: null },
    },
    rpc: async () =>
      state.failing === 'whose guest it is'
        ? { data: null, error: { message: 'read failed: guests' } }
        : { data: [], error: null },
  };
}

// /opprett-spill asks who you are before the lists do, and sends a visitor to the login.
let looks = 0;
const firstLook = () => looks++ === 0;

vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
  getTranslations: async (scope: string | { namespace: string }) =>
    createTranslator({ locale: 'no', messages, namespace: (typeof scope === 'string' ? scope : scope.namespace) as 'wizard' }),
}));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => client('own') }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => client('admin') }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'meg' }));
vi.mock('@/lib/admin/auth', () => ({ getRoleContext: async () => ({ isAdmin: state.isAdmin }) }));
vi.mock('@/lib/users/getCoPlayerIds', () => ({ getCoPlayerIdsOrThrow: async () => ['gjest'] }));
vi.mock('@/lib/wizard/pickerOrderStats', () => ({ getPickerOrderStats: async () => new Map() }));
vi.mock('@/lib/wizard/recentCourses', () => ({ getRecentCourses: async () => [] }));
vi.mock('@/lib/formats/getFormatsForIntent', () => ({ getFormatsForIntent: async () => [] }));
vi.mock('@/lib/formats/buildFormatGuide', () => ({ getFormatGuideEntries: async () => [] }));
vi.mock('@/app/[locale]/admin/games/new/actions', () => ({ createGameDraft: vi.fn(), createAndPublishGame: vi.fn() }));

import { Banner } from '@/components/ui/Banner';
import { GameWizard } from '@/app/[locale]/admin/games/new/GameWizard';
import NewGamePage from '@/app/[locale]/admin/games/new/page';
import {
  loadWizardDraft,
  saveWizardDraft,
  wizardDraftContext,
  wizardDraftStorageKey,
} from '@/app/[locale]/admin/games/new/wizardStatePersistence';
import OpprettSpillPage from './page';

const KEY = wizardDraftStorageKey('meg', '/');
const CONTEXT = wizardDraftContext({});
const PICKED = ['venn', 'medlem', 'gjest'];

/** Opens the page, goes to the next step and puts the phone away, which saves the draft. No wizard when the page threw. */
async function open(Page: typeof OpprettSpillPage) {
  looks = state.isAdmin ? 1 : 0;
  const page = await Page({ searchParams: Promise.resolve({}) });
  const wizard = await findMount(page, GameWizard, 'GameFormBody');
  render(<GameWizard {...wizard!.props} notice={undefined} stepOneLead={undefined} />);
  fireEvent.click(screen.getByRole('button', { name: /^neste/i }));
  fireEvent(window, new Event('pagehide'));
}

const playersInDraft = () => loadWizardDraft(KEY, CONTEXT)?.values.players?.map((p) => p.user_id);

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  window.localStorage.clear();
  state.failing = null;
  state.alone = false;
  saveWizardDraft(
    KEY,
    {
      intent: 'kompis',
      expectedPlayerCount: 4,
      nameTouched: false,
      values: { players: PICKED.map((user_id) => ({ user_id, team_number: null, flight_number: null })) },
    },
    CONTEXT,
  );
});

describe.each([
  ['/opprett-spill', OpprettSpillPage, false, [...Object.keys(READS), 'whose guest it is', 'who you are']],
  [
    '/admin/games/new',
    NewGamePage,
    true,
    // The admin's list is everyone, so «the friends and the members» is that list, and
    // the club tile is always there.
    [...Object.keys(READS).filter((read) => read !== 'whether you run a club'), 'whose guest it is', 'who you are'],
  ],
] as const)('%s', (_path, Page, isAdmin, reads) => {
  beforeEach(() => {
    state.isAdmin = isAdmin;
  });

  it('opens with the draft and its players when everything is read', async () => {
    await open(Page as typeof OpprettSpillPage);
    expect(playersInDraft()).toEqual(PICKED);
  });

  it.each(reads)('could not read %s: the error screen, and the draft keeps its players', async (read) => {
    state.failing = read;
    const shown = await open(Page as typeof OpprettSpillPage).then(
      () => 'the wizard',
      (error: Error) => (/read failed/.test(error.message) ? 'the error screen' : error),
    );
    expect({ shown, draft: playersInDraft() }).toEqual({ shown: 'the error screen', draft: PICKED });
  });
});

it('/opprett-spill with no one to play with: the banner says where you add them', async () => {
  state.isAdmin = false;
  state.alone = true;
  const page = await OpprettSpillPage({ searchParams: Promise.resolve({}) });
  const wizard = await findMount(page, GameWizard, 'GameFormBody');
  render((await findMount(wizard!.props.notice, Banner, 'PlayerShortageBanner'))!);
  expect(screen.getByTestId('player-shortage-banner')).toHaveTextContent('Legg til flere i steg 4 eller under Venner.');
  expect(screen.getByRole('link', { name: 'Venner' })).toHaveAttribute('href', '/profile/venner');
});
