/**
 * Trap #4 agreement test (AGENTS.md, #2479): a team's name on a game
 * (`games.team_names`, guarded in `guard_games_blocked_words`) follows the
 * signup's rule, `TEAM_NAME_MIN`..`TEAM_NAME_MAX` in `registration.ts`. The test
 * reads the last migration that defines the guard.
 */
import { describe, expect, it } from 'vitest';
import noMessages from '@/messages/no.json';
import enMessages from '@/messages/en.json';
import { lastMigrationMatch } from '@/lib/__tests__/migrationCheck';
import { TEAM_NAME_MAX, TEAM_NAME_MIN } from './registration';

const GUARD = /function public\.guard_games_blocked_words\(\)[\s\S]*?\$\$;/;

describe('games.team_names guard ↔ registration.ts (#2479)', () => {
  const { match } = lastMigrationMatch(GUARD);
  const body = match[0];

  it('too long above TEAM_NAME_MAX', () => {
    const hit = body.match(
      /char_length\(btrim\(e\.value\)\) > (\d+)\s+\)\s+then\s+raise exception 'text_too_long'[^;]*detail = 'games\.team_names'/,
    );
    expect(hit).not.toBeNull();
    expect(Number(hit![1])).toBe(TEAM_NAME_MAX);
  });

  it('too short below TEAM_NAME_MIN', () => {
    const hit = body.match(
      /char_length\(btrim\(e\.value\)\) < (\d+)\s+\)\s+then\s+raise exception 'team_name_too_short'/,
    );
    expect(hit).not.toBeNull();
    expect(Number(hit![1])).toBe(TEAM_NAME_MIN);
  });

  it('the trigger fires when team_names changes', () => {
    const { match: trigger } = lastMigrationMatch(
      /create trigger guard_games_blocked_words\s+before insert or update of ([^\n]+) on public\.games/,
    );
    expect(trigger[1]).toContain('team_names');
  });
});

describe('the wizard messages state the same limits (#2479)', () => {
  it.each([
    ['no', noMessages],
    ['en', enMessages],
  ])('%s', (_locale, messages) => {
    const errors = (messages as { wizard: { errors: Record<string, string> } }).wizard.errors;
    expect(errors.team_name_too_short).toContain(String(TEAM_NAME_MIN));
    expect(errors.team_name_too_long).toContain(String(TEAM_NAME_MAX));
  });
});
