// Shared FormData parser for the side-tournament config fields used by both
// /admin/games/new and /admin/games/[id]/edit actions. Returns a discriminated
// result so each caller can redirect to its own URL with the matching error code.

import { type SideCategoryId } from '@/lib/scoring/sideTournamentConfig';
import type { HoleRange } from '@/lib/scoring/holeSegment';
import { isHoleInRange } from './holeScope';
import { hasSideTournament, sideCategoriesOff } from './sideCategories';
import { parseSideContestHole } from './sideContest';

/**
 * #2283: the hole for each slot, `games.side_ld_holes`/`side_ctp_holes`. One
 * element per slot up to the count; null for a slot without a hole. Null for
 * the whole column when no slot has one, as before the holes existed.
 */
export type SideSlotHoles = (number | null)[] | null;

export type SideTournamentPayload = {
  enabled: boolean;
  ldCount: 0 | 1 | 2;
  ctpCount: 0 | 1 | 2;
  ldHoles: SideSlotHoles;
  ctpHoles: SideSlotHoles;
  /**
   * Skrives til `games.side_disabled_categories`. Arrangøren velger ikke
   * kategorier (#1139), så lista er tom for en hel runde (Full pakke). Velger
   * arrangøren ni hull, får den kategoriene som ikke teller der (#3198), og
   * resultatet leser den, også i app-bygg som alt er installert. Lista regnes på nytt ved
   * hver lagring, så en runde som går tilbake til 18 hull, får den tom igjen.
   */
  disabledCategories: SideCategoryId[];
};

const SIDE_TOURNAMENT_OFF: SideTournamentPayload = {
  enabled: false,
  ldCount: 0,
  ctpCount: 0,
  ldHoles: null,
  ctpHoles: null,
  disabledCategories: [],
};

export type SideTournamentParseResult =
  | { ok: true; payload: SideTournamentPayload }
  | {
      ok: false;
      errorCode:
        | 'bad_side_ld_count'
        | 'bad_side_ctp_count'
        | 'bad_side_ld_holes'
        | 'bad_side_ctp_holes';
    };

/**
 * #2283: `side_ld_hole_N`/`side_ctp_hole_N` for slot 1…count. A field that is
 * missing or blank is a slot without a hole; a slot past the count is never
 * read. Fails on a hole the round does not play (#3198: a nine-hole match has
 * only its nine) and on two slots of one category on the same hole: the flights report per category and hole, so the two slots would
 * share one report.
 */
function parseSlotHoles(
  formData: FormData,
  prefix: 'side_ld_hole_' | 'side_ctp_hole_',
  count: number,
  range: HoleRange,
): { ok: true; holes: SideSlotHoles } | { ok: false } {
  const holes: (number | null)[] = [];
  for (let slot = 1; slot <= count; slot++) {
    const raw = formData.get(`${prefix}${slot}`);
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (text === '') {
      holes.push(null);
      continue;
    }
    const hole = parseSideContestHole(text);
    if (hole === null || !isHoleInRange(hole, range)) return { ok: false };
    holes.push(hole);
  }
  const chosen = holes.filter((hole) => hole !== null);
  if (new Set(chosen).size !== chosen.length) return { ok: false };
  return { ok: true, holes: chosen.length === 0 ? null : holes };
}

/** `range` is the holes the side tournament has (`sideTournamentRange`). */
export function parseSideTournamentFromFormData(
  formData: FormData,
  range: HoleRange,
): SideTournamentParseResult {
  const enabledRaw = formData.get('side_tournament_enabled');
  const enabled = enabledRaw === 'true';

  if (!enabled) return { ok: true, payload: SIDE_TOURNAMENT_OFF };

  const ld = Number(formData.get('side_ld_count'));
  if (!Number.isInteger(ld) || ld < 0 || ld > 2) {
    return { ok: false, errorCode: 'bad_side_ld_count' };
  }
  const ctp = Number(formData.get('side_ctp_count'));
  if (!Number.isInteger(ctp) || ctp < 0 || ctp > 2) {
    return { ok: false, errorCode: 'bad_side_ctp_count' };
  }

  // #3198: a short round without a hole contest has nothing to win, so it is
  // stored as off and every surface agrees with «Klar?».
  if (!hasSideTournament({ enabled, ldCount: ld, ctpCount: ctp }, range)) {
    return { ok: true, payload: SIDE_TOURNAMENT_OFF };
  }

  const ldHoles = parseSlotHoles(formData, 'side_ld_hole_', ld, range);
  if (!ldHoles.ok) {
    return { ok: false, errorCode: 'bad_side_ld_holes' };
  }
  const ctpHoles = parseSlotHoles(formData, 'side_ctp_hole_', ctp, range);
  if (!ctpHoles.ok) {
    return { ok: false, errorCode: 'bad_side_ctp_holes' };
  }

  // Kategori-config er fjernet (#1139). Vi ignorerer bevisst enhver
  // `side_disabled_categories` i FormData, så en håndlaget POST ikke kan slå av
  // kategorier (T3-kompensasjon). Bare hullene avgjør lista.
  return {
    ok: true,
    payload: {
      enabled: true,
      ldCount: ld as 0 | 1 | 2,
      ctpCount: ctp as 0 | 1 | 2,
      ldHoles: ldHoles.holes,
      ctpHoles: ctpHoles.holes,
      disabledCategories: sideCategoriesOff([], range),
    },
  };
}
