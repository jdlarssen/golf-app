import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';
import { PAGE_SIZE } from '@/lib/supabase/selectAllRows';
import { hasFinishedRoundInKavalkadeYear, listKavalkadePlayerIds } from './hasKavalkadeRound';
import { windowStart } from './loadKavalkadeInput';
import { KAVALKADE_CUTOFF } from './release';

/**
 * Porten foran teaseren og lenken på forsiden (#2131): har spilleren i det hele
 * tatt en ferdig runde i året?
 *
 * SQL-vinduet er en uke bredere enn året (nyttårs-slingringen i
 * `loadKavalkadeInput`), så en runde spilt 2. januar kan komme med i lesingen
 * selv om den hører til året etter. `effectiveYear` er det som avgjør, og det
 * er den grensa denne testen vokter.
 */

type Round = { scheduled_tee_off_at: string | null; ended_at: string | null };

let rows: { games: Round }[] = [];
let queryError: { message: string } | null = null;

function fakeClient(): SupabaseClient<Database> {
  const builder = {
    select: () => builder,
    eq: () => builder,
    is: () => builder,
    gte: () => builder,
    lt: () => builder,
    returns: () => Promise.resolve({ data: rows, error: queryError }),
  };
  return { from: () => builder } as unknown as SupabaseClient<Database>;
}

beforeEach(() => {
  rows = [];
  queryError = null;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('hasFinishedRoundInKavalkadeYear', () => {
  it('er falsk for en spiller uten ferdige runder', async () => {
    await expect(hasFinishedRoundInKavalkadeYear(fakeClient(), 'u1')).resolves.toBe(
      false,
    );
  });

  it('er sann når minst én runde hører til året', async () => {
    rows = [
      { games: { scheduled_tee_off_at: '2026-07-04T08:00:00Z', ended_at: '2026-07-04T13:00:00Z' } },
    ];
    await expect(hasFinishedRoundInKavalkadeYear(fakeClient(), 'u1')).resolves.toBe(
      true,
    );
  });

  // Slingringsmonnet henter runder fra romjula året før — de teller ikke.
  it('teller ikke en runde fra fjoråret som slingringsmonnet dro med', async () => {
    rows = [
      { games: { scheduled_tee_off_at: '2025-12-28T09:00:00Z', ended_at: '2025-12-28T14:00:00Z' } },
    ];
    await expect(hasFinishedRoundInKavalkadeYear(fakeClient(), 'u1')).resolves.toBe(
      false,
    );
  });

  // Året leses på Oslo-klokka, ikke på UTC: en runde som slo ut 1. januar kl.
  // 00.30 norsk tid er 31. desember i UTC, og ville ellers havnet i fjoråret.
  it('leser året på Oslo-klokka', async () => {
    rows = [
      { games: { scheduled_tee_off_at: '2025-12-31T23:30:00Z', ended_at: '2026-01-01T04:00:00Z' } },
    ];
    await expect(hasFinishedRoundInKavalkadeYear(fakeClient(), 'u1')).resolves.toBe(
      true,
    );
    await expect(
      hasFinishedRoundInKavalkadeYear(fakeClient(), 'u1', 2025),
    ).resolves.toBe(false);
  });

  // Forsiden skal aldri feile på en teaser.
  it('svarer falskt når lesingen feiler', async () => {
    queryError = { message: 'boom' };
    await expect(hasFinishedRoundInKavalkadeYear(fakeClient(), 'u1')).resolves.toBe(
      false,
    );
  });
});

/**
 * #3043: varselet «Kavalkaden er klar» går til de samme spillerne som får
 * lenken på forsiden, alle på én gang. Lesingene registreres i dobbelen, så
 * testen kan holde de to spørsmålene like (felle 4).
 */
describe('listKavalkadePlayerIds (#3043)', () => {
  const round = (user_id: string, at: string) => ({
    user_id,
    games: { scheduled_tee_off_at: at, ended_at: at },
  });

  function adminAnswering(pages: unknown[][], error: { message: string } | null = null) {
    let page = 0;
    return createAdminClientMock({
      respond: () => (error ? { error } : { data: pages[page++] ?? [] }),
    });
  }
  const asClient = (fake: ReturnType<typeof createAdminClientMock>) =>
    fake.client as unknown as SupabaseClient<Database>;

  it('lister hver spiller med en runde i året én gang', async () => {
    const fake = adminAnswering([
      [
        round('kari', '2026-06-01T08:00:00Z'),
        round('ola', '2026-07-01T08:00:00Z'),
        round('kari', '2026-08-01T08:00:00Z'),
      ],
    ]);
    await expect(listKavalkadePlayerIds(asClient(fake))).resolves.toEqual(['kari', 'ola']);
  });

  it('teller ikke en runde fra fjoråret som slingringsmonnet dro med', async () => {
    const fake = adminAnswering([[round('kari', '2025-12-28T09:00:00Z'), round('ola', '2026-01-03T09:00:00Z')]]);
    await expect(listKavalkadePlayerIds(asClient(fake))).resolves.toEqual(['ola']);
  });

  it('leser alle sidene, ikke bare de første 1 000 radene', async () => {
    const full = Array.from({ length: PAGE_SIZE }, (_, i) => round(`spiller-${i}`, '2026-06-01T08:00:00Z'));
    const fake = adminAnswering([full, [round('siste', '2026-06-01T08:00:00Z')]]);
    const ids = await listKavalkadePlayerIds(asClient(fake));
    expect(ids).toHaveLength(PAGE_SIZE + 1);
    expect(ids.at(-1)).toBe('siste');
    expect(fake.ops.map((op) => op.range)).toEqual([
      [0, PAGE_SIZE - 1],
      [PAGE_SIZE, 2 * PAGE_SIZE - 1],
    ]);
  });

  // Forsiden svarer falskt på en feil; jobben skal ikke tro at ingen har runder.
  it('kaster når lesingen feiler', async () => {
    const fake = adminAnswering([], { message: 'boom' });
    await expect(listKavalkadePlayerIds(asClient(fake))).rejects.toThrow(/boom/);
  });

  it('spør databasen om det samme som lenken på forsiden, bare for alle spillerne', async () => {
    const forOne = adminAnswering([[]]);
    const forAll = adminAnswering([[]]);
    await hasFinishedRoundInKavalkadeYear(asClient(forOne), 'kari');
    await listKavalkadePlayerIds(asClient(forAll));

    const [one] = forOne.ops;
    const [all] = forAll.ops;
    expect(all!.table).toBe(one!.table);
    expect(all!.columns).toBe(one!.columns);
    expect(one!.filters).toEqual([...all!.filters, { op: 'eq', column: 'user_id', value: 'kari' }]);
    expect(all!.filters).toEqual([
      { op: 'is', column: 'withdrawn_at', value: null },
      { op: 'eq', column: 'games.status', value: 'finished' },
      { op: 'is', column: 'games.source_game_id', value: null },
      { op: 'gte', column: 'games.ended_at', value: windowStart(2026).toISOString() },
      { op: 'lt', column: 'games.ended_at', value: KAVALKADE_CUTOFF.toISOString() },
    ]);
  });
});
