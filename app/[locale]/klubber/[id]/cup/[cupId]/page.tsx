import { first } from '@/lib/url/searchParams';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdminOrClubAdminOfCup } from '@/lib/admin/auth';
import { CupManagement } from '@/app/[locale]/admin/cup/[id]/CupManagement';

// #3174: matches their round started without are started after the answer.
export const maxDuration = 60;

type Params = Promise<{ id: string; cupId: string }>;
type SearchParams = Promise<{ error?: string | string[]; status?: string | string[] }>;

/**
 * /klubber/[id]/cup/[cupId] — klubb-cup-styring i klubb-chrome (#524).
 * Gjenbruker den delte CupManagement-komponenten (variant club). Gaten slår opp
 * cupens klubb; ikke-styrer redirectes (RLS backstop på skriv).
 */
export default async function KlubbCupManagePage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { cupId } = await params;
  const sp = await searchParams;
  const supabase = await getServerClient();
  const ctx = await requireAdminOrClubAdminOfCup(supabase, cupId);
  return (
    <CupManagement
      tournamentId={cupId}
      variant="club"
      errorCode={first(sp.error)}
      statusCode={first(sp.status)}
      viewer={{ id: ctx.userId, isAdmin: ctx.isAdmin }}
    />
  );
}
