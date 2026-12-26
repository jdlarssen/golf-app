// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

let answer: QueryResponse;
const fake = createAdminClientMock({ tokens: {}, respond: () => answer });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
const { hasScoringLink } = await import('./manageLinks');

// #3174: the delete page says that the link goes with the round.
it('a link, no link, and a failed read, which is not «no link»', async () => {
  answer = { data: { id: 'link' } };
  expect(await hasScoringLink('card-1')).toBe(true);
  answer = { data: null };
  expect(await hasScoringLink('card-1')).toBe(false);
  answer = { data: null, error: { message: 'timeout' } };
  await expect(hasScoringLink('card-1')).rejects.toThrow('timeout');
});
