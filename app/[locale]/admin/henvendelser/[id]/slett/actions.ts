'use server';

import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin/auth';
import { expectOne } from '@/lib/supabase/affectedRows';
import { logAdminEvent } from '@/lib/admin/auditLog';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { closeContactIssue } from '@/lib/contact/githubContactIssue';

/**
 * #3074: deletes one e-mail to «Kontakt oss», from its own confirmation page
 * (destructive flows never sit inline). Used for spam and for a sender who
 * asks to be deleted before the 6-month purge. Deletes as the admin (RLS
 * «contact_messages admin delete»), asserts exactly one row (trap 2), logs
 * only the id, then closes the GitHub issue best-effort.
 */
export async function deleteContactMessage(formData: FormData) {
  const supabase = await getServerClient();
  const admin = await requireAdmin(supabase);
  const locale = await getLocale();

  const id = String(formData.get('id') ?? '');
  if (!id) redirect({ href: '/admin/henvendelser?error=invalid', locale });

  let issueNumber: number | null = null;
  let query: string;
  try {
    const res = await supabase
      .from('contact_messages')
      .delete()
      .eq('id', id)
      .select('id, github_issue_number');
    if (!res.error && (res.data ?? []).length === 0) {
      query = 'error=not_found';
    } else {
      issueNumber = expectOne(res, 'deleteContactMessage').github_issue_number;
      await logAdminEvent({
        actorId: admin.userId,
        actorName: admin.name ?? 'Admin',
        eventType: 'contact.deleted',
        targetType: 'contact_message',
        targetId: id,
      });
      query = 'notice=deleted';
    }
  } catch (err) {
    console.error('[admin/henvendelser/slett] sletting feilet', { id, error: err instanceof Error ? err.message : 'unknown' });
    query = 'error=db';
  }

  if (issueNumber !== null) {
    const closed = await closeContactIssue(issueNumber);
    if (!closed.ok) console.error('[admin/henvendelser/slett] saken ble ikke lukket', { issueNumber, reason: closed.reason });
  }

  revalidatePath('/admin/henvendelser');
  revalidatePath('/admin');
  // Outside the try/catch: redirect() throws NEXT_REDIRECT.
  redirect({ href: `/admin/henvendelser?${query}`, locale });
}
