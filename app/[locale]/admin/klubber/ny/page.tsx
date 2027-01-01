import { cache } from 'react';
import { getTranslations } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin/auth';
import { AdminShell } from '@/components/ui/AdminShell';
import { TopBar } from '@/components/ui/TopBar';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { createClubForAdmin } from './actions';
import { NewClubForm } from './NewClubForm';

const requireAdminContext = cache(async () => {
  const supabase = await getServerClient();
  await requireAdmin(supabase);
});

/**
 * /admin/klubber/ny — admin create-club form.
 *
 * Admin-only. Creates a club with just a name + a named owner (who must already
 * have a Tørny account). Member cap and duration are set afterwards on the club's
 * detail page, so the create form stays down to the two required fields.
 *
 * Part of #50 (Klubb-eierskap, delegering & tilgangsstyring).
 */
export default async function NyKlubbPage() {
  await requireAdminContext();

  const t = await getTranslations('klubb');

  return (
    <AdminShell>
      <TopBar backHref="/admin/klubber" kicker={t('create.pageKicker')} />
      <PageHeader title={t('create.pageTitle')} />

      <Card>
        <NewClubForm action={createClubForAdmin} />
      </Card>
    </AdminShell>
  );
}
