'use server';

import { revalidatePath } from 'next/cache';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import {
  markNotificationIdsRead,
  markNotificationsRead,
} from '@/lib/notifications/markRead';
import { archiveNotifications } from '@/lib/notifications/archive';
import {
  decideFromInbox,
  type DecideCourseProposalResult as DecideCourseResult,
  type DecideRegistrationResult as DecideResult,
} from '@/lib/notifications/decideFromInbox';
import { getServerClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/url/isUuid';

/**
 * Utfallet av en innboks-handling. `ok: false` betyr at INGENTING ble lagret —
 * enten fordi brukeren ikke er innlogget, eller fordi DB-en avviste skrivingen.
 * Klienten ruller da tilbake den optimistiske state-en og sier fra (#1394);
 * før dette svelget både helperne og actionene feilen og UI-et løy.
 */
export type InboxActionResult = { ok: boolean };

/** An ordinary alias: `export type { X }` from a 'use server' file crashes the page (#2748). */
export type DecideRegistrationResult = DecideResult;
export type DecideCourseProposalResult = DecideCourseResult;

/**
 * Marker ett spesifikt varsel som lest. Caller (InboxClient) sender alltid
 * notification-id-en til den raden brukeren tappet, og actionen merker bare
 * den ene id-en: et tap på «invite for Hauger Open» markerer bare det ene
 * varselet (ikke alle invite-varsler for det spillet).
 *
 * UserId hentes via proxy-header, ikke fra klienten — sikkerhetshygiene
 * (klienten kan ikke be om å markere noen andres varsler).
 */
export async function markOneAsRead(
  notificationId: string,
): Promise<InboxActionResult> {
  const userId = await getProxyVerifiedUserId();
  if (!userId) return { ok: false };
  return { ok: await markNotificationsRead({ userId, notificationId }) };
}

/**
 * A push tap marks exactly the tapped notification read (#2201). The push
 * link carries `?varsel=<id>`; `PwaBoot` reads it on page load and calls this.
 * The id comes from the address bar, so it must be a uuid; the user id comes
 * from the proxy, as in `markOneAsRead`, so the write only ever touches the
 * caller's own rows (someone else's id matches nothing). The page's own
 * mark-read usually got there first, so 0 rows is fine and stays silent.
 */
export async function markLinkedAsRead(
  notificationId: string,
): Promise<InboxActionResult> {
  const userId = await getProxyVerifiedUserId();
  if (!userId || typeof notificationId !== 'string' || !isUuid(notificationId)) {
    return { ok: false };
  }
  return {
    ok: await markNotificationsRead({ userId, notificationId, zeroRowsOk: true }),
  };
}

/**
 * Marker alle uleste varsler for current user som lest. Brukes fra
 * «Marker alle som lest»-knappen øverst i /innboks. #2759: saker som venter på
 * deg, blir stående (`markNotificationsRead`).
 */
export async function markAllAsRead(): Promise<InboxActionResult> {
  const userId = await getProxyVerifiedUserId();
  if (!userId) return { ok: false };
  return { ok: await markNotificationsRead({ userId }) };
}

/**
 * The inbox shows at most 600 rows (500 unread + 100 read), so no group holds
 * more; anything longer is not from the inbox. The write itself goes in
 * slices of 100 (`markNotificationIdsRead`).
 */
const MAX_GROUP_IDS = 600;

/**
 * Mark the rows behind one group row read (#2263): «4 scorekort levert»,
 * «3 nye påmeldinger», a read approval group. By id, never by kind + game —
 * see `markNotificationIdsRead`. The ids come from the client, so they are
 * checked (uuid shape, at most what the inbox can show), and the write is
 * scoped to the proxy's user: someone else's id simply matches nothing.
 */
export async function markGroupAsRead(ids: string[]): Promise<InboxActionResult> {
  const userId = await getProxyVerifiedUserId();
  if (!userId) return { ok: false };
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > MAX_GROUP_IDS ||
    !ids.every((id) => typeof id === 'string' && isUuid(id))
  ) {
    return { ok: false };
  }
  return { ok: await markNotificationIdsRead({ userId, ids }) };
}

/**
 * «Godta» / «Avslå» from the web's inbox: the core is `decideFromInbox`, which
 * the app's route shares (#2759). Here: who is asking, and that the ids are ids.
 */
export async function decideRegistration(
  notificationId: string,
  requestId: string,
  decision: 'approve' | 'reject',
): Promise<DecideRegistrationResult> {
  const userId = await getProxyVerifiedUserId();
  if (
    !userId ||
    !isUuid(notificationId) ||
    !isUuid(requestId) ||
    (decision !== 'approve' && decision !== 'reject')
  ) {
    return { ok: false, reason: 'error' };
  }
  return decideFromInbox({
    client: await getServerClient(),
    userId,
    notificationId,
    requestId,
    decision,
  });
}

/**
 * #3104 B6: «Godkjenn» / «Avvis» on a course proposal from the web's inbox. The
 * core is `decideFromInbox`, as for a signup; the RPCs refuse anyone but an
 * admin, so the ids only need to be ids.
 */
export async function decideCourseProposalFromInbox(
  notificationId: string,
  proposalId: string,
  decision: 'approve' | 'reject',
): Promise<DecideCourseProposalResult> {
  const userId = await getProxyVerifiedUserId();
  if (
    !userId ||
    !isUuid(notificationId) ||
    !isUuid(proposalId) ||
    (decision !== 'approve' && decision !== 'reject')
  ) {
    return { ok: false, reason: 'error' };
  }
  const result = await decideFromInbox({
    client: await getServerClient(),
    userId,
    notificationId,
    proposalId,
    decision,
  });
  // Empties what the browser's «back» reads, so the course's form and its proposals are as they
  // are now. Also when it was decided already: then another admin has changed the course.
  revalidatePath('/[locale]/admin/courses/[id]/edit', 'page');
  return result;
}

/**
 * Arkiver alle LESTE varsler for current user («Tøm leste»-knapp, #616).
 * Uleste røres ikke — de blir stående til brukeren leser eller arkiverer dem.
 */
export async function clearRead(): Promise<InboxActionResult> {
  const userId = await getProxyVerifiedUserId();
  if (!userId) return { ok: false };
  return { ok: await archiveNotifications({ userId }) };
}
