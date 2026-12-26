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
    const file = readdirSync(dir).find((f) => f.startsWith('0282_'))!;
    const raised = [...readFileSync(join(dir, file), 'utf8').matchAll(/raise exception '(\w+)'/g)];
    expect(raised.map((m) => m[1]).sort()).toEqual([MINI_CUP_NEEDS_FOUR_SEATS, MINI_CUP_ROSTER_LOCKED]);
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
