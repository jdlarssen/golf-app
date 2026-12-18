-- 0264_games_timezone.sql
-- =============================================================================
-- #3099 - a round remembers the time zone its tee-off was entered in.
--
-- scheduled_tee_off_at is an instant, but the round did not know which clock
-- the organiser meant. The web read the wall clock as Norwegian time, the app
-- as the phone's, so a round in Dubai at 10:00 showed 07:00 or 13:00
-- depending on who looked.
--
-- games.timezone is the IANA zone of the device that made the round (the
-- browser on the web, the phone in the app), set once at creation. «Flytt
-- runden», «Rediger spill» and «Gjenta hver uke» keep it. Every round that
-- exists gets Europe/Oslo: right for everything saved from the web, and for
-- everything saved from the app with the phone in Norway. App builds that do
-- not send the column (16 and 17) get the default too.
--
-- The zone is not locked in the database (an admin may correct one), but no
-- client writes it after creation. The insert policies on games cover the
-- column, and the guard_games_* triggers do not touch it, so RLS is unchanged.
--
-- tee_off_local(games) is a PostgREST computed column: the tee-off as the
-- round's wall clock, «YYYY-MM-DDTHH24:MI». For clients without Intl time
-- zones and for checks in SQL.
--
-- Apply before the web code that reads or writes the column: the wizard's
-- insert and the edit pages' select name it.
-- =============================================================================

create function public.is_time_zone(p text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p is null or p = '' then
    return false;
  end if;
  perform '2000-01-01 00:00'::timestamp at time zone p;
  return true;
exception when others then
  return false;
end;
$$;

comment on function public.is_time_zone(text) is
  '#3099: true when Postgres knows the time zone name. Backs games_timezone_valid.';

alter table public.games
  add column timezone text not null default 'Europe/Oslo'
  constraint games_timezone_valid check (public.is_time_zone(timezone));

comment on column public.games.timezone is
  '#3099: IANA time zone of the device that made the round; scheduled_tee_off_at is shown as this wall clock. Set at creation, not changed afterwards.';

create function public.tee_off_local(g public.games)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when g.scheduled_tee_off_at is null then null
    else to_char(g.scheduled_tee_off_at at time zone g.timezone, 'YYYY-MM-DD"T"HH24:MI')
  end;
$$;

comment on function public.tee_off_local(public.games) is
  '#3099: the tee-off as the round''s wall clock (YYYY-MM-DDTHH24:MI), null without a tee-off. PostgREST computed column on games.';
