-- 0270_games_team_names.sql
-- =============================================================================
-- #2479 - teams can have a name that shows on the board and in the result.
--
-- games.team_names is one JSON object per game: the key is the team number as
-- text ("3"), the value is the name. The name lives per team, not per player,
-- so two players on the same team cannot get different names. A team without
-- a key is «Lag N», as before. Every reader that sees the game today (games
-- RLS, the spectate link, the TV, embeds) sees the names with it, so no policy
-- changes: the creator and the admin update policies cover the column.
--
-- One rule, one home: a name is 3-40 characters after trim, the same as a
-- team's name in the signup (game_registration_requests.team_captain_has_name,
-- 0042), so a team that signed up with its name always fits. The TS home is
-- TEAM_NAME_MIN/TEAM_NAME_MAX in lib/games/registration.ts;
-- lib/games/teamNamesDbCheck.test.ts holds the numbers equal.
--
-- guard_games_blocked_words (0259) checks the names when the column changes:
-- each key a positive whole number (as game_players_team_number_check, 0101),
-- each value text of 3-40 characters with no word from the list. An old name
-- never stops a status change, because the check runs only when the column
-- changes.
--
-- set_game_team_name writes one team's name without reading the object first,
-- so two approvals at the same time keep both names. Only the service role may
-- call it (the signup approval and the open signup run as service role).
--
-- Additive with a default: apply before the web code that selects the column.
-- =============================================================================

alter table public.games
  add column team_names jsonb not null default '{}'::jsonb
  constraint games_team_names_object check (jsonb_typeof(team_names) = 'object');

comment on column public.games.team_names is
  '#2479: team number (text key) -> team name, 3-40 characters. A team without a key is «Lag N».';

create or replace function public.guard_games_blocked_words()
returns trigger
language plpgsql
set search_path = ''
as $$
  begin
    if (tg_op = 'INSERT' or new.name is distinct from old.name)
       and char_length(new.name) > 120 then
      raise exception 'text_too_long' using errcode = 'P0001', detail = 'games.name';
    end if;
    if (tg_op = 'INSERT' or new.name is distinct from old.name)
       and public.contains_blocked_word(new.name) then
      raise exception 'blocked_word' using errcode = 'P0001', detail = 'games.name';
    end if;
    if (tg_op = 'INSERT' or new.prizes is distinct from old.prizes)
       and exists (
         select 1
           from jsonb_array_elements(coalesce(new.prizes, '[]'::jsonb)) p
          where public.contains_blocked_word(p ->> 'description')
             or public.contains_blocked_word(p ->> 'sponsor')
       ) then
      raise exception 'blocked_word' using errcode = 'P0001', detail = 'games.prizes';
    end if;
    -- #2479: the team names.
    if (tg_op = 'INSERT' or new.team_names is distinct from old.team_names) then
      if exists (
        select 1
          from jsonb_each(new.team_names) e
         where e.key !~ '^[1-9][0-9]{0,8}$'
            or jsonb_typeof(e.value) <> 'string'
      ) then
        raise exception 'team_names_invalid'
          using errcode = 'check_violation', detail = 'games.team_names';
      end if;
      if exists (
        select 1
          from jsonb_each_text(new.team_names) e
         where char_length(btrim(e.value)) > 40
      ) then
        raise exception 'text_too_long' using errcode = 'P0001', detail = 'games.team_names';
      end if;
      if exists (
        select 1
          from jsonb_each_text(new.team_names) e
         where char_length(btrim(e.value)) < 3
      ) then
        raise exception 'team_name_too_short'
          using errcode = 'check_violation', detail = 'games.team_names';
      end if;
      if exists (
        select 1
          from jsonb_each_text(new.team_names) e
         where public.contains_blocked_word(e.value)
      ) then
        raise exception 'blocked_word' using errcode = 'P0001', detail = 'games.team_names';
      end if;
    end if;
    return new;
  end;
$$;

drop trigger guard_games_blocked_words on public.games;
create trigger guard_games_blocked_words
  before insert or update of name, prizes, team_names on public.games
  for each row
  execute function public.guard_games_blocked_words();

revoke execute on function public.guard_games_blocked_words() from public, anon, authenticated;

create function public.set_game_team_name(p_game_id uuid, p_team_number int, p_name text)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
  declare
    v_rows integer;
  begin
    update public.games
       set team_names = team_names || jsonb_build_object(p_team_number::text, btrim(p_name))
     where id = p_game_id;
    get diagnostics v_rows = row_count;
    return v_rows;
  end;
$$;

comment on function public.set_game_team_name(uuid, int, text) is
  '#2479: sets one team''s name on a game in one statement, so two signup approvals at the same time keep both. Returns the row count. Service role only.';

revoke execute on function public.set_game_team_name(uuid, int, text) from public, anon, authenticated;
grant execute on function public.set_game_team_name(uuid, int, text) to service_role;
