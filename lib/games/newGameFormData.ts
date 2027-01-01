import 'server-only';
import { withoutForeignGuestsOrThrow } from '@/lib/games/guestOwnership';
import { cache } from 'react';
import { getServerClient } from '@/lib/supabase/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';
import { getCoPlayerIdsOrThrow } from '@/lib/users/getCoPlayerIds';
import { isClubExpired } from '@/lib/clubs/clubStatus';
import { isTeeColor } from '@/lib/courses/teeColors';
import { teeBoxRatingsOf } from '@/lib/games/teeRating';
import type { Database } from '@/lib/database.types';
import type { CourseOption, PlayerOption } from '@/app/[locale]/admin/games/new/GameForm';

type CourseRow = {
  id: string;
  name: string;
  nine_holes: boolean;
  slug: string;
  tee_boxes: {
    id: string;
    name: string;
    color: string | null;
    slope_mens: number | null;
    course_rating_mens: number | null;
    par_total_mens: number | null;
    slope_ladies: number | null;
    course_rating_ladies: number | null;
    par_total_ladies: number | null;
    slope_juniors: number | null;
    course_rating_juniors: number | null;
    par_total_juniors: number | null;
    archived_at: string | null;
  }[];
};

/**
 * En klubb brukeren er medlem av (#442) — for veiviserens klubb-valg. #2439:
 * `role` er din rolle i klubben, så klubbkortet kan si «Eier» eller «Admin».
 */
export type ClubOption = {
  id: string;
  name: string;
  role: Database['public']['Enums']['group_role'];
};

type UserRow = {
  id: string;
  name: string | null;
  nickname: string | null;
  hcp_index: number | string;
  // Absent in the e-post-fri variant (includeEmail === false) — the column is
  // never selected, so other users' e-post never enters the RSC payload (#435).
  email?: string;
  profile_completed_at: string | null;
  gender: 'mens' | 'ladies' | null;
  level: 'junior' | 'normal' | 'senior';
  is_guest: boolean;
};

const ROSTER_COLUMNS =
  'id, name, nickname, hcp_index, profile_completed_at, gender, level, is_guest';
/** Admin client only (#2207). */
const ADMIN_ROSTER_COLUMNS =
  'id, name, nickname, hcp_index, email, profile_completed_at, gender, level, is_guest';

async function callerIsAdmin(
  supabase: Awaited<ReturnType<typeof getServerClient>>,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('users')
    .select('is_admin')
    .eq('id', userId)
    .maybeSingle<{ is_admin: boolean }>();
  if (error) throw error;
  return data?.is_admin === true;
}

/**
 * Loads the data the create/edit-game flows need: course/tee options and the
 * player roster. Wrapped in React's `cache` so two Suspense boundaries on the
 * same page can read it without a double-fetch.
 *
 * `includeEmail` (#435): the player picker only shows name/nickname + handicap,
 * so the e-post column is dead weight there — and worse, it leaks co-players'
 * e-postadresser into the page payload of any non-admin who opens the wizard.
 * The admin flow (`/admin/games/new`) keeps `true` (full roster); the non-admin
 * flows (`/opprett-spill`, `/games/[id]/rediger`) pass `false`, which drops the
 * `email` column from the query entirely. Since #2207 `true` is honoured only
 * for a caller whose own row has is_admin (the e-post roster is then read with
 * the admin client). Keep this a primitive boolean (not an
 * options object) so `cache` dedupes by value — `/opprett-spill` calls this
 * twice in one request, and an object literal would miss the cache each time.
 *
 * Every read throws when it fails, so the page shows the error screen. A list that is
 * short because a read failed looks like «you have none», and the wizard would drop
 * the missing players from a saved draft.
 */
export const getNewGameFormData = cache(async (includeEmail = true) => {
  const supabase = await getServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) throw userError;
  // #2207: users.email is not readable through the user's own session. The
  // e-post roster is an admin surface: only when the caller's own row says
  // is_admin does the roster read go through the admin client (an admin sees
  // every row under RLS anyway). Every other caller gets the e-post-free
  // roster on their own client, whatever they asked for.
  const isAdmin = user ? await callerIsAdmin(supabase, user.id) : false;
  const withEmail = includeEmail && isAdmin;
  // K10-1 (#3042): for a non-admin the roster is «you plus your co-players»
  // from the co-player home, however many users rows RLS shows. From 0263 an
  // organiser who does not play also reads the rows of their games' players;
  // they are not co-players, and guard_game_players_invite_eligibility would
  // refuse them on save. A failed lookup throws, as a failed users read does.
  const coPlayersQuery: Promise<string[] | null> =
    user && !isAdmin ? getCoPlayerIdsOrThrow(user.id) : Promise.resolve(null);
  // Paged (#2227): the picker lists every user, past PostgREST's 1 000-row cap.
  const usersQuery = withEmail
    ? selectAllRowsResult(
        (from, to) =>
          getAdminClient()
            .from('users')
            .select(ADMIN_ROSTER_COLUMNS)
            // #1012: anonymiserte kontoer skal ikke være valgbare i spiller-velgeren.
            .is('deleted_at', null)
            .order('profile_completed_at', { ascending: true, nullsFirst: false })
            .order('name', { ascending: true, nullsFirst: true })
            .order('id')
            .range(from, to)
            .returns<UserRow[]>(),
        'getNewGameFormData admin roster',
      )
    : selectAllRowsResult(
        (from, to) =>
          supabase
            .from('users')
            .select(ROSTER_COLUMNS)
            .is('deleted_at', null)
            .order('profile_completed_at', { ascending: true, nullsFirst: false })
            .order('name', { ascending: true, nullsFirst: true })
            .order('id')
            .range(from, to)
            .returns<UserRow[]>(),
        'getNewGameFormData roster',
      );
  const [coursesResult, usersResult, clubsResult, coPlayerIds] = await Promise.all([
    supabase
      .from('courses')
      .select(
        'id, name, nine_holes, slug, tee_boxes(id, name, color, slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors, archived_at)',
      )
      .order('name', { ascending: true })
      .returns<CourseRow[]>(),
    usersQuery,
    // #442: klubbene innloggede er medlem av, til klubbvalget i veiviseren.
    // RLS lar et medlem lese egne group_members-rader + sine gruppers navn.
    // Tom liste hvis ikke medlem. #2439: `role` står på din egen rad.
    user
      ? supabase
          .from('group_members')
          .select('role, groups(id, name, valid_until)')
          .eq('user_id', user.id)
      : Promise.resolve({ data: [], error: null }),
    coPlayersQuery,
  ]);

  if (coursesResult.error) throw coursesResult.error;
  if (usersResult.error) throw usersResult.error;
  if (clubsResult.error) throw clubsResult.error;

  const rosterIds = coPlayerIds && user ? new Set([user.id, ...coPlayerIds]) : null;
  const rosterRows = (usersResult.data ?? []).filter(
    (u) => rosterIds === null || rosterIds.has(u.id),
  );

  const courses: CourseOption[] = (coursesResult.data ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    nineHoles: c.nine_holes,
    slug: c.slug,
    tee_boxes: (c.tee_boxes ?? [])
      .filter((t) => t.archived_at === null)
      .map((t) => ({
        id: t.id,
        name: t.name,
        // #2448: the dot on the tee button.
        color: isTeeColor(t.color) ? t.color : null,
        has_mens:
          t.slope_mens !== null &&
          t.course_rating_mens !== null &&
          t.par_total_mens !== null,
        has_ladies:
          t.slope_ladies !== null &&
          t.course_rating_ladies !== null &&
          t.par_total_ladies !== null,
        has_juniors:
          t.slope_juniors !== null &&
          t.course_rating_juniors !== null &&
          t.par_total_juniors !== null,
        // #2455: the handicap-share example on step 5 counts strokes from these.
        ratings: teeBoxRatingsOf(t),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'no')),
  }));

  const players: PlayerOption[] = rosterRows.map((u) => {
    const base: PlayerOption = {
      id: u.id,
      name: u.name,
      nickname: u.nickname ?? null,
      hcp_index: Number(u.hcp_index),
      pending: u.profile_completed_at === null,
      gender: u.gender,
      level: u.level,
      // #1009: «Gjest»-chip i spiller-velgeren så en skygge-bruker fra et
      // tidligere spill ikke forveksles med en registrert bruker.
      isGuest: u.is_guest,
    };
    // Spread the e-post in only when requested, so the e-post-fri variant
    // omits the key entirely (not `email: undefined`) — nothing for a
    // non-admin's RSC payload to carry (#435).
    return withEmail && u.email !== undefined
      ? { ...base, email: u.email }
      : base;
  });

  // Audit 20.11 (0251): the picker offers a guest only to the one who made
  // it or already has it in a round of their own (admins: any). Sharing a
  // round with someone else's guest is not enough, and the save refuses it.
  const pickerPlayers = user ? await withoutForeignGuestsOrThrow(user.id, players) : players;

  // Flat klubb-liste sortert på navn. `groups` er en many-to-one-embed og
  // kommer som et objekt, men en tom rad hoppes over likevel: RLS kan skjule
  // gruppa. Utløpte klubber (#50) utelates — en frossen klubb kan ikke ta imot
  // nye spill, så veiviseren skal ikke tilby den som «Hvem er dette for?»-valg.
  const clubs: ClubOption[] = (clubsResult.data ?? [])
    .map((row) => {
      const g = row.groups;
      if (!g || isClubExpired(g.valid_until)) return null;
      return { id: g.id, name: g.name, role: row.role };
    })
    .filter((c): c is ClubOption => c !== null)
    .sort((a, b) => a.name.localeCompare(b.name, 'no'));

  return { courses, players: pickerPlayers, clubs };
});
