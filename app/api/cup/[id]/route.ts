import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId, callerScopedClient } from '@/lib/api/appAuth';
import type { AppCupView } from '@/lib/cup/appCupView';
import { appCupLineupSummary } from '@/lib/cup/buildAppCupLineupView';
import { APP_CUP_UNKNOWN_PLAYER, buildAppCupView } from '@/lib/cup/buildAppCupView';
import { lineupAccessFor } from '@/lib/cup/lineupRoute';
import { canViewCupPageAs } from '@/lib/cup/cupPageAccess';
import { getCupSnapshot } from '@/lib/cup/getCupSnapshot';
import { guestResultRounds } from '@/lib/cup/guestResultRounds';
import { getAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/url/isUuid';

// Cup-rommet i appen (#2752): det nettets `/cup/[id]` og `/cup/[id]/resultater`
// viser. Poengene og vinneren regnes på serveren (`getCupSnapshot`), og appen
// regner dem aldri selv.
//
// **Ingen poeng før cupen er avsluttet** (#1468, eierens svar igjen 01.11).
// `buildAppCupView` er det eneste som slipper data ut, så svaret sier ikke mer
// enn skjermen viser, heller ikke til den som leser JSON-en. Unntaket er en bygget
// runde uten skjulte matcher (#3174, eieren 23.12): `buildCupLive` avgjør når.
//
// AUTH: `authenticatedUserId`. Tilgangen er den samme som på nettsiden, med
// samme regel (`canViewCupPageAs`): en personlig cup er åpen for alle innloggede,
// en klubb-cup for deltakerne, klubben og global admin. Medlemskapet leses som
// kalleren. Får kalleren ikke se cupen, svarer ruta 404 som for en cup som ikke
// finnes, så den ikke røper at den finnes. En lesefeil er 500, aldri 404.
//
// WIRE (appen speiler den, `lib/cup/appCupView.ts`):
//   GET 200 AppCupView · 401 unauthorized · 404 not_found · 500 load_failed

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const userId = await authenticatedUserId(request);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    if (!isUuid(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const snapshot = await getCupSnapshot(id, APP_CUP_UNKNOWN_PLAYER);
    if (!snapshot) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const caller = callerScopedClient(request);
    if (!caller) throw new Error('caller-scoped client unavailable');
    const allowed = await canViewCupPageAs(caller, {
      tournamentId: id,
      groupId: snapshot.tournament.group_id,
      roster: snapshot.roster,
      userId,
    });
    if (!allowed) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    // Bare om økter finnes og hva som er avdekket, aldri hva kapteinene har valgt
    // (`canSeeTeamLineup` i `lineupData.ts` vokter uttakene, og de leses ikke her).
    const { data: lineupSessions, error: lineupError } = await getAdminClient()
      .from('cup_lineup_sessions')
      .select('format, slot_count, revealed_at')
      .eq('tournament_id', id)
      .order('session_index', { ascending: true });
    if (lineupError) throw lineupError;
    const lineupAccess = await lineupAccessFor(userId)(id);

    // Which matches the app may open is RLS's answer, read as the caller: a
    // button to a game RLS hides would end in «fant ikke spillet».
    const { data: readable, error: readableError } = await caller
      .from('games')
      .select('id')
      .eq('tournament_id', id);
    if (readableError) throw readableError;

    // Samme regel som rutene som styrer cupen (`requireCupManager`).
    const { data: canManage, error: canManageError } = await caller.rpc('can_manage_tournament', {
      p_tournament_id: id,
    });
    if (canManageError) throw canManageError;

    // Døra til spillerlista viser hvor mange som er påmeldt. Bare for arrangøren av et
    // utkast: lista har ingen lese-policy, og en startet cup har ingen dør dit.
    let participantCount: number | null = null;
    if (canManage === true && snapshot.tournament.status === 'draft') {
      const { count, error: countError } = await getAdminClient()
        .from('tournament_participants')
        .select('user_id', { count: 'exact', head: true })
        .eq('tournament_id', id);
      if (countError) throw countError;
      participantCount = count ?? 0;
    }

    // Når cupen er ferdig, sier appen hvor arrangøren sender resultatet til gjestene.
    const guestResultGameIds =
      canManage === true && snapshot.tournament.status === 'finished'
        ? await guestResultRounds(userId, snapshot.rounds)
        : undefined;

    const body: AppCupView = buildAppCupView(snapshot, {
      userId,
      lineupPending: (lineupSessions ?? []).some((session) => session.revealed_at === null),
      lineup: appCupLineupSummary({
        role: lineupAccess.role,
        participants: lineupAccess.participants,
        sessions: lineupSessions ?? [],
        finished: snapshot.tournament.status === 'finished',
      }),
      unknownLabel: APP_CUP_UNKNOWN_PLAYER,
      readableGameIds: new Set((readable ?? []).map((game) => game.id)),
      canManage: canManage === true,
      participantCount,
      guestResultGameIds,
    });
    return NextResponse.json(body);
  } catch (err) {
    console.error('[api/cup/[id]] load threw', err);
    return NextResponse.json({ error: 'load_failed' }, { status: 500 });
  }
}
