import { supabaseTargetOf } from '@/lib/supabaseTarget';
import { KNOCKOUT_SIZES, type KnockoutSize } from './setup';

/**
 * How many players a knockout can be made for right now (#3199). This is the
 * switch for eight and sixteen; `formats.is_active` only switches on four.
 *
 * The server refuses a size that is not here, and the app shows only those the
 * server allows. An address nobody knows counts as production.
 */
const IN_PRODUCTION: readonly KnockoutSize[] = [];

export function allowedKnockoutSizes(
  supabaseUrl: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL,
): readonly KnockoutSize[] {
  const target = supabaseTargetOf(supabaseUrl);
  return target === 'staging' || target === 'local' ? KNOCKOUT_SIZES : IN_PRODUCTION;
}
