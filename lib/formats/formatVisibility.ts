import { MODE_LABELS, type GameMode } from '@/lib/scoring/modes/types';

/**
 * Where a format is kept out, beside `formats.is_active` (#3199). Pure
 * constants: `proxy.ts` imports them.
 */

/**
 * Formats nobody can play yet: the engine knows them, but no app build in the
 * shops can set one up. They have no public rules page, no row in the format
 * guide and no sitemap entry. The minicup leaves the list with its setup screen,
 * and so does Byttelag (#3209).
 */
const NOT_PLAYABLE_YET: ReadonlySet<GameMode> = new Set<GameMode>(['mini_cup', 'mixed_round']);

/** The formats with a public rules page (`/spillformater/<slug>`). */
export const PUBLIC_FORMAT_SLUGS: readonly GameMode[] = (
  Object.keys(MODE_LABELS) as GameMode[]
).filter((mode) => !NOT_PLAYABLE_YET.has(mode));

/** The rules page of a format, or `undefined` when it has none to link to. */
export function rulesPageHref(mode: GameMode): string | undefined {
  return PUBLIC_FORMAT_SLUGS.includes(mode) ? `/spillformater/${mode}` : undefined;
}

/**
 * Formats that are set up in the app only. The web shows their boards, but its
 * wizard has no controls for the setup, also when the format is on in the
 * catalogue.
 */
export const APP_SETUP_ONLY_FORMATS: ReadonlySet<string> = new Set<GameMode>([
  'mini_cup',
  'mixed_round',
]);

/**
 * Whether the web can offer the same round once more («Revansje?», «Som sist»).
 * Not for Byttelag (#3209): its wizard would open without the setup.
 */
export const canRepeatOnWeb = (mode: string): boolean => mode !== 'mixed_round';
