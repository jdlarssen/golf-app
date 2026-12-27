import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isKnockoutBallLocked, KNOCKOUT_ALLOWANCE_LOCKED, KNOCKOUT_SETUP_LOCKED } from './ballGuard';

describe('ballGuard (#3199)', () => {
  it('uses the words the trigger on games raises', () => {
    const dir = join(process.cwd(), 'supabase/migrations');
    const sql = readFileSync(join(dir, readdirSync(dir).find((f) => f.startsWith('0289_'))!), 'utf8');
    const body = sql.slice(sql.indexOf('create function public.guard_knockout_ball_setup()'));
    const raised = [...body.slice(0, body.indexOf('$$;')).matchAll(/raise exception '(\w+)'/g)];
    expect(raised.map((m) => m[1])).toEqual([KNOCKOUT_ALLOWANCE_LOCKED, KNOCKOUT_SETUP_LOCKED]);
  });

  it('recognises both, also behind a label, and nothing else', () => {
    expect(isKnockoutBallLocked({ message: KNOCKOUT_ALLOWANCE_LOCKED })).toBe(true);
    expect(isKnockoutBallLocked(new Error(`updateGame: ${KNOCKOUT_SETUP_LOCKED}`))).toBe(true);
    expect(isKnockoutBallLocked({ message: 'knockout_player_twice' })).toBe(false);
    expect(isKnockoutBallLocked(null)).toBe(false);
  });
});
