import { describe, it, expect, vi } from 'vitest';
import { PUBLIC_FORMAT_SLUGS } from '@/lib/formats/formatVisibility';
import { ARRANGE_AUDIENCES } from '@/lib/seo/arrangeAudiences';
import sitemap from './sitemap';

/**
 * Type A unit test for the sitemap (#1264). Mocked at the system boundary
 * (`listPublicCourseSlugs`) so the test never touches the DB — the sitemap
 * route itself must stay cacheComponents-safe (no request-time IO), and this
 * suite verifies that property alongside the actual entry shape.
 */
vi.mock('@/lib/courses/publicCourses', () => ({
  listPublicCourseSlugs: async () => ['test-bane'],
}));

const BASE = 'https://tornygolf.no';

describe('sitemap', () => {
  it.each(PUBLIC_FORMAT_SLUGS)(
    'includes a /spillformater/%s entry',
    async (mode) => {
      const entries = await sitemap();
      const urls = entries.map((entry) => entry.url);
      expect(urls).toContain(`${BASE}/spillformater/${mode}`);
    },
  );

  // #3199: in the engine, but no app build in the shops can set one up.
  it.each(['mini_cup', 'mixed_round'])('leaves out %s until it can be played', async (mode) => {
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).not.toContain(`${BASE}/spillformater/${mode}`);
  });

  it.each(ARRANGE_AUDIENCES)(
    'includes an /arranger-golfturnering/%s entry',
    async (audience) => {
      const entries = await sitemap();
      const urls = entries.map((entry) => entry.url);
      expect(urls).toContain(`${BASE}/arranger-golfturnering/${audience}`);
    },
  );

  it('gives every entry no/en/x-default hreflang alternates', async () => {
    const entries = await sitemap();
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry.alternates?.languages).toMatchObject({
        no: entry.url,
        en: entry.url.replace(BASE, `${BASE}/en`),
        'x-default': entry.url,
      });
    }
  });

  it('gives every entry an apex-host url', async () => {
    const entries = await sitemap();
    for (const entry of entries) {
      expect(entry.url.startsWith(BASE)).toBe(true);
    }
  });

  it('includes the flat public pages and the seeded course page', async () => {
    const entries = await sitemap();
    const urls = entries.map((entry) => entry.url);
    expect(urls).toContain(`${BASE}/hvorfor-torny`);
    expect(urls).toContain(`${BASE}/demo`);
    expect(urls).toContain(`${BASE}/finn-turneringer`);
    expect(urls).toContain(`${BASE}/legal/privacy`);
    expect(urls).toContain(`${BASE}/baner/test-bane`);
    expect(urls).toContain(`${BASE}/arranger-golfturnering`);
  });
});
