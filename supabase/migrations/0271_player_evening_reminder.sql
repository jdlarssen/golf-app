-- 0271_player_evening_reminder.sql
-- =============================================================================
-- #2450 - the evening before a scheduled round, from 20:00 Oslo (the owner's
-- answer 2026-12-21: «Ja, kl. 20.00»), every player on the list gets one
-- reminder: «I morgen: Lørdagsrunden. 09:00 på Byneset North. Gul tee, og du
-- går ut i flight 1 med Marte, Jonas og Anders.» The organiser turns it off or
-- on at «Klar?» in the wizard and in «Rediger spill».
--
-- Two columns on games:
--   evening_reminder                 the organiser's switch. Default true, so
--                                    rounds made in the app (a direct insert
--                                    without the column), rematches and the
--                                    scheduled rounds that exist today get the
--                                    reminder without new app code. Written by
--                                    the organiser through today's UPDATE
--                                    policies on games («games creator
--                                    update», «games admin update»); no new
--                                    policy (supabase/tests/games_evening_reminder_test.sql).
--   player_evening_reminder_sent_at  one claim stamp per round, the pattern of
--                                    organizer_evening_notice_sent_at (0241):
--                                    the sweep sets it with `... where
--                                    player_evening_reminder_sent_at is null
--                                    and status = 'scheduled' and
--                                    evening_reminder` and only sends when that
--                                    update won the row, so each player hears
--                                    it once per round, also when two sweeps
--                                    meet. Moving the tee-off («Flytt runden»
--                                    or «Rediger») clears it in the same write.
--                                    Nullable, no default: every round starts
--                                    unclaimed. Written by the service role.
--
-- One new kind in the kind CHECK, same drop and re-add as 0241, 0243, 0260,
-- 0265 and 0267. The list is 0267's plus 'player_evening_reminder';
-- supabase/tests/notifications_kind_check_test.sql holds the whole set, so no
-- older kind can fall out. The payload is validated in
-- lib/notifications/types.ts; lib/notifications/kindCheckParity.test.ts holds
-- the list equal to the TypeScript union.
--
-- The payload carries up to three first names of the player's flight mates
-- (`flight_mates`, with `flight_mates_more` for the rest). A person who deletes
-- the account must leave those lists too, as they leave the organiser's evening
-- status (0253, statement 3). scrub_user_mentions is redefined here: the body
-- is 0253's, byte for byte (the live body on staging 2026-12-21 had md5(prosrc)
-- f96d04ca, the same as 0253's; prod's is the same text without the comments),
-- plus statement (3b), a copy of (3) for the new kind. The signature, security
-- definer, search_path and grants do not change (create or replace keeps the
-- grants). A guest is matched on the id alone (0253), and the list holds no
-- ids, so a guest's typed name stays in the list, as the host typed it.
--
-- DEPLOY ORDER: additive, and it goes on BEFORE the code is merged. The old
-- code never writes the new kind or reads the new columns. The new code writes
-- evening_reminder on every create and edit, so without this migration those
-- writes fail. The cron gate that calls the players' pass is 0272, which goes
-- on AFTER the deploy.
-- =============================================================================

alter table public.games
  add column evening_reminder boolean not null default true,
  add column player_evening_reminder_sent_at timestamptz;

comment on column public.games.evening_reminder is
  '#2450: «Minn gjengen på runden». When on, every player on the list (not the organiser, not guests, not withdrawn) gets one reminder at 20:00 Oslo the evening before a scheduled standalone round (app/api/cron/evening-before). Default true. Written by the organiser or an admin.';

comment on column public.games.player_evening_reminder_sent_at is
  '#2450: when the players'' reminder the evening before was claimed (once per round). Cleared when the tee-off moves. Written by the service role.';

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'invite',
    'peer_approval_request',
    'scorecard_submitted',
    'scorecard_approved',
    'scorecard_rejected',
    'scorecard_reopened',
    'game_finished',
    'game_reopened',
    'product_update',
    'team_invite',
    'registration_request',
    'registration_approved',
    'registration_rejected',
    'registration_expired',
    'team_member_withdrew',
    'deliver_reminder',
    'cup_finished',
    'cup_started',
    'club_join_request',
    'club_role_changed',
    'friend_request',
    'friend_accepted',
    'player_added',
    'game_started',
    'auto_start_blocked',
    'achievement_unlocked',
    'idea_built',
    'payment_reminder',
    'cup_signup',
    'cup_lineup_revealed',
    'missing_score_reminder',
    'all_scorecards_delivered',
    'game_stale_reminder',
    'league_round_open',
    'league_round_closing',
    'league_marker_request',
    'game_moved',
    'game_cancelled',
    'friend_achievement',
    'organizer_evening_status',
    'tee_time_changed',
    'kavalkade_open',
    'course_change_proposed',
    'course_change_decided',
    'rare_shot_shared',
    'player_evening_reminder'
  ));

-- ─── The scrub (0253 + statement 3b) ───────────────────────────────────────

create or replace function public.scrub_user_mentions(
  p_user_id uuid,
  p_name text,
  p_nickname text,
  p_email text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
  declare
    c_gone constant text := 'Slettet bruker';
    -- The payload keys that hold a person's name (lib/notifications/types.ts).
    -- game_name, team_name, course_name and the like are not people.
    c_person_keys constant text[] := array[
      'invited_by_name', 'submitter_name', 'player_name', 'approver_name',
      'rejecter_name', 'actor_name', 'requester_name', 'withdrawn_player_name',
      'marker_name', 'participant_name', 'added_by_name', 'moved_by_name',
      'organizer_name'
    ];
    v_uid text := p_user_id::text;
    v_name text := public.mention_norm(p_name);
    v_nick text := public.mention_norm(p_nickname);
    v_parts text[] := regexp_split_to_array(btrim(coalesce(p_name, '')), '\s+');
    v_first text;
    v_last text;
    v_full text;
    v_masked text;
    v_at int := position('@' in coalesce(p_email, ''));
    v_forms text[];
    v_short text[];
    v_tokens text[];
    v_needles text[];
    v_games text[];
    v_requests text[];
  begin
    -- A row that is already a tombstone has no name left to look for.
    if v_name = public.mention_norm(c_gone) then
      v_name := null;
      v_parts := array[]::text[];
    end if;

    v_first := public.mention_norm(v_parts[1]);
    if coalesce(array_length(v_parts, 1), 0) >= 2 then
      v_last := public.mention_norm(v_parts[array_length(v_parts, 1)]);
      v_full := v_name;
    end if;

    -- displayNameForOthers falls back to the masked address (maskEmail) when
    -- the account has no name.
    if v_at > 1 and p_email not like 'slettet+%@deleted.tornygolf.no' then
      v_masked := public.mention_norm(
        left(p_email, case when v_at - 1 <= 2 then 1 else 2 end) || '•••' || substr(p_email, v_at));
    end if;

    -- null || text is null, so a form that needs a missing part drops out.
    v_forms := array_remove(array[
      v_name,
      v_nick,
      v_name || ' ' || v_nick,
      v_first || ' ' || v_nick || ' ' || v_last,
      v_masked,
      v_masked || ' ' || v_nick
    ], null);
    v_short := array_remove(array[v_first, v_nick, v_name], null);
    v_tokens := array_remove(array[v_first, v_last, v_nick], null);
    -- Every form above holds the first word of the name, of the nickname or of
    -- the masked address. A payload whose text holds none of them (and neither
    -- the id nor a sign-up id) cannot match, and is never opened.
    v_needles := array_remove(array[
      split_part(v_name, ' ', 1),
      split_part(v_nick, ' ', 1),
      split_part(v_masked, ' ', 1)
    ], null);

    select coalesce(array_agg(gp.game_id::text), array[]::text[]) into v_games
      from public.game_players gp where gp.user_id = p_user_id;
    select coalesce(array_agg(r.id::text), array[]::text[]) into v_requests
      from public.game_registration_requests r where r.user_id = p_user_id;

    -- (1) The sign-up message is the person's own words; the request row it
    -- came from is deleted with the account. The same goes for what an
    -- organiser wrote when cancelling a round.
    update public.notifications n
       set payload = n.payload - 'message'
     where n.user_id <> p_user_id
       and n.kind = 'registration_request'
       and n.payload ? 'message'
       and (n.payload->>'request_id' = any(v_requests)
            or public.mention_is_person(n.payload->>'requester_name', v_forms, v_full));

    update public.notifications n
       set payload = n.payload - 'message'
     where n.user_id <> p_user_id
       and n.kind = 'game_cancelled'
       and n.payload ? 'message'
       and public.mention_is_person(n.payload->>'organizer_name', v_forms, v_full);

    -- (2) The name keys.
    update public.notifications n
       set payload = s.scrubbed
      from (
        select n2.id,
               (select jsonb_object_agg(
                         e.key,
                         case
                           when e.key = any(c_person_keys)
                            and jsonb_typeof(e.value) = 'string'
                            and case
                                  when e.key = 'submitter_name' and n2.payload ? 'submitter_id'
                                    then n2.payload->>'submitter_id' = v_uid
                                  when e.key = 'player_name' and n2.payload ? 'player_id'
                                    then n2.payload->>'player_id' = v_uid
                                  when e.key = 'actor_name' and n2.payload ? 'actor_id'
                                    then n2.payload->>'actor_id' = v_uid
                                  else
                                    (e.key = 'requester_name'
                                      and n2.kind = 'registration_request'
                                      and n2.payload->>'request_id' = any(v_requests))
                                    or public.mention_is_person(e.value #>> '{}', v_forms, v_full)
                                end
                             then to_jsonb(c_gone)
                           else e.value
                         end)
                  from jsonb_each(n2.payload) e) as scrubbed
          from public.notifications n2
         where n2.user_id <> p_user_id
           and n2.payload ?| c_person_keys
           and (strpos(n2.payload::text, v_uid) > 0
                or n2.payload->>'request_id' = any(v_requests)
                or exists (
                     select 1 from unnest(v_needles) as nd(needle)
                      where strpos(lower(n2.payload::text), nd.needle) > 0))
      ) s
     where n.id = s.id
       and s.scrubbed is distinct from n.payload;

    -- (3) The organiser's evening status lists first names of those who have
    -- not answered. First names are common, so only rounds the person is on.
    -- The name leaves the list and is counted with «og N til».
    update public.notifications n
       set payload = jsonb_set(
             jsonb_set(n.payload, '{unanswered_names}', s.kept),
             '{unanswered_more}',
             to_jsonb(coalesce((n.payload->>'unanswered_more')::int, 0) + s.removed))
      from (
        select n2.id,
               coalesce(jsonb_agg(el.value order by el.ord) filter (where not h.hit), '[]'::jsonb) as kept,
               (count(*) filter (where h.hit))::int as removed
          from public.notifications n2
          cross join lateral jsonb_array_elements(n2.payload->'unanswered_names')
                             with ordinality as el(value, ord)
          cross join lateral (
            select coalesce(public.mention_norm(el.value #>> '{}') = any(v_short), false) as hit
          ) h
         where n2.user_id <> p_user_id
           and n2.kind = 'organizer_evening_status'
           and jsonb_typeof(n2.payload->'unanswered_names') = 'array'
           and n2.payload->>'game_id' = any(v_games)
         group by n2.id
      ) s
     where n.id = s.id
       and s.removed > 0;

    -- (3b) #2450, 0271: the players' reminder the evening before lists the
    -- first names of the flight mates. Same rule as (3): only rounds the person
    -- is on, and the name leaves the list and is counted with «og N til».
    update public.notifications n
       set payload = jsonb_set(
             jsonb_set(n.payload, '{flight_mates}', s.kept),
             '{flight_mates_more}',
             to_jsonb(coalesce((n.payload->>'flight_mates_more')::int, 0) + s.removed))
      from (
        select n2.id,
               coalesce(jsonb_agg(el.value order by el.ord) filter (where not h.hit), '[]'::jsonb) as kept,
               (count(*) filter (where h.hit))::int as removed
          from public.notifications n2
          cross join lateral jsonb_array_elements(n2.payload->'flight_mates')
                             with ordinality as el(value, ord)
          cross join lateral (
            select coalesce(public.mention_norm(el.value #>> '{}') = any(v_short), false) as hit
          ) h
         where n2.user_id <> p_user_id
           and n2.kind = 'player_evening_reminder'
           and jsonb_typeof(n2.payload->'flight_mates') = 'array'
           and n2.payload->>'game_id' = any(v_games)
         group by n2.id
      ) s
     where n.id = s.id
       and s.removed > 0;

    -- (4) The round report, and its first lines in the «runden er ferdig»
    -- notice.
    update public.games g
       set round_report = null
     where g.round_report is not null
       and g.id::text = any(v_games)
       and public.mention_in_prose(g.round_report, v_tokens);

    update public.notifications n
       set payload = n.payload - 'report_start'
     where n.user_id <> p_user_id
       and n.kind = 'game_finished'
       and n.payload ? 'report_start'
       and n.payload->>'game_id' = any(v_games)
       and public.mention_in_prose(n.payload->>'report_start', v_tokens);

    -- (5) The audit log keeps who did what as an id and a name snapshot. The id
    -- stays (it points at the scrubbed row), the snapshot goes.
    update public.admin_audit_log
       set actor_name = c_gone
     where actor_user_id = p_user_id
       and actor_name is distinct from c_gone;

    -- (6) Other players' Kavalkade rows that hold the person as rival or
    -- team-mate (name and id in facts, the name in the narrative). The row is
    -- rebuilt from the rounds the next time its owner opens the Kavalkade.
    delete from public.kavalkades k
     where k.user_id <> p_user_id
       and position(v_uid in k.facts::text) > 0;
  end;
$function$;

comment on function public.scrub_user_mentions(uuid, text, text, text) is
  'Removes a person from other people''s rows when the account is deleted (0253, 0271): '
  'name keys and the sign-up message in notifications.payload, the first name in the '
  'organiser''s evening status and in the players'' reminder the evening before, round '
  'reports that name the person, the name snapshot in admin_audit_log, and other users'' '
  'kavalkades that hold the person. Called by anonymize_user and by the BEFORE DELETE '
  'trigger on public.users. service_role only.';
