/**
 * Throws the first read error, for pages that must not show a failed read as an
 * empty one: the route's error screen takes over, with «Prøv igjen».
 */
export function throwOnReadError(...results: { error: unknown }[]): void {
  for (const r of results) if (r.error) throw r.error;
}
