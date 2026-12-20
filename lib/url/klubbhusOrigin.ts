import { first } from './searchParams';

/**
 * Origin marker for pages opened from the Klubbhuset tab (#2487). Klubbhuset is
 * a bottom-nav tab, so a page you open from it (Baner, Spillformater, a club)
 * goes back to the tab instead of to Hjem or a list you never passed through.
 *
 * Two origins: the Klubbhus room (`klubbhuset`, back to /admin) and the Baner
 * list under the tab (`baner`, back to /klubbhuset/baner, #2495), from which a
 * course page or «Legg til en bane» opens.
 *
 * `kilde` rather than `fra`: `?fra=` already means «rematch from game id» on
 * /opprett-spill.
 */
export const KLUBBHUS_ORIGIN_PARAM = 'kilde';

/** The Baner list in Klubbhuset (#2495). */
export const KLUBBHUS_COURSES_PATH = '/klubbhuset/baner';

export type KlubbhusOrigin = 'klubbhuset' | 'baner';

const BACK_HREF: Record<KlubbhusOrigin, string> = {
  klubbhuset: '/admin',
  baner: KLUBBHUS_COURSES_PATH,
};

/** `href` with `kilde=<origin>` appended (`?` or `&` as needed). */
export function withKlubbhusOrigin(href: string, origin: KlubbhusOrigin = 'klubbhuset'): string {
  const sep = href.includes('?') ? '&' : '?';
  return `${href}${sep}${KLUBBHUS_ORIGIN_PARAM}=${origin}`;
}

/** The origin a `kilde` value names, or `null`. An explicit check: «?kilde=constructor» is none. */
export function klubbhusOrigin(raw: string | string[] | undefined): KlubbhusOrigin | null {
  const value = first(raw);
  return value === 'klubbhuset' || value === 'baner' ? value : null;
}

/** Back target for a page that may have been opened from Klubbhuset. */
export function klubbhusBackHref(
  raw: string | string[] | undefined,
  fallback: string,
): string {
  const origin = klubbhusOrigin(raw);
  return origin ? BACK_HREF[origin] : fallback;
}
