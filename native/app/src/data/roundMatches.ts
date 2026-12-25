// #3174: matchene som leser slagene fra rundekortet, fra serveren.
//
// Bare serveren kan svare: en spiller får ikke lese matchene til de andre i
// gruppa, men hullsiden sier hvem av de fire som får slag i sine. Svaret legges
// i spill-bundelen (`gameBundle.ts`), så stillingen regnes uten nett.
//
// **Wire-kontrakten** (ruta og denne fila endres i samme PR):
//   GET /api/games/{id}/round-matches
//       200 { cupName, teamNames, matches: RoundCardMatch[] } · 401 · 404 · 500
import type { RoundCardMatch } from '../../../../lib/cup/matchStanding';
import { callWebRoute } from './webApi';

export interface RoundMatches {
  cupName: string;
  /** Cuplagene, «Furu» og «Gran». Mangler i en bundel fra før lagball. */
  teamNames?: { 1: string; 2: string };
  matches: RoundCardMatch[];
}

/** Kaster når svaret uteble, så kalleren kan beholde matchene den har. */
export async function fetchRoundMatches(gameId: string): Promise<RoundMatches> {
  const call = await callWebRoute(`/api/games/${encodeURIComponent(gameId)}/round-matches`, 'GET');
  if (!call.ok) throw new Error(`Fant ikke matchene: ${call.reason}`);
  const { cupName, teamNames, matches } = call.body as Partial<RoundMatches>;
  if (call.status !== 200 || !Array.isArray(matches)) {
    throw new Error(`Fant ikke matchene: ${call.status}`);
  }
  return { cupName: cupName ?? '', teamNames, matches };
}
