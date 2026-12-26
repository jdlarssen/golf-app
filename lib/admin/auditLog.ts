import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import type { Json } from '@/lib/database.types';

/**
 * Event types recorded to `public.admin_audit_log`. New events must be added
 * here AND to the matching call-site — the DB column itself is freeform
 * TEXT, so this union is the single source of truth for what "we currently
 * audit" means.
 */
export type AdminAuditEventType =
  | 'game.finished'
  | 'game.reopened'
  | 'scorecard.approved'
  | 'scorecard.reopened'
  // F3 (#273): an admin changes a format mapping or the active flag.
  // Cup-eligibility changes exist only in older rows (#2337).
  // The payload carries format_slug, intent (or null), change_type,
  // before/after (partial state).
  | 'format_mapping_change'
  // #386: admin trekker eller gjeninnsetter en spiller (WD / angre-WD).
  | 'game.player_withdrawn'
  | 'game.player_reinstated'
  // #1049: arrangøren huker av / fjerner betalt-status på en spiller.
  | 'game.player_marked_paid'
  | 'game.player_marked_unpaid'
  // #3019: an admin acts on a player's report from /admin/rapporter. The
  // payload carries reportId and, for a rename, the old and new name.
  | 'report.game_renamed'
  | 'report.prizes_cleared'
  | 'report.handled'
  // #3074: an admin answers or handles an e-mail to «Kontakt oss» from
  // /admin/henvendelser. The target is the contact_messages id; the payload
  // never carries the sender, the subject or the text.
  | 'contact.replied'
  | 'contact.handled'
  | 'contact.deleted'
  // #3044: the questionnaire to a league's players. The payload counts who got
  // it, never who has answered.
  | 'league.survey_sent'
  | 'league.survey_reminded';

/**
 * Record an admin action to the audit log. Best-effort: insert failures are
 * logged to console but never bubble up to the caller — the audit log is a
 * forensic aid, not a correctness gate, and a transient DB hiccup mustn't
 * roll back a successful game-end or scorecard-approval.
 *
 * Writes via the service-role admin client so RLS isn't in the way; the
 * `admin_audit_log` table has no client policies, so this is the only
 * supported write path.
 */
export async function logAdminEvent(event: {
  actorId: string;
  /** Snapshot of admin's display name at write-time — survives later renames. */
  actorName: string;
  eventType: AdminAuditEventType;
  targetType?: string;
  targetId?: string | null;
  payload?: Record<string, unknown>;
}): Promise<void> {
  try {
    const supabase = getAdminClient();
    const { error } = await supabase.from('admin_audit_log').insert({
      actor_user_id: event.actorId,
      actor_name: event.actorName,
      event_type: event.eventType,
      target_type: event.targetType ?? null,
      target_id: event.targetId ?? null,
      // Audit payloads are always plain JSON-serializable data; cast to Json
      // since the column type is Json but the param type is Record<string,unknown>.
      payload: (event.payload ?? {}) as NonNullable<Json>,
    });
    if (error) {
      console.error('[auditLog] insert failed', {
        eventType: event.eventType,
        error: error.message,
      });
    }
  } catch (err) {
    console.error('[auditLog] insert threw', err);
  }
}
