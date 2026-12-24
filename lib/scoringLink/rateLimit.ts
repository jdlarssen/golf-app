import 'server-only';
import { getClientIp } from '@/lib/admin/rateLimit';
import { getAdminClient } from '@/lib/supabase/admin';

const WINDOW_SECONDS = 60;
/** A whole field can share one address on the clubhouse Wi-Fi. */
const MAX_PER_IP = 300;
/** Four phones on one card, each asking every 20 seconds and saving as they go. */
const MAX_PER_LINK = 120;

async function consume(bucket: string, max: number): Promise<boolean> {
  const { data, error } = await getAdminClient().rpc('consume_admin_rate_limit', {
    p_bucket: bucket,
    p_max: max,
    p_window_seconds: WINDOW_SECONDS,
  });
  if (error) {
    // Open on a database error, as the other limiters: the limit is not what
    // keeps strangers out, the key is.
    console.error('[scoringLink] rate limit failed', error.message);
    return true;
  }
  return data === true;
}

/** Before the key is looked up, so guessing keys costs the guesser. */
export async function allowScoringLinkIp(): Promise<boolean> {
  return consume(`scoring-link-ip:${await getClientIp()}`, MAX_PER_IP);
}

/** The bucket carries the link's id, never its key. */
export async function allowScoringLink(linkId: string): Promise<boolean> {
  return consume(`scoring-link:${linkId}`, MAX_PER_LINK);
}
