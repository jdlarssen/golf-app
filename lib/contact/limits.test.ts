import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTACT_BODY_MAX, CONTACT_REPLY_MAX, CONTACT_SUBJECT_MAX } from './limits';

// #3074: the length caps live twice, as CHECK constraints in 0262 and as the
// constants the route and the reply form cut to. This test keeps them equal.
const MIGRATION = readFileSync(
  join(__dirname, '..', '..', 'supabase', 'migrations', '0262_contact_messages.sql'),
  'utf8',
);

function checkLimit(column: string): number {
  const match = MIGRATION.match(new RegExp(`char_length\\(${column}\\) <= (\\d+)`));
  if (!match) throw new Error(`no length check for ${column} in 0262`);
  return Number(match[1]);
}

describe('contact_messages length caps', () => {
  it('match the CHECK constraints in the migration', () => {
    expect({
      subject: checkLimit('subject'),
      body_text: checkLimit('body_text'),
      reply_text: checkLimit('reply_text'),
    }).toEqual({
      subject: CONTACT_SUBJECT_MAX,
      body_text: CONTACT_BODY_MAX,
      reply_text: CONTACT_REPLY_MAX,
    });
  });
});
