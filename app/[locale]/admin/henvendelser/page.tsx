import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getServerClient } from '@/lib/supabase/server';
import { getRoleContext } from '@/lib/admin/auth';
import { AdminShell } from '@/components/ui/AdminShell';
import { TopBar } from '@/components/ui/TopBar';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { Banner } from '@/components/ui/Banner';
import { first } from '@/lib/url/searchParams';
import { formatHHMMOslo, formatShortOsloDayMonthLocale } from '@/lib/i18n/format';
import { CONTACT_REPLY_MAX } from '@/lib/contact/limits';
import type { AppLocale } from '@/i18n/routing';
import { markContactHandled, sendContactReplyAction } from './actions';

// #3074: e-mail that came in to «Kontakt oss». Only admins read it (RLS
// «contact_messages admin select», 0262). Open messages also show under
// «Trenger deg» on the admin front page until they are answered or handled.
// The layout follows /admin/rapporter.

type SearchParams = Promise<{ error?: string | string[]; notice?: string | string[] }>;

type ContactRow = {
  id: string;
  from_address: string;
  from_name: string | null;
  subject: string | null;
  body_text: string;
  attachment_count: number;
  received_at: string;
  handled_at: string | null;
  replied_at: string | null;
  reply_text: string | null;
};

const ERROR_CODES = new Set(['invalid', 'not_found', 'text_too_long', 'send_failed', 'db']);
const NOTICE_CODES = new Set(['replied', 'handled', 'replied_unsaved']);
const SELECT =
  'id, from_address, from_name, subject, body_text, attachment_count, received_at, handled_at, replied_at, reply_text';

export default async function AdminContactPage({ searchParams }: { searchParams: SearchParams }) {
  const supabase = await getServerClient();
  const { isAdmin } = await getRoleContext(supabase);
  if (!isAdmin) notFound();

  const locale = (await getLocale()) as AppLocale;
  const t = await getTranslations('adminHenvendelser');
  const params = await searchParams;
  const rawError = first(params.error);
  const rawNotice = first(params.notice);
  const errorMessage =
    rawError && ERROR_CODES.has(rawError) ? t(`errors.${rawError}` as Parameters<typeof t>[0]) : null;
  const noticeMessage =
    rawNotice && NOTICE_CODES.has(rawNotice) ? t(`notices.${rawNotice}` as Parameters<typeof t>[0]) : null;

  const [openRes, handledRes] = await Promise.all([
    supabase
      .from('contact_messages')
      .select(SELECT)
      .is('handled_at', null)
      .order('received_at', { ascending: true })
      .returns<ContactRow[]>(),
    supabase
      .from('contact_messages')
      .select(SELECT)
      .not('handled_at', 'is', null)
      .order('handled_at', { ascending: false })
      .limit(20)
      .returns<ContactRow[]>(),
  ]);
  // A failed read must not look like «no messages»: the boundary shows it.
  if (openRes.error) throw new Error(`admin/henvendelser open: ${openRes.error.message}`);
  if (handledRes.error) throw new Error(`admin/henvendelser handled: ${handledRes.error.message}`);
  const open = openRes.data ?? [];
  const handled = handledRes.data ?? [];

  const when = (iso: string) =>
    `${formatShortOsloDayMonthLocale(iso, locale)} ${locale === 'no' ? 'kl.' : 'at'} ${formatHHMMOslo(iso)}`;

  return (
    <AdminShell>
      <TopBar backHref="/admin" backLabel={t('backLabel')} />
      <PageHeader title={t('pageTitle')} subtitle={t('pageSubtitle')} />

      {errorMessage && (
        <div className="mb-4">
          <Banner tone="error">{errorMessage}</Banner>
        </div>
      )}
      {noticeMessage && (
        <div className="mb-4">
          <Banner tone={rawNotice === 'replied_unsaved' ? 'warning' : 'success'}>{noticeMessage}</Banner>
        </div>
      )}

      <h2 className="mb-2 font-sans text-xs font-semibold text-muted">
        {t('openHeading', { count: open.length })}
      </h2>
      {open.length === 0 ? (
        <Card>
          <p className="text-sm text-muted" data-testid="contact-empty">
            {t('empty')}
          </p>
        </Card>
      ) : (
        <ul className="space-y-3" data-testid="contact-open">
          {open.map((row) => (
            <li key={row.id}>
              <Card>
                <div className="space-y-2.5" data-testid="contact-card">
                  <p className="font-sans text-[17px] font-semibold text-text">
                    {row.subject ?? t('noSubject')}
                  </p>
                  <p className="font-sans text-[13px] text-muted">
                    {row.from_name ? `${row.from_name} · ${row.from_address}` : row.from_address}
                  </p>
                  <p className="whitespace-pre-wrap break-words font-sans text-sm text-text">{row.body_text}</p>
                  <p className="font-sans text-xs text-muted">
                    {t('received', { when: when(row.received_at) })}
                    {row.attachment_count > 0 && ` · ${t('attachments', { n: row.attachment_count })}`}
                  </p>

                  <form action={sendContactReplyAction} className="space-y-2 border-t border-border pt-3">
                    <input type="hidden" name="id" value={row.id} />
                    <label htmlFor={`reply-${row.id}`} className="block font-sans text-sm font-semibold text-text">
                      {t('replyLabel')}
                    </label>
                    <textarea
                      id={`reply-${row.id}`}
                      name="reply"
                      rows={5}
                      maxLength={CONTACT_REPLY_MAX}
                      required
                      className="w-full resize-y rounded-xl border border-border bg-bg px-4 py-3 font-sans text-sm leading-relaxed text-text placeholder:text-muted focus:ring-2 focus:ring-primary/30"
                      aria-describedby={`reply-help-${row.id}`}
                    />
                    <p id={`reply-help-${row.id}`} className="font-sans text-xs text-muted">
                      {t('replyHelp')}
                    </p>
                    <SubmitButton className="text-sm" pendingLabel={t('sending')} data-testid="contact-send-reply">
                      {t('sendReply')}
                    </SubmitButton>
                  </form>
                  <form action={markContactHandled}>
                    <input type="hidden" name="id" value={row.id} />
                    <SubmitButton variant="secondary" className="text-sm" pendingLabel={t('saving')}>
                      {t('markHandled')}
                    </SubmitButton>
                  </form>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-2 mt-8 font-sans text-xs font-semibold text-muted">
        {t('handledHeading', { count: handled.length })}
      </h2>
      {handled.length > 0 && (
        <Card>
          <ul className="divide-y divide-border" data-testid="contact-handled">
            {handled.map((row) => (
              <li key={row.id} className="py-2.5 first:pt-0 last:pb-0">
                <p className="font-sans text-sm font-semibold text-text">{row.subject ?? t('noSubject')}</p>
                <p className="font-sans text-xs text-muted">
                  {row.from_name ?? row.from_address} ·{' '}
                  {row.replied_at
                    ? t('repliedAt', { when: when(row.replied_at) })
                    : t('handledAt', { when: when(row.handled_at!) })}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </AdminShell>
  );
}
