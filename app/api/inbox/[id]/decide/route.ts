import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId, callerScopedClient } from '@/lib/api/appAuth';
import { refusalBody } from '@/lib/api/refusalBody';
import { decideFromInbox } from '@/lib/notifications/decideFromInbox';
import { inboxPerson } from '@/lib/notifications/inboxSections';
import { getInboxTranslator } from '@/lib/notifications/inboxTranslator';
import type { NotificationPayload } from '@/lib/notifications/types';
import { isUuid } from '@/lib/url/isUuid';

// «Godta» og «Avslå» i appens innboks (#2759): samme kjerne som webbens innboks
// og påmeldingssiden, så samme regel avgjør hvem som kan svare (#2440).
//
// #3104 B6: også «Godkjenn» og «Avvis» på et baneforslag (`course_change_proposed`,
// til admin), med samme kjerne som Sekretariatet (`decideCourseProposal`).
//
// **`id` er varselets id, og request_id / proposal_id leses fra varselet.** Med
// kallerens egen klient, så en fremmed id gir 404 uten å si noe om raden.
// Kroppen bærer bare svaret; en id der blir aldri lest (`webApi.ts`).
//
// WIRE:
//   POST { decision: 'approve' | 'reject' }
//     200 påmelding: { outcome: 'approved' | 'rejected', gameName, teamName: string | null, name: string | null }
//         (`name` er fornavnet til den som ba om å bli med, til statuslinja)
//     200 baneforslag: { kind: 'course', outcome, courseName, courseSlug, status,
//                        gameName, teamName: null, name: string | null }
//         (`status` er statuslinja ferdig skrevet. `gameName` = banenavnet,
//         `teamName` og `name` er der fordi appen fra før krever `gameName` for å
//         lese et 200 som et ja; den skriver da sin egen påmeldingslinje til
//         appen leser `status`.)
//     400 { error: 'invalid_decision' | 'not_decidable' }
//     401 { error: 'unauthorized' }
//     403 { error: 'forbidden' }
//     404 { error: 'not_found' }
//     409 { error: 'not_pending' | 'request_not_found' | 'game_not_found'
//                  | 'game_locked' | 'no_team_slot' | 'knockout_player_twice'
//                  | 'proposal_not_found' | 'course_not_found' | 'hole_count_locked'
//                  | 'course_changed' | 'bad_payload' }
//         { error: 'game_locked', reason: 'cup_roster_locked' } for en runde i en cup:
//         `reason` er for apper som kjenner koden (`refusalBody`)
//     500 { error: 'failed' }

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await authenticatedUserId(request);
    const client = callerScopedClient(request);
    if (!userId || !client) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const decision = await readDecision(request);
    if (!decision) return NextResponse.json({ error: 'invalid_decision' }, { status: 400 });

    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const { data: row, error } = await client
      .from('notifications')
      .select('kind, payload')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle<{ kind: string; payload: unknown }>();
    if (error) throw error;
    if (!row) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    if (row.kind === 'course_change_proposed') {
      const p = row.payload as NotificationPayload<'course_change_proposed'>;
      if (!p.proposal_id) return NextResponse.json({ error: 'not_decidable' }, { status: 400 });
      const result = await decideFromInbox({
        client,
        userId,
        notificationId: id,
        proposalId: p.proposal_id,
        decision,
      });
      if (result.ok) {
        // The app reads in Norwegian (`app/api/inbox/route.ts`).
        const t = await getInboxTranslator('no');
        return NextResponse.json({
          kind: 'course',
          outcome: result.outcome,
          courseName: result.courseName,
          courseSlug: result.courseSlug,
          status: t(result.outcome === 'approved' ? 'status.courseApproved' : 'status.courseRejected', {
            courseName: result.courseName,
          }),
          gameName: result.courseName,
          teamName: null,
          name: inboxPerson(p.requester_name)?.short ?? null,
        });
      }
      return failure(result.reason);
    }

    if (row.kind !== 'registration_request') {
      return NextResponse.json({ error: 'not_decidable' }, { status: 400 });
    }
    const payload = row.payload as NotificationPayload<'registration_request'>;
    if (!payload.request_id) return NextResponse.json({ error: 'not_decidable' }, { status: 400 });

    const result = await decideFromInbox({
      client,
      userId,
      notificationId: id,
      requestId: payload.request_id,
      decision,
    });
    if (result.ok) {
      return NextResponse.json({
        outcome: result.outcome,
        gameName: result.gameName,
        teamName: result.teamName,
        name: inboxPerson(payload.requester_name)?.short ?? null,
      });
    }
    return failure(result.reason);
  } catch (err) {
    console.error('[api/inbox/decide] failed', err);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}

/** 403 for no access, 500 for an error, 409 for the rest: the matter is settled or cannot be taken in. */
function failure(reason: string) {
  if (reason === 'error') return NextResponse.json({ error: 'failed' }, { status: 500 });
  return NextResponse.json(refusalBody(reason), { status: reason === 'forbidden' ? 403 : 409 });
}

async function readDecision(request: NextRequest): Promise<'approve' | 'reject' | null> {
  try {
    const body = (await request.json()) as { decision?: unknown };
    return body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
  } catch {
    return null;
  }
}
