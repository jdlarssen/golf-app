import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { isClubExpired } from '@/lib/clubs/clubStatus';
import { readFriendIds } from '@/lib/friends/getFriendIds';
import { getUpcomingClubGames } from './getUpcomingClubGames';
import { isPastTerminDay, notPastTerminDayFilter } from './terminliste';
import type {
  DiscoverableClubGame,
  DiscoverableFormat,
  DiscoverableFriendGame,
  DiscoverableOpenGame,
  PendingRequest,
} from './discoverableGameTypes';
import type { RegistrationMode } from './registration';
import { isOrganisedBy, isPubliclyViewable, isSignupWindowOpen } from './publicSignupVisibility';
import { outsideCups } from './signupClosed';
import { getBlockedPairIds } from '@/lib/moderation/blockedPairs';

/**
 * Hjem-sidens «Funn turneringer»-seksjon (#257) henter listene via
 * admin-client for å bypass game-rads strenge SELECT-policy (gater på
 * admin OR game_players-membership). En non-admin som ikke er påmeldt
 * matcher ingen av delene, men skal likevel kunne SE at et open-spill
 * finnes — det er hele poenget med selv-påmeldings-flyten.
 *
 * Returnerer kun base-info som er trygt å eksponere offentlig.
 *
 * #2276: which games the lists may show has one home,
 * `publicSignupVisibility.ts` — the signup-window rule shared with the
 * logged-out list, and the organiser rule (`isOrganisedBy`). The per-row
 * filters are the authoritative gate. The SQL filters only mirror them so the
 * `.limit(50)` window isn't spent on rows the gate drops: `signups_closed_at
 * is null` everywhere, and `.neq('created_by')` on the club and friend queries
 * but a null-preserving `.or` on the open query (see there). #2482: the
 * deadline is the gate's alone (`isSignupClosed`); a round past it costs a
 * slot in the window until it starts.
 *
 * #3030: a round dated before today's Oslo date is stuck (`scheduled` after
 * its day) and stays out of all three lists, in SQL (so it does not use up the
 * window) and per row (`isPastTerminDay`, the rule's home is `terminliste.ts`).
 * A round without a tee-off stays; today's rounds stay the whole day.
 */

export type {
  DiscoverableClubGame,
  DiscoverableFriendGame,
  DiscoverableOpenGame,
  PendingRequest,
} from './discoverableGameTypes';

export async function getDiscoverableGames(userId: string): Promise<{
  clubGames: DiscoverableClubGame[];
  openGames: DiscoverableOpenGame[];
  friendGames: DiscoverableFriendGame[];
  pendingRequests: PendingRequest[];
}> {
  const admin = getAdminClient();
  const now = new Date();

  const [playerRowsRes, requestRowsRes, myClubsRes, friendIds, blockedIds] =
    await Promise.all([
      // The game's status rides along so only scheduled rounds go into the
      // NOT IN lists below (audit 2026-11-20, URL length).
      admin
        .from('game_players')
        .select('game_id, games(status)')
        .eq('user_id', userId),
      admin
        .from('game_registration_requests')
        .select(
          'id, game_id, status, team_name, is_team_captain, created_at, games(name, short_id, status), captain:team_request_id(status)',
        )
        .eq('user_id', userId)
        .in('status', ['pending', 'approved']),
      admin
        .from('group_members')
        .select('group_id, groups(valid_until)')
        .eq('user_id', userId),
      readFriendIds(userId),
      // #3019: rounds made by someone the viewer has a block with stay out of
      // all three lists. A failed read shows the lists unfiltered: hiding is a
      // courtesy here, the adds themselves are refused in the database.
      getBlockedPairIds(userId).catch((error: unknown) => {
        console.error('[getDiscoverableGames] block lookup failed', error);
        return new Set<string>();
      }),
    ]);

  // Audit 2026-11-20: a failed read throws instead of looking like «no
  // tournaments» (or, worse, offering rounds the player already joined).
  // /finn-turneringer shows its error screen, the app route answers 500.
  if (playerRowsRes.error) throw playerRowsRes.error;
  if (requestRowsRes.error) throw requestRowsRes.error;
  if (myClubsRes.error) throw myClubsRes.error;

  const joinedIds = new Set(
    (playerRowsRes.data ?? []).map((r) => r.game_id as string),
  );
  // Audit 2026-11-20: the NOT IN lists travel in the request URL, which
  // PostgREST refuses past roughly 200–400 ids (#2214). Every list below only
  // holds scheduled rounds, so finished and running ones stay out of it and the
  // URL no longer grows with every round the player has played.
  const stillOpen = (r: { games?: { status?: string | null } | null }) =>
    r.games?.status == null || r.games.status === 'scheduled';
  const excludedIds = new Set([
    ...(playerRowsRes.data ?? []).filter(stillOpen).map((r) => r.game_id as string),
    ...(requestRowsRes.data ?? []).filter(stillOpen).map((r) => r.game_id as string),
  ]);

  // Ekskluder utløpte klubber (#50): en frossen avtale tar ikke imot nye
  // medlemmer/spill og skal være borte fra «Finn turneringer». null valid_until
  // = uendelig (alltid aktiv). Pågående spill berøres ikke — kun discovery.
  const myClubIds = (myClubsRes.data ?? [])
    .filter((r) => {
      const g = r.groups;
      return !isClubExpired(g?.valid_until ?? null);
    })
    .map((r) => r.group_id as string);

  // Klubb-scopet discovery (#442): spill i mine klubber er synlige uansett
  // registration_mode — medlemskap ER invitasjonen. Ekskluder spill jeg selv
  // har opprettet (de arrangerer jeg, ikke oppdager) eller alt er med i / har
  // forespurt.
  let clubGames: DiscoverableClubGame[] = [];
  if (myClubIds.length > 0) {
    // #2493: the club query has one home, shared with the Klubbhus room. All
    // three options keep this list as it was.
    const clubRes = await getUpcomingClubGames(myClubIds, {
      openSignupsOnly: true,
      excludeCreatedBy: userId,
      excludeIds: [...excludedIds],
      notPastDayAt: now,
    });

    // #2276: membership replaces the invitation, not the signup window — a
    // closed club game is closed for members too.
    if (clubRes.error) throw clubRes.error;
    clubGames = (clubRes.data ?? [])
      .filter(
        (row) =>
          !isPastTerminDay(row.scheduled_tee_off_at, now) &&
          isSignupWindowOpen(row) &&
          !isOrganisedBy(row, userId) &&
          !madeByBlocked(row, blockedIds),
      )
      .map((row) => {
        const course = row.courses;
        const group = row.groups;
        return {
          id: row.id as string,
          name: row.name as string,
          short_id: row.short_id as string,
          scheduled_tee_off_at: row.scheduled_tee_off_at as string | null,
          course_name: course?.name ?? null,
          registration_mode: row.registration_mode as RegistrationMode,
          group_name: group?.name ?? '',
          game_mode: row.game_mode,
          mode_config: row.mode_config,
          hole_segment: row.hole_segment,
          hole_from: row.hole_from,
          hole_to: row.hole_to,
          start_type: row.start_type,
          timezone: row.timezone,
        };
      });
  }

  // Dedup: et klubb-spill som også er open/manual_approval skal ikke dukke opp
  // i BÅDE klubb-seksjonen og den globale open-lista — klubb-seksjonen vinner.
  const openExcludedIds = new Set([
    ...excludedIds,
    ...clubGames.map((g) => g.id),
  ]);

  // #369: «Fra vennene dine» — spill opprettet av aksepterte venner med
  // discoverable registration_mode (open / manual_approval). invite_only
  // forblir privat. Best-effort: feil → tom liste.
  let friendGames: DiscoverableFriendGame[] = [];
  if (friendIds.length > 0) {
    let friendQuery = outsideCups(admin
      .from('games')
      .select('id, name, short_id, scheduled_tee_off_at, registration_mode, status, signups_closed_at, signup_deadline, tournament_id, is_round_card, source_game_id, created_by, let_friends_skip_gate, game_mode, mode_config, hole_segment, hole_from, hole_to, start_type, timezone, courses(name)'))
      .in('created_by', friendIds)
      .in('registration_mode', ['open', 'manual_approval'])
      // #2445: a draft is hidden from everyone but its organiser.
      .eq('status', 'scheduled')
      .is('signups_closed_at', null)
      .neq('created_by', userId)
      // #3030: SQL mirror of isPastTerminDay, see getPublicDiscoverableGames.
      .or(notPastTerminDayFilter(now))
      .order('scheduled_tee_off_at', { ascending: true, nullsFirst: false })
      .limit(50);

    // Ekskluder spill brukeren allerede er påmeldt/har forespurt, og spill
    // som allerede dukker opp i klubb-seksjonen.
    if (openExcludedIds.size > 0) {
      friendQuery = friendQuery.not(
        'id',
        'in',
        `(${[...openExcludedIds].join(',')})`,
      );
    }

    const friendRes = await friendQuery.overrideTypes<Array<DiscoverableFormat>>();
    if (friendRes.error) throw friendRes.error;
    friendGames = (friendRes.data ?? [])
      .filter(
        (row) =>
          !isPastTerminDay(row.scheduled_tee_off_at, now) &&
          isPubliclyViewable(row) &&
          !isOrganisedBy(row, userId) &&
          !madeByBlocked(row, blockedIds),
      )
      .map((row) => {
        const course = row.courses;
        const regMode = row.registration_mode as 'open' | 'manual_approval';
        const joinMode: 'direct' | 'request' =
          regMode === 'open' ||
          (regMode === 'manual_approval' && row.let_friends_skip_gate === true)
            ? 'direct'
            : 'request';
        return {
          id: row.id as string,
          name: row.name as string,
          short_id: row.short_id as string,
          scheduled_tee_off_at: row.scheduled_tee_off_at as string | null,
          course_name: course?.name ?? null,
          registration_mode: regMode,
          joinMode,
          game_mode: row.game_mode,
          mode_config: row.mode_config,
          hole_segment: row.hole_segment,
          hole_from: row.hole_from,
          hole_to: row.hole_to,
          start_type: row.start_type,
          timezone: row.timezone,
        };
      });
  }

  // Dedup: et venn-spill skal ikke også dukke opp i den globale open-lista.
  // Venn-seksjonen vinner (gir mer personlig kontekst).
  const friendGameIds = new Set(friendGames.map((g) => g.id));
  const openExcludedIdsWithFriends = new Set([
    ...openExcludedIds,
    ...friendGameIds,
  ]);

  let openQuery = outsideCups(admin
    .from('games')
    .select('id, name, short_id, scheduled_tee_off_at, registration_mode, status, signups_closed_at, signup_deadline, tournament_id, is_round_card, source_game_id, created_by, game_mode, mode_config, hole_segment, hole_from, hole_to, start_type, timezone, courses(name)'))
    // Påmeldingsmåten ER synligheten: open + manual_approval er oppdagbare,
    // invite_only er privat (#357). Ingen egen synlighets-bryter.
    .in('registration_mode', ['open', 'manual_approval'])
    // #2445 + #2276: SQL mirror of isPubliclyViewable (publicSignupVisibility.ts),
    // same as getPublicDiscoverableGames — drafts and closed signups are hidden.
    .eq('status', 'scheduled')
    .is('signups_closed_at', null)
    // #2276: SQL mirror of the organiser rule. Not `.neq`: `created_by <> $1`
    // is NULL for a game without an organiser, which would drop it. The
    // per-row filter below is the authoritative gate.
    .or(`created_by.is.null,created_by.neq.${userId}`)
    // #3030: SQL mirror of isPastTerminDay. A second `.or` is a second `or`
    // parameter, and PostgREST ANDs those with the organiser mirror above.
    .or(notPastTerminDayFilter(now))
    .order('scheduled_tee_off_at', { ascending: true, nullsFirst: false })
    .limit(50);

  if (openExcludedIdsWithFriends.size > 0) {
    openQuery = openQuery.not('id', 'in', `(${[...openExcludedIdsWithFriends].join(',')})`);
  }

  const openGamesRes = await openQuery.overrideTypes<Array<DiscoverableFormat>>();

  if (openGamesRes.error) throw openGamesRes.error;
  const openGames: DiscoverableOpenGame[] = (openGamesRes.data ?? [])
    .filter(
        (row) =>
          !isPastTerminDay(row.scheduled_tee_off_at, now) &&
          isPubliclyViewable(row) &&
          !isOrganisedBy(row, userId) &&
          !madeByBlocked(row, blockedIds),
      )
    .map((row) => {
      const course = row.courses;
      return {
        id: row.id as string,
        name: row.name as string,
        short_id: row.short_id as string,
        scheduled_tee_off_at: row.scheduled_tee_off_at as string | null,
        course_name: course?.name ?? null,
        registration_mode: row.registration_mode as 'open' | 'manual_approval',
        game_mode: row.game_mode,
        mode_config: row.mode_config,
        hole_segment: row.hole_segment,
        hole_from: row.hole_from,
        hole_to: row.hole_to,
        start_type: row.start_type,
        timezone: row.timezone,
      };
    });

  // #2061: a teammate who said yes before the organiser approved the captain
  // has an approved row but no game_players row — they are still waiting, so
  // the request stays in «Mine forespørsler». Only while the captain is
  // pending: an approved row without a roster row under a decided team is a
  // player the organiser removed. The embed names the column, not the table:
  // on a self-reference `game_registration_requests!team_request_id` resolves
  // to the one-to-many side (this row's teammates), while
  // `captain:team_request_id(...)` is the row's own captain (checked on
  // staging, PostgREST's many-to-one convention).
  const pendingRequests: PendingRequest[] = (requestRowsRes.data ?? [])
    .filter((r) => {
      // #2445: a request on a draft would link to a page that 404s.
      if (r.games?.status === 'draft') return false;
      if (r.status === 'pending') return true;
      const captain = r.captain;
      return (
        captain?.status === 'pending' && !joinedIds.has(r.game_id as string)
      );
    })
    .map((r) => {
      const game = r.games;
      return {
        id: r.id as string,
        game_id: r.game_id as string,
        short_id: game?.short_id ?? '',
        game_name: game?.name ?? 'Ukjent spill',
        team_name: r.team_name as string | null,
        is_team_captain: r.is_team_captain as boolean,
        created_at: r.created_at as string,
      };
    });

  return { clubGames, openGames, friendGames, pendingRequests };
}

/** #3019: the round was made by someone the viewer has a block with. */
function madeByBlocked(row: { created_by: string | null }, blockedIds: Set<string>): boolean {
  return row.created_by !== null && blockedIds.has(row.created_by);
}
