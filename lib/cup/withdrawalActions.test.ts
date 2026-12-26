import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';

/**
 * #1814 — trekk underveis i en cup. Konvoluttregelen selv (halvert / walkover /
 * fourball-unntaket) er uttømmende dekket av `cupWithdrawalOutcome.test.ts`;
 * denne suiten dekker det som BARE finnes i handlingene: at riktig rader
 * skrives, at aktive og ferdige kamper aldri røres, at fourball-valget lander i
 * `mode_config`, at angre kun nuller de ikke-startede, og at gatene avviser
 * feil cup-status og ikke-deltakere.
 *
 * Mock-rigg speilet fra `actions.test.ts`: gaten leser `tournaments.group_id`
 * på admin-klienten og rollen på request-klienten, deretter er alt admin.
 */

const redirectMock = makeRedirectMock();
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
}));
vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
}));
vi.mock('@/lib/i18n/revalidateLocalePath', () => ({
  revalidatePath: vi.fn(),
}));

const startDerivedGames = vi.fn();
vi.mock('@/lib/games/syncDerivedGamesStatus', () => ({
  startDerivedGames: (...args: unknown[]) => startDerivedGames(...args),
}));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));

let adminMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock,
}));

const CUP = 'cup-1';
const PLAYER = 'p1';
const ADMIN = 'admin-1';

/** Gatens to lesninger for en frittstående cup med en global admin. */
const gateGroupIdNull = { data: { group_id: null }, error: null };
/** Cup-status-lesninga `setFourballWithdrawalChoice` gjør rett etter gaten. */
const cupActive = { data: { id: CUP, status: 'active' }, error: null };
const cupAdminUser = {
  data: { is_admin: true, email: 'a@x.no', name: 'Admin' },
  error: null,
};

function setUser(id: string) {
  (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { user: { id, email: `${id}@x.no` } },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  supabaseMock = buildSupabaseMock([cupAdminUser]);
  setUser(ADMIN);
});

function game(
  id: string,
  status: 'draft' | 'scheduled' | 'active' | 'finished',
  game_mode = 'singles_matchplay',
  mode_config: unknown = { kind: game_mode, team_size: 1, teams_count: 2 },
) {
  return { id, status, game_mode, mode_config, created_at: `2026-09-0${id.at(-1)}` };
}

function playerRow(game_id: string, withdrawn_at: string | null = null) {
  return { game_id, withdrawn_at };
}

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

/** Handlingenes tre faste lesninger: gate → games → spillerens rader. */
function reads(opts: {
  status?: 'draft' | 'active' | 'finished';
  games?: unknown[];
  rows?: unknown[];
}) {
  return [
    { data: { id: CUP, status: opts.status ?? 'active', group_id: null }, error: null },
    { data: opts.games ?? [], error: null },
    { data: opts.rows ?? [], error: null },
  ];
}

function updates(table: string) {
  return adminMock.__fromCalls.filter(
    (c) => c.table === table && c.method === 'update',
  );
}

describe('withdrawCupPlayer — hvilke kamper som flagges (#1814)', () => {
  it('flagger ALLE ikke-startede kamper og ingen aktive eller ferdige', async () => {
    adminMock = buildSupabaseMock([
      // Gaten leser først group_id på admin-klienten.
      gateGroupIdNull,
      ...reads({
        games: [
          game('g1', 'finished'),
          game('g2', 'active'),
          game('g3', 'scheduled'),
          game('g4', 'draft'),
        ],
        rows: [
          playerRow('g1'),
          playerRow('g2'),
          playerRow('g3'),
          playerRow('g4'),
        ],
      }),
      { data: [{ user_id: PLAYER }], error: null }, // flagg g3
      { data: [{ user_id: PLAYER }], error: null }, // flagg g4
      {
        data: [
          { id: 'g3', status: 'scheduled' },
          { id: 'g4', status: 'draft' },
        ],
        error: null,
      }, // TOCTOU-re-lesing
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    const err = await withdrawCupPlayer(
      form({ tournament_id: CUP, user_id: PLAYER }),
    ).catch((e) => e);

    expect(err, 'suksess redirecter (kaster)').toBeInstanceOf(RedirectError);
    expect((err as RedirectError).url).toBe(`/admin/cup/${CUP}?status=player_withdrawn`);

    const rowWrites = updates('game_players');
    expect(rowWrites).toHaveLength(2);
    for (const call of rowWrites) {
      const payload = call.args[0] as Record<string, unknown>;
      expect(Object.keys(payload).sort()).toEqual([
        'withdrawn_at',
        'withdrawn_by_user_id',
      ]);
      expect(payload.withdrawn_by_user_id).toBe(ADMIN);
      expect(typeof payload.withdrawn_at).toBe('string');
    }
    // Ingen mode_config-skriving uten fourball-valg.
    expect(updates('games')).toHaveLength(0);
  });

  it('skriver trekket på rundekortet også, sammen med kampene som leser det (#3174)', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [
          { ...game('g1', 'scheduled', 'solo_strokeplay'), is_round_card: true },
          game('g2', 'scheduled'),
        ],
        rows: [playerRow('g1'), playerRow('g2')],
      }),
      { data: [{ user_id: PLAYER }], error: null },
      { data: [{ user_id: PLAYER }], error: null },
      { data: [{ id: 'g1', status: 'scheduled' }, { id: 'g2', status: 'scheduled' }], error: null },
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    await withdrawCupPlayer(form({ tournament_id: CUP, user_id: PLAYER })).catch(() => {});

    expect(updates('game_players')).toHaveLength(2);
  });

  it('et rundekort alene er ingen kamp å trekke seg fra (#3174)', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [
          { ...game('g1', 'scheduled', 'solo_strokeplay'), is_round_card: true },
          game('g2', 'finished'),
        ],
        rows: [playerRow('g1'), playerRow('g2')],
      }),
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    expect(
      await withdrawCupPlayer(form({ tournament_id: CUP, user_id: PLAYER })),
    ).toEqual({ error: 'no_pending_matches' });
    expect(updates('game_players')).toHaveLength(0);
  });

  it('hopper over en kamp som rakk å starte mellom lesing og skriving, og nuller den', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [game('g1', 'scheduled'), game('g2', 'scheduled')],
        rows: [playerRow('g1'), playerRow('g2')],
      }),
      { data: [{ user_id: PLAYER }], error: null },
      { data: [{ user_id: PLAYER }], error: null },
      {
        data: [
          { id: 'g1', status: 'scheduled' },
          { id: 'g2', status: 'active' }, // cron rakk å starte den
        ],
        error: null,
      },
      { data: null, error: null }, // kompenserende nulling av g2
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    const err = await withdrawCupPlayer(
      form({ tournament_id: CUP, user_id: PLAYER }),
    ).catch((e) => e);

    // Resten står — kun den ene kampen rulles tilbake.
    expect((err as RedirectError).url).toBe(
      `/admin/cup/${CUP}?status=player_withdrawn_partial`,
    );
    const rowWrites = updates('game_players');
    expect(rowWrites).toHaveLength(3);
    expect(rowWrites[2].args[0]).toEqual({
      withdrawn_at: null,
      withdrawn_by_user_id: null,
    });
  });

  it('nuller også withdrawal_play_on når kampen rakk å starte (kompensering)', async () => {
    const config = { kind: 'fourball_matchplay', team_size: 2, teams_count: 2 };
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [game('g1', 'scheduled', 'fourball_matchplay', config)],
        rows: [playerRow('g1')],
      }),
      { data: [{ user_id: PLAYER }], error: null }, // flagg raden
      { data: [{ id: 'g1' }], error: null }, // skriv withdrawal_play_on
      { data: [{ id: 'g1', status: 'active' }], error: null }, // cron rakk å starte
      { data: null, error: null }, // kompenserende nulling av raden
      { data: null, error: null }, // kompenserende fjerning av flagget
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    await withdrawCupPlayer(
      form({
        tournament_id: CUP,
        user_id: PLAYER,
        play_on_game_ids: 'g1',
        play_on_offered_game_ids: 'g1',
      }),
    ).catch(() => {});

    const gameWrites = updates('games');
    expect(gameWrites).toHaveLength(2);
    // Siste skriving legger kampen tilbake slik den sto: uten flagget hadde en
    // fulltallig fourball startet 1 mot 2.
    expect(gameWrites[1].args[0]).toEqual({ mode_config: config });
  });

  // Den avkryssede kampen får `true`, den uavkryssede en EKSPLISITT `false` —
  // ikke fravær. Arrangøren så avkrysningen og lot den stå: det er svaret
  // «etter regelen», og venter-banneret på cup-styringen skal slutte å mase.
  // Uten dette var banneret umulig å besvare med regelen.
  it('skriver arrangørens svar på HVER fourball — true på avkrysset, false på resten', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [
          game('g1', 'scheduled', 'fourball_matchplay', {
            kind: 'fourball_matchplay',
            team_size: 2,
            teams_count: 2,
            allowance_pct: 90,
          }),
          game('g2', 'scheduled', 'fourball_matchplay', {
            kind: 'fourball_matchplay',
            team_size: 2,
            teams_count: 2,
          }),
        ],
        rows: [playerRow('g1'), playerRow('g2')],
      }),
      { data: [{ user_id: PLAYER }], error: null }, // flagg g1
      { data: [{ id: 'g1' }], error: null }, // mode_config g1
      { data: [{ user_id: PLAYER }], error: null }, // flagg g2
      { data: [{ id: 'g2' }], error: null }, // mode_config g2
      {
        data: [
          { id: 'g1', status: 'scheduled' },
          { id: 'g2', status: 'scheduled' },
        ],
        error: null,
      },
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    await withdrawCupPlayer(
      form({
        tournament_id: CUP,
        user_id: PLAYER,
        play_on_game_ids: 'g1',
        play_on_offered_game_ids: 'g1,g2',
      }),
    ).catch(() => {});

    const configWrites = updates('games');
    expect(configWrites).toHaveLength(2);
    // Merge, aldri erstatt: allowance_pct og kind må overleve.
    expect(configWrites[0].args[0]).toEqual({
      mode_config: {
        kind: 'fourball_matchplay',
        team_size: 2,
        teams_count: 2,
        allowance_pct: 90,
        withdrawal_play_on: true,
      },
    });
    expect(configWrites[1].args[0]).toEqual({
      mode_config: {
        kind: 'fourball_matchplay',
        team_size: 2,
        teams_count: 2,
        withdrawal_play_on: false,
      },
    });
  });

  // Den siste makkeren på siden trekker seg òg: da har spilleren ingen aktiv
  // makker igjen, skjemaet viser ingen avkrysning, og et blindt `false` ville
  // overskrevet arrangørens registrerte «makkeren spiller alene» fra det
  // første trekket. Ingen boks = intet svar.
  it('rører ikke mode_config på en fourball skjemaet ikke tilbød noe valg for', async () => {
    const stored = {
      kind: 'fourball_matchplay',
      team_size: 2,
      teams_count: 2,
      withdrawal_play_on: true,
    };
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [game('g1', 'scheduled', 'fourball_matchplay', stored)],
        rows: [playerRow('g1')],
      }),
      { data: [{ user_id: PLAYER }], error: null }, // flagg raden
      { data: [{ id: 'g1', status: 'scheduled' }], error: null }, // TOCTOU-re-lesing
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    await withdrawCupPlayer(
      form({ tournament_id: CUP, user_id: PLAYER }),
    ).catch(() => {});

    expect(updates('games')).toHaveLength(0);
  });

  // Et krysset felt for en kamp skjemaet ikke tilbød, teller ikke.
  it('ser bort fra et avkrysset valg som ikke sto på skjemaets liste', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [
          game('g1', 'scheduled', 'fourball_matchplay', {
            kind: 'fourball_matchplay',
            team_size: 2,
            teams_count: 2,
          }),
        ],
        rows: [playerRow('g1')],
      }),
      { data: [{ user_id: PLAYER }], error: null },
      { data: [{ id: 'g1', status: 'scheduled' }], error: null },
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    await withdrawCupPlayer(
      form({
        tournament_id: CUP,
        user_id: PLAYER,
        play_on_game_ids: 'g1',
        play_on_offered_game_ids: '',
      }),
    ).catch(() => {});

    expect(updates('games')).toHaveLength(0);
  });

  // Verken `true` eller den eksplisitte `false`-en: modusen deler ball, så det
  // finnes ikke noe valg å registrere (E4).
  it('rører ikke mode_config på en modus som ikke har alene-varianten', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [game('g1', 'scheduled', 'foursomes_matchplay')],
        rows: [playerRow('g1')],
      }),
      { data: [{ user_id: PLAYER }], error: null },
      { data: [{ id: 'g1', status: 'scheduled' }], error: null },
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    await withdrawCupPlayer(
      form({ tournament_id: CUP, user_id: PLAYER, play_on_game_ids: 'g1' }),
    ).catch(() => {});

    expect(updates('games')).toHaveLength(0);
  });
});

describe('withdrawCupPlayer — gatene (#1814)', () => {
  it.each(['draft', 'finished'] as const)(
    'cup-status %s → wrong_status, ingen skriving',
    async (status) => {
      adminMock = buildSupabaseMock([gateGroupIdNull, ...reads({ status })]);

      const { withdrawCupPlayer } = await import('./withdrawalActions');
      expect(
        await withdrawCupPlayer(form({ tournament_id: CUP, user_id: PLAYER })),
      ).toEqual({ error: 'wrong_status' });
      expect(updates('game_players')).toHaveLength(0);
      expect(redirectMock).not.toHaveBeenCalled();
    },
  );

  it('spiller uten rader i cupen → not_participant', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({ games: [game('g1', 'scheduled')], rows: [] }),
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    expect(
      await withdrawCupPlayer(form({ tournament_id: CUP, user_id: PLAYER })),
    ).toEqual({ error: 'not_participant' });
  });

  it('kun aktive/ferdige kamper igjen → no_pending_matches, ingen skriving', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [game('g1', 'active'), game('g2', 'finished')],
        rows: [playerRow('g1'), playerRow('g2')],
      }),
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    expect(
      await withdrawCupPlayer(form({ tournament_id: CUP, user_id: PLAYER })),
    ).toEqual({ error: 'no_pending_matches' });
    expect(updates('game_players')).toHaveLength(0);
  });

  it('alt trukket fra før → no_pending_matches (idempotent, ingen dobbel-skriving)', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [game('g1', 'scheduled')],
        rows: [playerRow('g1', '2026-09-09T20:00:00.000Z')],
      }),
    ]);

    const { withdrawCupPlayer } = await import('./withdrawalActions');
    expect(
      await withdrawCupPlayer(form({ tournament_id: CUP, user_id: PLAYER })),
    ).toEqual({ error: 'no_pending_matches' });
  });
});

describe('withdrawSelfFromCup (#1814)', () => {
  it('skriver seg selv som withdrawn_by og lander på cup-siden', async () => {
    supabaseMock = buildSupabaseMock([]);
    setUser(PLAYER);
    adminMock = buildSupabaseMock([
      ...reads({ games: [game('g1', 'scheduled')], rows: [playerRow('g1')] }),
      { data: [{ user_id: PLAYER }], error: null },
      { data: [{ id: 'g1', status: 'scheduled' }], error: null },
    ]);

    const { withdrawSelfFromCup } = await import('./withdrawalActions');
    const err = await withdrawSelfFromCup(form({ tournament_id: CUP })).catch((e) => e);

    expect((err as RedirectError).url).toBe(`/cup/${CUP}?status=withdrawn`);
    expect(updates('game_players')[0].args[0]).toMatchObject({
      withdrawn_by_user_id: PLAYER,
    });
  });

  it('setter aldri fourball-valget — det er arrangørens (E4)', async () => {
    supabaseMock = buildSupabaseMock([]);
    setUser(PLAYER);
    adminMock = buildSupabaseMock([
      ...reads({
        games: [game('g1', 'scheduled', 'fourball_matchplay')],
        rows: [playerRow('g1')],
      }),
      { data: [{ user_id: PLAYER }], error: null },
      { data: [{ id: 'g1', status: 'scheduled' }], error: null },
    ]);

    const { withdrawSelfFromCup } = await import('./withdrawalActions');
    await withdrawSelfFromCup(form({ tournament_id: CUP })).catch(() => {});
    expect(updates('games')).toHaveLength(0);
  });

  it('utlogget → not_authed uten å røre DB-en', async () => {
    supabaseMock = buildSupabaseMock([]);
    (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { user: null },
    });
    adminMock = buildSupabaseMock([]);

    const { withdrawSelfFromCup } = await import('./withdrawalActions');
    expect(await withdrawSelfFromCup(form({ tournament_id: CUP }))).toEqual({
      error: 'not_authed',
    });
    expect(adminMock.__fromCalls).toHaveLength(0);
  });
});

describe('undoCupWithdrawal (#1814)', () => {
  it('nuller KUN de ikke-startede kampene og fjerner play-on-flagget der', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [
          game('g1', 'active'),
          game('g2', 'scheduled', 'fourball_matchplay', {
            kind: 'fourball_matchplay',
            team_size: 2,
            teams_count: 2,
            withdrawal_play_on: true,
          }),
        ],
        rows: [
          playerRow('g1', '2026-09-09T20:00:00.000Z'),
          playerRow('g2', '2026-09-09T20:00:00.000Z'),
        ],
      }),
      { data: [], error: null }, // ingen andre trukne rader i g2
      { data: [{ user_id: PLAYER }], error: null }, // nulling g2
      { data: [{ id: 'g2' }], error: null }, // mode_config g2
    ]);

    const { undoCupWithdrawal } = await import('./withdrawalActions');
    const err = await undoCupWithdrawal(
      form({ tournament_id: CUP, user_id: PLAYER }),
    ).catch((e) => e);

    expect((err as RedirectError).url).toBe(
      `/admin/cup/${CUP}?status=withdrawal_undone`,
    );
    const rowWrites = updates('game_players');
    expect(rowWrites).toHaveLength(1);
    expect(rowWrites[0].args[0]).toEqual({
      withdrawn_at: null,
      withdrawn_by_user_id: null,
    });
    // Flagget forsvinner helt, resten av mode_config står.
    expect(updates('games')[0].args[0]).toEqual({
      mode_config: {
        kind: 'fourball_matchplay',
        team_size: 2,
        teams_count: 2,
      },
    });
  });

  // En fourball der begge lag mistet en spiller: kommer den ene tilbake, står
  // makkeren på den andre siden fortsatt alene, og arrangørens svar gjelder.
  it('lar play-on-valget stå når en annen spiller fortsatt er trukket', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [
          game('g1', 'scheduled', 'fourball_matchplay', {
            kind: 'fourball_matchplay',
            team_size: 2,
            teams_count: 2,
            withdrawal_play_on: true,
          }),
        ],
        rows: [playerRow('g1', '2026-09-09T20:00:00.000Z')],
      }),
      { data: [{ game_id: 'g1' }], error: null }, // en annen står fortsatt trukket
      { data: [{ user_id: PLAYER }], error: null }, // nulling g1
    ]);

    const { undoCupWithdrawal } = await import('./withdrawalActions');
    await undoCupWithdrawal(form({ tournament_id: CUP, user_id: PLAYER })).catch(
      () => {},
    );

    expect(updates('game_players')).toHaveLength(1);
    expect(updates('games')).toHaveLength(0);
    expect(startDerivedGames).not.toHaveBeenCalled();
  });

  // #3174: gruppa er ute og går når spilleren likevel dukker opp. Uten raden på
  // rundekortet kunne ingen ført slag for hen, og kampene ville aldri blitt avgjort.
  it('setter spilleren inn igjen på rundekortet som er i gang, men ikke på et annet', async () => {
    const roundCard = (id: string) => ({ ...game(id, 'active', 'solo_strokeplay'), is_round_card: true });
    const OUT = '2026-09-09T20:00:00.000Z';
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [roundCard('g1'), { ...game('g2', 'scheduled'), source_game_id: 'g1' }, roundCard('g3')],
        rows: [playerRow('g1', OUT), playerRow('g2', OUT), playerRow('g3', OUT)],
      }),
      { data: [], error: null },
      { data: [{ user_id: PLAYER }], error: null },
      { data: [{ user_id: PLAYER }], error: null },
    ]);

    const { undoCupWithdrawal } = await import('./withdrawalActions');
    await undoCupWithdrawal(form({ tournament_id: CUP, user_id: PLAYER })).catch(() => {});

    const cleared = adminMock.__fromCalls
      .filter((c) => c.table === 'game_players' && c.method === 'eq' && c.args[0] === 'game_id')
      .map((c) => c.args[1]);
    expect(cleared).toEqual(['g1', 'g2']);
    // Uten starttid på cupen tar ingen cron kampen: den må starte her, ellers
    // får den aldri handicap og regnes med 0 når runden avsluttes.
    expect(startDerivedGames.mock.calls).toEqual([[adminMock, 'g1']]);
  });

  it('starter kampene også når spilleren ikke var trukket på selve rundekortet (#3174)', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [
          { ...game('g1', 'active', 'solo_strokeplay'), is_round_card: true },
          { ...game('g2', 'scheduled'), source_game_id: 'g1' },
        ],
        rows: [playerRow('g1'), playerRow('g2', '2026-09-09T20:00:00.000Z')],
      }),
      { data: [], error: null },
      { data: [{ user_id: PLAYER }], error: null },
    ]);

    const { undoCupWithdrawal } = await import('./withdrawalActions');
    await undoCupWithdrawal(form({ tournament_id: CUP, user_id: PLAYER })).catch(() => {});

    expect(updates('game_players')).toHaveLength(1);
    expect(startDerivedGames.mock.calls.map((call) => call[1])).toEqual(['g1']);
  });

  it('en kamp på et ferdig rundekort kan ikke tas opp igjen (#3174)', async () => {
    const OUT = '2026-09-09T20:00:00.000Z';
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({
        games: [
          { ...game('g1', 'finished', 'solo_strokeplay'), is_round_card: true },
          { ...game('g2', 'scheduled'), source_game_id: 'g1' },
        ],
        rows: [playerRow('g1', OUT), playerRow('g2', OUT)],
      }),
    ]);

    const { undoCupWithdrawal } = await import('./withdrawalActions');
    expect(
      await undoCupWithdrawal(form({ tournament_id: CUP, user_id: PLAYER })),
    ).toEqual({ error: 'match_not_eligible' });
    expect(updates('game_players')).toHaveLength(0);
  });

  // Splittet cup-dag: singelen til Kari og Per startet uten best ballen da Nina
  // var trukket. Nina kommer tilbake på singelen sin og på dag 2.
  describe('best ballen den andre singelen har startet uten (#3174)', () => {
    const OUT = '2026-09-09T20:00:00.000Z';
    const best = game('g1', 'scheduled', 'best_ball');
    const left = game('g2', 'active', 'singles_matchplay', { kind: 'singles_matchplay', team_size: 1, left_round_id: 'g1' });
    const undone = async (games: unknown[], ids: string[]) => {
      adminMock = buildSupabaseMock([
        gateGroupIdNull,
        ...reads({ games, rows: ids.map((id) => playerRow(id, OUT)) }),
        { data: [], error: null },
        ...ids.map(() => ({ data: [{ user_id: PLAYER }], error: null })),
      ]);
      const { undoCupWithdrawal } = await import('./withdrawalActions');
      const answer = await undoCupWithdrawal(form({ tournament_id: CUP, user_id: PLAYER })).catch(() => 'ok');
      const cleared = adminMock.__fromCalls
        .filter((c) => c.table === 'game_players' && c.method === 'eq' && c.args[0] === 'game_id')
        .map((c) => c.args[1]);
      return { answer, cleared };
    };

    it('kvitteringen etter angringen sier at noe er avgjort', async () => {
      const mine = { ...game('g3', 'scheduled'), source_game_id: 'g1' };
      await undone([best, left, mine], ['g1', 'g3']);
      expect(redirectMock).toHaveBeenLastCalledWith(expect.stringContaining('status=withdrawal_undone_partial'));
    });

    it('et nytt trekk lar best ballen stå', async () => {
      const mine = { ...game('g3', 'scheduled'), source_game_id: 'g1' };
      adminMock = buildSupabaseMock([
        gateGroupIdNull,
        ...reads({ games: [best, left, mine], rows: [playerRow('g1'), playerRow('g3')] }),
        { data: [{ user_id: PLAYER }], error: null },
        { data: [{ id: 'g3', status: 'scheduled' }], error: null },
      ]);
      const { withdrawCupPlayer } = await import('./withdrawalActions');
      await withdrawCupPlayer(form({ tournament_id: CUP, user_id: PLAYER })).catch(() => {});
      expect(updates('game_players')).toHaveLength(1);
    });

    it.each([
      ['har startet: best ballen står, resten angres', left, ['g3', 'g4']],
      ['har ikke startet: alt angres', { ...game('g2', 'scheduled'), source_game_id: 'g1' }, ['g1', 'g3', 'g4']],
    ])('den andre singelen %s', async (_what, other, cleared) => {
      const mine = { ...game('g3', 'scheduled'), source_game_id: 'g1' };
      expect(await undone([best, other, mine, game('g4', 'scheduled')], ['g1', 'g3', 'g4'])).toEqual({ answer: 'ok', cleared });
    });

    it('er best ballen den eneste kampen igjen, er det ingenting å angre', async () => {
      expect(await undone([best, left], ['g1'])).toEqual({ answer: { error: 'match_not_eligible' }, cleared: [] });
    });
  });

  it('spiller som ikke er trukket → not_withdrawn', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      ...reads({ games: [game('g1', 'scheduled')], rows: [playerRow('g1')] }),
    ]);

    const { undoCupWithdrawal } = await import('./withdrawalActions');
    expect(
      await undoCupWithdrawal(form({ tournament_id: CUP, user_id: PLAYER })),
    ).toEqual({ error: 'not_withdrawn' });
  });
});

describe('setFourballWithdrawalChoice (#1814)', () => {
  const FOURBALL = {
    id: 'g1',
    tournament_id: CUP,
    status: 'scheduled',
    game_mode: 'fourball_matchplay',
    mode_config: { kind: 'fourball_matchplay', team_size: 2, teams_count: 2 },
  };

  it('slår på flagget for en fourball med en trukket rad og en makker igjen', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      cupActive,
      { data: FOURBALL, error: null },
      {
        data: [
          { user_id: 'a1', team_number: 1, withdrawn_at: '2026-09-09T20:00:00.000Z' },
          { user_id: 'a2', team_number: 1, withdrawn_at: null },
          { user_id: 'b1', team_number: 2, withdrawn_at: null },
          { user_id: 'b2', team_number: 2, withdrawn_at: null },
        ],
        error: null,
      },
      { data: [{ id: 'g1' }], error: null },
    ]);

    const { setFourballWithdrawalChoice } = await import('./withdrawalActions');
    const err = await setFourballWithdrawalChoice(
      form({ tournament_id: CUP, game_id: 'g1', play_on: '1' }),
    ).catch((e) => e);

    expect((err as RedirectError).url).toBe(`/admin/cup/${CUP}?status=play_on_saved`);
    expect(updates('games')[0].args[0]).toEqual({
      mode_config: {
        kind: 'fourball_matchplay',
        team_size: 2,
        teams_count: 2,
        withdrawal_play_on: true,
      },
    });
  });

  it('avviser en kamp på et ferdig rundekort: ingen er igjen til å spille den (#3174)', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      cupActive,
      { data: { ...FOURBALL, source_game_id: 'card' }, error: null },
      { data: { status: 'finished' }, error: null },
    ]);

    const { setFourballWithdrawalChoice } = await import('./withdrawalActions');
    expect(
      await setFourballWithdrawalChoice(form({ tournament_id: CUP, game_id: 'g1', play_on: '1' })),
    ).toEqual({ error: 'match_not_eligible' });
    expect(updates('games')).toHaveLength(0);
  });

  it.each([
    ['i gang: kampen starter med en gang', 'active', [['card']]],
    ['ikke startet: kampen starter sammen med kortet', 'scheduled', []],
  ])('rundekortet er %s (#3174)', async (_name, status, started) => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      cupActive,
      { data: { ...FOURBALL, source_game_id: 'card' }, error: null },
      { data: { status }, error: null },
      {
        data: [
          { user_id: 'a1', team_number: 1, withdrawn_at: '2026-09-09T20:00:00.000Z' },
          { user_id: 'a2', team_number: 1, withdrawn_at: null },
          { user_id: 'b1', team_number: 2, withdrawn_at: null },
          { user_id: 'b2', team_number: 2, withdrawn_at: null },
        ],
        error: null,
      },
      { data: [{ id: 'g1' }], error: null },
    ]);

    const { setFourballWithdrawalChoice } = await import('./withdrawalActions');
    await setFourballWithdrawalChoice(
      form({ tournament_id: CUP, game_id: 'g1', play_on: '1' }),
    ).catch(() => {});

    expect(updates('games')).toHaveLength(1);
    expect(startDerivedGames.mock.calls.map((call) => call.slice(1))).toEqual(started);
  });

  it('avviser en kamp fra en annen cup', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      cupActive,
      { data: { ...FOURBALL, tournament_id: 'cup-2' }, error: null },
    ]);

    const { setFourballWithdrawalChoice } = await import('./withdrawalActions');
    expect(
      await setFourballWithdrawalChoice(
        form({ tournament_id: CUP, game_id: 'g1', play_on: '1' }),
      ),
    ).toEqual({ error: 'not_found' });
  });

  it.each([
    ['startet kamp', { status: 'active' }],
    ['annen modus', { game_mode: 'foursomes_matchplay' }],
  ])('avviser %s → match_not_eligible', async (_name, overrides) => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      cupActive,
      { data: { ...FOURBALL, ...overrides }, error: null },
    ]);

    const { setFourballWithdrawalChoice } = await import('./withdrawalActions');
    expect(
      await setFourballWithdrawalChoice(
        form({ tournament_id: CUP, game_id: 'g1', play_on: '1' }),
      ),
    ).toEqual({ error: 'match_not_eligible' });
  });

  it('avviser en kamp uten trekk — flagget ville ikke betydd noe', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      cupActive,
      { data: FOURBALL, error: null },
      {
        data: [
          { user_id: 'a1', team_number: 1, withdrawn_at: null },
          { user_id: 'b1', team_number: 2, withdrawn_at: null },
        ],
        error: null,
      },
    ]);

    const { setFourballWithdrawalChoice } = await import('./withdrawalActions');
    expect(
      await setFourballWithdrawalChoice(
        form({ tournament_id: CUP, game_id: 'g1', play_on: '1' }),
      ),
    ).toEqual({ error: 'match_not_eligible' });
  });

  it('avviser når HELE siden har trukket seg — ingen ball igjen å slå', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      cupActive,
      { data: FOURBALL, error: null },
      {
        data: [
          { user_id: 'a1', team_number: 1, withdrawn_at: '2026-09-09T20:00:00.000Z' },
          { user_id: 'a2', team_number: 1, withdrawn_at: '2026-09-09T20:00:00.000Z' },
          { user_id: 'b1', team_number: 2, withdrawn_at: null },
        ],
        error: null,
      },
    ]);

    const { setFourballWithdrawalChoice } = await import('./withdrawalActions');
    expect(
      await setFourballWithdrawalChoice(
        form({ tournament_id: CUP, game_id: 'g1', play_on: '1' }),
      ),
    ).toEqual({ error: 'match_not_eligible' });
  });

  it('avviser når én på HVER side har trukket seg — kampen er alltid halvert (#2051)', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      cupActive,
      { data: FOURBALL, error: null },
      {
        data: [
          { user_id: 'a1', team_number: 1, withdrawn_at: '2026-09-09T20:00:00.000Z' },
          { user_id: 'a2', team_number: 1, withdrawn_at: null },
          { user_id: 'b1', team_number: 2, withdrawn_at: '2026-09-09T21:00:00.000Z' },
          { user_id: 'b2', team_number: 2, withdrawn_at: null },
        ],
        error: null,
      },
      { data: [{ id: 'g1' }], error: null },
    ]);

    const { setFourballWithdrawalChoice } = await import('./withdrawalActions');
    expect(
      await setFourballWithdrawalChoice(
        form({ tournament_id: CUP, game_id: 'g1', play_on: '1' }),
      ),
    ).toEqual({ error: 'match_not_eligible' });
    expect(updates('games')).toHaveLength(0);
  });

  // «Etter regelen» skrives som en EKSPLISITT `false`, ikke ved å slette
  // nøkkelen: fravær betyr «ingen har bestemt seg», og det er den tilstanden
  // venter-banneret på cup-styringen maser om (E4).
  it('skriver et eksplisitt nei når arrangøren ombestemmer seg', async () => {
    adminMock = buildSupabaseMock([
      gateGroupIdNull,
      cupActive,
      {
        data: {
          ...FOURBALL,
          mode_config: { ...FOURBALL.mode_config, withdrawal_play_on: true },
        },
        error: null,
      },
      {
        data: [
          { user_id: 'a1', team_number: 1, withdrawn_at: '2026-09-09T20:00:00.000Z' },
          { user_id: 'a2', team_number: 1, withdrawn_at: null },
        ],
        error: null,
      },
      { data: [{ id: 'g1' }], error: null },
    ]);

    const { setFourballWithdrawalChoice } = await import('./withdrawalActions');
    await setFourballWithdrawalChoice(
      form({ tournament_id: CUP, game_id: 'g1', play_on: '0' }),
    ).catch(() => {});

    expect(updates('games')[0].args[0]).toEqual({
      mode_config: {
        kind: 'fourball_matchplay',
        team_size: 2,
        teams_count: 2,
        withdrawal_play_on: false,
      },
    });
  });

  it.each(['draft', 'finished'] as const)(
    'avviser når cupen er %s → wrong_status, ingen skriving',
    async (status) => {
      adminMock = buildSupabaseMock([
        gateGroupIdNull,
        { data: { id: CUP, status }, error: null },
      ]);

      const { setFourballWithdrawalChoice } = await import('./withdrawalActions');
      expect(
        await setFourballWithdrawalChoice(
          form({ tournament_id: CUP, game_id: 'g1', play_on: '1' }),
        ),
      ).toEqual({ error: 'wrong_status' });
      expect(updates('games')).toHaveLength(0);
    },
  );
});
