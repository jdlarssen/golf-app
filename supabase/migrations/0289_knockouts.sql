-- 0289_knockouts.sql
-- A knockout for eight or sixteen players over two rounds (#3199).
--
-- A ball is always four players on one card, and always an ordinary `mini_cup`
-- game. Players from different balls only meet between the rounds. So nothing
-- here changes the format itself: guard_mini_cup_start and guard_mini_cup_roster
-- (0282) hold for every ball as they do for four players alone.
--
-- What is new is the tie between the balls. It stands in tables of its own and
-- not on `games`: an organiser can write to their own game, and must not be able
-- to tie it to somebody else's knockout.
--
--   knockouts        one row per knockout. A knockout for four has none.
--   knockout_balls   which game is ball 1–4 in round 1 and 2, and, once the next
--                    round is set up, the order the four finished in
--
-- Two functions write here, and only the server may call them. Everything a
-- round needs lands in one transaction or not at all.
--
-- Only additions: no row is rewritten, and a `mini_cup` game for four players
-- means what it meant before. Two triggers are new on tables that were there: one
-- on `games` that keeps the setup of a linked ball as it was, and one on
-- `game_players` that keeps a player in one ball per round.
--
-- Lock order: the knockout, then the games, sorted by id. award_knockout_match
-- takes only its game. A write to the roster of a ball takes the knockout and then
-- a share lock on its game (0282), so it waits for the check here. The exception is a
-- player who takes a free seat through self-registration (0239): those functions hold
-- the game first. Together with another change in the same ball one of the two can
-- fail with a deadlock. Nothing wrong is stored, and a second try goes through.

-- References to `games` and `users` lock those tables. If an open transaction
-- holds one of them, the apply gives up instead of making every read wait.
-- Holds only when the whole file runs as one transaction, as in 0286.
set local lock_timeout = '3s';

-- ── 1. The tables ────────────────────────────────────────────────────────────
create table public.knockouts (
  -- Made on the phone, so a double tap meets the primary key.
  id          uuid        primary key,
  name        text        not null,
  created_by  uuid        not null references public.users(id),
  size        smallint    not null constraint knockouts_size_check check (size in (8, 16)),
  tie         text        not null constraint knockouts_tie_check check (tie in ('last_hole_won', 'fewest_strokes')),
  draw        text        not null constraint knockouts_draw_check check (draw in ('random', 'handicap', 'manual')),
  round2_for  text        not null constraint knockouts_round2_for_check check (round2_for in ('all', 'top_four')),
  created_at  timestamptz not null default now()
);

comment on table public.knockouts is
  '#3199 (0289): a knockout for 8 or 16 players over two rounds. Read through '
  'can_view_knockout, written only by link_knockout_round. It has no status and '
  'no winner: both follow from the balls.';
comment on column public.knockouts.draw is
  'How round 1 came to be: drawn at random, seeded by handicap, or manual when '
  'the organiser swapped at least two names after the draw.';
comment on column public.knockouts.round2_for is
  'Who plays round 2: all, each for a place, or only the top four.';

create index knockouts_created_by_idx on public.knockouts (created_by);

create table public.knockout_balls (
  knockout_id uuid     not null references public.knockouts(id) on delete cascade,
  round_no    smallint not null constraint knockout_balls_round_no_check check (round_no in (1, 2)),
  ball_no     smallint not null constraint knockout_balls_ball_no_check check (ball_no between 1 and 4),
  game_id     uuid     not null unique references public.games(id) on delete cascade,
  places      uuid[]   constraint knockout_balls_places_check check (places is null or cardinality(places) = 4),
  primary key (knockout_id, round_no, ball_no)
);

comment on table public.knockout_balls is
  '#3199 (0289): which mini_cup game is which ball in a knockout. Read through '
  'can_view_knockout, written only by link_knockout_round.';
comment on column public.knockout_balls.places is
  'The players in place 1–4 of the ball, locked when the next round is set up. '
  'Counts only while the next round has a ball: when all of them are deleted, the '
  'old order stays here until the round is set up again.';

-- ── 2. The name ──────────────────────────────────────────────────────────────
-- Players in every ball read it, so it follows the rule for other names (0259):
-- no blocked word, at most 120 characters.
create trigger guard_knockouts_blocked_words
  before insert or update of name on public.knockouts
  for each row
  execute function public.guard_name_blocked_words();

-- ── 3. The setup of a linked ball ────────────────────────────────────────────
-- The share of the handicap and the rule for a halved match are one choice for the
-- whole knockout, and `bracket` says which ball the game is. The functions below ask
-- for all of it when the balls are linked. From then on it stands.
--
-- The share stands for everybody. The setup stands for everybody who is signed in,
-- a global admin too: award_knockout_match writes a decision there, as the service
-- role. A save that sends the setup as it was goes through, so the organiser can
-- still move the tee time.
--
-- A linked ball stands alone: it does not repeat every week, and it is in no cup and
-- no league. link_knockout_round asks for that, and nobody signed in sets it later.
-- Taking a value away is allowed, as in 0185: a deleted cup lets go of its games.
--
-- The start time is part of the setup too: once the ball has started, it stands.
create function public.guard_knockout_ball_setup()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
  begin
    if not exists (select 1 from public.knockout_balls where game_id = new.id) then
      return new;
    end if;
    if new.hcp_allowance_pct is distinct from old.hcp_allowance_pct then
      raise exception 'knockout_allowance_locked' using errcode = 'P0001';
    end if;
    if auth.uid() is not null
       and (new.mode_config is distinct from old.mode_config
            or new.game_mode is distinct from old.game_mode
            or (new.repeat_weekly and not old.repeat_weekly)
            or (new.tournament_id is not null and new.tournament_id is distinct from old.tournament_id)
            or (new.source_game_id is not null and new.source_game_id is distinct from old.source_game_id)
            or (new.league_round_id is not null and new.league_round_id is distinct from old.league_round_id)
            or (old.started_at is not null and new.started_at is distinct from old.started_at)) then
      raise exception 'knockout_setup_locked' using errcode = 'P0001';
    end if;
    return new;
  end;
$$;

comment on function public.guard_knockout_ball_setup() is
  '#3199 (0289): BEFORE UPDATE OF hcp_allowance_pct, mode_config, game_mode, '
  'repeat_weekly, tournament_id, source_game_id, league_round_id, started_at on '
  'games. A game that is a ball in a knockout keeps its share of the handicap (every '
  'writer) and its setup, format and start time, and is not repeated or put in a cup '
  'or a league (everybody signed in). Raises P0001 knockout_allowance_locked or '
  'knockout_setup_locked.';

revoke all on function public.guard_knockout_ball_setup() from public, anon, authenticated;

create trigger guard_knockout_ball_setup
  before update of hcp_allowance_pct, mode_config, game_mode, repeat_weekly,
                   tournament_id, source_game_id, league_round_id, started_at on public.games
  for each row
  when (new.hcp_allowance_pct is distinct from old.hcp_allowance_pct
        or new.mode_config is distinct from old.mode_config
        or new.game_mode is distinct from old.game_mode
        or new.repeat_weekly is distinct from old.repeat_weekly
        or new.tournament_id is distinct from old.tournament_id
        or new.source_game_id is distinct from old.source_game_id
        or new.league_round_id is distinct from old.league_round_id
        or new.started_at is distinct from old.started_at)
  execute function public.guard_knockout_ball_setup();

-- ── 4. The players of a linked ball ──────────────────────────────────────────
-- A player is in one ball per round. link_knockout_round asks when the balls are
-- linked. The players of a ball can change until it starts, so the same question is
-- asked here each time somebody comes into a ball or comes back to it.
--
-- Who is in a ball is the same as when link_knockout_round reads the order: somebody
-- who withdraws after the ball started keeps the place there.
--
-- The knockout is locked before the game, as in link_knockout_round. The name of the
-- trigger is part of that: it runs before guard_mini_cup_roster (0282), which locks
-- the game. Two changes in two balls of one knockout come one after the other, and
-- the second sees what the first did.
create function public.guard_knockout_ball_roster()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
  declare
    v_ball public.knockout_balls;
  begin
    -- Another format is never a ball: one lookup, no lock.
    if not exists (select 1 from public.games g where g.id = new.game_id and g.game_mode = 'mini_cup') then
      return new;
    end if;

    -- The player is in the ball already.
    if tg_op = 'UPDATE'
       and new.game_id = old.game_id
       and new.user_id = old.user_id
       and old.withdrawn_at is null then
      return new;
    end if;

    -- An upsert of a row that is there runs this trigger as an INSERT first. The
    -- UPDATE that follows is the one that decides (as in 0282).
    -- The key lock waits for a row that is on its way out, and then finds none.
    if tg_op = 'INSERT' then
      perform 1 from public.game_players gp
        where gp.game_id = new.game_id and gp.user_id = new.user_id
          for key share;
      if found then
        return new;
      end if;
    end if;

    select * into v_ball from public.knockout_balls where game_id = new.game_id;
    if not found then
      -- Only a draft can become a ball. This waits for a call that is linking it
      -- right now, and then looks again.
      perform 1 from public.games g where g.id = new.game_id and g.status = 'draft' for share;
      select * into v_ball from public.knockout_balls where game_id = new.game_id;
      if not found then
        return new;
      end if;
    end if;

    perform 1 from public.knockouts where id = v_ball.knockout_id for update;

    if exists (
      select 1
        from public.knockout_balls b
        join public.games g on g.id = b.game_id
        join public.game_players gp on gp.game_id = b.game_id
       where b.knockout_id = v_ball.knockout_id
         and b.round_no = v_ball.round_no
         and b.game_id <> new.game_id
         and gp.user_id = new.user_id
         and (gp.withdrawn_at is null or gp.withdrawn_at >= g.started_at)
         -- A row that moves here is still in the ball it leaves.
         and not (tg_op = 'UPDATE' and gp.game_id = old.game_id and gp.user_id = old.user_id)
    ) then
      raise exception 'knockout_player_twice' using errcode = 'P0001';
    end if;
    return new;
  end;
$$;

comment on function public.guard_knockout_ball_roster() is
  '#3199 (0289): BEFORE INSERT OR UPDATE OF user_id, game_id, withdrawn_at on '
  'game_players, for a player who is not withdrawn. A player is in one ball per '
  'round of a knockout. Every writer. Raises P0001 knockout_player_twice.';

revoke all on function public.guard_knockout_ball_roster() from public, anon, authenticated;

create trigger guard_knockout_ball_roster
  before insert or update of user_id, game_id, withdrawn_at on public.game_players
  for each row
  when (new.withdrawn_at is null)
  execute function public.guard_knockout_ball_roster();

-- ── 5. Who reads ─────────────────────────────────────────────────────────────
-- The one who made it, everybody who plays in it, and global admin. A ball that
-- is a draft counts for nobody, as elsewhere (0202).
create function public.can_view_knockout(p_knockout_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select exists(
      select 1 from public.knockouts k
      where k.id = p_knockout_id
        and (public.is_admin() or k.created_by = auth.uid())
    )
    or exists(
      select 1
      from public.knockout_balls b
      join public.games g on g.id = b.game_id
      join public.game_players gp on gp.game_id = g.id
      where b.knockout_id = p_knockout_id
        and gp.user_id = auth.uid()
        and g.status <> 'draft'
    );
$$;

comment on function public.can_view_knockout(uuid) is
  '#3199 (0289): may the caller read this knockout? The one who made it, a player '
  'in a linked ball that is not a draft, and global admin. It says nothing about '
  'the strokes: those follow the rules for each game.';

revoke all on function public.can_view_knockout(uuid) from public, anon;
grant execute on function public.can_view_knockout(uuid) to authenticated, service_role;

alter table public.knockouts enable row level security;
alter table public.knockout_balls enable row level security;

create policy knockouts_select_scoped on public.knockouts
  for select to authenticated
  using (public.can_view_knockout(id));

create policy knockout_balls_select_scoped on public.knockout_balls
  for select to authenticated
  using (public.can_view_knockout(knockout_id));

revoke all on table public.knockouts from public, anon, authenticated;
grant select on table public.knockouts to authenticated;
grant select, insert, update, delete on table public.knockouts to service_role;
revoke all on table public.knockout_balls from public, anon, authenticated;
grant select on table public.knockout_balls to authenticated;
grant select, insert, update, delete on table public.knockout_balls to service_role;

-- ── 6. Setting up a round ────────────────────────────────────────────────────
-- Links finished drafts to a knockout as its balls, and schedules them.
--
--   p_knockout_id  the knockout
--   p_round_no     1 or 2
--   p_game_ids     the balls in order: the first is ball 1
--   p_knockout     round 1 only: {name, created_by, size, tie, draw, round2_for}
--   p_previous     round 2 only: one object per ball in round 1, with what the
--                  server read when it worked out the order:
--                  {game_id, ended_at, mode_config, places: [four user ids]}.
--                  Send `ended_at` as it was read. A date rebuilt in JavaScript
--                  loses the microseconds and is refused as a change.
--
-- Answers with how many balls it linked. A refusal is P0001 with one word:
--   knockout_round_no               not round 1 or 2
--   knockout_not_found              round 2 of a knockout that does not exist
--   knockout_round_exists           the round is set up already
--   knockout_ball_deleted           a game from round 1 is gone
--   knockout_previous_balls         p_previous is not the balls of round 1
--   knockout_previous_not_finished  a ball in round 1 is not finished
--   knockout_previous_changed       a ball was finished again, or a match decided,
--                                   after the order was worked out
--   knockout_places                 the order is not one player from each seat
--   knockout_ball_count             too few or too many balls for the round
--   knockout_ball_not_found         one of the new games does not exist
--   knockout_ball_kind              not a mini_cup draft on its own (cup, league
--                                   round, weekly round)
--   knockout_ball_owner             made by someone else than the knockout
--   knockout_ball_tie               another rule for a halved match
--   knockout_ball_bracket           the setup names another size, round or ball,
--                                   or has a decided match already
--   knockout_ball_allowance         the share of the handicap is not the same
--                                   everywhere
--   knockout_ball_plan              course, tee or tee time is missing
--   knockout_ball_seats             not four players in seat 1–4
--   knockout_player_twice           a player is in two of the balls (the trigger in
--                                   part 4 uses the same word)
--   knockout_write                  the rows written were not the rows expected
--   blocked_word, text_too_long     the name (0259)
-- A field in p_knockout that is missing or not one of the choices is refused by the
-- table (23502, 23514), and a value of the wrong type by its cast. The server sends
-- neither. Everything that is not P0001 with a word from the list is an unknown
-- error: p_previous in another shape, an id that is not a uuid, a time that is not a
-- time, an unknown created_by, a deadlock, a timeout. The server logs it, answers with
-- a fixed code, and reads the link before it deletes anything.
create function public.link_knockout_round(
  p_knockout_id uuid,
  p_round_no    integer,
  p_game_ids    uuid[],
  p_knockout    jsonb default null,
  p_previous    jsonb default null
)
  returns integer
  language plpgsql
  security definer
  set search_path = ''
as $$
  declare
    v_knockout  public.knockouts;
    v_round1    uuid[] := '{}';
    v_allowance integer[];
    v_balls     integer := coalesce(cardinality(p_game_ids), 0);
    v_expected  integer;
    v_rows      integer;
  begin
    if p_round_no is null or p_round_no not in (1, 2) then
      raise exception 'knockout_round_no' using errcode = 'P0001';
    end if;

    -- ── The knockout ──
    if p_round_no = 1 then
      -- A second call with the same id waits here for the first, and finds its row.
      insert into public.knockouts (id, name, created_by, size, tie, draw, round2_for)
      values (
        p_knockout_id,
        p_knockout ->> 'name',
        (p_knockout ->> 'created_by')::uuid,
        (p_knockout ->> 'size')::smallint,
        p_knockout ->> 'tie',
        p_knockout ->> 'draw',
        p_knockout ->> 'round2_for'
      )
      on conflict (id) do nothing
      returning * into v_knockout;
      if not found then
        raise exception 'knockout_round_exists' using errcode = 'P0001';
      end if;
    else
      select * into v_knockout from public.knockouts where id = p_knockout_id for update;
      if not found then
        raise exception 'knockout_not_found' using errcode = 'P0001';
      end if;
      if exists (
        select 1 from public.knockout_balls
         where knockout_id = p_knockout_id and round_no = p_round_no
      ) then
        raise exception 'knockout_round_exists' using errcode = 'P0001';
      end if;
      select coalesce(array_agg(game_id), '{}') into v_round1
        from public.knockout_balls
       where knockout_id = p_knockout_id and round_no = 1;
    end if;

    -- ── The lock ──
    -- Nobody can start, finish, decide, delete or re-seat a ball until this commits.
    -- guard_mini_cup_start asks for the four players once more when a ball starts.
    perform 1
       from public.games
      where id = any(p_game_ids || v_round1)
      order by id
        for update;

    -- ── Round 1, as it was when the order was worked out ──
    if p_round_no = 2 then
      -- Counted after the lock: a game deleted while this waited took its link along.
      if (select count(*) from public.knockout_balls
           where knockout_id = p_knockout_id and round_no = 1) <> v_knockout.size / 4 then
        raise exception 'knockout_ball_deleted' using errcode = 'P0001';
      end if;

      if (select array_agg((p ->> 'game_id')::uuid order by (p ->> 'game_id')::uuid)
            from jsonb_array_elements(p_previous) p)
         is distinct from (select array_agg(id order by id) from unnest(v_round1) id) then
        raise exception 'knockout_previous_balls' using errcode = 'P0001';
      end if;

      if exists (select 1 from public.games where id = any(v_round1) and status <> 'finished') then
        raise exception 'knockout_previous_not_finished' using errcode = 'P0001';
      end if;

      -- Both: a decided match changes the setup and leaves the time as it was.
      if exists (
        select 1
          from jsonb_array_elements(p_previous) p
          join public.games g on g.id = (p ->> 'game_id')::uuid
         where g.ended_at is distinct from (p ->> 'ended_at')::timestamptz
            or g.mode_config is distinct from p -> 'mode_config'
      ) then
        raise exception 'knockout_previous_changed' using errcode = 'P0001';
      end if;

      -- One player from each seat, among those who were in the ball when it started.
      -- An account deleted during the round is withdrawn and still counts. Someone who
      -- withdrew before the start can carry a seat number and does not.
      if exists (
        select 1
          from jsonb_array_elements(p_previous) p
         where case when jsonb_typeof(p -> 'places') = 'array' then
                 jsonb_array_length(p -> 'places') <> 4
                 or (select array_agg(gp.team_number::int order by gp.team_number)
                       from jsonb_array_elements_text(p -> 'places') u
                       join public.game_players gp
                         on gp.game_id = (p ->> 'game_id')::uuid and gp.user_id = u::uuid
                       join public.games g
                         on g.id = gp.game_id
                        and (gp.withdrawn_at is null or gp.withdrawn_at >= g.started_at))
                    is distinct from array[1, 2, 3, 4]
               else true end
      ) then
        raise exception 'knockout_places' using errcode = 'P0001';
      end if;
    end if;

    -- ── The new balls ──
    v_expected := case
      when p_round_no = 2 and v_knockout.round2_for = 'top_four' then 1
      else v_knockout.size / 4
    end;
    if v_balls <> v_expected or (select count(distinct id) from unnest(p_game_ids) id) <> v_expected then
      raise exception 'knockout_ball_count' using errcode = 'P0001';
    end if;

    if (select count(*) from public.games where id = any(p_game_ids)) <> v_expected then
      raise exception 'knockout_ball_not_found' using errcode = 'P0001';
    end if;

    if exists (
      select 1 from public.games g
       where g.id = any(p_game_ids)
         and (g.game_mode <> 'mini_cup'
              or g.status <> 'draft'
              or g.tournament_id is not null
              or g.source_game_id is not null
              or g.league_round_id is not null
              or g.repeat_weekly)
    ) then
      raise exception 'knockout_ball_kind' using errcode = 'P0001';
    end if;

    if exists (
      select 1 from public.games g
       where g.id = any(p_game_ids) and g.created_by is distinct from v_knockout.created_by
    ) then
      raise exception 'knockout_ball_owner' using errcode = 'P0001';
    end if;

    if exists (
      select 1 from public.games g
       where g.id = any(p_game_ids) and g.mode_config ->> 'tie' is distinct from v_knockout.tie
    ) then
      raise exception 'knockout_ball_tie' using errcode = 'P0001';
    end if;

    if exists (
      select 1
        from unnest(p_game_ids) with ordinality b(game_id, ball_no)
        join public.games g on g.id = b.game_id
       where g.mode_config ? 'awarded'
          or g.mode_config -> 'bracket' is distinct from jsonb_build_object(
               'size', v_knockout.size, 'round', p_round_no, 'ball', b.ball_no)
    ) then
      raise exception 'knockout_ball_bracket' using errcode = 'P0001';
    end if;

    select array_agg(distinct g.hcp_allowance_pct) into v_allowance
      from public.games g where g.id = any(p_game_ids || v_round1);
    if cardinality(v_allowance) <> 1 then
      raise exception 'knockout_ball_allowance' using errcode = 'P0001';
    end if;

    if exists (
      select 1 from public.games g
       where g.id = any(p_game_ids)
         and (g.course_id is null or g.tee_box_id is null or g.scheduled_tee_off_at is null)
    ) then
      raise exception 'knockout_ball_plan' using errcode = 'P0001';
    end if;

    -- The same question guard_mini_cup_start asks when the ball starts.
    if exists (
      select 1 from unnest(p_game_ids) id
       where (select array_agg(gp.team_number::int order by gp.team_number)
                from public.game_players gp
               where gp.game_id = id and gp.withdrawn_at is null) is distinct from array[1, 2, 3, 4]
    ) then
      raise exception 'knockout_ball_seats' using errcode = 'P0001';
    end if;

    if exists (
      select 1 from public.game_players gp
       where gp.game_id = any(p_game_ids) and gp.withdrawn_at is null
       group by gp.user_id having count(*) > 1
    ) then
      raise exception 'knockout_player_twice' using errcode = 'P0001';
    end if;

    -- ── The writes ──
    if p_round_no = 2 then
      update public.knockout_balls b
         set places = (select array_agg(u.id::uuid order by u.place)
                         from jsonb_array_elements_text(p -> 'places') with ordinality u(id, place))
        from jsonb_array_elements(p_previous) p
       where b.knockout_id = p_knockout_id
         and b.round_no = 1
         and b.game_id = (p ->> 'game_id')::uuid;
      get diagnostics v_rows = row_count;
      if v_rows <> v_knockout.size / 4 then
        raise exception 'knockout_write' using errcode = 'P0001';
      end if;
    end if;

    insert into public.knockout_balls (knockout_id, round_no, ball_no, game_id)
    select p_knockout_id, p_round_no, b.ball_no, b.game_id
      from unnest(p_game_ids) with ordinality b(game_id, ball_no);
    get diagnostics v_rows = row_count;
    if v_rows <> v_expected then
      raise exception 'knockout_write' using errcode = 'P0001';
    end if;

    update public.games set status = 'scheduled' where id = any(p_game_ids);
    get diagnostics v_rows = row_count;
    if v_rows <> v_expected then
      raise exception 'knockout_write' using errcode = 'P0001';
    end if;

    return v_expected;
  end;
$$;

comment on function public.link_knockout_round(uuid, integer, uuid[], jsonb, jsonb) is
  '#3199 (0289): links drafts to a knockout as the balls of round 1 or 2, locks '
  'the order from round 1 and schedules the balls, in one transaction. Service '
  'role only: the server checks who is asking. Raises P0001 knockout_*.';

revoke all on function public.link_knockout_round(uuid, integer, uuid[], jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.link_knockout_round(uuid, integer, uuid[], jsonb, jsonb) to service_role;

-- ── 7. A match the organiser decides ─────────────────────────────────────────
-- Stores who goes through in one match, as an entry in `mode_config.awarded`.
-- A new choice for the same match takes the place of the old one. The engine
-- decides whether the choice counts: a match that was won on the course stands.
--
--   p_game_id  the ball
--   p_match    the id of one of its matches
--   p_seat     the seat (1–4) that goes through. The server checks that the seat
--              plays in the match: only the engine knows who plays the finals.
--
-- Answers with the new mode_config. A refusal is P0001 with one word:
--   knockout_award_seat          not seat 1–4
--   knockout_ball_not_linked     no such game, or not a ball in a knockout
--   knockout_ball_not_started    the ball is a draft or scheduled
--   knockout_next_round_exists   the next round is set up, so the order stands
--   knockout_award_match         the ball has no such match
create function public.award_knockout_match(
  p_game_id uuid,
  p_match   text,
  p_seat    integer
)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
  declare
    v_game   public.games;
    v_config jsonb;
  begin
    if p_seat is null or p_seat not between 1 and 4 then
      raise exception 'knockout_award_seat' using errcode = 'P0001';
    end if;

    -- link_knockout_round locks the same row, so a decision and the next round
    -- never overlap: one of them sees what the other did.
    select * into v_game from public.games where id = p_game_id for update;
    if not found or not exists (select 1 from public.knockout_balls where game_id = p_game_id) then
      raise exception 'knockout_ball_not_linked' using errcode = 'P0001';
    end if;

    if v_game.status not in ('active', 'finished') then
      raise exception 'knockout_ball_not_started' using errcode = 'P0001';
    end if;

    if exists (
      select 1
        from public.knockout_balls b
        join public.knockout_balls later
          on later.knockout_id = b.knockout_id and later.round_no > b.round_no
       where b.game_id = p_game_id
    ) then
      raise exception 'knockout_next_round_exists' using errcode = 'P0001';
    end if;

    if p_match is null or not exists (
      select 1 from jsonb_array_elements(v_game.mode_config -> 'matches') m where m ->> 'id' = p_match
    ) then
      raise exception 'knockout_award_match' using errcode = 'P0001';
    end if;

    v_config := jsonb_set(
      v_game.mode_config,
      '{awarded}',
      coalesce(
        (select jsonb_agg(a order by n)
           from jsonb_array_elements(
                  case when jsonb_typeof(v_game.mode_config -> 'awarded') = 'array'
                       then v_game.mode_config -> 'awarded' else '[]' end
                ) with ordinality x(a, n)
          where a ->> 'match' <> p_match),
        '[]'
      ) || jsonb_build_object('match', p_match, 'seat', p_seat)
    );

    update public.games set mode_config = v_config where id = p_game_id;
    return v_config;
  end;
$$;

comment on function public.award_knockout_match(uuid, text, integer) is
  '#3199 (0289): stores which seat goes through in one match of a ball, until the '
  'next round is set up. Service role only: the server checks who is asking. '
  'Raises P0001 knockout_*.';

revoke all on function public.award_knockout_match(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.award_knockout_match(uuid, text, integer) to service_role;
