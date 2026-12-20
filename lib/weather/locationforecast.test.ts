import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FORECAST_CACHE_SECONDS, LOCATIONFORECAST_URL, locationforecast } from './locationforecast';
import metAnswer from './__fixtures__/met-compact-stiklestad-2026-12-20.json';

function respond(response: Response | Error) {
  return response instanceof Error ? vi.fn().mockRejectedValue(response) : vi.fn().mockResolvedValue(response);
}

describe('locationforecast', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  it('asks MET with 4 decimals, our User-Agent and the shared cache', async () => {
    const fetchImpl = respond(new Response(JSON.stringify(metAnswer), { status: 200 }));
    const steps = await locationforecast(63.81734, 11.414549, fetchImpl);
    expect(steps?.length).toBeGreaterThan(80);

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${LOCATIONFORECAST_URL}?lat=63.8173&lon=11.4145`);
    const agent = init.headers['User-Agent'] as string;
    expect(agent.startsWith('Torny/')).toBe(true);
    expect(agent).toContain('tornygolf.no');
    expect(init.cache).toBe('force-cache');
    expect(init.next.revalidate).toBe(FORECAST_CACHE_SECONDS);
    expect(FORECAST_CACHE_SECONDS).toBeGreaterThanOrEqual(1800);
  });

  it.each([
    ['403', new Response('{}', { status: 403 })],
    ['429', new Response('{}', { status: 429 })],
    ['500', new Response('{}', { status: 500 })],
    ['a timeout', Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })],
    ['invalid JSON', new Response('<html>', { status: 200 })],
    ['an answer without timeseries', new Response('{"type":"Feature"}', { status: 200 })],
  ])('gives null and one warning on %s', async (_label, response) => {
    expect(await locationforecast(63.8173, 11.4145, respond(response))).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
