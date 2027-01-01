'use server';

import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin/auth';
import { publishProductUpdate, type PublishProductUpdateResult } from '@/lib/productUpdates/publish';
import { editProductUpdate, type EditProductUpdateResult } from '@/lib/productUpdates/edit';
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

  // The same id on every try from one form, so a second press gives no second update.
  // It follows every failed try back to the page: an earlier one may have gone out.
  const formId = String(formData.get('id') ?? '');
  const id = isUuid(formId) ? formId : undefined;
  const keepForm = id ? `&form=${id}` : '';

  const parsed = validateProductUpdateInput({
    title: String(formData.get('title') ?? ''),
    body: String(formData.get('body') ?? ''),
    link: String(formData.get('link') ?? ''),
    cta_label: String(formData.get('cta_label') ?? ''),
  });
  if (!parsed.ok) {
    redirect({ href: `/admin/lanseringer?error=${parsed.error}${keepForm}`, locale });
  }

  let result: PublishProductUpdateResult;
  try {
    result = await publishProductUpdate({
      id,
      ...parsed.value,
      createdByUserId: userId,
    });
  } catch (err) {
    console.error('[publishProductUpdateAction]', err);
    redirect({ href: `/admin/lanseringer?error=publish_failed${keepForm}`, locale });
  }

  if (result.repeated === 'changed') {
    revalidatePath('/admin/lanseringer');
    redirect({ href: '/admin/lanseringer?error=already_published', locale });
  }

  // ✅-markøren på Utroperens tavle (#1305) — best-effort, kun prod. En feil her
  // logges og stopper ingenting.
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

  let result: EditProductUpdateResult;
  try {
    result = await editProductUpdate({ id, ...parsed.value });
  } catch (err) {
    console.error('[editProductUpdateAction]', err);
    redirect({ href: `/admin/lanseringer/${id}/rediger?error=edit_failed`, locale });
  }

  revalidatePath('/admin/lanseringer');
  redirect({
    href: `/admin/lanseringer?edited=1&notifs=${result.notificationCount}`,
    locale,
  });
}
