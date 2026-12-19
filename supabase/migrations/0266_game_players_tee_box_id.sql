-- 0266: game_players.tee_box_id — one player plays from another tee than the
-- rest of the round (#3105).
--
-- A group on a trip played a round where one player went off the red tee and
-- three off the yellow. Tørny had one tee per round (games.tee_box_id) and per
-- player only the category (game_players.tee_gender: herre, dame, junior), so
-- the player got course handicap and score differential from the yellow tee
-- and the round was fixed by hand in the database afterwards (#3042, source 12).
--
-- The column:
--   null      = the round's tee (games.tee_box_id). Every path into
--               game_players that does not know the column (sign-up,
--               claim_open_registration_seat, invitation, team sign-up, league,
--               cup) writes nothing and so gets the round's tee.
--   a tee id  = this player's tee. The effective tee is
--               coalesce(game_players.tee_box_id, games.tee_box_id), in one
--               pure helper (`playerTee`, lib/games/teeRating.ts).
--   tee_gender keeps its meaning: the category on the tee the player plays
--   from. Par is per category on the course (course_holes.par_*, 0256), so two
--   tees on one course never differ in par; only slope and course rating move.
--
-- A column of this name existed before 0029 with another meaning (the whole
-- tee per player, no category) and was dropped there. It comes back as an
-- exception from the round's tee.
--
-- on delete set null: a tee an admin deletes sends the player back to the
-- round's tee. For anyone else the trigger below refuses the cascade (only the
-- organiser sets the column, and nobody after the start), so a tee a player
-- has is kept, like a round's tee (games.tee_box_id has no delete action).
--
-- guard_game_players_tee_box, BEFORE INSERT OR UPDATE:
--   (a) the tee belongs to the round's course — for everyone, the service role
--       included. A tee from another course has no meaning for the round.
--   (b) a signed-in non-admin never sets or changes tee_box_id once the round
--       is active or finished, the organiser included (#3105 «Ikke-mål»: no
--       change of tee after the start).
--   (c) before the start only the round's organiser sets it, on any row of
--       the round, their own included (#3105: «bare arrangøren (og admin)»).
--       A player does not pick their own tee. On another player's row a peer
--       is stopped by the allowlist in guard_game_players_self_update (0106,
--       #704) too; (c) closes the own row.
--   The service role and a global admin pass (b) and (c), like every other
--   guard on this table. Every path that inserts a row as the player (sign-up,
--   the open seat, the invitation) leaves the column null, which (a)-(c) let
--   through.
-- The organiser writes it through «game_players creator update» (0071). No new
-- policy.
--
-- Order against prod: BEFORE the app code. The new start selects the column
-- and the tee behind it, so code running without the column fails every
-- start. The column is harmless to the old code (additive, nullable, no
-- default, no backfill).

alter table public.game_players
  add column if not exists tee_box_id uuid
    references public.tee_boxes(id) on delete set null;

comment on column public.game_players.tee_box_id is
  '#3105: this player''s tee when it differs from the round''s. Null = the '
  'round''s tee (games.tee_box_id). The effective tee is '
  'coalesce(game_players.tee_box_id, games.tee_box_id); tee_gender picks the '
  'category on it. Must belong to the round''s course; set by the organiser '
  'before the start, never changed after it (guard_game_players_tee_box).';

-- The FK's set-null cascade and the start's join look rows up by the tee.
create index if not exists game_players_tee_box_id_idx
  on public.game_players (tee_box_id)
  where tee_box_id is not null;

create or replace function public.guard_game_players_tee_box()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
  declare
    v_uid uuid := auth.uid();
    v_course uuid;
    v_status public.game_status;
  begin
    if tg_op = 'INSERT' and new.tee_box_id is null then
      return new;
    end if;
    if tg_op = 'UPDATE' and new.tee_box_id is not distinct from old.tee_box_id then
      return new;
    end if;

    select g.course_id, g.status into v_course, v_status
      from public.games g
     where g.id = new.game_id;

    -- (a) The tee belongs to the round's course, for every caller.
    if new.tee_box_id is not null and not exists (
      select 1
        from public.tee_boxes t
       where t.id = new.tee_box_id
         and t.course_id is not distinct from v_course
    ) then
      raise exception
        'A player''s tee must belong to the round''s course (game_players.tee_box_id)'
        using errcode = 'check_violation';  -- SQLSTATE 23514
    end if;

    if v_uid is null or public.is_admin() then
      return new;
    end if;

    -- (b) Fixed once the round has started, for a signed-in non-admin.
    if v_status in ('active', 'finished') then
      raise exception
        'A player''s tee cannot change after the round has started (game_players.tee_box_id)'
        using errcode = 'insufficient_privilege';  -- SQLSTATE 42501
    end if;

    -- (c) Before the start, only the round's organiser.
    if not exists (
      select 1
        from public.games g
       where g.id = new.game_id
         and g.created_by = v_uid
    ) then
      raise exception
        'Only the organiser sets a player''s tee (game_players.tee_box_id)'
        using errcode = 'insufficient_privilege';  -- SQLSTATE 42501
    end if;

    return new;
  end;
$$;

comment on function public.guard_game_players_tee_box() is
  '#3105: BEFORE INSERT/UPDATE on game_players. The player''s tee belongs to '
  'the round''s course (every caller). A signed-in non-admin never sets or '
  'changes it once the round is active or finished, and before that only the '
  'round''s organiser does.';

revoke execute on function public.guard_game_players_tee_box() from public, anon, authenticated;

drop trigger if exists guard_game_players_tee_box on public.game_players;
create trigger guard_game_players_tee_box
  before insert or update on public.game_players
  for each row execute function public.guard_game_players_tee_box();
