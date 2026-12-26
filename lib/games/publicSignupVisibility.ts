import { roundInviteLinkPath } from '@/lib/appLinks/appLinkPaths';
import type { RegistrationMode } from './registration';
import { isSignupClosed, type CupLinks } from './signupClosed';
import type { GameStatus } from './status';

/**
 * Én regel, ett hjem (#1022): avgjør om et spill får en offentlig
 * påmeldings-flate (landingsside, OG-bilde, plakat) for uinnloggede.
 *
 * Offentlig = publisert og faktisk åpent for påmelding:
 *   - status 'scheduled' (draft er upublisert; active/finished er i gang/ferdig)
 *   - registration_mode 'open' eller 'manual_approval' (invite_only er privat
 *     og skal aldri eksponere spilldata uten innlogging)
 *   - signups_closed_at ikke satt (#543 — arrangøren har ikke stengt manuelt)
 *     og fristen ikke passert (#2482, `isSignupClosed`)
 *   - spillet hører ikke til en cup (#3174, samme regel)
 *
 * Alt annet beholder dagens oppførsel for uinnloggede: redirect til /login
 * med next-param (#559 — aldri 404 på en lenke som kan være gyldig etter
 * innlogging).
 *
 * #2276: the same rule also gates the logged-in discovery list
 * (`getDiscoverableGames`): its open and friend lists go through
 * `isPubliclyViewable`, its club list through `isSignupWindowOpen`, and all
 * three drop the viewer's own games with `isOrganisedBy`.
 */
/**
 * The fields the rule reads, as `ShortIdGame` has them. Spelled out
 * instead of picked from `getGameByShortId`, which is `server-only`: the native
 * app reads this rule too (#3097, the receipt after «Publiser»).
 */
export type PublicSignupVisibilityInput = CupLinks & {
  status: GameStatus;
  registration_mode: RegistrationMode;
  signups_closed_at: string | null;
  signup_deadline?: string | null;
};

/**
 * The signup window (#2276): published and not closed by the organiser. The
 * rule both discovery lists read — logged out (`getPublicDiscoverableGames`)
 * and logged in (`getDiscoverableGames`). Club games use this alone, since
 * membership stands in for the invitation on `invite_only`; every other list
 * goes through `isPubliclyViewable`, which adds the registration mode.
 */
export function isSignupWindowOpen(
  game: Omit<PublicSignupVisibilityInput, 'registration_mode'>,
): boolean {
  return game.status === 'scheduled' && !isSignupClosed(game);
}

/**
 * The organiser rule (#2276): a discovery list never shows the viewer a game
 * they organised. A game without an organiser (`created_by` null, admin-made)
 * is nobody's own game.
 */
export function isOrganisedBy(
  game: { created_by: string | null },
  userId: string,
): boolean {
  return game.created_by === userId;
}

export function isPubliclyViewable(game: PublicSignupVisibilityInput): boolean {
  return (
    isSignupWindowOpen(game) &&
    (game.registration_mode === 'open' || game.registration_mode === 'manual_approval')
  );
}

/**
 * Can someone who was not invited sign up from a list right now (#2269)? The
 * split `getDiscoverableGames` makes between its lists: a club round is open
 * to the club's members on the signup window alone, since membership stands
 * in for the invitation on `invite_only`; any other round needs
 * `isPubliclyViewable`. «Rundene dine» says «påmeldingen er åpen» by it.
 */
export function isOpenForSignups(
  game: PublicSignupVisibilityInput & { group_id: string | null },
): boolean {
  return game.group_id != null ? isSignupWindowOpen(game) : isPubliclyViewable(game);
}

/**
 * #2570: the absolute signup link an organiser shares: the copy field on the
 * admin card and on «Styr spillere», and the poster's QR code (with
 * `?src=plakat`). Always the main domain, so a copied link works wherever it
 * is pasted. Show it only when `isPubliclyViewable` holds.
 *
 * #2748: the path the app claims. With the app it opens the round there; without
 * it the browser goes on to `/signup/<shortId>` (`app/[locale]/pamelding`).
 */
export function signupShareUrl(shortId: string): string {
  return `https://tornygolf.no${roundInviteLinkPath(shortId)}`;
}

/**
 * Mapper `?src=`-query-parameteren til `game_players.signup_source`-verdien.
 * Allowlist-basert: ukjente verdier (og gjentatte params, som Next leverer
 * som array) droppes stille til null — attribusjon er best-effort og skal
 * aldri blokkere en påmelding.
 */
export function signupSourceFromParam(
  src: string | string[] | undefined,
): 'public_page' | 'poster' | null {
  if (src === 'public') return 'public_page';
  if (src === 'plakat') return 'poster';
  return null;
}
