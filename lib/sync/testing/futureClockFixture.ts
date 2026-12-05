import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * K11-1 (#3042): the exact refusal 0109's guard raises on an update whose
 * `client_updated_at` is more than 5 minutes ahead of the server clock. Read
 * from the migration itself (trap 4), so the drain tests on the web and in the
 * app fake the text the server really sends.
 */
const sql = readFileSync(
  join(__dirname, '../../../supabase/migrations/0109_guard_scores_client_updated_at.sql'),
  'utf8',
);
const match = sql.match(/'(client_updated_at too far in the future[^']*)'/);
if (!match) throw new Error('0109 has no future-clock message');

export const FUTURE_CLOCK_ERROR: string = match[1];
