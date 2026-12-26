import 'server-only';
import type { Json } from '@/lib/database.types';
import { STALE_AFTER_MS } from '@/lib/games/organizerNoticeRules';
import type { getAdminClient } from '@/lib/supabase/admin';
import { loadPlayerSurvey } from './leagueSurveyStore';
import { surveysToOpen, type SurveyInvite } from './survey';

/**
 * The questionnaire opens by itself once per player and league, the first time
 * they stand on the home page after it was sent (#3044). The web and the app
 * ask here. That it has been open is `shown_at` in the payload of the player's
 * first notice, so a new phone does not open it again. Nobody can turn it off:
 * read and tidied-away notices count too.
 */

type AdminClient = ReturnType<typeof getAdminClient>;

/** The player's first notices. The reminder never opens anything. */
const firstNotices = (admin: AdminClient, userId: string) =>
  admin
    .from('notifications')
    .select('id, payload, created_at')
    .eq('user_id', userId)
    .eq('kind', 'league_survey')
    .eq('payload->>reminder', 'false');

/** The league whose questionnaire should open now, or `null`. Throws on a failed read. */
export async function surveyToOpen(
  admin: AdminClient,
  userId: string,
  now: number = Date.now(),
): Promise<string | null> {
  const { data, error } = await firstNotices(admin, userId).overrideTypes<
    { id: string; payload: SurveyInvite }[],
    { merge: false }
  >();
  if (error) throw new Error(`league survey opening: ${error.message}`);
  for (const leagueId of surveysToOpen(data.map((row) => row.payload), now)) {
    const survey = await loadPlayerSurvey(admin, leagueId, userId, now);
    if (survey?.state === 'open') return (await isPlaying(admin, userId, now)) ? null : leagueId;
  }
  return null;
}

/** A round the player is in the middle of. One that has stood for a day does not count. */
async function isPlaying(admin: AdminClient, userId: string, now: number): Promise<boolean> {
  const { data, error } = await admin
    .from('game_players')
    .select('game_id, games!inner(id)')
    .eq('user_id', userId)
    .is('withdrawn_at', null)
    .is('submitted_at', null)
    .eq('games.status', 'active')
    // A derived game never has deliveries of its own.
    .is('games.source_game_id', null)
    .gt('games.started_at', new Date(now - STALE_AFTER_MS).toISOString())
    .limit(1);
  if (error) throw new Error(`league survey round: ${error.message}`);
  return data.length > 0;
}

/**
 * The questionnaire is open in front of the player. `true` only for the one
 * call that wrote it: of two at the same time, the database lets one through.
 * `toInbox` puts a notice that was tidied away back in the inbox.
 */
export async function markSurveyShown(
  admin: AdminClient,
  userId: string,
  leagueId: string,
  { now = Date.now(), toInbox = false }: { now?: number; toInbox?: boolean } = {},
): Promise<boolean> {
  // Always the oldest, so two calls meet on the same row. The payload as it
  // stands in the database: parsed by the schema it would lose keys.
  const { data: rows, error: readError } = await firstNotices(admin, userId)
    .eq('payload->>league_id', leagueId)
    .overrideTypes<{ id: string; payload: Record<string, Json>; created_at: string }[], { merge: false }>();
  if (readError) throw new Error(`league survey shown: ${readError.message}`);
  const [notice] = rows.sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id),
  );
  if (!notice || notice.payload.shown_at) return false;

  const { data, error } = await admin
    .from('notifications')
    .update({
      payload: { ...notice.payload, shown_at: new Date(now).toISOString() },
      ...(toInbox && { archived_at: null }),
    })
    .eq('id', notice.id)
    .eq('user_id', userId)
    .is('payload->>shown_at', null)
    .select('id');
  if (error) throw new Error(`league survey shown: ${error.message}`);
  return data.length === 1;
}

/** `true`: this call, and no other, may open the questionnaire. Throws on a failed read or write. */
export async function claimSurveyOpening(
  admin: AdminClient,
  userId: string,
  leagueId: string,
  now: number = Date.now(),
): Promise<boolean> {
  if ((await surveyToOpen(admin, userId, now)) !== leagueId) return false;
  return markSurveyShown(admin, userId, leagueId, { now, toInbox: true });
}

/** The player opened it themselves, so it will not open by itself later. Never throws. */
export async function markSurveyVisited(admin: AdminClient, userId: string, leagueId: string): Promise<void> {
  try {
    await markSurveyShown(admin, userId, leagueId);
  } catch (err) {
    console.error('[leagueSurvey] marking as shown failed', err);
  }
}
