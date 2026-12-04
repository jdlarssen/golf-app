import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isValidElement, type ReactElement } from 'react';
import { createTranslator } from 'next-intl';
import no from '@/messages/no.json';
import { buildSupabaseMock } from '@/tests/serverActionMocks';
import type { NeedsYouListRow } from './NeedsYouList';

// #3074 (acceptance 8): «Trenger deg» shows «Henvendelser · n» only while
// n > 0, right after the reports, and links to /admin/henvendelser. Type A on
// the rows the section hands NeedsYouList (the list's own render test is
// NeedsYouList.test.tsx).

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('../_dashboardContext', () => ({ getAdminContext: async () => ({ supabase: supabaseMock }) }));
vi.mock('@/lib/admin/actionItems', () => ({
  getActiveRoundsDelivery: async () => ({ games: [], players: [] }),
  needsYouRows: () => [],
  wholeHoursSince: () => 3,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: 'no', messages: no, namespace: namespace as 'admin.dashboard.morning' }),
}));

import { NeedsYouSection } from './NeedsYouSection';

/** ideas, reports, contact — the three counts the section reads, in its order. */
function counts(ideas: number, reports: number, contact: number, contactError = false) {
  supabaseMock = buildSupabaseMock([
    { data: null, error: null, count: ideas },
    { data: reports ? [{ created_at: '2026-12-04T09:00:00Z' }] : [], error: null, count: reports },
    contactError
      ? { data: null, error: { message: 'relation "contact_messages" does not exist' }, count: null }
      : { data: null, error: null, count: contact },
  ]);
}

async function rows(): Promise<NeedsYouListRow[] | null> {
  const el = await NeedsYouSection();
  if (el === null) return null;
  const list = (el as ReactElement<{ children: ReactElement<{ rows: NeedsYouListRow[] }> }>).props.children;
  return isValidElement(list) ? list.props.rows : null;
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('NeedsYouSection — Kontakt oss', () => {
  it('shows «Henvendelser · 2» right after the reports, linking to the admin page', async () => {
    counts(1, 1, 2);
    const r = await rows();
    expect(r?.map((x) => x.key)).toEqual(['reports', 'contact', 'ideas']);
    expect(r?.[1]).toMatchObject({
      href: '/admin/henvendelser',
      name: 'Henvendelser · 2',
      testId: 'morning-needs-you-contact',
    });
  });

  it('has no row at n = 0, and renders nothing when nothing else waits', async () => {
    counts(1, 0, 0);
    expect((await rows())?.map((x) => x.key)).toEqual(['ideas']);
    counts(0, 0, 0);
    expect(await NeedsYouSection()).toBeNull();
  });

  it('one open message alone is enough to show the section', async () => {
    counts(0, 0, 1);
    expect((await rows())?.map((x) => x.name)).toEqual(['Henvendelser · 1']);
  });

  it('a failed count shows the section error, never «nothing waits»', async () => {
    counts(0, 0, 0, true);
    const el = await NeedsYouSection();
    expect(el).not.toBeNull();
    expect(JSON.stringify((el as ReactElement<{ children: unknown }>).props.children)).toContain(
      'morning-needs-you-error',
    );
  });
});
