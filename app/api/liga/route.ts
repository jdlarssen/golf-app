import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId } from '@/lib/api/appAuth';
import { getMyLeagues } from '@/lib/league/getMyLeagues';
import type { AppLeagueListResponse } from '@/lib/league/appLeagueView';
import { surveyToOpen } from '@/lib/league/surveyOpening';
import { getAdminClient } from '@/lib/supabase/admin';

// «Ligaene dine» på appens Hjem (#2638): ligaene kalleren er med i, som er
// `draft` eller `active`, med den åpne runden og om kalleren har levert den
// eller er i gang. Sammenstillingen bor i `getMyLeagues`.
//
// #2839: `joinable` er `draft`-klubbligaer i klubber kalleren er medlem av og ikke
// står i ennå. Appens klubbseksjon viser dem med «meld deg på».
//
// #3044: `surveyToOpen` er ligaen der spørreskjemaet skal åpne seg selv. Ruta
// leser bare; appen tar åpningen med POST /api/liga/[id]/sporreskjema/vist.
//
// AUTH: `authenticatedUserId` — id-en kommer bare fra det validerte tokenet,
// aldri fra query eller kropp. Lesingen er avgrenset til kallerens egne
// `league_players`-rader.
//
// WIRE (appen speiler den, `lib/league/appLeagueView.ts`):
//   GET 200 { leagues: AppLeagueSummary[], joinable: AppLeagueSummary[],
//             surveyToOpen: string | null }
//       401 { error: 'unauthorized' }
//       500 { error: 'load_failed' }   (appen skjuler da seksjonen)

export async function GET(request: NextRequest) {
  try {
    const userId = await authenticatedUserId(request);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const [leagues, survey] = await Promise.all([
      getMyLeagues(userId),
      // The leagues come whatever happens to this.
      surveyToOpen(getAdminClient(), userId).catch((err: unknown) => {
        console.error('[api/liga] survey to open failed', err);
        return null;
      }),
    ]);
    const body: AppLeagueListResponse = { ...leagues, surveyToOpen: survey };
    return NextResponse.json(body);
  } catch (err) {
    console.error('[api/liga] load failed', err);
    return NextResponse.json({ error: 'load_failed' }, { status: 500 });
  }
}
