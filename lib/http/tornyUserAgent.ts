/**
 * The `User-Agent` Tørny sends to the open services it reads (#2464):
 * Meteorologisk institutt and Nominatim. Both ask for the app's name and a
 * way to reach us, and both shut out a missing or false agent.
 *
 * Read when called, not when loaded: a script sets the version first.
 */
export function tornyUserAgent(): string {
  return `Torny/${process.env.NEXT_PUBLIC_APP_VERSION || 'dev'} https://tornygolf.no`;
}
