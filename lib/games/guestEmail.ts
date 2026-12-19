/**
 * A guest's addresses (#1009, #3138). Pure and client-safe: the server paths
 * (`createGuestPlayer.ts` and `claimGuestResult.ts`, which re-export it) and
 * the native app's «Send resultatet til gjesten» read the same rule, so an
 * address the server refuses is refused on the phone first (AGENTS trap 4).
 */

export const GUEST_EMAIL_DOMAIN = 'guest.tornygolf.no';

/** Claim-UI-ene bruker denne til å skille «ikke claimet» fra «claim sendt». */
export function isGuestPlaceholderEmail(email: string): boolean {
  return email.toLowerCase().endsWith(`@${GUEST_EMAIL_DOMAIN}`);
}

export function normalizeClaimEmail(raw: unknown): string | null {
  const email = String(raw ?? '').trim().toLowerCase();
  if (!email || !email.includes('@') || email.length > 254) return null;
  // Plassholder-domenet kan aldri være et claim-mål — det ville «claimet»
  // gjesten tilbake til en adresse uten MX.
  if (isGuestPlaceholderEmail(email)) return null;
  return email;
}
