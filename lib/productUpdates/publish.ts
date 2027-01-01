import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';
import { notify } from '@/lib/notifications/notify';

/**
 * Publish a product update (issue #202).
 *
 * Inserts authoritative row in product_updates, then fan-outs an in-app
 * notification (kind 'product_update') to every signed-up, non-deleted user:
 * a guest or an anonymised account could never read it (#2201). The
 * notification is quiet: no push, no dot on Innboks (`QUIET_KINDS`).
 * Fan-out is best-effort per recipient via Promise.allSettled — a single
 * failed notify never blocks the rest, and never undoes the product_updates
 * insert.
 *
 * `id` comes from the form and is the same for every try from it, so a second
 * press or a try after a lost answer finds the row from the first instead of
 * making another. That try notifies nobody, also when the first one stopped
 * halfway: then some have no notification, but nobody gets two. Without an id
 * (the Discord button) every call is a new update.
 *
 * Returns the new product_updates.id + fan-out stats so the admin UI can
 * surface "Lanseringen er ute hos N brukere"-toasts.
 */
export type PublishProductUpdateInput = {
  id?: string;
  title: string;
  body: string;
  link?: string | null;
  cta_label?: string | null;
  createdByUserId: string;
};

export type PublishProductUpdateResult = {
  id: string;
  recipientCount: number;
  failedCount: number;
  /** The id was published before: with this text, or with another. Nothing was written or sent now. */
  repeated?: 'same' | 'changed';
};

export async function publishProductUpdate(
  input: PublishProductUpdateInput,
): Promise<PublishProductUpdateResult> {
  const admin = getAdminClient();

  const linkValue =
    input.link != null && input.link.trim() !== '' ? input.link.trim() : null;
  const ctaValue =
    input.cta_label != null && input.cta_label.trim() !== ''
      ? input.cta_label.trim()
      : null;

  const text = {
    title: input.title.trim(),
    body: input.body.trim(),
    link: linkValue,
    cta_label: ctaValue,
  };

  const { data: inserted, error: insertErr } = await admin
    .from('product_updates')
    .insert({
      ...(input.id ? { id: input.id } : {}),
      ...text,
      created_by: input.createdByUserId,
    })
    .select('id')
    .single<{ id: string }>();

  if (input.id && insertErr?.code === '23505') {
    return findPublished(admin, input.id, input.createdByUserId, text);
  }

  if (insertErr || !inserted) {
    throw new Error(
      `publishProductUpdate: insert failed — ${insertErr?.message ?? 'no row returned'}`,
    );
  }

  const productUpdateId = inserted.id;

  // Paged (#2227): every user gets the in-app notice, and the table outgrows
  // PostgREST's 1 000-row cap. A failed read keeps the soft behaviour — the
  // update is already saved, nobody is notified — but is logged, not swallowed.
  // #2201: no guests and no anonymised accounts; neither can read the row.
  const { data: users, error: usersError } = await selectAllRowsResult(
    (from, to) =>
      admin
        .from('users')
        .select('id')
        .eq('is_guest', false)
        .is('deleted_at', null)
        .order('id')
        .range(from, to)
        .returns<{ id: string }[]>(),
    'publishProductUpdate users',
  );
  if (usersError) {
    console.error('[publishProductUpdate] user lookup failed', usersError);
  }

  const userIds = (users ?? []).map((u) => u.id);

  const settled = await Promise.allSettled(
    userIds.map((userId) =>
      notify({
        userId,
        kind: 'product_update',
        payload: {
          source_id: productUpdateId,
          title: input.title.trim(),
          body: input.body.trim(),
          ...(linkValue ? { link: linkValue } : {}),
          ...(ctaValue ? { cta_label: ctaValue } : {}),
        },
      }),
    ),
  );

  let failedCount = 0;
  for (const result of settled) {
    if (result.status === 'rejected') {
      failedCount += 1;
      console.error('[publishProductUpdate] notify failed', result.reason);
    }
  }

  return {
    id: productUpdateId,
    recipientCount: userIds.length - failedCount,
    failedCount,
  };
}

/** The update an earlier try from the same form published, and how many got its notification. */
async function findPublished(
  admin: ReturnType<typeof getAdminClient>,
  id: string,
  createdByUserId: string,
  text: { title: string; body: string; link: string | null; cta_label: string | null },
): Promise<PublishProductUpdateResult> {
  const { data: row, error } = await admin
    .from('product_updates')
    .select('title, body, link, cta_label')
    .eq('id', id)
    .eq('created_by', createdByUserId)
    .maybeSingle();
  if (error || !row) {
    throw new Error(`publishProductUpdate: id is taken — ${error?.message ?? 'no own row'}`);
  }

  const { count, error: countError } = await admin
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('kind', 'product_update')
    .eq('payload->>source_id', id);
  if (countError || count === null) {
    throw new Error(`publishProductUpdate: count failed — ${countError?.message ?? 'no count'}`);
  }

  const same =
    row.title === text.title &&
    row.body === text.body &&
    row.link === text.link &&
    row.cta_label === text.cta_label;
  return { id, recipientCount: count, failedCount: 0, repeated: same ? 'same' : 'changed' };
}
