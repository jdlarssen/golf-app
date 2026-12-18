import { firstName } from '@/lib/firstName';
import { nameInitials } from '@/lib/names/initials';

/**
 * A person's name as the inbox shows it. Its own module, free of the inbox's
 * other imports, so the publish receipt (`lib/games/publishReceipt.ts`) can
 * share it with the native app without pulling the inbox into Metro's bundle
 * (#3097). `inboxSections.ts` re-exports both.
 */
export type InboxPerson = { full: string; short: string; initials: string };

/**
 * A name as the inbox shows it. Drops a trailing ` «kallenavn»`; a masked
 * address (`ol•••@gmail.com`, a user without a name) is kept whole with its
 * first character as the initial; anything else gives the first name and the
 * two-letter initials. `null` for a missing name — the caller picks the
 * catalog fallback.
 */
export function inboxPerson(raw: string | null | undefined): InboxPerson | null {
  if (!raw) return null;
  const full = raw.replace(/\s*«[^»]*»\s*$/, '').trim();
  if (!full) return null;
  if (full.includes('@')) {
    return { full, short: full, initials: (Array.from(full)[0] ?? '?').toUpperCase() };
  }
  return { full, short: firstName(full) ?? full, initials: nameInitials(full) };
}
