-- 0263_users_select_players_of_own_games.sql
--
-- #3042 (K10-1): the organiser of a game reads the users rows of its players.
--
-- The bug: an organiser who does not play in their own game saw «Ukjent
-- spiller» for every player in the app. The app reads the roster under RLS
-- (game_players with users embedded). 0071 lets the organiser read the game and
-- 0160 its roster, but the only SELECT policy on users is
--
--     "users select own or shared games" → own row, is_admin(), or a row in
--                                           game_players shared with the caller
--
-- An organiser with no game_players row of their own shares none, so the
-- embedded users came back null. Measured on staging 05.12.2026: an organiser
-- without a player row read 2 of 3 users rows in their own game (the 2 they
-- shared other games with).
--
-- What changes: one new SELECT policy next to the old one (they OR together).
-- The old policy and the column grants (0186) are untouched, so the organiser
-- reads the same columns a co-player reads: never email, friend_code or
-- guest_created_by. One way only: the players do not get to read the
-- organiser's row.
--
-- Why a SECURITY DEFINER function and not an EXISTS in the policy: no RLS runs
-- inside the function, so no policy cycle can form, now or later. 0160 shows
-- the price of the inline form: an EXISTS on games in a game_players policy
-- took down every authenticated read of game_players (42P17). The function
-- tells the caller nothing new: the answer is already readable from
-- game_players through "game_players creator select" (0160).
--
-- No status check: the organiser also reads the players of their own draft,
-- as 0160 lets them read its roster.
--
-- Indexes: games_created_by_idx and game_players_user_id_idx (0091).
--
-- Direction: LATE in prod. Old web code reads «row visible» as «co-player» in
-- the player picker and in invite-by-e-mail; this PR's web code reads the
-- co-player home (lib/users/getCoPlayerIds.ts) instead. Apply only after this
-- PR's web code is live. New web code without this migration behaves as today.
--
-- The performance advisor will report two permissive SELECT policies on users
-- for authenticated. That is the same known state as on game_players (0092);
-- do not merge them.
--
-- Rollback (no data changes):
--   drop policy "users select players of own games" on public.users;
--   drop function public.is_player_in_own_game(uuid);
--
-- Test: supabase/tests/users_creator_select_rls_test.sql.

create or replace function public.is_player_in_own_game(p_user_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select exists (
    select 1
      from public.games g
      join public.game_players gp on gp.game_id = g.id
     where g.created_by = auth.uid()
       and gp.user_id = p_user_id
  );
$$;

revoke all on function public.is_player_in_own_game(uuid) from public, anon;
grant execute on function public.is_player_in_own_game(uuid) to authenticated, service_role;

comment on function public.is_player_in_own_game(uuid) is
  '#3042 K10-1: true when p_user_id has a game_players row in a game the caller '
  'created. SECURITY DEFINER so no RLS runs inside it and no policy cycle can '
  'form (0160: an inline EXISTS on games recursed, 42P17). It reveals nothing '
  'new: the organiser already reads the roster (0160). Used only by the policy '
  '"users select players of own games". One way only: it never lets a player '
  'read the organiser. Test: supabase/tests/users_creator_select_rls_test.sql.';

create policy "users select players of own games"
  on public.users for select
  to authenticated
  using (public.is_player_in_own_game(id));

comment on policy "users select players of own games" on public.users is
  '#3042 K10-1: the organiser of a game reads the users rows of its players, '
  'also when they do not play themselves. Parity with "games select own '
  'created" (0071) and "game_players creator select" (0160); without it the '
  'app showed «Ukjent spiller» for the whole roster. The column grants (0186) '
  'still decide the columns: never email, friend_code or guest_created_by. '
  'Visible is not co-player: the player picker and invite-by-e-mail read '
  'lib/users/getCoPlayerIds.ts. Test: '
  'supabase/tests/users_creator_select_rls_test.sql.';
