import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { getAdminClient } from '@/lib/supabase/admin';
import { gameInviteExpiresAtFromNow } from '@/lib/auth/inviteExpiry';
import { isDisposableEmailDomain } from '@/lib/auth/disposableEmail';
import { isMiniCupRosterLocked } from '@/lib/games/miniCupGuard';
import { isKnockoutPlayerTwice, KNOCKOUT_PLAYER_TWICE } from '@/lib/knockout/ballGuard';
import { getInviteEligibleIds } from '@/lib/games/inviteEligibility';
import { findForeignGuestIds } from '@/lib/games/guestOwnership';
import { joinTeeGenders } from '@/lib/games/joinTeeGenders';
import { notifyInvitedToGame } from '@/lib/notifications/notifyInvitedToGame';
import { sendInviteNotification } from '@/lib/mail/inviteNotification';
import {
  extendAndMailInvitation,
  inviteMailSenderName,
} from '@/lib/games/extendAndMailInvitation';
import { isRosterFull, organizerPlayerCap } from '@/lib/games/teamFormatLimits';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { isRosterLocked } from '@/lib/games/status';
import { emailMatchPattern } from '@/lib/supabase/emailMatch';
import { isPlausibleInviteEmail, normalizeInviteEmail } from '@/lib/games/inviteEmail';
import { inBundle, readFailed, type BundleLinks } from '@/lib/games/roundBundle';
import { getBlockedPairIds } from '@/lib/moderation/blockedPairs';
import { getCoPlayerIds } from '@/lib/users/getCoPlayerIds';
import { stableId } from '@/lib/ids/stableId';

// E-post-invitasjons-kjernen (#1919): ett hjem for «arrangøren inviterer en
// e-post inn i en runde».
//
// Regelen bodde inni server-action-en `inviteEmailToGame`
// (`app/[locale]/admin/games/[id]/inviteToGameActions.ts`), og hver eneste gren
// endte i `redirect()` — altså ikke kallbar fra en HTTP-rute. Da appen skulle få
// samme handling via `app/api/games/[id]/invite`, ville en kopi gitt regelen to
// hjem (AGENTS trap 4). Presedensen er `lib/games/remindUnsubmitted.ts` (#1891)
// og `lib/games/withdrawSelf.ts` (#1917), som gjorde den samme reisen.
//
// Picker-add («legg til en registrert spiller») fulgte etter i #2215
// (`addExistingPlayerToGameCore`), da appen fikk sin rute for den. Den og
// e-post-grenen for en eksisterende konto deler port og skriving, så reglene for
// å legge til en konto har ett hjem.
//
// **Authz ligger hos kalleren.** Modulen spør ALDRI hvem som ringer: den har
// ingen sesjon å spørre om. Hver kaller må ha gatet FØR den kaller hit —
//   - server-action: `requireAdminOrCreator` (redirect til / uten tilgang)
//   - HTTP-rute: `authenticatedUserId` + `gameOrganiserAccess` (lib/api/appAuth)
// Ny kaller uten en slik port = et endepunkt der hvem som helst kan invitere seg
// inn i en fremmed runde. Det er den ene feilen denne fila kan gjøre mulig.
//
// ⚠️ **`isAdmin` og `inviterUserId` ER venne-/klubb-porten på rute-stien.**
// Webben leser med sin RLS-klient, så 0072-policyene står som et andre lag der.
// Ruta sender service-role-klienten, og da no-op-er 0115-triggeren (`auth.uid()`
// er NULL under service-role). Da er `getInviteEligibleIds`-sjekken under den
// ENESTE håndhevelsen av scopingen. Begge parametrene må alltid være ekte.
//
// **Klienten sendes inn, den hentes ikke.** Webben beholder sine RLS-skrivinger
// (minst mulig blast-radius på en flate som er i produksjon); ruta sender
// `getAdminClient()`. Hvilke kontoer som regnes som kjente, avgjør ingen av
// klientene: K10-1 (#3042) leser det fra medspiller-hjemmet (`getCoPlayerIds`),
// så nettsiden og appen svarer likt (#2358). Før K10-1 var det kallerens
// RLS-synlighet, men fra 0263 ser en arrangør som ikke spiller, også spillerne
// i egne runder. Ett unntak står igjen med et eksplisitt `getAdminClient()`
// i koden: frist-forlengelsen på en åpen invitasjon, fordi den eneste
// UPDATE-policyen på `invitations` er «self mark accepted» — en ikke-admin
// arrangørs bruker-klient ville truffet 0 rader (AGENTS trap 2/3).
//
// **`expireGameCache` hører til her**, ikke hos kallerne: en revalidering ÉN av
// to kallere glemmer er en stille feil (samme presedens som
// `lib/games/withdrawSelf.ts` og `lib/games/endGameCore.ts`). Begge kallstedene
// kjører i Next-runtime; en test som kaller hit må `vi.mock('next/cache')`.

/**
 * Hvorfor invitasjonen ikke gikk gjennom.
 *
 * Kodene er kjernens eget vokabular. Webbens query-verdier (`invite_invalid_email`
 * med prefiks, resten uten) bor i skall-action-en, og wire-kodene i ruta —
 * ingen av dem skrives av her.
 */
export type InviteRefusal =
  | 'invalid_email'
  | 'disposable_email'
  | 'not_found'
  | 'game_locked'
  | 'cup_roster_locked'
  | 'game_full'
  | 'invite_not_allowed'
  | typeof KNOCKOUT_PLAYER_TWICE
  | 'db_players'
  | 'invite_failed'
  | 'mail_failed';

/**
 * `added` = e-posten tilhørte en registrert bruker, som nå står på rosteret
 * (ingen mail — de er i appen, og `notifyInvitedToGame` fyrte). Er spillet et
 * utkast, kommer varselet først når det publiseres (#2445).
 * `sent` = `invitations`-raden finnes og Resend-mailen gikk ut.
 * `held` = `invitations`-raden finnes (ny, eller med forlenget frist), men
 * spillet er et utkast: e-posten går ut når det publiseres
 * (`sendHeldGameInvites`, #2445).
 */
export type InviteOutcome =
  | { ok: true; kind: 'added' | 'sent' | 'held'; email: string }
  | { ok: false; reason: InviteRefusal };

/**
 * Hvorfor «legg til en eksisterende spiller» ble avvist. Grunnene fra
 * `InviteRefusal`, og én egen: spilleren står i en annen ball i sluttspillet.
 */
export type AddExistingPlayerRefusal =
  | Extract<
      InviteRefusal,
      'not_found' | 'game_locked' | 'cup_roster_locked' | 'invite_not_allowed' | 'game_full' | 'db_players'
    >
  | typeof KNOCKOUT_PLAYER_TWICE;

/** `alreadyOnRoster` = raden fantes fra før (23505), og ingen ny notify gikk ut. */
export type AddExistingPlayerOutcome =
  | { ok: true; alreadyOnRoster: boolean }
  | { ok: false; reason: AddExistingPlayerRefusal };

type GameSnapshot = {
  id: string;
  name: string;
  status: 'draft' | 'scheduled' | 'active' | 'finished';
  game_mode: string;
  group_id: string | null;
  mode_config: { team_size?: number } | null;
  tournament_id: string | null;
  created_at: string;
} & BundleLinks;

// #2321: the address rule moved to `lib/games/inviteEmail.ts` so the wizard
// reads the same one. Re-exported for the web action's redirect URL.
export { normalizeInviteEmail };

/**
 * Inviter en e-post inn i en runde.
 *
 * To grener, nøyaktig som før flyttingen:
 *  - Adressen tilhører en registrert bruker → rett på rosteret, ingen mail.
 *  - Ukjent adresse → `invitations`-rad + spill-spesifikk Resend-mail.
 *
 * Idempotent begge veier: en duplikat `game_players`-rad svelges uten ny
 * notify, og en åpen invitasjon for samme (adresse, spill) får fristen forlenget
 * og mailen sendt på nytt i stedet for en ny rad.
 *
 * Er spillet et utkast, går ingen mail ut (#2445): raden lagres som før, og
 * `sendHeldGameInvites` sender den når spillet publiseres (`kind: 'held'`).
 */
export async function inviteEmailToGameCore(params: {
  client: SupabaseClient<Database>;
  gameId: string;
  inviterUserId: string;
  /** Visningsnavnet i mailen. `null` faller til rolle-fallbacken. */
  inviterName: string | null;
  isAdmin: boolean;
  rawEmail: string;
  /**
   * Kallerens medspillere (`getCoPlayerIds`), når kalleren alt har lest dem:
   * `sendPublishInvites` leser dem én gang for alle adressene. Utelatt: de
   * leses her, og bare når adressen har en konto.
   */
  coPlayerIds?: ReadonlySet<string>;
  /**
   * For the addresses of a new round, which a second try sends again: an address
   * that already has its invitation or its place gets neither mail nor
   * notification, also when two tries run at the same time.
   */
  once?: boolean;
}): Promise<InviteOutcome> {
  const { client, gameId, inviterUserId, inviterName, isAdmin, once } = params;

  const email = normalizeInviteEmail(params.rawEmail);
  if (!isPlausibleInviteEmail(email)) {
    return { ok: false, reason: 'invalid_email' };
  }

  // Disposable-domener blokkeres for arrangører som ikke er admin (#422).
  // Admin og trusted-creators er bevisst u-guardet (kurator-modellen — de
  // inviterer folk de allerede har avklart med).
  if (!isAdmin && isDisposableEmailDomain(email)) {
    return { ok: false, reason: 'disposable_email' };
  }

  const game = await loadGameForInvite(client, gameId);
  if (!game) return { ok: false, reason: 'not_found' };

  if (isRosterLocked(game.status)) {
    return { ok: false, reason: 'game_locked' };
  }
  // #3174: a player on the card alone is in none of its matches.
  const bundled = await inBundle(client, gameId, game).catch(readFailed);
  if (bundled !== false) return { ok: false, reason: bundled ? 'cup_roster_locked' : 'db_players' };

  const full = await isFull(client, game);
  if (full && !once) {
    return { ok: false, reason: 'game_full' };
  }

  // Eksisterende bruker? Da går vi rett til picker-add-stien.
  const existingUser = await findKnownUserByEmail({
    email,
    inviterUserId,
    isAdmin,
    coPlayerIds: params.coPlayerIds,
  });

  // Before the full check: the first try may have taken the last places itself.
  if (once && (await reachedBefore({ game, email, userId: existingUser?.id }))) {
    return { ok: true, kind: existingUser ? 'added' : 'sent', email };
  }
  if (full) return { ok: false, reason: 'game_full' };

  if (existingUser) {
    return addExistingUser({
      client,
      gameId,
      inviterUserId,
      isAdmin,
      email,
      groupId: game.group_id,
      recipientUserId: existingUser.id,
      once,
    });
  }

  // #3019: an address the inviter does not know may still belong to someone
  // they have a block with (the block ended the friendship that made the
  // account known). Then nothing is written and no mail goes out, and the answer is
  // the one a sent invitation gets, so the block stays hidden. afterLogin
  // skips such an invitation too, so an older one never lands on the roster.
  if (!isAdmin && (await isBlockedAddress(inviterUserId, email))) {
    return { ok: true, kind: game.status === 'draft' ? 'held' : 'sent', email };
  }

  return inviteUnknownEmail({
    client,
    gameId,
    inviterUserId,
    inviterName,
    isAdmin,
    email,
    game,
    once,
  });
}

/** The id of the invitation a new round sends an address (`once`). */
function onceInvitationId(gameId: string, email: string): string {
  return stableId(['invitation', gameId, email]);
}

/**
 * True when an earlier try reached the address (`once`): it has an invitation,
 * accepted or not, or its player has a place or has been told. A player who was
 * reached and is not in the round has left it, and is not put back. A failed read
 * throws.
 */
async function reachedBefore(args: {
  game: GameSnapshot;
  email: string;
  userId: string | undefined;
}): Promise<boolean> {
  const { game, email, userId } = args;
  const admin = getAdminClient();
  const head = { count: 'exact', head: true } as const;
  const answers = await Promise.all([
    admin.from('invitations').select('id', head).eq('game_id', game.id).filter('email', 'imatch', emailMatchPattern(email)),
    ...(userId
      ? [
          admin.from('game_players').select('user_id', head).eq('game_id', game.id).eq('user_id', userId),
          admin
            .from('notifications')
            .select('id', head)
            .eq('kind', 'invite')
            .eq('user_id', userId)
            .eq('payload->>game_id', game.id)
            // A round made again with the same id is another round.
            .gte('created_at', game.created_at),
        ]
      : []),
  ]);
  for (const { error } of answers) if (error) throw error;
  return answers.some(({ count }) => (count ?? 0) > 0);
}

/**
 * #3019: true when `email` belongs to an account that has a block with the
 * inviter. A failed read counts as no block: it must never stop every
 * invitation, and the rare miss is a mail the blocker can ignore.
 */
async function isBlockedAddress(inviterUserId: string, email: string): Promise<boolean> {
  try {
    // The blocks first: most inviters have none, and then no address lookup runs.
    const blocked = await getBlockedPairIds(inviterUserId);
    if (blocked.size === 0) return false;
    const { data, error } = await getAdminClient()
      .from('users')
      .select('id')
      .filter('email', 'imatch', emailMatchPattern(email))
      .is('deleted_at', null)
      .maybeSingle<{ id: string }>();
    if (error) throw new Error(error.message);
    return data ? blocked.has(data.id) : false;
  } catch (err) {
    console.error('[inviteEmailToGameCore] block lookup failed', err);
    return false;
  }
}

/**
 * Legg en registrert bruker rett på rosteret — picker-add (#2215).
 *
 * Webbens «Inviter spillere»-liste og appens «Legg til spiller» (via
 * `POST /api/games/[id]/players/[userId]`) kaller begge hit. Før dette bodde
 * reglene i en kopi i webbens server-action, og appen skrev raden selv under
 * RLS uten `invite`-varsel og uten cache-tømming.
 *
 * Rekkefølgen er webbens slik den sto i server-action-en, og den er ikke
 * e-post-kjernens: der sjekkes plassen FØR venne-porten (porten ligger inne i
 * eksisterende-bruker-grenen), her kommer porten først. Avvisningskoden en
 * arrangør ser når begge slår til, følger derfor døra hen brukte, som før.
 *
 * Authz ligger hos kalleren (se filhodet). `isAdmin` og `inviterUserId` må være
 * den EKTE kallerens: på rute-stien er venne-porten under den eneste sjekken.
 */
export async function addExistingPlayerToGameCore(params: {
  client: SupabaseClient<Database>;
  gameId: string;
  inviterUserId: string;
  isAdmin: boolean;
  recipientUserId: string;
}): Promise<AddExistingPlayerOutcome> {
  const { client, gameId, inviterUserId, isAdmin, recipientUserId } = params;

  const game = await loadGameForInvite(client, gameId);
  if (!game) return { ok: false, reason: 'not_found' };

  if (isRosterLocked(game.status)) {
    return { ok: false, reason: 'game_locked' };
  }
  // #3174: a player on the card alone is in none of its matches.
  const bundled = await inBundle(client, gameId, game).catch(readFailed);
  if (bundled !== false) return { ok: false, reason: bundled ? 'cup_roster_locked' : 'db_players' };

  const allowed = await mayAddExistingUser({
    inviterUserId,
    isAdmin,
    recipientUserId,
    groupId: game.group_id,
  });
  if (!allowed) return { ok: false, reason: 'invite_not_allowed' };

  if (await isFull(client, game)) {
    return { ok: false, reason: 'game_full' };
  }

  const written = await writeExistingUser({
    client,
    gameId,
    inviterUserId,
    recipientUserId,
  });
  if (!written.ok) return written;
  return { ok: true, alreadyOnRoster: written.duplicate };
}

/**
 * Kontoen bak adressen, men bare hvis den er kjent for kalleren (#2207).
 *
 * `users.email` er ikke lesbar for innloggede, så oppslaget på adressen går
 * via admin-klienten. Kontoen er kjent når kalleren er admin, når det er
 * kalleren selv, eller når den er en av kallerens medspillere. En ukjent konto
 * behandles som ukjent adresse (e-post-grenen).
 *
 * K10-1 (#3042): «kjent» var «synlig under kallerens RLS». Det er det samme
 * settet for alle unntatt arrangøren som ikke spiller: fra 0263 ser hen også
 * spillerne i egne runder, og da svarte venne-porten `invite_not_allowed` der
 * mailen før gikk ut. Medspiller-hjemmet gir samme svar som før 0263, på
 * nettsiden og i appen (#2358). En feilet medspiller-lesing gir tom liste, så
 * adressen behandles som ukjent, slik en feilet synlighetssjekk gjorde.
 */
async function findKnownUserByEmail(args: {
  email: string;
  inviterUserId: string;
  isAdmin: boolean;
  coPlayerIds: ReadonlySet<string> | undefined;
}): Promise<{ id: string } | null> {
  const { email, inviterUserId, isAdmin } = args;
  const { data: found } = await getAdminClient()
    .from('users')
    .select('id')
    .filter('email', 'imatch', emailMatchPattern(email))
    .maybeSingle<{ id: string }>();
  if (!found) return null;
  if (isAdmin || found.id === inviterUserId) return found;

  const coPlayerIds = args.coPlayerIds ?? new Set(await getCoPlayerIds(inviterUserId));
  return coPlayerIds.has(found.id) ? found : null;
}

/**
 * Grenen der adressen alt har en konto: samme port og samme skriving som
 * picker-add (`addExistingPlayerToGameCore`), bare med e-post-kjernens
 * resultat-form.
 *
 * Venne-/klubb-scopingen (#906, felle #3 — server er den egentlige authz) står
 * her og ikke i ukjent-adresse-grenen under, med vilje: å invitere en ny e-post
 * ER venne-anskaffelses-stien, mens å legge til en eksisterende konto er det
 * samme som å plukke den fra lista.
 */
async function addExistingUser(args: {
  client: SupabaseClient<Database>;
  gameId: string;
  inviterUserId: string;
  isAdmin: boolean;
  email: string;
  groupId: string | null;
  recipientUserId: string;
  once?: boolean;
}): Promise<InviteOutcome> {
  const { client, gameId, inviterUserId, isAdmin, email, recipientUserId } = args;

  const allowed = await mayAddExistingUser({
    inviterUserId,
    isAdmin,
    recipientUserId,
    groupId: args.groupId,
  });
  if (!allowed) return { ok: false, reason: 'invite_not_allowed' };

  const written = await writeExistingUser({
    client,
    gameId,
    inviterUserId,
    recipientUserId,
    once: args.once,
  });
  if (!written.ok) return written;
  return { ok: true, kind: 'added', email };
}

/**
 * Venne-/klubb-porten for en eksisterende konto (#906). Admin er unntatt
 * (kurator-modellen); seg selv er alltid lov. Én funksjon for begge dørene, så
 * regelen ikke kan drifte mellom e-post-grenen og picker-add.
 */
async function mayAddExistingUser(args: {
  inviterUserId: string;
  isAdmin: boolean;
  recipientUserId: string;
  groupId: string | null;
}): Promise<boolean> {
  const { inviterUserId, isAdmin, recipientUserId, groupId } = args;
  if (isAdmin || recipientUserId === inviterUserId) return true;
  const eligible = await getInviteEligibleIds(inviterUserId, groupId);
  if (!eligible.has(recipientUserId)) return false;
  // Audit 20.11 (0251): sharing a round with a guest is not enough. A guest
  // is added only by the one who made it, or who already has it in a round
  // of their own. The app's route writes with the service role, so the
  // database guard does not cover it. A failed lookup refuses.
  try {
    const foreign = await findForeignGuestIds(inviterUserId, [recipientUserId]);
    return !foreign.has(recipientUserId);
  } catch (error) {
    console.error('[mayAddExistingUser] guest lookup failed', error);
    return false;
  }
}

/**
 * Rosterraden for en eksisterende konto, varselet og cache-tømmingen.
 *
 * `duplicate` = raden fantes fra før. Det er suksess (intensjonen er oppfylt),
 * men uten nytt varsel.
 */
async function writeExistingUser(args: {
  client: SupabaseClient<Database>;
  gameId: string;
  inviterUserId: string;
  recipientUserId: string;
  once?: boolean;
}): Promise<
  | { ok: true; duplicate: boolean }
  | { ok: false; reason: 'game_locked' | 'db_players' | typeof KNOCKOUT_PLAYER_TWICE }
> {
  const { client, gameId, inviterUserId, recipientUserId } = args;

  // #2209: the invitee's tee category from the profile, clamped to the tee.
  const teeGenders = await joinTeeGenders(gameId, [recipientUserId]);
  const { error: insertError } = await client.from('game_players').insert({
    game_id: gameId,
    user_id: recipientUserId,
    team_number: null,
    flight_number: null,
    course_handicap: null,
    // #463: arrangør legger til en annen bruker → ikke bekreftet ennå.
    accepted_at: null,
    tee_gender: teeGenders[recipientUserId],
  });

  // Idempotent: hvis spilleren allerede er på rosteren (UNIQUE-violation
  // på (game_id, user_id)) returnerer Postgres '23505'. Da swallow vi —
  // intensjonen var allerede oppfylt, men vi skal ikke fyre en ny notify.
  const duplicate =
    insertError != null &&
    (insertError.code === '23505' ||
      String(insertError.message ?? '').toLowerCase().includes('duplicate'));

  if (insertError && !duplicate) {
    console.error('[inviteToGameCore] existing-user insert failed', insertError);
    if (isKnockoutPlayerTwice(insertError)) return { ok: false, reason: KNOCKOUT_PLAYER_TWICE };
    // #3199: the minicup started after the caller read the status.
    return { ok: false, reason: isMiniCupRosterLocked(insertError) ? 'game_locked' : 'db_players' };
  }

  if (!duplicate && recipientUserId !== inviterUserId) {
    await notifyInvitedToGame({ recipientUserId, gameId, inviterUserId, once: args.once });
  }

  expireGameCache(gameId);
  return { ok: true, duplicate };
}

/** Grenen der adressen ikke har en konto: `invitations`-rad + mail. */
async function inviteUnknownEmail(args: {
  client: SupabaseClient<Database>;
  gameId: string;
  inviterUserId: string;
  inviterName: string | null;
  isAdmin: boolean;
  email: string;
  game: GameSnapshot;
  once?: boolean;
}): Promise<InviteOutcome> {
  const { client, gameId, inviterUserId, inviterName, isAdmin, email, game, once } = args;
  const invitedByName = inviteMailSenderName(inviterName, isAdmin);
  // #2445 (orchestrator's decision 03.10): a draft holds the e-mail, as it
  // holds the notices. The row is written, or its deadline extended, as on a
  // published game, but no mail goes out until the game is published
  // (sendHeldGameInvites). The invitee would otherwise get the game's name for
  // a game they cannot open.
  const held = game.status === 'draft';

  // #2358: en ikke-admin gjenbruker bare invitasjoner hen selv har sendt —
  // det RLS gir webben («invitations creator game-invite select», 0092). Ruta
  // leser med tjenesteklienten, så filteret står her og ikke i policyen alene:
  // uten det forlenget appen en kapteins eller en admins invitasjon og sendte
  // den på nytt i arrangørens navn. En admin ser alle, som under RLS.
  let openInvites = client
    .from('invitations')
    .select('id, token, expires_at')
    .filter('email', 'imatch', emailMatchPattern(email))
    .eq('game_id', gameId)
    .is('accepted_at', null);
  if (!isAdmin) openInvites = openInvites.eq('invited_by', inviterUserId);
  const { data: existingInvite } = await openInvites.maybeSingle<{
    id: string;
    token: string;
    expires_at: string;
  }>();

  if (existingInvite && once) return { ok: true, kind: 'sent', email };

  if (existingInvite) {
    // «Send på nytt» means «give this person a fresh chance» (#1381/#1613):
    // the helper pushes the deadline out a full TTL BEFORE mailing, so an
    // expired-but-unaccepted invitation never produces a mail the login gate
    // refuses. The write goes through the admin client: the only invitations
    // UPDATE policy is «self mark accepted», so a non-admin organiser's
    // user-client write would silently match 0 rows (AGENTS.md trap 2/3);
    // authz for this path is the caller's gate.
    //
    // A failed extension means no mail and the error banner. A failed mail is
    // best-effort here: the row exists, and a spurious error would only
    // confuse the organiser. On a draft only the deadline moves (#2445).
    const outcome = await extendAndMailInvitation({
      client: getAdminClient(),
      invitationId: existingInvite.id,
      expiresAt: gameInviteExpiresAtFromNow(),
      mail: held
        ? null
        : {
            to: email,
            invitedByName,
            gameName: game.name,
            gameMode: game.game_mode,
            inviteToken: existingInvite.token,
          },
      label: 'inviteEmailToGameCore.extendExpiry',
    });
    if (outcome === 'extend_failed') return { ok: false, reason: 'invite_failed' };

    expireGameCache(gameId);
    return { ok: true, kind: outcome === 'extended' ? 'held' : 'sent', email };
  }

  const expiresAt = gameInviteExpiresAtFromNow();
  const inviteToken = randomUUID();
  const { data: insertedInvitation, error: insertError } = await client
    .from('invitations')
    .insert({
      ...(once ? { id: onceInvitationId(gameId, email) } : {}),
      email,
      token: inviteToken,
      invited_by: inviterUserId,
      game_id: gameId,
      expires_at: expiresAt,
    })
    .select('id')
    .single<{ id: string }>();
  // Another try wrote the invitation, and sends it.
  if (once && insertError?.code === '23505') return { ok: true, kind: 'sent', email };
  if (insertError) {
    console.error('[inviteToGameCore] invitations insert failed', insertError);
    return { ok: false, reason: 'invite_failed' };
  }

  // #2445: the row is the held invitation; publishing mails it. No mail, so
  // no rollback either.
  if (held) {
    expireGameCache(gameId);
    return { ok: true, kind: 'held', email };
  }

  try {
    await sendInviteNotification({
      to: email,
      invitedByName,
      gameName: game.name,
      gameMode: game.game_mode,
      inviteToken,
      expiresAt,
    });
  } catch (err) {
    console.error('[inviteToGameCore] mail failed', err);
    // Roll back the just-inserted invitations row so the organiser can retry
    // the same email address and get a fresh insert + send. Without this,
    // the idempotent check at the top of this branch finds the orphaned row
    // and silently short-circuits without ever sending the mail — stranding
    // the invitee permanently.
    //
    // Scoped by primary key (row id returned from INSERT … RETURNING) to avoid
    // accidentally deleting a concurrently inserted pending invite for the same
    // email + game (#705).
    if (insertedInvitation?.id) {
      const { error: deleteErr } = await client
        .from('invitations')
        .delete()
        .eq('id', insertedInvitation.id);
      if (deleteErr) {
        console.error('[inviteToGameCore] rollback delete failed', deleteErr);
      }
    }
    return { ok: false, reason: 'mail_failed' };
  }

  expireGameCache(gameId);
  return { ok: true, kind: 'sent', email };
}

/**
 * Spillet, eller `null` når det ikke finnes.
 *
 * Error ≠ absence (#1445): en forbigående spørrings-feil KASTER — til rutas 500
 * eller sidens error-boundary, begge retryable — i stedet for å påstå at spillet
 * ikke finnes. Bare et ekte 0-rads-svar blir `null`.
 */
async function loadGameForInvite(
  client: SupabaseClient<Database>,
  gameId: string,
): Promise<GameSnapshot | null> {
  const { data, error } = await client
    .from('games')
    .select('id, name, status, game_mode, group_id, mode_config, is_round_card, source_game_id, tournament_id, created_at')
    .eq('id', gameId)
    .maybeSingle<GameSnapshot>();

  if (error) {
    console.error('[inviteToGameCore] game fetch failed', { gameId, error });
    throw error;
  }
  return data ?? null;
}

/**
 * Format-taket for arrangørens legg-til-stier (#2059): taket påmeldings-lenka
 * leser (`organizerPlayerCap`), talt over IKKE-trukne spillere så en trukket
 * spiller aldri får runden til å se full ut. Håndheves bare her — det finnes
 * ingen DB-constraint bak den, så to faner som legger til samtidig kan passere.
 */
async function isFull(
  client: SupabaseClient<Database>,
  game: GameSnapshot,
): Promise<boolean> {
  const cap = organizerPlayerCap(game.game_mode, game.mode_config);
  if (cap === null) return false;
  const { count } = await client
    .from('game_players')
    .select('user_id', { count: 'exact', head: true })
    .eq('game_id', game.id)
    .is('withdrawn_at', null);
  return isRosterFull(cap, count ?? 0);
}
