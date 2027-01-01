import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildSupabaseMock, type QueryResult } from '@/tests/serverActionMocks';

/**
 * Type A (#1919): e-post-invitasjons-kjernen.
 *
 * Fila er den ene fasiten for grenene. `inviteToGameActions.test.ts` beviser
 * fortsatt webbens oversettelse fra utfall til query-parameter, og
 * `app/api/games/[id]/invite/route.test.ts` beviser porten — ingen av dem
 * re-assertererer grenene her.
 *
 * Kjernen har INGEN egen authz: den spør aldri hvem som ringer. Det som testes
 * her er derfor reglene, ikke tilgangen — `isAdmin` og `inviterUserId` er
 * parametre kalleren har gatet på forhånd.
 */

// #2209: the shared double (lib/games/__mocks__) — the real helper would eat
// this file's queued Supabase answers with its two reads.
vi.mock('@/lib/games/joinTeeGenders');
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));

const notifyInvitedToGameMock =
  vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined);
vi.mock('@/lib/notifications/notifyInvitedToGame', () => ({
  notifyInvitedToGame: (...args: unknown[]) => notifyInvitedToGameMock(...args),
}));

const sendInviteNotificationMock =
  vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined);
vi.mock('@/lib/mail/inviteNotification', () => ({
  sendInviteNotification: (...args: unknown[]) =>
    sendInviteNotificationMock(...args),
}));

// Venne-/klubb-resolveren (#906) leser med admin-klienten; her styres settet
// per test i stedet. Default: mottakeren er kvalifisert.
const inviteEligibleIdsMock = vi.fn<(...args: unknown[]) => Promise<Set<string>>>(
  async () => new Set<string>([RECIPIENT_ID]),
);
vi.mock('@/lib/games/inviteEligibility', () => ({
  getInviteEligibleIds: (...args: unknown[]) => inviteEligibleIdsMock(...args),
}));

// K10-1 (#3042): an account counts as known when it is one of the inviter's
// co-players (the co-player home), not when the inviter's RLS shows the row.
// Default: the recipient is a co-player.
const coPlayerIdsMock = vi.fn<(...args: unknown[]) => Promise<string[]>>(
  async () => [RECIPIENT_ID],
);
vi.mock('@/lib/users/getCoPlayerIds', () => ({
  getCoPlayerIds: (...args: unknown[]) => coPlayerIdsMock(...args),
}));

// 0251: whose guest it is. Default: the recipient is no one else's guest.
const foreignGuestIdsMock = vi.fn<(...args: unknown[]) => Promise<Set<string>>>(
  async () => new Set<string>(),
);
vi.mock('@/lib/games/guestOwnership', () => ({
  findForeignGuestIds: (...args: unknown[]) => foreignGuestIdsMock(...args),
}));

// Frist-forlengelsen på en åpen invitasjon går gjennom admin-klienten uansett
// hvilken klient kalleren sendte inn — egen kø, så skrivingen kan skilles fra
// lesingene.
// #3019: the inviter's blocks. Default: none, so no address lookup runs.
let blockedPairIds = new Set<string>();
vi.mock('@/lib/moderation/blockedPairs', () => ({
  getBlockedPairIds: async () => blockedPairIds,
}));

let adminSupabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminSupabaseMock,
}));

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { revalidateTag } from 'next/cache';
import {
  addExistingPlayerToGameCore,
  inviteEmailToGameCore,
  normalizeInviteEmail,
} from './inviteToGame';

const INVITER_ID = '11111111-1111-1111-1111-111111111111';
const RECIPIENT_ID = '22222222-2222-2222-2222-222222222222';
const GAME_ID = '33333333-3333-3333-3333-333333333333';

/** Spill-raden `loadGameForInvite` leser. */
const MADE = '2027-01-01T10:00:00+00:00';

function gameRow(overrides: Record<string, unknown> = {}): QueryResult {
  return {
    data: {
      id: GAME_ID,
      name: 'Tirsdagsrunden',
      status: 'scheduled',
      game_mode: 'stroke_play',
      group_id: null,
      mode_config: null,
      created_at: MADE,
      ...overrides,
    },
    error: null,
  };
}

/**
 * Kjør kjernen med en kø av forhåndssvar. Klienten er `buildSupabaseMock`, som
 * ikke forstår filtre — testen asserterer på `__fromCalls` der det er poenget.
 * `mockOpts` går rett til mocken: en 0-rad-test som låser `.maybeSingle()`
 * sender `{ strictSingle: true }` (#1693, #2226).
 */
async function invite(
  queue: QueryResult[],
  overrides: Partial<Parameters<typeof inviteEmailToGameCore>[0]> = {},
  mockOpts: Parameters<typeof buildSupabaseMock>[2] = {},
) {
  const client = buildSupabaseMock(queue, {}, mockOpts);
  const result = await inviteEmailToGameCore({
    client: client as unknown as SupabaseClient<Database>,
    gameId: GAME_ID,
    inviterUserId: INVITER_ID,
    inviterName: 'Kari',
    isAdmin: false,
    rawEmail: 'ny@example.com',
    ...overrides,
  });
  return { result, client };
}

beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks keeps a queued mockResolvedValueOnce: a test whose path no
  // longer asks would hand it on to the next test.
  inviteEligibleIdsMock.mockReset().mockImplementation(async () => new Set([RECIPIENT_ID]));
  coPlayerIdsMock.mockReset().mockImplementation(async () => [RECIPIENT_ID]);
  blockedPairIds = new Set();
  adminSupabaseMock = buildSupabaseMock([]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('normalizeInviteEmail', () => {
  it('trimmer og senker, slik raden og redirect-URL-en ser den samme adressen', () => {
    expect(normalizeInviteEmail('  Ny@Example.COM ')).toBe('ny@example.com');
  });
});

describe('avvisninger før noe skrives', () => {
  it.each([
    ['tom streng', '   '],
    ['uten krøllalfa', 'ikke-en-adresse'],
  ])('%s → invalid_email, og databasen er aldri rørt', async (_label, raw) => {
    const { result, client } = await invite([], { rawEmail: raw });

    expect(result).toEqual({ ok: false, reason: 'invalid_email' });
    expect(client.__fromCalls).toEqual([]);
  });

  it('disposable-domene fra en ikke-admin arrangør → disposable_email', async () => {
    const { result, client } = await invite([], {
      rawEmail: 'bruk-og-kast@mailinator.com',
    });

    expect(result).toEqual({ ok: false, reason: 'disposable_email' });
    expect(client.__fromCalls).toEqual([]);
  });

  it('admin slipper forbi disposable-guarden (#422, kurator-modellen)', async () => {
    // Går videre til spill-lesingen, altså stoppet den ikke på domenet.
    const { result } = await invite(
      [{ data: null, error: null }],
      { isAdmin: true, rawEmail: 'bruk-og-kast@mailinator.com' },
      { strictSingle: true },
    );

    expect(result).toEqual({ ok: false, reason: 'not_found' });
  });

  it('ukjent spill-id → not_found', async () => {
    const { result } = await invite([{ data: null, error: null }], {}, {
      strictSingle: true,
    });

    expect(result).toEqual({ ok: false, reason: 'not_found' });
  });

  it('en spørrings-feil KASTER i stedet for å påstå not_found (#1445)', async () => {
    await expect(
      invite([{ data: null, error: { message: 'connection reset' } }]),
    ).rejects.toThrow('connection reset');
  });

  it.each([{ is_round_card: true }, { source_game_id: 'card-1' }])('a cup group\'s scorecard or a match on it (%o) → cup_roster_locked (#3174)', async (links) => {
    const { result, client } = await invite([gameRow(links)]);
    expect(result).toEqual({ ok: false, reason: 'cup_roster_locked' });
    const read = client.__fromCalls.find((c) => c.method === 'select')?.args[0];
    expect(read).toContain('is_round_card');
    expect(read).toContain('source_game_id');
  });

  it('whether matches read the round can not be read → db_players, nothing written, by e-mail and from the list (#3174)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const queue = () => [gameRow({ tournament_id: 'cup-1' }), { data: null, error: { message: 'timeout' } }];
    const { result, client } = await invite(queue());
    const other = buildSupabaseMock(queue());
    const added = addExistingPlayerToGameCore({
      client: other as unknown as SupabaseClient<Database>,
      gameId: GAME_ID,
      inviterUserId: INVITER_ID,
      isAdmin: true,
      recipientUserId: RECIPIENT_ID,
    });
    expect([result, await added]).toEqual([{ ok: false, reason: 'db_players' }, { ok: false, reason: 'db_players' }]);
    for (const mock of [client, other]) expect(mock.__fromCalls.filter((c) => c.method === 'insert')).toEqual([]);
  });

  it('the round other matches in the cup read → cup_roster_locked, by e-mail and from the list (#3174)', async () => {
    const queue = () => [gameRow({ tournament_id: 'cup-1' }), { data: [{ id: 'back-9' }], error: null }];
    const { result, client } = await invite(queue());
    expect(result).toEqual({ ok: false, reason: 'cup_roster_locked' });
    expect(client.__fromCalls.find((c) => c.method === 'select')?.args[0]).toContain('tournament_id');
    expect(client.__fromCalls.filter((c) => c.method === 'eq').map((c) => c.args)).toContainEqual(['source_game_id', GAME_ID]);

    const added = await addExistingPlayerToGameCore({
      client: buildSupabaseMock(queue()) as unknown as SupabaseClient<Database>,
      gameId: GAME_ID,
      inviterUserId: INVITER_ID,
      isAdmin: true,
      recipientUserId: RECIPIENT_ID,
    });
    expect(added).toEqual({ ok: false, reason: 'cup_roster_locked' });
  });

  it.each(['active', 'finished'])('status %s → game_locked', async (status) => {
    const { result } = await invite([gameRow({ status })]);

    expect(result).toEqual({ ok: false, reason: 'game_locked' });
  });

  it('format-taket er nådd → game_full', async () => {
    const { result } = await invite([
      gameRow({ game_mode: 'best_ball' }),
      // `organizerPlayerCap('best_ball')` er 40 (#2148); 40 aktive rader fyller den.
      { data: null, error: null, count: 40 },
    ]);

    expect(result).toEqual({ ok: false, reason: 'game_full' });
  });

  it('et format uten tak spør ikke om antallet i det hele tatt', async () => {
    const { client } = await invite([
      gameRow(),
      { data: null, error: null }, // invitations-oppslaget
      { data: { id: 'inv-1' }, error: null },
    ]);

    expect(client.__fromCalls.filter((c) => c.table === 'game_players')).toEqual([]);
  });
});

describe('adressen tilhører en registrert bruker', () => {
  // #2207: adressen slås opp med admin-klienten (users.email er ikke lesbar
  // for innloggede). K10-1: kontoen er kjent når den er en av kallerens
  // medspillere (getCoPlayerIds, mocket over); kallerens klient leser ikke
  // users. Kø-plassen etter spill-raden er derfor skrivingen.
  beforeEach(() => {
    adminSupabaseMock = buildSupabaseMock([{ data: { id: RECIPIENT_ID }, error: null }]);
  });

  it('slår opp adressen eksakt med admin-klienten, ikke med kallerens klient', async () => {
    const { client } = await invite([gameRow(), { data: null, error: null }]);

    const lookup = adminSupabaseMock.__fromCalls.find((c) => c.method === 'filter');
    expect(lookup).toMatchObject({ table: 'users', args: ['email', 'imatch', '^ny@example\\.com$'] });
    expect(client.__fromCalls.some((c) => c.method === 'filter' || c.method === 'ilike')).toBe(false);
    expect(client.__fromCalls.some((c) => c.table === 'users')).toBe(false);
  });

  it('the answer does not depend on the client the caller writes with (#2358, K10-1)', async () => {
    // The web writes with its RLS client, the app's route with the service
    // client, which reads every users row. Neither client decides who is
    // known: the co-player home does. So both doors give a registered
    // non-co-player the e-mail branch, as the web always did.
    coPlayerIdsMock.mockResolvedValueOnce([]);
    const { result, client } = await invite(
      [
        gameRow(),
        { data: null, error: null }, // ingen åpen invitasjon
        { data: { id: 'invitation-1' }, error: null },
      ],
      {},
      // The writing client would show the account (the service client does).
      { byTable: { users: [{ data: { id: RECIPIENT_ID }, error: null }] } },
    );

    expect(client.__fromCalls.some((c) => c.table === 'users')).toBe(false);
    expect(coPlayerIdsMock).toHaveBeenCalledWith(INVITER_ID);
    expect(result).toEqual({ ok: true, kind: 'sent', email: 'ny@example.com' });
    expect(inviteEligibleIdsMock).not.toHaveBeenCalled();
  });

  it('an organiser who does not play: a player of their own game who is no co-player gets the e-mail (K10-1)', async () => {
    // From 0263 the organiser's RLS shows the users rows of their games'
    // players. That must not turn the address into a known account, or the
    // friend gate would answer invite_not_allowed where the mail went out.
    coPlayerIdsMock.mockResolvedValueOnce([]);
    inviteEligibleIdsMock.mockResolvedValueOnce(new Set<string>());
    const { result, client } = await invite(
      [
        gameRow(),
        { data: null, error: null }, // ingen åpen invitasjon
        { data: { id: 'invitation-1' }, error: null },
      ],
      {},
      { byTable: { users: [{ data: { id: RECIPIENT_ID }, error: null }] } },
    );

    expect(result).toEqual({ ok: true, kind: 'sent', email: 'ny@example.com' });
    expect(client.__fromCalls.find((c) => c.method === 'insert')?.table).toBe('invitations');
    expect(inviteEligibleIdsMock).not.toHaveBeenCalled();
  });

  it('a co-player\'s address goes straight onto the roster (K10-1)', async () => {
    const { result, client } = await invite([gameRow(), { data: null, error: null }]);

    expect(coPlayerIdsMock).toHaveBeenCalledWith(INVITER_ID);
    expect(result).toEqual({ ok: true, kind: 'added', email: 'ny@example.com' });
    expect(client.__fromCalls.find((c) => c.method === 'insert')?.table).toBe('game_players');
  });

  it('your own address is known without a co-player lookup', async () => {
    adminSupabaseMock = buildSupabaseMock([{ data: { id: INVITER_ID }, error: null }]);

    const { result } = await invite([gameRow(), { data: null, error: null }]);

    expect(coPlayerIdsMock).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, kind: 'added', email: 'ny@example.com' });
  });

  it('co-players the caller already read are used as given (one lookup per publish)', async () => {
    const { result } = await invite([gameRow(), { data: null, error: null }], {
      coPlayerIds: new Set([RECIPIENT_ID]),
    });

    expect(coPlayerIdsMock).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, kind: 'added', email: 'ny@example.com' });
  });

  it('en konto som ikke er medspiller, behandles som ukjent adresse (e-post-grenen)', async () => {
    coPlayerIdsMock.mockResolvedValueOnce([]);
    const { result, client } = await invite([
      gameRow(),
      { data: null, error: null }, // ingen åpen invitasjon
      { data: { id: 'invitation-1' }, error: null },
    ]);

    expect(result).toEqual({ ok: true, kind: 'sent', email: 'ny@example.com' });
    expect(client.__fromCalls.find((c) => c.method === 'insert')?.table).toBe('invitations');
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
  });

  it('legges på rosteret → added, uten mail', async () => {
    const { result, client } = await invite([
      gameRow(),
      { data: null, error: null }, // insert i game_players
    ]);

    expect(result).toEqual({ ok: true, kind: 'added', email: 'ny@example.com' });
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
    expect(notifyInvitedToGameMock).toHaveBeenCalledWith({
      recipientUserId: RECIPIENT_ID,
      gameId: GAME_ID,
      inviterUserId: INVITER_ID,
    });
    const insert = client.__fromCalls.find((c) => c.method === 'insert');
    expect(insert?.table).toBe('game_players');
    // #463: arrangøren legger til en annen → ikke bekreftet ennå.
    expect(insert?.args[0]).toMatchObject({
      game_id: GAME_ID,
      user_id: RECIPIENT_ID,
      accepted_at: null,
    });
  });

  it('allerede på rosteret (23505) → added, men INGEN ny notify', async () => {
    const { result } = await invite([
      gameRow(),
      { data: null, error: { code: '23505', message: 'duplicate key value' } },
    ]);

    expect(result).toEqual({ ok: true, kind: 'added', email: 'ny@example.com' });
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
  });

  it.each([
    ['en ekte insert-feil', { code: '42501', message: 'permission denied' }, 'db_players'],
    ['en minicup som startet i mellomtiden (0282)', { code: 'P0001', message: 'mini_cup_roster_locked' }, 'game_locked'],
    ['en som står i en annen ball i sluttspillet', { code: 'P0001', message: 'knockout_player_twice' }, 'knockout_player_twice'],
  ])('%s → %o → %s, ingen notify', async (_label, error, reason) => {
    const { result } = await invite([gameRow(), { data: null, error }]);

    expect(result).toEqual({ ok: false, reason });
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
  });

  it('another organiser\'s guest → invite_not_allowed, no write (0251)', async () => {
    // Sharing a round makes the guest eligible; whose guest it is decides.
    foreignGuestIdsMock.mockResolvedValueOnce(new Set<string>([RECIPIENT_ID]));

    const { result, client } = await invite([gameRow()]);

    expect(foreignGuestIdsMock).toHaveBeenLastCalledWith(INVITER_ID, [RECIPIENT_ID]);
    expect(result).toEqual({ ok: false, reason: 'invite_not_allowed' });
    expect(client.__fromCalls.some((c) => c.method === 'insert')).toBe(false);
  });

  it('a failed guest lookup refuses (0251)', async () => {
    foreignGuestIdsMock.mockRejectedValueOnce(new Error('boom'));

    const { result, client } = await invite([gameRow()]);

    expect(result).toEqual({ ok: false, reason: 'invite_not_allowed' });
    expect(client.__fromCalls.some((c) => c.method === 'insert')).toBe(false);
  });

  it('utenfor venne-/klubb-scopet → invite_not_allowed, ingen skriving', async () => {
    // ⚠️ På rute-stien er denne sjekken den ENESTE håndhevelsen: under
    // service-role no-op-er 0115-triggeren.
    inviteEligibleIdsMock.mockResolvedValueOnce(new Set<string>());

    const { result, client } = await invite([gameRow()]);

    expect(result).toEqual({ ok: false, reason: 'invite_not_allowed' });
    expect(client.__fromCalls.some((c) => c.method === 'insert')).toBe(false);
  });

  it('admin er unntatt scopingen og spør aldri resolveren', async () => {
    inviteEligibleIdsMock.mockResolvedValueOnce(new Set<string>());

    const { result } = await invite([gameRow(), { data: null, error: null }], {
      isAdmin: true,
    });

    expect(result).toEqual({ ok: true, kind: 'added', email: 'ny@example.com' });
    expect(inviteEligibleIdsMock).not.toHaveBeenCalled();
    // An admin knows every account: no co-player lookup either.
    expect(coPlayerIdsMock).not.toHaveBeenCalled();
  });
});

describe('ukjent adresse', () => {
  it('ny invitasjon → rad + mail, og utfallet er sent', async () => {
    const { result, client } = await invite([
      gameRow(),
      { data: null, error: null }, // ingen åpen invitasjon
      { data: { id: 'invitation-1' }, error: null },
    ]);

    expect(result).toEqual({ ok: true, kind: 'sent', email: 'ny@example.com' });
    const insert = client.__fromCalls.find(
      (c) => c.method === 'insert' && c.table === 'invitations',
    );
    expect(insert?.args[0]).toMatchObject({
      email: 'ny@example.com',
      invited_by: INVITER_ID,
      game_id: GAME_ID,
    });
    expect(sendInviteNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'ny@example.com', invitedByName: 'Kari' }),
    );
  });

  it('uten navn faller avsenderen til rollen', async () => {
    await invite(
      [
        gameRow(),
        { data: null, error: null },
        { data: { id: 'invitation-1' }, error: null },
      ],
      { inviterName: '  ' },
    );

    // null: the mail fills «En arrangør» in the recipient's language.
    expect(sendInviteNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({ invitedByName: null }),
    );
  });

  it('insert-feil → invite_failed, og ingen mail går ut', async () => {
    const { result } = await invite([
      gameRow(),
      { data: null, error: null },
      { data: null, error: { message: 'insert failed' } },
    ]);

    expect(result).toEqual({ ok: false, reason: 'invite_failed' });
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
  });

  it('mail som kaster ruller raden tilbake på primærnøkkel → mail_failed', async () => {
    // #686/#705: uten rollback ville den foreldreløse raden kortsluttet hver
    // retry, og adressen aldri fått mailen.
    sendInviteNotificationMock.mockRejectedValueOnce(new Error('Resend 500'));

    const { result, client } = await invite([
      gameRow(),
      { data: null, error: null },
      { data: { id: 'invitation-1' }, error: null },
      { data: null, error: null }, // slettingen
    ]);

    expect(result).toEqual({ ok: false, reason: 'mail_failed' });
    const del = client.__fromCalls.find((c) => c.method === 'delete');
    expect(del?.table).toBe('invitations');
    // Siste `eq('id', …)`, ikke den første: den første er spill-oppslaget.
    const idFilters = client.__fromCalls.filter(
      (c) => c.method === 'eq' && c.args[0] === 'id',
    );
    expect(idFilters.at(-1)?.args[1]).toBe('invitation-1');
  });
});

describe('åpen invitasjon for samme adresse og runde', () => {
  const openInvite = {
    data: { id: 'invitation-1', token: 'token-1', expires_at: '2020-01-01T00:00:00.000Z' },
    error: null,
  } satisfies QueryResult;

  it('forlenger fristen FØR mailen, og lager ingen ny rad', async () => {
    // #1381/#1613: en utløpt-men-uakseptert invitasjon skal aldri produsere en
    // mail innloggings-gaten nekter.
    adminSupabaseMock = buildSupabaseMock([
      { data: null, error: null }, // adresse-oppslaget: ingen konto
      { data: [{ id: 'invitation-1' }], error: null },
    ]);

    const { result, client } = await invite([gameRow(), openInvite]);

    expect(result).toEqual({ ok: true, kind: 'sent', email: 'ny@example.com' });
    // Ingen ny rad: bruker-klienten skrev ingenting.
    expect(client.__fromCalls.some((c) => c.method === 'insert')).toBe(false);
    const update = adminSupabaseMock.__fromCalls.find((c) => c.method === 'update');
    const freshExpiry = (update?.args[0] as { expires_at: string }).expires_at;
    expect(new Date(freshExpiry).getTime()).toBeGreaterThan(Date.now());
    // Rekkefølgen er poenget: mailen bærer den NYE fristen.
    expect(sendInviteNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({ inviteToken: 'token-1', expiresAt: freshExpiry }),
    );
    expect(adminSupabaseMock.from.mock.invocationCallOrder.at(-1)).toBeLessThan(
      sendInviteNotificationMock.mock.invocationCallOrder[0]!,
    );
  });

  it('en ikke-admin finner bare sine egne åpne invitasjoner (#2358)', async () => {
    // RLS gir arrangøren bare radene hen selv har sendt («invitations creator
    // game-invite select», 0092). Filteret står i kjernen, så appen — som
    // leser med tjenesteklienten — ikke forlenger en kapteins eller en admins
    // invitasjon.
    adminSupabaseMock = buildSupabaseMock([{ data: null, error: null }]);

    const { client } = await invite([gameRow(), { data: null, error: null }, { data: { id: 'invitation-2' }, error: null }]);

    expect(client.__fromCalls).toContainEqual({
      table: 'invitations',
      method: 'eq',
      args: ['invited_by', INVITER_ID],
    });
  });

  it('en admin finner alle åpne invitasjoner, som under RLS', async () => {
    adminSupabaseMock = buildSupabaseMock([
      { data: null, error: null },
      { data: [{ id: 'invitation-1' }], error: null },
    ]);

    const { client } = await invite([gameRow(), openInvite], { isAdmin: true });

    expect(
      client.__fromCalls.some((c) => c.method === 'eq' && c.args[0] === 'invited_by'),
    ).toBe(false);
  });

  it('0 rader på frist-forlengelsen → invite_failed, ingen mail', async () => {
    // AGENTS trap 2: `error == null` med 0 rader er en feil, ikke en suksess.
    adminSupabaseMock = buildSupabaseMock([
      { data: null, error: null },
      { data: [], error: null },
    ]);

    const { result } = await invite([gameRow(), openInvite]);

    expect(result).toEqual({ ok: false, reason: 'invite_failed' });
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
  });

  it('en mail som kaster på re-sendingen er best-effort — raden står', async () => {
    adminSupabaseMock = buildSupabaseMock([
      { data: null, error: null },
      { data: [{ id: 'invitation-1' }], error: null },
    ]);
    sendInviteNotificationMock.mockRejectedValueOnce(new Error('Resend 500'));

    const { result, client } = await invite([gameRow(), openInvite]);

    expect(result).toEqual({ ok: true, kind: 'sent', email: 'ny@example.com' });
    expect(client.__fromCalls.some((c) => c.method === 'delete')).toBe(false);
  });
});

/**
 * #2445 (orkestratorens avgjørelse 03.10): et utkast holder e-posten. Raden
 * lages eller får ny frist som før, men mailen går ut først når spillet
 * publiseres (`sendHeldGameInvites`). Et publisert spill sender med en gang.
 */
describe('`once`: the addresses of a new round, sent again by a second try', () => {
  const taken = { data: null, error: { code: '23505', message: 'duplicate key' } };
  const idOf = (client: ReturnType<typeof buildSupabaseMock>) =>
    (client.__fromCalls.find((c) => c.method === 'insert' && c.table === 'invitations')?.args[0] as { id?: string }).id;

  it('an invitation that is there gets no second mail and no new deadline', async () => {
    const { result } = await invite(
      [gameRow(), { data: { id: 'invitation-1', token: 't', expires_at: '2027-05-01T00:00:00Z' }, error: null }],
      { once: true },
    );
    expect(result).toEqual({ ok: true, kind: 'sent', email: 'ny@example.com' });
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
    expect(adminSupabaseMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
  });

  it('two tries at once write the same row, and the one that came last sends nothing', async () => {
    const first = await invite([gameRow(), { data: null, error: null }, { data: { id: 'x' }, error: null }], { once: true });
    expect(sendInviteNotificationMock).toHaveBeenCalledTimes(1);
    const second = await invite([gameRow(), { data: null, error: null }, taken], { once: true });
    expect(second.result).toEqual({ ok: true, kind: 'sent', email: 'ny@example.com' });
    expect(sendInviteNotificationMock).toHaveBeenCalledTimes(1);
    expect(idOf(second.client)).toBe(idOf(first.client));
    expect(idOf(first.client)).toMatch(/^[0-9a-f-]{36}$/);
    // Without `once` the row gets an id of its own, and a clash is a failure.
    const other = await invite([gameRow(), { data: null, error: null }, taken]);
    expect(other.result).toEqual({ ok: false, reason: 'invite_failed' });
    expect(idOf(other.client)).toBeUndefined();
  });

  const count = (n: number) => ({ data: null, error: null, count: n }) as QueryResult;
  const account = { data: { id: RECIPIENT_ID }, error: null };
  const nobody = { data: null, error: null };
  const joined = (client: ReturnType<typeof buildSupabaseMock>) =>
    client.__fromCalls.some((c) => c.method === 'insert' && c.table === 'game_players');

  it('a known player is told once', async () => {
    adminSupabaseMock = buildSupabaseMock([account, count(0), count(0), count(0)]);
    const { client } = await invite([gameRow(), nobody], { once: true });
    expect(joined(client)).toBe(true);
    expect(notifyInvitedToGameMock).toHaveBeenCalledWith(expect.objectContaining({ once: true }));
  });

  it.each([
    ['was told', [count(0), count(0), count(1)]],
    ['was invited before the account was made', [count(1), count(0), count(0)]],
  ])('a known player who %s and has left the round is not put back', async (_label, reached) => {
    adminSupabaseMock = buildSupabaseMock([account, ...reached]);
    const { client, result } = await invite([gameRow(), nobody], { once: true });
    expect(result).toEqual({ ok: true, kind: 'added', email: 'ny@example.com' });
    expect(joined(client)).toBe(false);
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
    const asked = (table: string) =>
      adminSupabaseMock.__fromCalls.filter((c) => c.table === table && c.method !== 'select').map((c) => [c.method, ...c.args]);
    // Any invitation to the address, accepted or not.
    expect(asked('invitations')).toEqual([['eq', 'game_id', GAME_ID], ['filter', 'email', 'imatch', expect.any(String)]]);
    // Any notification of this round, not of one that was deleted.
    expect(asked('notifications')).toEqual([
      ['eq', 'kind', 'invite'], ['eq', 'user_id', RECIPIENT_ID], ['eq', 'payload->>game_id', GAME_ID], ['gte', 'created_at', MADE],
    ]);
  });

  it('when it cannot be read who has been told, nobody is put in or told', async () => {
    adminSupabaseMock = buildSupabaseMock([account, count(0), count(0), { data: null, error: { message: 'down' } }]);
    await expect(invite([gameRow(), nobody], { once: true })).rejects.toBeTruthy();
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
  });

  it.each([
    ['a known player', account, [count(0), count(1), count(0)], [count(0), count(0), count(0)]],
    ['an unknown address', nobody, [count(1)], [count(0)]],
  ])('the round is full because the first try filled it: %s who is in is no failure', async (_label, who, reached, not) => {
    const game = gameRow({ game_mode: 'best_ball' });
    adminSupabaseMock = buildSupabaseMock([who, ...reached]);
    expect((await invite([game, count(40)], { once: true })).result).toMatchObject({ ok: true });
    adminSupabaseMock = buildSupabaseMock([who, ...not]);
    expect((await invite([game, count(40)], { once: true })).result).toEqual({ ok: false, reason: 'game_full' });
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
  });
});

describe('et utkast holder e-posten (#2445)', () => {
  const openInvite = {
    data: { id: 'invitation-1', token: 'token-1', expires_at: '2020-01-01T00:00:00.000Z' },
    error: null,
  } satisfies QueryResult;

  it.each([
    { branch: 'ny adresse', status: 'draft', kind: 'held', mails: 0 },
    { branch: 'ny adresse', status: 'scheduled', kind: 'sent', mails: 1 },
    { branch: 'åpen invitasjon', status: 'draft', kind: 'held', mails: 0 },
    { branch: 'åpen invitasjon', status: 'scheduled', kind: 'sent', mails: 1 },
  ])('$branch på $status → $kind, $mails mail', async ({ branch, status, kind, mails }) => {
    let client: ReturnType<typeof buildSupabaseMock>;
    let result: Awaited<ReturnType<typeof inviteEmailToGameCore>>;
    if (branch === 'ny adresse') {
      ({ result, client } = await invite([
        gameRow({ status }),
        { data: null, error: null }, // ingen åpen invitasjon
        { data: { id: 'invitation-1' }, error: null },
      ]));
      // Raden lages uansett: den er køen publiseringen sender fra.
      expect(
        client.__fromCalls.some((c) => c.table === 'invitations' && c.method === 'insert'),
      ).toBe(true);
    } else {
      adminSupabaseMock = buildSupabaseMock([
        { data: null, error: null }, // adresse-oppslaget: ingen konto
        { data: [{ id: 'invitation-1' }], error: null },
      ]);
      ({ result, client } = await invite([gameRow({ status }), openInvite]));
      // Fristen forlenges uansett, slik «inviter igjen» alltid har gjort.
      expect(
        adminSupabaseMock.__fromCalls.some(
          (c) => c.table === 'invitations' && c.method === 'update',
        ),
      ).toBe(true);
    }

    expect(result).toEqual({ ok: true, kind, email: 'ny@example.com' });
    expect(sendInviteNotificationMock).toHaveBeenCalledTimes(mails);
    // Ingen rollback: raden står.
    expect(client.__fromCalls.some((c) => c.method === 'delete')).toBe(false);
    expect(revalidateTag).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it('åpen invitasjon på et utkast der forlengelsen treffer 0 rader → invite_failed, ingen mail', async () => {
    adminSupabaseMock = buildSupabaseMock([
      { data: null, error: null },
      { data: [], error: null },
    ]);

    const { result } = await invite([gameRow({ status: 'draft' }), openInvite]);

    expect(result).toEqual({ ok: false, reason: 'invite_failed' });
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
  });
});

/**
 * #2215: picker-add som kjerne. Webbens `addExistingPlayerToGame` og appens
 * `POST /api/games/[id]/players/[userId]` kaller begge hit, så grenene bevises
 * her én gang. `inviteToGameActions.test.ts` beviser webbens query-koder, og
 * rute-testen beviser porten.
 */
describe('addExistingPlayerToGameCore', () => {
  // `vi.clearAllMocks()` tømmer ikke `mockResolvedValueOnce`-køen, og en
  // admin-test lenger opp legger et tomt sett resolveren aldri spør om. Uten
  // denne nullstillingen arver første ikke-admin-kall her det settet.
  beforeEach(() => {
    inviteEligibleIdsMock.mockReset();
    inviteEligibleIdsMock.mockImplementation(async () => new Set([RECIPIENT_ID]));
  });

  async function add(
    queue: QueryResult[],
    overrides: Partial<Parameters<typeof addExistingPlayerToGameCore>[0]> = {},
    mockOpts: Parameters<typeof buildSupabaseMock>[2] = {},
  ) {
    const client = buildSupabaseMock(queue, {}, mockOpts);
    const result = await addExistingPlayerToGameCore({
      client: client as unknown as SupabaseClient<Database>,
      gameId: GAME_ID,
      inviterUserId: INVITER_ID,
      isAdmin: false,
      recipientUserId: RECIPIENT_ID,
      ...overrides,
    });
    return { result, client };
  }

  const inserts = (client: ReturnType<typeof buildSupabaseMock>) =>
    client.__fromCalls.filter((c) => c.method === 'insert');

  it('ukjent spill-id → not_found, ingen skriving', async () => {
    const { result, client } = await add([{ data: null, error: null }], {}, {
      strictSingle: true,
    });

    expect(result).toEqual({ ok: false, reason: 'not_found' });
    expect(inserts(client)).toEqual([]);
  });

  it.each([{ is_round_card: true }, { source_game_id: 'card-1' }])('a cup group\'s scorecard or a match on it (%o) → cup_roster_locked, nothing written (#3174)', async (links) => {
    const { result, client } = await add([gameRow(links)]);
    expect(result).toEqual({ ok: false, reason: 'cup_roster_locked' });
    expect(inserts(client)).toEqual([]);
  });

  it.each(['active', 'finished'])(
    'status %s → game_locked, ingen skriving og ingen notify',
    async (status) => {
      const { result, client } = await add([gameRow({ status })]);

      expect(result).toEqual({ ok: false, reason: 'game_locked' });
      expect(inserts(client)).toEqual([]);
      expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
    },
  );

  it('utenfor venne-/klubb-scopet → invite_not_allowed, FØR plassen telles', async () => {
    // ⚠️ På rute-stien er denne sjekken den ENESTE håndhevelsen (0115-triggeren
    // no-op-er under service-role). Rekkefølgen er webbens: porten før taket,
    // så en full runde og en fremmed mottaker gir invite_not_allowed.
    inviteEligibleIdsMock.mockResolvedValueOnce(new Set<string>());

    const { result, client } = await add([
      gameRow({ game_mode: 'best_ball', group_id: 'klubb-1' }),
      { data: null, error: null, count: 40 },
    ]);

    expect(result).toEqual({ ok: false, reason: 'invite_not_allowed' });
    expect(inviteEligibleIdsMock).toHaveBeenCalledWith(INVITER_ID, 'klubb-1');
    expect(client.__fromCalls.filter((c) => c.table === 'game_players')).toEqual([]);
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
  });

  it('format-taket er nådd → game_full, ingen skriving', async () => {
    const { result, client } = await add([
      gameRow({ game_mode: 'best_ball' }),
      // `organizerPlayerCap('best_ball')` er 40 (#2148).
      { data: null, error: null, count: 40 },
    ]);

    expect(result).toEqual({ ok: false, reason: 'game_full' });
    expect(inserts(client)).toEqual([]);
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
  });

  it('ny rad → alreadyOnRoster false, invite-varsel og tømt cache', async () => {
    const { result, client } = await add([
      gameRow(),
      { data: null, error: null }, // insert i game_players
    ]);

    expect(result).toEqual({ ok: true, alreadyOnRoster: false });
    expect(inserts(client)).toHaveLength(1);
    expect(inserts(client)[0]).toMatchObject({
      table: 'game_players',
      args: [{ game_id: GAME_ID, user_id: RECIPIENT_ID, accepted_at: null }],
    });
    expect(notifyInvitedToGameMock).toHaveBeenCalledExactlyOnceWith({
      recipientUserId: RECIPIENT_ID,
      gameId: GAME_ID,
      inviterUserId: INVITER_ID,
    });
    expect(revalidateTag).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it('allerede på rosteret (23505) → alreadyOnRoster true, INGEN ny notify', async () => {
    const { result } = await add([
      gameRow(),
      { data: null, error: { code: '23505', message: 'duplicate key value' } },
    ]);

    expect(result).toEqual({ ok: true, alreadyOnRoster: true });
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
    // Cachen tømmes likevel: en kappløps-duplikat betyr at noen nettopp skrev.
    expect(revalidateTag).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it.each([
    ['en ekte insert-feil', { code: '42501', message: 'permission denied' }, 'db_players'],
    ['en minicup som startet i mellomtiden (0282)', { code: 'P0001', message: 'mini_cup_roster_locked' }, 'game_locked'],
    ['en som står i en annen ball i sluttspillet', { code: 'P0001', message: 'knockout_player_twice' }, 'knockout_player_twice'],
  ])('%s → %o → %s, ingen notify', async (_label, error, reason) => {
    const { result } = await add([gameRow(), { data: null, error }]);

    expect(result).toEqual({ ok: false, reason });
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('seg selv: raden skrives, men ingen notify og ingen venne-sjekk', async () => {
    const { result } = await add(
      [gameRow(), { data: null, error: null }],
      { recipientUserId: INVITER_ID },
    );

    expect(result).toEqual({ ok: true, alreadyOnRoster: false });
    expect(inviteEligibleIdsMock).not.toHaveBeenCalled();
    expect(notifyInvitedToGameMock).not.toHaveBeenCalled();
  });

  it('admin er unntatt venne-porten og spør aldri resolveren', async () => {
    inviteEligibleIdsMock.mockResolvedValueOnce(new Set<string>());

    const { result } = await add([gameRow(), { data: null, error: null }], {
      isAdmin: true,
    });

    expect(result).toEqual({ ok: true, alreadyOnRoster: false });
    expect(inviteEligibleIdsMock).not.toHaveBeenCalled();
  });
});

describe('an address of someone with a block (#3019)', () => {
  it('writes nothing, sends nothing, and answers like a sent invitation', async () => {
    blockedPairIds = new Set([RECIPIENT_ID]);
    // The account is no co-player (no shared round left), so it is not known;
    // the service role's lookup finds the account.
    coPlayerIdsMock.mockResolvedValueOnce([]);
    adminSupabaseMock = buildSupabaseMock([
      { data: { id: RECIPIENT_ID }, error: null }, // findKnownUserByEmail: the account
      { data: { id: RECIPIENT_ID }, error: null }, // isBlockedAddress: the same account
    ]);
    const { result, client } = await invite([gameRow()]);
    expect(result).toEqual({ ok: true, kind: 'sent', email: 'ny@example.com' });
    expect(client.__fromCalls.some((c) => c.table === 'invitations')).toBe(false);
    expect(sendInviteNotificationMock).not.toHaveBeenCalled();
  });
});
