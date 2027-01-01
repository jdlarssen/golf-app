'use server';

import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { getServerClient } from '@/lib/supabase/server';
import type { RefusedClub } from './NewClubForm';

/**
 * createClubForAdmin — server action for /admin/klubber/ny.
 *
 * Calls the `admin_create_club` SECURITY DEFINER RPC (migrasjon 0076).
 * The RPC requires the caller to be is_admin; it creates the club and sets
 * the named owner as sole owner (admin is NOT added as a member).
 *
 * A refusal is the answer to the form, with both fields as they were typed
 * (#645, #3199):
 *   not_auth        — caller is not is_admin
 *   name_req        — club name was empty
 *   too_long        — club name > 60 characters
 *   email_req       — owner email was empty
 *   owner_not_found — no Tørny user with that email (club NOT created)
 *   unknown         — unexpected DB error
 *
 * On success: revalidates /admin/klubber and redirects to the new club's
 * admin detail page.
 *
 * Part of #50 (Klubb-eierskap, delegering & tilgangsstyring).
 */
export async function createClubForAdmin(
  _before: RefusedClub | null,
  formData: FormData,
): Promise<RefusedClub | null> {
  const locale = await getLocale();
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect({ href: '/login', locale });

  const name = String(formData.get('name') ?? '');
  const ownerEmail = String(formData.get('owner_email') ?? '');
  const refuse = (reason: RefusedClub['reason']): RefusedClub => ({ reason, name, ownerEmail });

  // Member cap and duration are no longer set at creation — admin sets them on
  // the detail page afterwards. admin_create_club treats both as nullable
  // ("no cap" / "no expiry"), but the generated RPC arg types are non-null, so
  // we pass NULL through an unknown-cast.
  const { data, error } = await supabase.rpc('admin_create_club', {
    p_name: name.trim(),
    p_owner_email: ownerEmail.trim(),
    p_member_cap: null as unknown as number,
    p_valid_until: null as unknown as string,
  });

  if (error) {
    const msg = error.message ?? '';
    if (msg.includes('not_authorized')) return refuse('not_auth');
    if (msg.includes('name_required')) return refuse('name_req');
    if (msg.includes('name_too_long')) return refuse('too_long');
    if (msg.includes('owner_email_required')) return refuse('email_req');
    if (msg.includes('owner_not_found')) return refuse('owner_not_found');
    console.error('[createClubForAdmin]', error);
    return refuse('unknown');
  }

  // data is the new club uuid
  revalidatePath('/admin/klubber');
  redirect({ href: `/admin/klubber/${data}`, locale });
}
