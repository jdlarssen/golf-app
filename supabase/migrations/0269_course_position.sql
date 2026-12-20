-- 0269_course_position.sql
-- =============================================================================
-- #2464 - where a course lies, so «Hvor og når?» can show the weather at
-- tee-off.
--
--   1. courses.lat / lng: the course's place. Both or neither. The bounds
--      below are the database's guard; scripts/geo/backfill-course-positions.ts
--      checks the same bounds on the numbers it is given before it writes.
--   2. courses.position_source: 'osm' (looked up on the name in OpenStreetMap)
--      or 'players' (confirmed by players on the course, part 2 of #2464).
--   3. courses.position_checked_at: set once the name has been looked up, hit
--      or miss. Null = the server looks the course up the next time someone
--      needs its weather (lib/geo/coursePosition.ts). Every course that
--      exists today is stamped now(), so the server never looks one up by
--      itself: those get their place from a list the owner approves
--      (scripts/geo/backfill-course-positions.ts).
--   4. guard_courses_fixed_columns: a signed-in non-admin can never set or
--      change the four columns, on insert or update. Without it the creator
--      of an unfixed course could PATCH its place straight through
--      «courses creator update while unfixed» (0265). Only the server
--      (service role) and admins write them.
--   5. The same trigger clears the place when the name changes and the place
--      came from the map (or there is none): the new name is looked up anew.
--      A place the players confirmed stays. It runs for every caller,
--      update_course_with_layout and the proposal approval included, after
--      the client check, so a creator who renames her course is not refused
--      for the columns the trigger itself clears.
--
-- DIRECTION: additive. The columns are nullable, and old code never reads or
-- writes them. Apply BEFORE the code.
-- =============================================================================

-- ── 1–3. The columns ─────────────────────────────────────────────────────────
alter table public.courses
  add column lat double precision null,
  add column lng double precision null,
  add column position_source text null,
  add column position_checked_at timestamptz null,
  add constraint courses_lat_check check (lat >= -90 and lat <= 90),
  add constraint courses_lng_check check (lng >= -180 and lng <= 180),
  add constraint courses_position_pair_check check ((lat is null) = (lng is null)),
  add constraint courses_position_source_check
    check (position_source is null or position_source in ('osm', 'players'));

comment on column public.courses.lat is
  'Banens sted, breddegrad (#2464). Settes bare av serveren: fra kartet (osm) eller fra spillerne (players).';
comment on column public.courses.lng is
  'Banens sted, lengdegrad (#2464). Begge eller ingen, se courses_position_pair_check.';
comment on column public.courses.position_source is
  '''osm'' = slått opp på navnet i OpenStreetMap, ''players'' = bekreftet av spillerne på banen (#2464).';
comment on column public.courses.position_checked_at is
  'Når navnet ble slått opp, med eller uten treff (#2464). Null = serveren slår opp banen neste gang været trengs.';

-- Every course that exists is checked: the server never looks one up by
-- itself. The owner approves their places as a list.
update public.courses set position_checked_at = now();

-- ── 4–5. The guard ───────────────────────────────────────────────────────────
create or replace function public.guard_courses_fixed_columns()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
  begin
    -- Our own SECURITY DEFINER code runs as the owner, the service role has no
    -- JWT, and admins set the columns through fix_course.
    if current_user in ('authenticated', 'anon')
       and auth.uid() is not null
       and not public.is_admin() then
      if tg_op = 'INSERT' then
        if new.fixed_at is not null or new.fixed_by is not null then
          raise exception 'courses.fixed_at and fixed_by are set by an administrator'
            using errcode = 'insufficient_privilege';
        end if;
        if new.lat is not null or new.lng is not null
           or new.position_source is not null
           or new.position_checked_at is not null then
          raise exception 'courses.lat, lng, position_source and position_checked_at are set by the server'
            using errcode = 'insufficient_privilege';
        end if;
      else
        if new.fixed_at is distinct from old.fixed_at
           or new.fixed_by is distinct from old.fixed_by
           or new.created_by is distinct from old.created_by then
          raise exception 'courses.fixed_at, fixed_by and created_by are set by an administrator'
            using errcode = 'insufficient_privilege';
        end if;
        if new.lat is distinct from old.lat
           or new.lng is distinct from old.lng
           or new.position_source is distinct from old.position_source
           or new.position_checked_at is distinct from old.position_checked_at then
          raise exception 'courses.lat, lng, position_source and position_checked_at are set by the server'
            using errcode = 'insufficient_privilege';
        end if;
      end if;
    end if;

    -- #2464: a new name is looked up anew, unless the players confirmed the
    -- place. For every caller, after the check above.
    if tg_op = 'UPDATE'
       and new.name is distinct from old.name
       and old.position_source is distinct from 'players' then
      new.lat := null;
      new.lng := null;
      new.position_source := null;
      new.position_checked_at := null;
    end if;
    return new;
  end;
$$;

revoke all on function public.guard_courses_fixed_columns() from public;
grant execute on function public.guard_courses_fixed_columns() to authenticated, service_role;
