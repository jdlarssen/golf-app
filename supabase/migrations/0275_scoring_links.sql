-- 0275_scoring_links.sql
-- =============================================================================
-- #3174 part 4a - the scoring link: a group keeps its scorecard in the browser,
-- without an account and without the app.
--
--   1. scoring_links: one row per link, for a round card (games.is_round_card).
--      At most one link per card works at a time. Turning a link off, or making
--      a new one, stamps revoked_at; the old key stops at once.
--   2. scores.scoring_link_id: the link a stroke came through. entered_by is
--      NOT NULL and points at a user, so a stroke from the link carries the
--      player's own id there. This column is how the organiser sees it.
--   3. A guard: a signed-in client never writes scoring_link_id. The marker
--      goes when the number is changed by someone signed in.
--   4. create_scoring_link, find_scoring_link and save_scoring_link_strokes, for
--      the service role only.
--
-- WHO WRITES: the server's routes (app/api/foring, app/api/cup/[id]/
-- scoring-links) with the service role. No policy on scores opens for anon, and
-- neither anon nor authenticated can read or write scoring_links.
--
-- WHERE THE RULE LIVES (trap #4): save_scoring_link_strokes decides whether a
-- stroke is taken, in the transaction that writes it. It holds the link, the
-- round and the card while it writes, so a link that is turned off or a card
-- that is delivered at the same moment cannot be written to afterwards. The
-- route only checks the form of the request.
--
-- A LINK LIVES AS LONG AS ITS CUP. Deleting a cup keeps a round that has
-- strokes, still active, and clears is_round_card (0274). The organiser's page
-- is gone then, so nobody could turn the link off. Both functions that take a
-- key therefore ask for a round card. The links are not stamped as revoked: one
-- rule, read where the key is used, cannot be missed by a new way to delete.
--
-- LOCK ORDER: the round first, then its links, in every function that takes
-- both. Deleting a round locks in the same order.
--
-- THE KEY is a secret. It is never raised in an error and never logged. That is
-- why a link is looked up with find_scoring_link: a filter on the table would
-- put the key in the address of a PostgREST request, and addresses are logged.
--
-- DIRECTION: additive. Apply BEFORE the code. Code from before this migration
-- keeps working against it.
-- =============================================================================

-- ── 1. The links ────────────────────────────────────────────────────────────
create table public.scoring_links (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  -- 160 random bits as base64url (lib/scoringLink/linkKey.ts).
  link_key text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz null,
  constraint scoring_links_key_shape check (link_key ~ '^[A-Za-z0-9_-]{27}$')
);

comment on table public.scoring_links is
  '#3174 (0275): føringslenker. Én rad per lenke til et rundekort. Bare tjenesterollen leser og skriver her.';
comment on column public.scoring_links.link_key is
  '#3174 (0275): nøkkelen i lenken. Hemmelig: aldri i en logg eller en feilmelding.';
comment on column public.scoring_links.revoked_at is
  '#3174 (0275): når lenken ble slått av eller byttet ut. NULL = lenken virker.';

create unique index scoring_links_link_key_key on public.scoring_links (link_key);
create unique index scoring_links_one_active_per_game on public.scoring_links (game_id)
  where revoked_at is null;
create index scoring_links_game_id_idx on public.scoring_links (game_id);

alter table public.scoring_links enable row level security;
-- The project's default privileges give new tables to anon and authenticated.
revoke all on table public.scoring_links from public, anon, authenticated;
grant select, insert, update, delete on table public.scoring_links to service_role;

-- ── 2. The marker on a stroke ───────────────────────────────────────────────
alter table public.scores
  add column scoring_link_id uuid null references public.scoring_links(id) on delete set null;

comment on column public.scores.scoring_link_id is
  '#3174 (0275): føringslenken slaget kom via. NULL = ført av en innlogget. Id-en, aldri nøkkelen.';

create index scores_scoring_link_id_idx on public.scores (scoring_link_id)
  where scoring_link_id is not null;

-- ── 3. Only the server says a stroke came through a link ────────────────────
create function public.guard_scores_scoring_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
  begin
    if auth.uid() is null then
      return new;
    end if;
    if tg_op = 'INSERT' then
      new.scoring_link_id := null;
    elsif new.strokes is distinct from old.strokes then
      -- The organiser or the player corrected it: it is their number now.
      new.scoring_link_id := null;
    else
      new.scoring_link_id := old.scoring_link_id;
    end if;
    return new;
  end;
  $function$;

comment on function public.guard_scores_scoring_link() is
  '#3174 (0275): BEFORE INSERT OR UPDATE on scores. A signed-in client never '
  'sets scoring_link_id; a changed number clears it, anything else keeps it.';

revoke all on function public.guard_scores_scoring_link() from public, anon, authenticated;

create trigger guard_scores_scoring_link
  before insert or update on public.scores
  for each row execute function public.guard_scores_scoring_link();

-- ── 4a. Make a link ─────────────────────────────────────────────────────────
-- p_replace = false: the link that works, or a new one when none does.
-- p_replace = true: a new one, and the old one stops in the same transaction.
-- outcome: ok · not_found (no such game in this cup) · not_round_card · finished
create function public.create_scoring_link(
  p_tournament_id uuid,
  p_game_id uuid,
  p_link_key text,
  p_replace boolean
) returns table(outcome text, active_key text, active_since timestamptz, is_new boolean)
language plpgsql
security invoker
set search_path = ''
as $function$
  declare
    v_is_round_card boolean;
    v_status public.game_status;
  begin
    -- Two organisers at once: the second waits here and then sees the first's.
    select g.is_round_card, g.status into v_is_round_card, v_status
      from public.games g
     where g.id = p_game_id
       and g.tournament_id = p_tournament_id
       for update;
    outcome := case
      when not found then 'not_found'
      when not v_is_round_card then 'not_round_card'
      when v_status = 'finished' then 'finished'
      else 'ok'
    end;
    if outcome <> 'ok' then
      return next;
      return;
    end if;

    if not p_replace then
      select l.link_key, l.created_at into active_key, active_since
        from public.scoring_links l
       where l.game_id = p_game_id
         and l.revoked_at is null;
      if found then
        is_new := false;
        return next;
        return;
      end if;
    end if;

    update public.scoring_links l
       set revoked_at = now()
     where l.game_id = p_game_id
       and l.revoked_at is null;

    insert into public.scoring_links as l (game_id, link_key)
      values (p_game_id, p_link_key)
      returning l.link_key, l.created_at into active_key, active_since;
    is_new := true;
    return next;
  end;
  $function$;

revoke all on function public.create_scoring_link(uuid, uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.create_scoring_link(uuid, uuid, text, boolean) to service_role;

-- ── 4b. Find the round behind a key ─────────────────────────────────────────
-- No row for a wrong key, a link that is turned off or replaced, and a round
-- that has lost its cup.
create function public.find_scoring_link(p_link_key text)
returns table(link_id uuid, game_id uuid)
language sql
stable
security invoker
set search_path = ''
as $function$
  select l.id, l.game_id
    from public.scoring_links l
    join public.games g on g.id = l.game_id
   where l.link_key = p_link_key
     and l.revoked_at is null
     and g.is_round_card;
  $function$;

revoke all on function public.find_scoring_link(text) from public, anon, authenticated;
grant execute on function public.find_scoring_link(text) to service_role;

-- ── 4c. Save strokes through a link ─────────────────────────────────────────
-- p_strokes: [{ player_id, hole, strokes, client_updated_at }]. One answer per
-- stroke, in the order they came:
--   saved          written
--   newer_exists   the row on the server is as new or newer (last write wins,
--                  as upsert_score_if_newer)
--   link_off       no such link, it is turned off or replaced, or the cup is
--                  deleted
--   not_started    the round has not started
--   finished       the round is finished
--   not_in_group   the player is not on this scorecard
--   locked         the card is delivered, or the player has withdrawn
--   bad_hole       not hole 1-18
--   bad_strokes    not 1-20 strokes
create function public.save_scoring_link_strokes(
  p_link_key text,
  p_strokes jsonb
) returns table(player_id uuid, hole integer, outcome text)
language plpgsql
security invoker
set search_path = ''
as $function$
  declare
    -- The same tolerance as guard_scores_insert_timestamp (0251), which lets
    -- the service role through.
    v_clock_skew_tolerance constant interval := interval '5 minutes';
    v_link_id uuid;
    v_game_id uuid;
    v_status public.game_status;
    v_refusal text;
    v_stroke record;
    v_locked boolean;
  begin
    -- Which round, without a lock; a link never moves to another round.
    select l.game_id into v_game_id
      from public.scoring_links l
     where l.link_key = p_link_key;
    -- The round before the link, as create_scoring_link: the other way round
    -- the two wait for each other when a link is replaced during a save.
    select g.status into v_status
      from public.games g
     where g.id = v_game_id
       and g.is_round_card
       for share;
    -- Read after the wait above, so a link replaced meanwhile is seen as off.
    if found then
      select l.id into v_link_id
        from public.scoring_links l
       where l.link_key = p_link_key
         and l.revoked_at is null
         for share;
    end if;
    if v_link_id is null then
      v_refusal := 'link_off';
    elsif v_status = 'finished' then
      v_refusal := 'finished';
    elsif v_status is distinct from 'active' then
      v_refusal := 'not_started';
    end if;

    for v_stroke in
      select x.player_id, x.hole, x.strokes, x.client_updated_at
        from rows from (
          jsonb_to_recordset(p_strokes)
            as (player_id uuid, hole integer, strokes integer, client_updated_at timestamptz)
        ) with ordinality as x(player_id, hole, strokes, client_updated_at, position)
       order by x.position
    loop
      player_id := v_stroke.player_id;
      hole := v_stroke.hole;
      if v_refusal is not null then
        outcome := v_refusal;
      elsif v_stroke.hole is null or v_stroke.hole not between 1 and 18 then
        outcome := 'bad_hole';
      elsif v_stroke.strokes is null or v_stroke.strokes not between 1 and 20 then
        outcome := 'bad_strokes';
      else
        select gp.submitted_at is not null or gp.withdrawn_at is not null into v_locked
          from public.game_players gp
         where gp.game_id = v_game_id
           and gp.user_id = v_stroke.player_id
           for share;
        if not found then
          outcome := 'not_in_group';
        elsif v_locked then
          outcome := 'locked';
        else
          insert into public.scores as s (
            game_id, user_id, hole_number, strokes, entered_by, client_updated_at, scoring_link_id
          ) values (
            v_game_id, v_stroke.player_id, v_stroke.hole, v_stroke.strokes, v_stroke.player_id,
            case
              when v_stroke.client_updated_at > now() + v_clock_skew_tolerance then now()
              else coalesce(v_stroke.client_updated_at, now())
            end,
            v_link_id
          )
          on conflict (game_id, user_id, hole_number) do update
            set strokes = excluded.strokes,
                entered_by = excluded.entered_by,
                client_updated_at = excluded.client_updated_at,
                updated_at = now(),
                scoring_link_id = excluded.scoring_link_id
            where s.client_updated_at < excluded.client_updated_at;
          outcome := case when found then 'saved' else 'newer_exists' end;
        end if;
      end if;
      return next;
    end loop;
  end;
  $function$;

revoke all on function public.save_scoring_link_strokes(text, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_scoring_link_strokes(text, jsonb) to service_role;
