// #3199: finalene uten vinner i et sluttspill for fire, fra serveren. En arrangør som
// ikke spiller selv, har ingen slag på telefonen å regne dem ut fra.
//
// **Wire-kontrakten** (ruta og denne fila endres i samme PR):
//   GET /api/games/{id}/open-matches
//       200 { open: ('final' | 'bronze')[] } · 401 · 404 · 500
import { OPEN_FINALS, type OpenFinal } from '../../../../lib/knockout/openMatches';
import { callWebRoute } from './webApi';

/** `null` når serveren ikke svarte, eller runden ikke er din å avslutte. */
export async function fetchOpenFinals(gameId: string): Promise<OpenFinal[] | null> {
  const call = await callWebRoute(`/api/games/${encodeURIComponent(gameId)}/open-matches`, 'GET');
  if (!call.ok || call.status !== 200 || !Array.isArray(call.body.open)) return null;
  const { open } = call.body;
  return OPEN_FINALS.filter((id) => open.includes(id));
}
