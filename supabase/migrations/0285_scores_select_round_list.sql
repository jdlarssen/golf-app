-- 0285_scores_select_round_list.sql
-- Who may read a stroke is unchanged. Only the price of asking goes down.
--
-- Until now the two SELECT policies on scores were worked out again for every
-- row, with the policies on games and game_players nested inside. Measured on
-- staging: about 0.09 ms per stroke, 28 ms for a round of 288. A round of 150
-- players has 2 700 strokes, and a phone reads them in three pages.
--
-- Three things change:
--   1. "Finished", "active with reveal" and "active with live" are facts about the
--      round and the reader, not about the stroke. They become one list of rounds,
--      looked up once per query.
--   2. is_admin() is wrapped in a select, so it is asked at most once per query.
--   3. The two policies become one. Postgres joins permissive policies with OR and
--      picks the order itself. On staging it asked manages_round_card first, for
--      every row, so the list would not have saved that call. Inside one policy the
--      order is ours: cheap branches first, a function per row only for a row that
--      no other branch let in.
--
-- WHY THE LIST IS THE SAME RULE: the old branches read games and game_players as the
-- caller. A round that is finished or active, with the caller on the roster, is
-- always readable to the caller there (is_in_game: on the roster and not a draft),
-- and neither table has a restrictive SELECT policy. So the nested policies never
-- took a row away, and the function may skip them. withdrawn_at was not asked before
-- and is not asked now: a withdrawn player still reads the round.
--
-- TO AUTHENTICATED, NOT PUBLIC: every branch needs auth.uid(), which anon does not
-- have, so anon read 0 rows and still reads 0 rows. No other role without BYPASSRLS
-- has a grant on scores. This way the new function needs no grant to anon.
--
-- Needs 0161 and 0276. Independent of 0279-0284 and of the app code: safe before or
-- after a deploy. Writes no row.
--
-- Locks: ACCESS EXCLUSIVE on scores until commit, for a few catalog rows. Every read
-- and write of scores would queue behind us while we wait for the lock. The timeout
-- gives up instead. Apply the file as one transaction; outside one, the timeout does
-- nothing (psql in CI warns about it). The order is safe either way: the widened
-- policy is in place before the second one is dropped, and the file can be run again.
set local lock_timeout = '3s';

-- ── 1. The rounds where the caller reads every stroke ───────────────────────
-- SECURITY DEFINER so the policies on games and game_players are not nested into
-- every read of scores. It takes no argument: it answers for auth.uid() only.
create or replace function public.round_ids_with_all_strokes()
 returns setof uuid
 language sql
 stable security definer
 set search_path to ''
as $function$
  select gp.game_id
    from public.game_players gp
    join public.games g on g.id = gp.game_id
   where gp.user_id = (select auth.uid())
     and (
       g.status = 'finished'
       -- Both values are named, so a third one would stay closed until somebody
       -- decides. In reveal the screens hide the net standing, not the strokes.
       or (g.status = 'active' and g.score_visibility in ('live', 'reveal'))
     );
$function$;

comment on function public.round_ids_with_all_strokes() is
  '0285: the rounds where the caller is on the roster and may read every stroke: finished, or active with reveal or live. For the scores SELECT policy, as game_id in (select ...).';

-- Supabase grants new functions to anon by default, so anon is named here.
revoke all on function public.round_ids_with_all_strokes() from public, anon;
grant execute on function public.round_ids_with_all_strokes() to authenticated, service_role;

-- ── 2. One policy ───────────────────────────────────────────────────────────
-- The order is the point. Keep a new branch that calls a function per row below
-- the list.
alter policy "scores select gating per mode" on public.scores
  to authenticated
  using (
    -- your own strokes, always
    user_id = (select auth.uid())
    or (select public.is_admin())
    -- on the roster of a finished or an active round (0002, 0025, 0121)
    or game_id in (select public.round_ids_with_all_strokes())
    -- From here on: one call per row. A player in the round never gets this far
    -- once it has started.
    -- a match in a finished cup the reader took part in (0161)
    or public.is_participant_of_finished_tournament(game_id)
    -- a round card in a cup the reader manages (0276, a policy of its own until now)
    or public.manages_round_card(game_id)
    -- same flight or a small round, whatever the status (0031, 0095)
    or public.same_flight_or_solo(game_id, user_id)
  );

drop policy if exists "scores select managed round card" on public.scores;
