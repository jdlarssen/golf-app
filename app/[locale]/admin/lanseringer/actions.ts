'use server';

import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin/auth';
import { publishProductUpdate } from '@/lib/productUpdates/publish';
import { editProductUpdate } from '@/lib/productUpdates/edit';
import { validateProductUpdateInput } from '@/lib/productUpdates/validateUpdateInput';
import { stampLaunchBoard } from '@/lib/loops/launchMarker';
import { isUuid } from '@/lib/url/isUuid';

/**
 * Self-gate + return `{ userId }` for the lanseringer-actions. Wraps the
 * shared `requireAdmin` helper so each action keeps its existing
 * destructure-shape. Prepares for Fase 4 chunk 2 (#223) lifting the
 * admin-layout-gate.
 */
async function loadAdminContext() {
  const supabase = await getServerClient();
  const role = await requireAdmin(supabase);
  return { userId: role.userId };
}

export async function publishProductUpdateAction(formData: FormData) {
  const locale = await getLocale();
  const { userId } = await loadAdminContext();

  const parsed = validateProductUpdateInput({
    title: String(formData.get('title') ?? ''),
    body: String(formData.get('body') ?? ''),
    link: String(formData.get('link') ?? ''),
    cta_label: String(formData.get('cta_label') ?? ''),
  });
  if (!parsed.ok) {
    redirect({ href: `/admin/lanseringer?error=${parsed.error}`, locale });
  }

  // The same id on every try from one form, so a second press gives no second update.
  const formId = String(formData.get('id') ?? '');
  const id = isUuid(formId) ? formId : undefined;

  try {
    const result = await publishProductUpdate({
      id,
      ...parsed.value,
      createdByUserId: userId,
    });
    if (result.repeated === 'changed') {
      revalidatePath('/admin/lanseringer');
      redirect({ href: '/admin/lanseringer?error=already_published', locale });
    }

    // ✅-markøren på Utroperens tavle (#1305) — best-effort, kun prod, og før
    // redirect() siden den kaster. En feil her logges og stopper ingenting.
    try {
      if (!result.repeated) await stampLaunchBoard(parsed.value.title);
    } catch (err) {
      console.error('[publishProductUpdateAction] stampLaunchBoard', err);
    }

    revalidatePath('/admin/lanseringer');
    redirect({
      href: `/admin/lanseringer?published=1&recipients=${result.recipientCount}`,
      locale,
    });
  } catch (err) {
    // redirect() i Next.js kaster en spesiell error som vi MÅ slippe gjennom.
    if (err instanceof Error && err.message.includes('NEXT_REDIRECT')) {
      throw err;
    }
    console.error('[publishProductUpdateAction]', err);
    redirect({ href: `/admin/lanseringer?error=publish_failed${id ? `&form=${id}` : ''}`, locale });
  }
}

export async function editProductUpdateAction(formData: FormData) {
  const locale = await getLocale();
  await loadAdminContext();

  const id = String(formData.get('id') ?? '').trim();
  if (!id) {
    redirect({ href: '/admin/lanseringer?error=edit_failed', locale });
  }

  const parsed = validateProductUpdateInput({
    title: String(formData.get('title') ?? ''),
    body: String(formData.get('body') ?? ''),
    link: String(formData.get('link') ?? ''),
    cta_label: String(formData.get('cta_label') ?? ''),
  });
  if (!parsed.ok) {
    redirect({ href: `/admin/lanseringer/${id}/rediger?error=${parsed.error}`, locale });
  }

  try {
    const result = await editProductUpdate({ id, ...parsed.value });

    revalidatePath('/admin/lanseringer');
    redirect({
      href: `/admin/lanseringer?edited=1&notifs=${result.notificationCount}`,
      locale,
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('NEXT_REDIRECT')) {
      throw err;
    }
    console.error('[editProductUpdateAction]', err);
    redirect({ href: `/admin/lanseringer/${id}/rediger?error=edit_failed`, locale });
  }
}
