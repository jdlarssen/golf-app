-- 0286_strokes_after_withdrawal.sql
-- Someone who withdraws may keep entering strokes for the others in the group.
--
-- One phone often keeps score for a whole group. Since 0095, `can_score_for`
-- has required that the person entering the strokes is still playing, so once
-- the scorekeeper withdrew, every stroke they entered for the others was
-- refused and stayed on their phone. In a round where the others are guests
-- without an account, nobody else could enter the strokes either.
--
-- `can_score_for` also guards delivering and approving cards
-- (`game_players peer approve flightmate`), the side contests on the hole and
-- the tee shot choice. Those still take an active player, so that function is
-- left alone. Strokes get a rule of their own, `can_enter_strokes_for`, used by
-- the two flight policies on `scores` and nothing else.
--
-- What still holds for the strokes:
--   • The row written to must belong to an active player with an undelivered
--     card in an active round. A withdrawn player's own row stays locked.
--   • The group is the same: same flight, or a round where everyone is one
--     flight (at most four active players, or wolf). Withdrawn players do not
--     count towards the four, as in `can_score_for`.
--   • It does not matter who marked the scorekeeper as withdrawn.
--
-- The policies are narrowed to `authenticated`. They applied to every role,
-- and a signed-out phone that evaluates them would fail on the missing EXECUTE
-- with «permission denied for function». The sync queue counts that as a
-- permanent error and gives the stroke up, while the row-level security answer
-- a signed-out phone gets today keeps the stroke in the queue. Without a policy
-- for `anon` it keeps getting that answer.

-- `alter policy` takes ACCESS EXCLUSIVE on scores. If an open transaction holds the
-- table, the apply is aborted instead of making every read and write of scores wait.
-- Holds only when the whole file runs as one transaction, as in 0279.
set local lock_timeout = '3s';

create or replace function public.can_enter_strokes_for(p_game_id uuid, p_other_user uuid)
  returns boolean
  language sql security definer stable
  set search_path = public, pg_catalog
  as $$
    select exists(
      select 1
      from public.game_players me
      join public.game_players them
        on me.game_id = them.game_id
      join public.games g
        on g.id = me.game_id
      where me.game_id = p_game_id
        and me.user_id = auth.uid()
        and them.user_id = p_other_user
        and them.withdrawn_at is null
        and (
          -- (a) same assigned flight
          (me.flight_number is not null and me.flight_number = them.flight_number)
          -- (b) single-flight game: ≤4 active players OR wolf
          or (
            g.game_mode = 'wolf'
            or (
              select count(*) from public.game_players gp
              where gp.game_id = p_game_id and gp.withdrawn_at is null
            ) <= 4
          )
        )
    );
  $$;

revoke execute on function public.can_enter_strokes_for(uuid, uuid) from public, anon;
grant execute on function public.can_enter_strokes_for(uuid, uuid) to authenticated;

comment on function public.can_enter_strokes_for(uuid, uuid) is
  'True if auth.uid() may enter strokes for the other player: same group rule as '
  'can_score_for, but the person entering may have withdrawn. Strokes only; '
  'delivering, approving, side contests and tee shots use can_score_for (0286).';

alter policy "scores insert by flight" on public.scores
  to authenticated
  with check (
    is_admin()
    or (
      exists (
        select 1 from public.games g
        where g.id = scores.game_id and g.status = 'active'::public.game_status
      )
      and entered_by = (select auth.uid())
      and (user_id = (select auth.uid()) or public.can_enter_strokes_for(game_id, user_id))
      and not exists (
        select 1 from public.game_players gp
        where gp.game_id = scores.game_id
          and gp.user_id = scores.user_id
          and (gp.submitted_at is not null or gp.withdrawn_at is not null)
      )
    )
  );

alter policy "scores update by flight" on public.scores
  to authenticated
  using (
    is_admin()
    or (
      exists (
        select 1 from public.games g
        where g.id = scores.game_id and g.status = 'active'::public.game_status
      )
      and (user_id = (select auth.uid()) or public.can_enter_strokes_for(game_id, user_id))
      and not exists (
        select 1 from public.game_players gp
        where gp.game_id = scores.game_id
          and gp.user_id = scores.user_id
          and (gp.submitted_at is not null or gp.withdrawn_at is not null)
      )
    )
  );
