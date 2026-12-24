// native/app/src/data/scoringLinks.ts
// #3174: arrangørens føringslenker, via `/api/cup/[id]/scoring-links`. Reglene bor på
// serveren (`lib/scoringLink/manageLinks.ts`). `url` holder nøkkelen til gruppas kort:
// den lagres ikke på telefonen og skrives aldri i loggen.
import type { ScoringLinkGroup } from '../../../../lib/scoringLink/linkGroup';
import { callWebRoute } from './webApi';

const path = (cupId: string) => `/api/cup/${encodeURIComponent(cupId)}/scoring-links`;

export type LinkChange = { ok: true } | { ok: false; reason: string };

function failureOf(status: number, body: unknown): string {
  if (status === 401) return 'unauthorized';
  const error = (body as { error?: unknown } | null)?.error;
  if (typeof error === 'string') return error;
  if (status === 404) return 'not_found';
  return status === 403 ? 'not_manager' : 'scoring_links_failed';
}

export async function fetchScoringLinks(
  cupId: string,
): Promise<{ ok: true; groups: ScoringLinkGroup[] } | { ok: false; reason: string }> {
  const call = await callWebRoute(path(cupId), 'GET');
  if (!call.ok) return { ok: false, reason: call.reason };
  if (call.status !== 200) return { ok: false, reason: failureOf(call.status, call.body) };
  const groups = (call.body as { groups?: unknown } | null)?.groups;
  return Array.isArray(groups)
    ? { ok: true, groups: groups as ScoringLinkGroup[] }
    : { ok: false, reason: 'scoring_links_failed' };
}

async function change(cupId: string, method: 'POST' | 'DELETE', body: Record<string, unknown>): Promise<LinkChange> {
  const call = await callWebRoute(path(cupId), method, body);
  if (!call.ok) return { ok: false, reason: call.reason };
  return call.status === 200 ? { ok: true } : { ok: false, reason: failureOf(call.status, call.body) };
}

/** `replace`: en ny lenke, og den gamle slutter å virke straks. */
export function createScoringLink(cupId: string, gameId: string, replace: boolean): Promise<LinkChange> {
  return change(cupId, 'POST', { gameId, replace });
}

/** Lenken slutter å virke straks. Slagene blir stående. */
export function turnOffScoringLink(cupId: string, gameId: string): Promise<LinkChange> {
  return change(cupId, 'DELETE', { gameId });
}
