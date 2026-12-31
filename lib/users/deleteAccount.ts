import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { finishedCupBlocksPlay } from '@/lib/cup/finishedCup';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { finishSimulatorFlightIfApproved } from '@/lib/league/finishSimulatorFlight';
import { readSimulatorLeagueFlight } from '@/lib/league/leagueFlight';
import { emailMatchPattern } from '@/lib/supabase/emailMatch';

/**
 * Konto-sletting for #1012, delt mellom selv-slett (`/profile/slett-konto`) og
 * admin-slett (`/admin/spillere/[id]/slett`).
 *
 * `users.id` har FK → `auth.users(id) ON DELETE CASCADE` (0001), så en hard
 * `auth.admin.deleteUser(id)` kaskader inn i `public.users` — hvor NO ACTION-
 * FK-ene fra `game_players`/`scores`/`invitations`/`games.created_by`
 * blokkerer for alle som har spilt. Regelen her:
 *
 *   0 game_players-rader  → slett invitasjonene til e-postadressen, så forsøk
 *                           hard delete (full sletting, kaskade rydder resten);
 *                           feiler den på en rest-FK (f.eks. sendte
 *                           invitasjoner) → fall tilbake til anonymisering.
 *   ≥1 game_players-rad   → anonymiser direkte (spillhistorikk beholdes).
 *
 * Anonymisering = `anonymize_user()`-RPC (0131, atomisk scrub + cleanup i
 * public-skjemaet) etterfulgt av GoTrue soft delete
 * (`auth.admin.deleteUser(id, true)`) som obfuskerer e-posten irreversibelt,
 * nuller passord/tokens og trekker alle sesjoner — men beholder auth-raden så
 * FK-kaskaden aldri fyrer. Rekkefølgen RPC-før-auth er bevisst: feiler
 * auth-steget har brukeren fortsatt sesjon og kan prøve igjen
 * (`deleted_at`-shortcircuiten hopper da rett til auth-steget).
 *
 * Admin-kontoen har en sperre DB-en selv håndhever på BEGGE stier (#1903):
 * `anonymize_user` nekter admin, og `guard_users_admin_delete` (BEFORE DELETE
 * på `public.users`) ruller tilbake GoTrue-slettingen via kaskaden. Hard-stien
 * er dermed ikke lenger avhengig av at blokk-sjekken foran svarte riktig.
 * `deleteOrAnonymizeUser` nekter i tillegg admin før den skriver noe (#2561),
 * så et kall som slapp forbi blokk-sjekken ikke rekker å slette invitasjonene
 * til admin-adressen før DB-en sier nei.
 *
 * Alle lesninger her er fail-closed: en spørring som feiler betyr «vi vet
 * ikke → stopp», aldri «ikke blokkert» eller «aldri spilt».
 */

export type DeleteBlockReason =
  | 'admin_account'
  | 'active_engagements'
  | 'sole_club_owner';

/**
 * Blokk-sjekken fikk ikke svar fra basen (#1903). Ikke en blokk-GRUNN og aldri
 * på tråden til appen — kallerne stopper med sin vanlige «prøv igjen»-feil.
 */
export type DeleteCheckOutcome = DeleteBlockReason | 'check_failed' | null;

export type DeleteAccountResult =
  | { ok: true; mode: 'hard' | 'anonymized' }
  | { ok: false; reason: 'failed' };

/**
 * Blokk-sjekk, gjenbrukt av begge bekreftelses-sider og begge actions.
 *
 * Sperren treffer kun den som ARRANGERER noe uavsluttet: `created_by` på et
 * spill som er i gang eller planlagt (draft teller ikke — det er ikke satt i
 * gang), eller på en cup/liga som ikke er avsluttet. Unntaket er en planlagt
 * match i en avsluttet cup: den kan aldri startes (#3041). En runde i gang i en
 * simulatorliga teller heller ikke: den som startet den, er ikke arrangør
 * (#3044). Ellers er `created_by` én person og det finnes ingen
 * med-arrangør-rolle, så arrangøren er alltid den eneste som kan avslutte — en
 * anonymisert arrangør ville etterlatt
 * turneringen uten styring (auto-start-cron ville f.eks. varslet en konto
 * ingen kan logge inn på). Admin-kontoen har sin egen grunn
 * (`admin_account`) og sjekkes først.
 *
 * Å DELTA blokkerer ikke lenger (#1909). `anonymize_user` (0174) trekker
 * brukeren ut av alt som pågår eller ikke har startet, i samme transaksjon
 * som scrubben: aktive spill får `withdrawn_at`, ikke-startede mister raden.
 * Resten av gruppa spiller dermed videre og arrangøren kan avslutte uten å
 * vente på en konto som er borte — derfor er det ingen grunn til å nekte
 * spilleren å slette seg. Merk avhengigheten: uten den migrasjonen er regelen
 * her feil, for da ville en spiller midt i runden blitt anonymisert uten å bli
 * trukket.
 *
 * Wire-koden `active_engagements` er frosset (appen fail-closer på ukjente
 * koder) — kun betydningen er snevret inn, ikke navnet.
 *
 * Eneste eier av en klubb som har andre medlemmer blokkeres også
 * (`sole_club_owner`, #1910): ellers blir klubben eierløs, og ingen kan endre
 * roller i den. Regelen bor i SQL (`is_sole_club_owner`, 0176), og
 * `anonymize_user` håndhever den samme i DB-en, så et direkte RPC-kall ikke
 * kommer forbi. Hard-delete-stien i `deleteOrAnonymizeUser` går derimot utenom
 * RPC-en — der er det KUN at hver kaller faktisk handler på svaret herfra som
 * stopper slettingen. Arrangør-blokken er mer akutt og har forrang.
 *
 * Feiler en av lesningene, svarer funksjonen `check_failed` (#1903) — ikke en
 * blokk-grunn, for «du arrangerer noe» er usant når sjekken bare ikke fikk
 * svar. Eneste utfall som slipper slettingen videre er `null`.
 */
export async function getDeleteBlockReason(
  userId: string,
): Promise<DeleteCheckOutcome> {
  const admin = getAdminClient();

  const { data: target, error: targetError } = await admin
    .from('users')
    .select('is_admin, deleted_at')
    .eq('id', userId)
    .maybeSingle();
  // #1903: uten denne leste en forbigående feil som «finnes ikke» → null, og en
  // admin uten spillhistorikk gikk rett på hard-stien.
  if (targetError) {
    console.error('[getDeleteBlockReason] users-oppslag feilet — stopper', {
      userId,
      error: targetError,
    });
    return 'check_failed';
  }
  if (!target) return null; // finnes ikke → ingen blokk; delete-stien håndterer
  if (target.is_admin) return 'admin_account';
  if (target.deleted_at) return null; // allerede anonymisert → kun auth-retry igjen

  const [games, cups, leagues, soleClubOwner] = await Promise.all([
    admin
      .from('games')
      .select('id, status, source_game_id, league_round_id, tournament:tournaments(status)')
      .eq('created_by', userId)
      .in('status', ['active', 'scheduled']),
    admin
      .from('tournaments')
      .select('id')
      .eq('created_by', userId)
      .neq('status', 'finished')
      .limit(1),
    admin
      .from('leagues')
      .select('id')
      .eq('created_by', userId)
      .neq('status', 'finished')
      .limit(1),
    admin.rpc('is_sole_club_owner', { p_user_id: userId }),
  ]);

  // Fail-closed. En spørring som FEILER gir `data: null`, som ville lest som
  // «arrangerer ingenting» og sluppet slettingen gjennom. Det var levelig da
  // fire grener måtte svare nei samtidig; etter #1909 er disse tre det eneste
  // som står mellom en arrangør og en anonymisering som etterlater turneringen
  // uten styring. RPC-en fanger det ikke — den nekter kun admin-kontoen. Ved
  // tvil blokkerer vi heller én sletting for mye: brukeren kan prøve igjen,
  // et herreløst spill kan ingen rydde opp i.
  if (games.error || cups.error || leagues.error || soleClubOwner.error) {
    console.error('[getDeleteBlockReason] engasjement-oppslag feilet — blokkerer', {
      userId,
      games: games.error,
      cups: cups.error,
      leagues: leagues.error,
      soleClubOwner: soleClubOwner.error,
    });
    return 'check_failed';
  }

  // #3041: en planlagt match i en avsluttet cup kan aldri startes, så den er
  // ikke noe arrangøren kan avslutte. Et spill i gang teller alltid. Ingen
  // `limit` på spørringen: matchen kunne ellers skjult en runde som teller.
  const unfinishedGames = (games.data ?? []).filter(
    (game) => game.status === 'active' || !finishedCupBlocksPlay(game.tournament?.status),
  );
  // #3044: whoever starts a flight in a simulator league is `created_by`, not
  // its organiser: the markers and the league finish it (`lib/admin/auth.ts`,
  // `lib/api/appAuth.ts`). Such a flight never holds the account.
  // `deleteOrAnonymizeUser` finishes it when nobody is left to wait for.
  let openGames: typeof unfinishedGames;
  try {
    const startedOnly = await Promise.all(
      unfinishedGames.map(
        async (game) =>
          game.status === 'active' &&
          game.league_round_id !== null &&
          (await readSimulatorLeagueFlight(game.id)) !== null,
      ),
    );
    openGames = unfinishedGames.filter((_, i) => !startedOnly[i]);
  } catch (error) {
    console.error('[getDeleteBlockReason] ligaen til en runde kunne ikke leses — blokkerer', { userId, error });
    return 'check_failed';
  }
  // Slettes cupen, står en match som aldri startet, igjen uten cup. Er runden
  // den leser, ferdig, kan bare en administrator fjerne matchen. Starter den likevel senere, må en
  // administrator avslutte den.
  const sourceIds = [
    ...new Set(openGames.flatMap((g) => (g.status === 'scheduled' && g.source_game_id ? [g.source_game_id] : []))),
  ];
  const finishedRounds = new Set<string>();
  if (sourceIds.length > 0) {
    const { data: rounds, error } = await admin.from('games').select('id, status').in('id', sourceIds);
    if (error) {
      console.error('[getDeleteBlockReason] rundene matchene leser, kunne ikke leses — blokkerer', { userId, error });
      return 'check_failed';
    }
    for (const round of rounds) if (round.status === 'finished') finishedRounds.add(round.id);
  }
  const hasOpenGame = openGames.some(
    (game) => game.status === 'active' || !finishedRounds.has(game.source_game_id ?? ''),
  );
  const organisesSomethingOpen =
    hasOpenGame ||
    (cups.data?.length ?? 0) > 0 ||
    (leagues.data?.length ?? 0) > 0;
  if (organisesSomethingOpen) return 'active_engagements';
  return soleClubOwner.data === true ? 'sole_club_owner' : null;
}

/**
 * #3044: the account may have been the last player a simulator-league flight
 * waited for, and nobody in the flight can finish it by hand. The finish rule
 * decides: a flight that still waits for a card stays open. Never throws.
 */
async function finishLeftSimulatorFlights(
  games: ReadonlyArray<{ id: string; status: string; league_round_id: string | null }>,
  userId: string,
): Promise<void> {
  for (const game of games) {
    if (game.status !== 'active' || game.league_round_id === null) continue;
    await finishSimulatorFlightIfApproved(game.id, userId);
  }
}

/** Sletter (hard) eller anonymiserer kontoen. Caller har allerede kjørt
 *  `getDeleteBlockReason` og auth-/self-guards. */
export async function deleteOrAnonymizeUser(
  userId: string,
  logPrefix: string,
): Promise<DeleteAccountResult> {
  const admin = getAdminClient();

  const { data: target, error: targetError } = await admin
    .from('users')
    .select('deleted_at, email, is_admin')
    .eq('id', userId)
    .maybeSingle();
  if (targetError) {
    console.error(`${logPrefix} users read failed`, { userId, targetError });
    return { ok: false, reason: 'failed' };
  }
  if (target?.is_admin) {
    console.error(`${logPrefix} refused: admin account`, { userId });
    return { ok: false, reason: 'failed' };
  }

  // Retry-shortcircuit: public-siden er alt anonymisert, kun auth-steget gjenstår.
  if (target?.deleted_at) {
    const { error } = await admin.auth.admin.deleteUser(userId, true);
    if (error) {
      console.error(`${logPrefix} auth soft delete retry failed`, { userId, error });
      return { ok: false, reason: 'failed' };
    }
    return { ok: true, mode: 'anonymized' };
  }

  const { count: gpCount, error: gpError } = await admin
    .from('game_players')
    .select('game_id', { count: 'exact', head: true })
    .eq('user_id', userId);
  // #1903: en manglende telling er IKKE null rader — `?? 0` her ville forsøkt
  // hard delete på en bruker som kan ha historikk.
  if (gpError || gpCount === null) {
    console.error(`${logPrefix} game_players count failed`, { userId, gpError });
    return { ok: false, reason: 'failed' };
  }

  if (gpCount === 0) {
    // #2561: invitasjonene til adressen har ingen FK til brukeren, så kaskaden
    // under når dem aldri. `anonymize_user` sletter dem på sin sti; her må de
    // gå først, mens e-posten fortsatt er kjent. Null rader er greit (ingen
    // invitasjoner); en feil stopper slettingen, så brukeren kan prøve igjen.
    if (target?.email) {
      const pattern = emailMatchPattern(target.email);
      const [gameInvites, clubInvites] = await Promise.all([
        admin.from('invitations').delete().filter('email', 'imatch', pattern).select('id'),
        admin.from('club_invitations').delete().filter('email', 'imatch', pattern).select('id'),
      ]);
      if (gameInvites.error || clubInvites.error) {
        console.error(`${logPrefix} invitations delete failed`, {
          userId,
          invitations: gameInvites.error,
          clubInvitations: clubInvites.error,
        });
        return { ok: false, reason: 'failed' };
      }
    }

    // Aldri spilt → full sletting. Kaskaden rydder public.users + CASCADE-barna.
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (!error) return { ok: true, mode: 'hard' };
    // Rest-FK-er (sendte invitasjoner, opprettede avsluttede spill o.l.)
    // blokkerer hard delete → anonymiser i stedet. Samme sluttresultat for
    // brukeren: kontoen er borte.
    console.warn(`${logPrefix} hard delete blocked — falling back to anonymize`, {
      userId,
      error,
    });
  }

  // #2067: the games `anonymize_user` changes — 0174 withdraws the user from
  // active games and removes the row from draft/scheduled ones. Their cached
  // roster (`game-${id}`, up to 15 min) must expire right after, or the hole
  // page keeps a deleted captain as the team's row owner, and the teammate's
  // new strokes land on a withdrawn row that the write RPC silently ignores.
  // Read before the RPC: afterwards the draft/scheduled rows are gone.
  const { data: openGames, error: openGamesError } = await admin
    .from('games')
    .select('id, status, league_round_id, game_players!inner(user_id)')
    .eq('game_players.user_id', userId)
    .in('status', ['active', 'draft', 'scheduled']);
  if (openGamesError) {
    console.error(`${logPrefix} open games read failed`, { userId, openGamesError });
    return { ok: false, reason: 'failed' };
  }
  // #3044: `anonymize_user` (0290) also empties the Vipps number or payment link
  // in every round the account made, whatever the status. Read before the RPC:
  // afterwards nothing tells which rounds had one.
  const { data: paidRounds, error: paidRoundsError } = await admin
    .from('games')
    .select('id')
    .eq('created_by', userId)
    .not('payment_link', 'is', null);
  if (paidRoundsError) {
    console.error(`${logPrefix} rounds with a payment link read failed`, { userId, paidRoundsError });
    return { ok: false, reason: 'failed' };
  }

  const { error: rpcError } = await admin.rpc('anonymize_user', {
    p_user_id: userId,
  });
  if (rpcError) {
    console.error(`${logPrefix} anonymize_user failed`, { userId, rpcError });
    return { ok: false, reason: 'failed' };
  }
  for (const id of new Set([...(openGames ?? []), ...(paidRounds ?? [])].map((game) => game.id))) expireGameCache(id);
  // Before the login is removed: a retry after that step returns early.
  await finishLeftSimulatorFlights(openGames ?? [], userId);

  const { error: authError } = await admin.auth.admin.deleteUser(userId, true);
  if (authError) {
    console.error(`${logPrefix} auth soft delete failed`, { userId, authError });
    return { ok: false, reason: 'failed' };
  }

  return { ok: true, mode: 'anonymized' };
}
