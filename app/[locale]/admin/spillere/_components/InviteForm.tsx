import { getTranslations } from 'next-intl/server';
import { EmailInviteForm } from '@/components/ui/EmailInviteForm';
import { getServerClient } from '@/lib/supabase/server';
import { InviteDock } from './InviteDock';

export async function InviteForm() {
  const t = await getTranslations('admin.players');

  // Open the form automatically when there are no pending invitations — the
  // empty-state copy says «Inviter en spiller nedenfor» and the form should
  // be visible without an extra tap. When the list has entries the form stays
  // hidden behind the pinned button (InviteDock) so the focus stays on the rows.
  const supabase = await getServerClient();
  const { count } = await supabase
    .from('invitations')
    .select('id', { count: 'exact', head: true })
    .is('accepted_at', null);
  const pendingCount = count ?? 0;

  // key: the first invitation flips `initiallyOpen`; remounting closes the form
  // again, as the old <details open> did.
  return (
    <InviteDock
      key={String(pendingCount === 0)}
      initiallyOpen={pendingCount === 0}
      buttonLabel={t('inviteToggle')}
    >
      <div
        className="mt-3 rounded-xl border border-border bg-surface p-4"
        style={{ boxShadow: '0 1px 2px rgba(26, 46, 31, 0.03)' }}
      >
        <EmailInviteForm
          id="email"
          className="space-y-3"
          label={t('emailLabel')}
          placeholder="spiller@example.com"
          required
          reasons={{
            email_required: t('errors.email_required'),
            already_invited: t('errors.already_invited'),
            rate_limited: t('errors.rate_limited'),
            not_saved: t('errors.not_saved'),
            unknown: t('errors.unknown'),
          }}
          submitLabel={t('inviteSubmit')}
          pendingLabel={t('invitingBusy')}
        >
          {/*
            Honeypot: hidden from real users (display:none + aria-hidden +
            tabIndex=-1), not autofillable (autoComplete=off). Server-side
            silent-rejects when this field comes back populated — see
            actions.ts:sendInvitation. Same field name (`website`) as the
            /login form for consistency.
          */}
          <div aria-hidden="true" style={{ display: 'none' }}>
            <label htmlFor="invite-website">Website</label>
            <input
              id="invite-website"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              defaultValue=""
            />
          </div>
        </EmailInviteForm>
      </div>
    </InviteDock>
  );
}
