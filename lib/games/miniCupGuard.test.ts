import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isMiniCupNeedsFourSeats,
  isMiniCupRosterLocked,
  MINI_CUP_NEEDS_FOUR_SEATS,
  MINI_CUP_ROSTER_LOCKED,
} from './miniCupGuard';

describe('miniCupGuard (#3199)', () => {
  it('uses the tokens the database raises', () => {
    const dir = join(process.cwd(), 'supabase/migrations');
    const raisedIn = (prefix: string) => {
      const file = readdirSync(dir).find((f) => f.startsWith(prefix))!;
      const sql = readFileSync(join(dir, file), 'utf8');
      return [...sql.matchAll(/raise exception '(\w+)'/g)].map((m) => m[1]).sort();
    };
    expect(raisedIn('0282_')).toEqual([MINI_CUP_NEEDS_FOUR_SEATS, MINI_CUP_ROSTER_LOCKED]);
    // 0284 writes the roster guard again, for Byttelag too (#3209).
    expect(raisedIn('0284_')).toEqual([MINI_CUP_ROSTER_LOCKED]);
  });

  it('recognises each refusal, also behind a label, and nothing else', () => {
    expect(isMiniCupRosterLocked({ message: MINI_CUP_ROSTER_LOCKED })).toBe(true);
    expect(isMiniCupRosterLocked(new Error(`roster delete: ${MINI_CUP_ROSTER_LOCKED}`))).toBe(true);
    expect(isMiniCupRosterLocked({ message: MINI_CUP_NEEDS_FOUR_SEATS })).toBe(false);
    expect(isMiniCupNeedsFourSeats({ message: MINI_CUP_NEEDS_FOUR_SEATS })).toBe(true);
    expect(isMiniCupNeedsFourSeats({ message: 'boom' })).toBe(false);
    expect(isMiniCupNeedsFourSeats(null)).toBe(false);
  });
});
