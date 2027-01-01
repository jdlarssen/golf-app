import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * #435 — `getNewGameFormData(includeEmail)` must drop the `email` column from
 * the `users` query (and the mapped `PlayerOption`) when called with `false`,
 * so a non-admin's create/edit page never carries co-players' e-postadresser
 * in its payload.
 *
 * #2207 — users.email is not readable through the user's own session. The
 * e-post roster is read with the admin client, and only when the caller's own
 * row has is_admin; everyone else gets the e-post-free roster whatever they
 * asked for.
 *
 * We mock both clients and capture the exact column string passed to
 * `.from('users').select(...)` — that string IS the data-layer contract:
 * if `email` isn't selected, it can't reach the RSC payload.
 */

type Row = Record<string, unknown>;

const capturedUserSelect = vi.fn<(cols: string) => void>();
const capturedAdminSelect = vi.fn<(cols: string) => void>();
let usersData: Row[] = [];
let coursesData: Row[] = [];
let clubsData: Row[] = [];
let callerIsAdmin = true;

/** A thenable PostgREST-ish builder; `onSelect` sees every select's columns. */
function builderFor(table: string, onSelect: (cols: string) => void) {
  const result =
    table === 'users'
      ? { data: usersData, error: null }
      : table === 'group_members'
        ? { data: clubsData, error: null }
        : { data: coursesData, error: null };
  const builder: Record<string, unknown> = {
    select: (cols: string) => {
      // The caller's own is_admin read (#2207) is not a roster read.
      if (table === 'users' && cols === 'is_admin') {
        return {
          eq: () => ({
            maybeSingle: async () => ({ data: { is_admin: callerIsAdmin }, error: null }),
          }),
        };
      }
      if (table === 'users') onSelect(cols);
      return builder;
    },
    order: () => builder,
    eq: () => builder,
    // #1012: .is('deleted_at', null)-leddet i users-kjeden
    is: () => builder,
    returns: () => builder,
    // #2227: the users read is paged (selectAllRowsResult → .range()).
    range: () => builder,
    // The query builder is awaited inside Promise.all, so it must be a
    // thenable resolving to a PostgREST-shaped { data, error }.
    then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => ({
    // #442: getNewGameFormData henter også brukerens klubber, så mocken må
    // tilby auth.getUser() + en group_members-spørring (med .eq()).
    auth: {
      getUser: async () => ({ data: { user: { id: 'me' } }, error: null }),
    },
    from: (table: string) => builderFor(table, capturedUserSelect),
  }),
}));

vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => ({
    from: (table: string) => builderFor(table, capturedAdminSelect),
  }),
}));

// 0251: whose guest it is. The lookup is the test's; the filter is the rule's.
const foreignGuestIds = vi.fn<() => Promise<Set<string>>>(async () => new Set());
vi.mock('@/lib/games/guestOwnership', () => ({
  withoutForeignGuestsOrThrow: async <T extends { id: string; isGuest?: boolean }>(
    _actor: string,
    rows: T[],
  ) => {
    const foreign = await foreignGuestIds();
    return rows.filter((r) => !foreign.has(r.id));
  },
}));

// K10-1 (#3042): a non-admin's co-players come from the co-player home, not
// from how many users rows RLS shows. Default: every roster row is one.
let coPlayerIds: string[] = [];
const coPlayerLookup = vi.fn<(userId: string) => Promise<string[]>>(async () => coPlayerIds);
vi.mock('@/lib/users/getCoPlayerIds', () => ({
  getCoPlayerIdsOrThrow: (userId: string) => coPlayerLookup(userId),
}));

import { getNewGameFormData } from './newGameFormData';

beforeEach(() => {
  capturedUserSelect.mockReset();
  capturedAdminSelect.mockReset();
  coPlayerLookup.mockClear();
  coPlayerIds = ['u1', 'u2'];
  callerIsAdmin = true;
  coursesData = [];
  clubsData = [];
  usersData = [
    {
      id: 'u1',
      name: 'Kari Nordmann',
      nickname: 'Kaja',
      hcp_index: 12.4,
      email: 'kari@example.com',
      profile_completed_at: '2026-01-01T00:00:00Z',
      gender: 'ladies',
      level: 'normal',
    },
    {
      id: 'u2',
      name: null,
      nickname: null,
      hcp_index: 36,
      email: 'pending@example.com',
      profile_completed_at: null,
      gender: null,
      level: 'normal',
    },
  ];
});

describe('getNewGameFormData — e-post-scoping (#435)', () => {
  it('utelater email-kolonnen fra users-select når includeEmail=false', async () => {
    await getNewGameFormData(false);
    expect(capturedUserSelect).toHaveBeenCalledTimes(1);
    const cols = capturedUserSelect.mock.calls[0]![0];
    expect(cols).not.toContain('email');
    // Sanity: de feltene velgeren faktisk trenger er fortsatt med.
    expect(cols).toContain('id');
    expect(cols).toContain('name');
    expect(cols).toContain('nickname');
    expect(cols).toContain('hcp_index');
  });

  it('utelater email fra PlayerOption-output når includeEmail=false', async () => {
    const { players } = await getNewGameFormData(false);
    expect(players).toHaveLength(2);
    for (const p of players) {
      expect('email' in p).toBe(false);
    }
    // Resten av kartleggingen er uendret.
    expect(players[0]).toMatchObject({
      id: 'u1',
      name: 'Kari Nordmann',
      nickname: 'Kaja',
      hcp_index: 12.4,
      pending: false,
    });
    expect(players[1]).toMatchObject({ id: 'u2', name: null, pending: true });
  });

  it('beholder email i select OG output når includeEmail=true og kalleren er admin — via admin-klienten (#2207)', async () => {
    const { players } = await getNewGameFormData(true);
    expect(capturedAdminSelect).toHaveBeenCalledTimes(1);
    expect(capturedAdminSelect.mock.calls[0]![0]).toContain('email');
    expect(capturedUserSelect).not.toHaveBeenCalled();
    expect(players[0]).toMatchObject({ email: 'kari@example.com' });
    expect(players[1]).toMatchObject({ email: 'pending@example.com' });
  });

  it('defaulter til full roster (med email) når kalt uten argument av en admin', async () => {
    const { players } = await getNewGameFormData();
    expect(capturedAdminSelect.mock.calls[0]![0]).toContain('email');
    expect(players[0]).toMatchObject({ email: 'kari@example.com' });
  });

  it('en ikke-admin får e-post-fri roster på egen klient selv med includeEmail=true (#2207)', async () => {
    callerIsAdmin = false;
    const { players } = await getNewGameFormData(true);
    expect(capturedAdminSelect).not.toHaveBeenCalled();
    expect(capturedUserSelect).toHaveBeenCalledTimes(1);
    expect(capturedUserSelect.mock.calls[0]![0]).not.toContain('email');
    for (const p of players) {
      expect('email' in p).toBe(false);
    }
  });
});

describe('getNewGameFormData — co-players have their own home (K10-1, #3042)', () => {
  const row = (id: string) => ({
    id,
    name: `Navn ${id}`,
    nickname: null,
    hcp_index: 18,
    profile_completed_at: '2026-01-01T00:00:00Z',
    gender: null,
    level: 'normal',
    is_guest: false,
  });

  it('a non-admin gets themselves and their co-players, not every row RLS shows', async () => {
    // From 0263 an organiser who does not play also reads the players of
    // their own games. Those rows are visible, but they are not co-players.
    callerIsAdmin = false;
    usersData = [row('me'), row('u1'), row('player-in-my-game')];
    coPlayerIds = ['u1'];

    const { players } = await getNewGameFormData(false);

    expect(coPlayerLookup).toHaveBeenCalledWith('me');
    expect(players.map((p) => p.id)).toEqual(['me', 'u1']);
  });

  it('a user without rounds gets only themselves', async () => {
    callerIsAdmin = false;
    usersData = [row('me')];
    coPlayerIds = [];

    const { players } = await getNewGameFormData(false);

    expect(players.map((p) => p.id)).toEqual(['me']);
  });

  it('a global admin still gets every row, and no co-player lookup runs', async () => {
    usersData = [row('me'), row('u1'), row('anyone')];
    coPlayerIds = [];

    const { players } = await getNewGameFormData(false);

    expect(coPlayerLookup).not.toHaveBeenCalled();
    expect(players.map((p) => p.id)).toEqual(['me', 'u1', 'anyone']);
  });

  it('a failed co-player lookup throws, as a failed users read does', async () => {
    callerIsAdmin = false;
    coPlayerLookup.mockRejectedValueOnce(new Error('boom'));

    await expect(getNewGameFormData(false)).rejects.toThrow('boom');
  });
});

describe('getNewGameFormData — guests (0251)', () => {
  it('the picker leaves out another organiser\'s guest and keeps your own', async () => {
    usersData = [
      ...usersData,
      { id: 'g-mine', name: 'Gjest A', nickname: null, hcp_index: 20, profile_completed_at: '2026-01-01T00:00:00Z', gender: null, level: 'normal', is_guest: true },
      { id: 'g-theirs', name: 'Gjest B', nickname: null, hcp_index: 20, profile_completed_at: '2026-01-01T00:00:00Z', gender: null, level: 'normal', is_guest: true },
    ] as typeof usersData;
    foreignGuestIds.mockResolvedValueOnce(new Set(['g-theirs']));

    const { players } = await getNewGameFormData(false);

    expect(players.map((p) => p.id)).toEqual(['u1', 'u2', 'g-mine']);
  });
});

describe('getNewGameFormData — klubber (#442)', () => {
  it('hopper over tomme rader og sorterer klubbene på navn', async () => {
    clubsData = [
      { role: 'member', groups: { id: 'g2', name: 'Bjørnholt GK' } },
      { role: 'owner', groups: { id: 'g1', name: 'Aurskog' } },
      { role: 'member', groups: null }, // hoppes over
    ];
    const { clubs } = await getNewGameFormData(false);
    // #2439: rollen din følger med, så klubbkortet på steg 2 kan si «Eier».
    expect(clubs).toEqual([
      { id: 'g1', name: 'Aurskog', role: 'owner' },
      { id: 'g2', name: 'Bjørnholt GK', role: 'member' },
    ]);
  });

  it('returnerer tom klubb-liste når brukeren ikke er medlem av noen', async () => {
    clubsData = [];
    const { clubs } = await getNewGameFormData(false);
    expect(clubs).toEqual([]);
  });
});

describe('getNewGameFormData — 9-hullsbaner (#2484)', () => {
  it('bærer nine_holes over som nineHoles på banevalget', async () => {
    coursesData = [
      { id: 'c1', name: 'Ni hull', nine_holes: true, tee_boxes: [] },
      { id: 'c2', name: 'Atten hull', nine_holes: false, tee_boxes: [] },
    ];
    const { courses } = await getNewGameFormData(false);
    expect(courses.map((c) => [c.id, c.nineHoles])).toEqual([
      ['c1', true],
      ['c2', false],
    ]);
  });
});
