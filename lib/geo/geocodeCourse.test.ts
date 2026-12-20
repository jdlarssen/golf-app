import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { geocodeCourse, NOMINATIM_SEARCH_URL, type GeocodeDeps } from './geocodeCourse';

function place(over: Record<string, unknown> = {}) {
  return {
    category: 'leisure',
    type: 'golf_course',
    name: 'Royal County Down Golf Club',
    namedetails: { name: 'Royal County Down Golf Club' },
    lat: '54.2186123',
    lon: '-5.8789456',
    ...over,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function deps(...responses: Array<Response | Error>): GeocodeDeps & { fetch: ReturnType<typeof vi.fn> } {
  const fetch = vi.fn();
  for (const r of responses) {
    if (r instanceof Error) fetch.mockRejectedValueOnce(r);
    else fetch.mockResolvedValueOnce(r);
  }
  return { fetch, pause: vi.fn(async () => {}) } as GeocodeDeps & { fetch: ReturnType<typeof vi.fn> };
}

describe('geocodeCourse', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  it('takes the list of Norwegian courses first, without asking Nominatim', async () => {
    const d = deps();
    const hit = await geocodeCourse('Stiklestad Golfklubb', d);
    expect(hit).toEqual({ lat: 63.8173, lng: 11.4145, placeName: 'Stiklestad Golfklubb', source: 'list' });
    expect(d.fetch).not.toHaveBeenCalled();
  });

  it('asks Nominatim with our User-Agent when the list has no hit, and rounds to 4 decimals', async () => {
    const d = deps(jsonResponse([place()]));
    const hit = await geocodeCourse('Royal County Down Golf Club', d);
    expect(hit).toEqual({ lat: 54.2186, lng: -5.8789, placeName: 'Royal County Down Golf Club', source: 'nominatim' });
    const [url, init] = d.fetch.mock.calls[0];
    expect(String(url).startsWith(`${NOMINATIM_SEARCH_URL}?`)).toBe(true);
    expect(new URL(String(url)).searchParams.get('q')).toBe('Royal County Down Golf Club');
    expect(new URL(String(url)).searchParams.get('namedetails')).toBe('1');
    const agent = (init.headers as Record<string, string>)['User-Agent'];
    expect(agent.startsWith('Torny/')).toBe(true);
    expect(agent).toContain('tornygolf.no');
  });

  it('turns down a place that is not a golf course, or that shares no word with the name', async () => {
    const d = deps(
      jsonResponse([
        place({ category: 'amenity', type: 'parking' }),
        place({ name: 'Wentworth Golf Club', namedetails: { name: 'Wentworth Golf Club' } }),
      ]),
    );
    expect(await geocodeCourse('Royal County Down Golf Club', d)).toBeNull();
  });

  it('tries «<name> golf» a second later when the name has no «golf»', async () => {
    const d = deps(
      jsonResponse([]),
      jsonResponse([place({ name: 'Pinehurst No. 2', namedetails: { name: 'Pinehurst No. 2' } })]),
    );
    const hit = await geocodeCourse('Pinehurst', d);
    expect(hit?.placeName).toBe('Pinehurst No. 2');
    expect(d.pause).toHaveBeenCalledWith(1100);
    expect(new URL(String(d.fetch.mock.calls[1][0])).searchParams.get('q')).toBe('Pinehurst golf');
  });

  it('asks only once when the name already has «golf»', async () => {
    const d = deps(jsonResponse([]));
    expect(await geocodeCourse('Ukjent Golfbane Xyz', d)).toBeNull();
    expect(d.fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['403', jsonResponse({ error: 'blocked' }, 403)],
    ['429', jsonResponse({ error: 'slow down' }, 429)],
    ['500', jsonResponse({ error: 'oops' }, 500)],
    ['a timeout', Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })],
    ['invalid JSON', new Response('<html>', { status: 200 })],
    ['an answer that is not a list', jsonResponse({ results: [] })],
  ])('gives null and one warning on %s', async (_label, response) => {
    const d = deps(response);
    expect(await geocodeCourse('Royal County Down Golf Club', d)).toBeNull();
    expect(d.fetch).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
