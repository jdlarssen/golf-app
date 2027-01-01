'use server';

import { after } from 'next/server';
import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import {
  addByEmail,
  remove,
  respond,
  sendRequest,
} from '@/lib/friends/friendActionsCore';
import type { AddByEmailStatus } from '@/lib/friends/friendStatus';

// Skallene rundt vennehandlingene (#2256): de leser skjemaet, sjekker
// innloggingen og gjør statusen om til en redirect. Selve handlingen (RPC-en,
// varselet, avsenderoppslaget) bor i `lib/friends/friendActionsCore.ts`, som
// appens serverruter under `app/api/friends/` også kaller.

const VENNER = '/profile/venner';

/** Et avslag på «Legg til venn på e-post», med adressen slik den ble skrevet. */
export type RefusedEmail = {
  status: Exclude<AddByEmailStatus, 'requested' | 'profile_incomplete'>;
  email: string;
};

async function requireUser() {
  const locale = await getLocale();
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect({ href: `/login?next=${VENNER}`, locale });
  }
  return { supabase, user, locale };
}

/**
 * Send venneforespørsel til en kjent bruker-id (fra co-player-forslag).
 */
export async function sendFriendRequest(formData: FormData) {
  const locale = await getLocale();
  const addresseeId = String(formData.get('addressee_id') ?? '').trim();
  if (!addresseeId) {
    redirect({ href: `${VENNER}?status=error`, locale });
  }

  const { supabase, user } = await requireUser();
  const status = await sendRequest(supabase, user.id, addresseeId);
  redirect({ href: `${VENNER}?status=${status}`, locale });
}

/**
 * Legg til venn på e-post (0252). Svaret er det samme for alle adresser:
 * `sent_by_email`. Har adressen en konto, får personen en venneforespørsel.
 * Har den ikke, får adressen en invitasjon. Varselet og e-posten går ut etter
 * at svaret er gitt (`after`).
 *
 * #3199: et avslag er et svar til skjemaet, ikke en redirect. En redirect laster
 * siden på nytt, og da er feltet lukket og tomt.
 */
export async function addFriendByEmail(
  _previous: RefusedEmail | null,
  formData: FormData,
): Promise<RefusedEmail | null> {
  const locale = await getLocale();
  const typed = String(formData.get('email') ?? '');
  const email = typed.trim().toLowerCase();
  if (!email) return { status: 'email_required', email: typed };

  const { supabase, user } = await requireUser();
  const status = await addByEmail(supabase, user.id, email, after);
  if (status === 'profile_incomplete') {
    redirect({ href: '/complete-profile', locale });
  }
  if (status !== 'requested') return { status, email: typed };
  redirect({ href: `${VENNER}?status=sent_by_email`, locale });
}

/**
 * Godta eller avslå en innkommende forespørsel. Ved godkjenning varsles
 * avsenderen (friend_accepted).
 */
export async function respondFriendRequest(formData: FormData) {
  const locale = await getLocale();
  const requestId = String(formData.get('request_id') ?? '').trim();
  const accept = String(formData.get('accept') ?? '') === '1';
  if (!requestId) {
    redirect({ href: `${VENNER}?status=error`, locale });
  }

  const { supabase, user } = await requireUser();
  const status = await respond(supabase, user.id, requestId, accept);
  redirect({ href: `${VENNER}?status=${status}`, locale });
}

/**
 * Fjern en venn ELLER trekk tilbake en utgående/innkommende forespørsel.
 * Ingen varsel — fjerning er stille.
 */
export async function removeFriend(formData: FormData) {
  const locale = await getLocale();
  const otherId = String(formData.get('other_id') ?? '').trim();
  if (!otherId) {
    redirect({ href: `${VENNER}?status=error`, locale });
  }

  const { supabase } = await requireUser();
  const status = await remove(supabase, otherId);
  redirect({ href: `${VENNER}?status=${status}`, locale });
}
