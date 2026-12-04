import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin/auth';
import { AdminShell } from '@/components/ui/AdminShell';
import { TopBar } from '@/components/ui/TopBar';
import { BrassRibbon } from '@/components/ui/BrassRibbon';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { SmartLink } from '@/components/ui/SmartLink';
import { deleteContactMessage } from './actions';

// #3074: the confirmation page for deleting one e-mail to «Kontakt oss». A
// destructive action gets its own page, never an inline button.

type Params = Promise<{ id: string }>;

export default async function DeleteContactMessagePage({ params }: { params: Params }) {
  const { id } = await params;
  const supabase = await getServerClient();
  await requireAdmin(supabase);

  // Admins read every row (RLS «contact_messages admin select», 0262).
  const { data: row, error } = await supabase
    .from('contact_messages')
    .select('id, from_address, from_name, subject, replied_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`admin/henvendelser/slett: ${error.message}`);
  if (!row) notFound();

  const t = await getTranslations('adminHenvendelser');

  return (
    <AdminShell>
      <TopBar backHref="/admin/henvendelser" backLabel={t('pageTitle')} />

      <BrassRibbon kicker={t('delete.kicker')} />

      <div className="px-1">
        <h1 className="mb-3 font-serif text-2xl font-medium leading-snug tracking-[-0.015em]">
          {t('delete.heading', { subject: row.subject ?? t('noSubject') })}
        </h1>
        <p className="font-sans text-[14px] leading-relaxed text-text" data-testid="contact-delete-from">
          {t('delete.body', { from: row.from_name ? `${row.from_name} (${row.from_address})` : row.from_address })}
          {row.replied_at && ` ${t('delete.replied')}`}
        </p>
        <p className="mt-2 font-sans text-[13px] leading-relaxed text-muted">{t('delete.cannotUndo')}</p>
      </div>

      <div className="mt-6 flex flex-col gap-2.5">
        <form action={deleteContactMessage}>
          <input type="hidden" name="id" value={row.id} />
          <SubmitButton
            className="w-full"
            style={{ background: 'var(--danger-deep)', borderColor: 'var(--danger-deep)' }}
            pendingLabel={t('delete.deleting')}
            data-testid="contact-delete-submit"
          >
            {t('delete.submit')}
          </SubmitButton>
        </form>
        <SmartLink
          href="/admin/henvendelser"
          className="rounded-full border border-border bg-surface px-3 py-3 text-center font-sans text-[13px] font-medium text-text"
        >
          {t('delete.cancel')}
        </SmartLink>
      </div>
    </AdminShell>
  );
}
