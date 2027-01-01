'use server';

import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdminOrCreator } from '@/lib/admin/auth';
import {
  addExistingPlayerToGameCore,
  inviteEmailToGameCore,
  type InviteOutcome,
} from '@/lib/games/inviteToGame';
import { REFUSAL_ERROR, rosterErrorHref } from '@/lib/games/rosterErrorCodes';
import type { RefusedEmail } from '@/components/ui/EmailInviteForm';

/**
 * Picker-add: legg en eksisterende registrert spiller til et game-roster.
 * Brukes fra «Inviter spillere»-card på `/admin/games/[id]` (admin) og fra
 * arrangør-flaten `/games/[id]/spillere` (oppretter, #429). Idempotent —
 * UNIQUE-violation på (game_id, user_id) swallow-es slik at race-condition
 * mellom to faner ikke produserer en feilmelding.
 *
 * Regelen bor i `addExistingPlayerToGameCore` (`lib/games/inviteToGame.ts`,
 * #2215): status-låsen, venne-/klubb-porten, format-taket, skrivingen,
 * `invite`-varselet og cache-tømmingen. Appen når den samme kjernen over
 * `POST /api/games/[id]/players/[userId]`. Igjen her står gaten, klienten og
 * oversettelsen fra utfall til query-parameter. Klienten er den RLS-baserte, så
 * 0072-policyene og 0115-triggeren står som et andre lag på webbens skriving.
 */
export async function addExistingPlayerToGame(
  gameId: string,
  formData: FormData,
): Promise<void> {
  const locale = await getLocale();
  const supabase = await getServerClient();
  const ctx = await requireAdminOrCreator(supabase, gameId);
  const detailPath = ctx.isAdmin
    ? `/admin/games/${gameId}`
    : `/games/${gameId}/spillere`;

  const recipientUserId = String(formData.get('recipient_user_id') ?? '').trim();
  if (!recipientUserId) {
    redirect({ href: rosterErrorHref(detailPath, 'invite_missing_user'), locale });
  }

  const result = await addExistingPlayerToGameCore({
    client: supabase,
    gameId,
    inviterUserId: ctx.userId,
    isAdmin: ctx.isAdmin,
    recipientUserId,
  });

  if (!result.ok) {
    // Samme koder som e-post-døra under.
    redirect({ href: rosterErrorHref(detailPath, REFUSAL_ERROR[result.reason]), locale });
  }

  redirect({ href: `${detailPath}?status=invite_added`, locale });
}

/**
 * Banneret per utfall. Uttømmende, så en ny `kind` feller tsc. `invite_held`:
 * spillet er et utkast, og e-posten går ut når det publiseres (#2445).
 */
const OUTCOME_STATUS: Record<Extract<InviteOutcome, { ok: true }>['kind'], string> = {
  added: 'invite_added',
  sent: 'invite_sent',
  held: 'invite_held',
};

/**
 * Webbens dør inn til e-post-invitasjonen.
 *
 * Regelen bor i `lib/games/inviteToGame.ts` (#1919), og appen når den over
 * `POST /api/games/[id]/invite`. Igjen her står bare det webben eier: gaten,
 * klienten og oversettelsen fra utfall til svar. Et avslag er svaret til
 * skjemaet (`EmailInviteForm`), så adressen blir stående der den ble skrevet.
 *
 * Klienten som sendes inn er den RLS-baserte (`getServerClient`), så
 * 0072-policyene står som et andre lag på webbens skrivinger. Ruta sender
 * service-role-klienten sin.
 */
export async function inviteEmailToGame(
  gameId: string,
  _before: RefusedEmail | null,
  formData: FormData,
): Promise<RefusedEmail | null> {
  const locale = await getLocale();
  const supabase = await getServerClient();
  const ctx = await requireAdminOrCreator(supabase, gameId);
  const detailPath = ctx.isAdmin
    ? `/admin/games/${gameId}`
    : `/games/${gameId}/spillere`;

  const rawEmail = String(formData.get('email') ?? '');
  const result = await inviteEmailToGameCore({
    client: supabase,
    gameId,
    inviterUserId: ctx.userId,
    inviterName: ctx.name,
    isAdmin: ctx.isAdmin,
    rawEmail,
  });

  if (!result.ok) return { reason: REFUSAL_ERROR[result.reason], email: rawEmail };

  redirect({ href: `${detailPath}?status=${OUTCOME_STATUS[result.kind]}`, locale });
}
