/**
 * Type-A pure-logic tests for the Kompis count's prefill (#2449): a rematch or
 * «Som sist» opens step 2 on the roster's size, not on the default 4.
 */

import { describe, it, expect } from 'vitest';
import {
  PLAYER_COUNT_MAX,
  PLAYER_COUNT_MIN,
  prefillPlayerCount,
} from './playerCount';

describe('prefillPlayerCount — the count step 2 opens on for a prefilled roster', () => {
  it('gives the roster size when the format fits it', () => {
    expect(prefillPlayerCount({ rosterSize: 6, mode: 'stableford' })).toBe(6);
    expect(prefillPlayerCount({ rosterSize: 6, mode: 'best_ball' })).toBe(6);
    expect(prefillPlayerCount({ rosterSize: 2, mode: 'singles_matchplay' })).toBe(2);
  });

  it('gives undefined when the format does not fit the roster', () => {
    // Best ball wants an even count; singles matchplay wants exactly 2.
    expect(prefillPlayerCount({ rosterSize: 5, mode: 'best_ball' })).toBeUndefined();
    expect(prefillPlayerCount({ rosterSize: 6, mode: 'singles_matchplay' })).toBeUndefined();
  });

  it('gives undefined for a count outside the picker bounds', () => {
    expect(prefillPlayerCount({ rosterSize: PLAYER_COUNT_MIN - 1, mode: 'stableford' })).toBeUndefined();
    expect(prefillPlayerCount({ rosterSize: PLAYER_COUNT_MAX + 1, mode: 'stableford' })).toBeUndefined();
  });

  it('keeps both bounds themselves', () => {
    expect(prefillPlayerCount({ rosterSize: PLAYER_COUNT_MIN, mode: 'stableford' })).toBe(PLAYER_COUNT_MIN);
    expect(prefillPlayerCount({ rosterSize: PLAYER_COUNT_MAX, mode: 'stableford' })).toBe(PLAYER_COUNT_MAX);
  });

  it('gives undefined without a prefill', () => {
    expect(prefillPlayerCount({ rosterSize: undefined, mode: 'stableford' })).toBeUndefined();
    expect(prefillPlayerCount({ rosterSize: 6, mode: undefined })).toBeUndefined();
    expect(prefillPlayerCount({ rosterSize: undefined, mode: undefined })).toBeUndefined();
  });

  it('gives undefined for a roster that is not a whole number', () => {
    expect(prefillPlayerCount({ rosterSize: 4.5, mode: 'stableford' })).toBeUndefined();
    expect(prefillPlayerCount({ rosterSize: Number.NaN, mode: 'stableford' })).toBeUndefined();
  });
});
