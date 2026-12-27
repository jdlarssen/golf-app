/**
 * splitFormatsForCount — which format the wizard recommends for a player count
 * (#2260).
 *
 * The catalogue arrives sorted by `getFormatsForIntent` (is_primary desc,
 * sort_order, format_slug), so the recommendation is just «the first format
 * that fits», and the order is set in the catalogue, not in code. The three
 * after it are «Andre som passer»; everything else that fits sits behind the
 * «Se alle N som passer» link. Pure logic, no UI dependencies — the native
 * app can read it later.
 *
 * #2462: `preferred` (the answer to the two format questions) takes the
 * recommendation's place when it is in the catalogue and fits the count. The
 * format it pushes down stays first in «Andre»; the count of formats that fit
 * does not change. Otherwise the result is the catalogue's own.
 *
 * Generic over the row (#3097): the web passes `FormatForIntent`, the native
 * app its own catalogue entry. Only `slug` is read.
 *
 * #3199: the app passes its own `fits`, since it can also make a knockout for
 * eight and sixteen. The web leaves it out.
 */

import type { GameMode } from '@/lib/scoring/modes/types';
import { fitsPlayerCount } from './fitsPlayerCount';

/** How many formats «Andre som passer» shows under the recommendation. */
export const OTHER_FORMATS_SHOWN = 3;

/** The one field the split reads. */
type FormatRow = { slug: string };

export type FormatSplit<F extends FormatRow = FormatRow> = {
  /** The first format that fits. Undefined without a count or a fit. */
  recommended: F | undefined;
  /** The next three, plus the selected format when it sits in the rest. */
  others: F[];
  /** Everything else that fits — the whole catalogue without a count. */
  rest: F[];
  /** How many formats fit the count (all three groups together). */
  fittingCount: number;
};

export function splitFormatsForCount<F extends FormatRow>(
  formats: readonly F[],
  count: number | undefined,
  selected: string | undefined,
  preferred?: string,
  fits: (mode: GameMode, count: number) => boolean = fitsPlayerCount,
): FormatSplit<F> {
  if (count === undefined) {
    return {
      recommended: undefined,
      others: [],
      rest: [...formats],
      fittingCount: formats.length,
    };
  }

  const catalogueOrder = formats.filter((f) => fits(f.slug as GameMode, count));
  const preferredFormat = catalogueOrder.find((f) => f.slug === preferred);
  const fitting = preferredFormat
    ? [preferredFormat, ...catalogueOrder.filter((f) => f !== preferredFormat)]
    : catalogueOrder;
  const [recommended, ...after] = fitting;
  const others = after.slice(0, OTHER_FORMATS_SHOWN);
  let rest = after.slice(OTHER_FORMATS_SHOWN);

  // The selection is always on screen: a format picked from the rest (or
  // resumed from a draft) moves up as an extra row in «Andre».
  const selectedInRest = rest.find((f) => f.slug === selected);
  if (selectedInRest) {
    others.push(selectedInRest);
    rest = rest.filter((f) => f !== selectedInRest);
  }

  return { recommended, others, rest, fittingCount: fitting.length };
}
