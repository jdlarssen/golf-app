import { describe, expect, it } from 'vitest';
import { PROD_SUPABASE_REF, STAGING_SUPABASE_REF } from '@/lib/supabaseTarget';
import { allowedKnockoutSizes } from './allowedSizes';

// The switch for eight and sixteen players (#3199), apart from `formats.is_active`.
describe('allowedKnockoutSizes', () => {
  it.each([
    ['production', `https://${PROD_SUPABASE_REF}.supabase.co`, []],
    ['staging', `https://${STAGING_SUPABASE_REF}.supabase.co`, [8, 16]],
    ['a local database', 'http://127.0.0.1:54321', [8, 16]],
    ['a host nobody knows', 'https://example.com', []],
    ['no address', undefined, []],
  ])('%s', (_name, url, sizes) => {
    expect(allowedKnockoutSizes(url)).toEqual(sizes);
  });
});
