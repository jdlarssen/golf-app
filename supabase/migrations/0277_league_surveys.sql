-- 0277_league_surveys.sql
-- =============================================================================
-- #3044 - the questionnaire to a league's players, inside Tørny.
--
--   1. league_surveys: one row per league whose questionnaire has been sent.
--      The row is also the lock against sending twice.
--   2. league_survey_receipts: who has answered. Nothing about what.
--   3. league_survey_answers: what was answered. Nothing about who.
--   4. submit_league_survey: writes 2 and 3 in one transaction, mixes the
--      league's answers, and closes the questionnaire when everyone has
--      answered. For the service role only.
--   5. anonymize_user: 0273's function with the receipts deleted.
--   6. notifications_kind_check: the kind 'league_survey'.
--
-- WITHOUT A NAME (the owner, 24.12.2026: «Ja, uten navn»). An answer and the
-- receipt share the league and nothing else: no key, no user column, no time.
-- Do not add a time column or a user column to league_survey_answers, or a time
-- column to league_survey_receipts: either one would tie the two together.
-- supabase/tests/league_surveys_rls_test.sql goes red if someone does.
-- The answers are read 60 seconds after the questionnaire has closed, and only
-- when three or more others than a global admin have answered:
-- lib/league/survey.ts (surveyAnswersHeld).
--
-- WHERE THE RULE LIVES (trap #4): submit_league_survey decides whether an
-- answer is taken: a player in the league who is neither a guest nor a deleted
-- account, before the deadline, once. The shape of the answers is checked in
-- lib/league/survey.ts; the CHECK here only holds the size and that it is an
-- object.
--
-- DIRECTION: additive. Apply BEFORE the code. Old code never reads the tables
-- and never writes the kind.
-- =============================================================================

-- ── 1. The questionnaire ────────────────────────────────────────────────────
create table public.league_surveys (
  league_id        uuid primary key references public.leagues(id) on delete cascade,
  -- Which questions were asked (lib/league/survey.ts).
  question_set     text not null check (char_length(question_set) between 1 and 40),
  opened_at        timestamptz not null default now(),
  closes_at        timestamptz not null,
  reminder_sent_at timestamptz null,
  -- Set while notices go out, so two taps never send at the same time. Older
  -- than two minutes means the server stopped (lib/notifications/leagueSurveyNotices.ts).
  sending_since    timestamptz null,
  constraint league_surveys_window check (closes_at > opened_at)
);

comment on table public.league_surveys is
  '#3044 (0277): spørreskjemaet til deltakerne i en liga. Én rad når det er sendt. Bare tjenesterollen leser og skriver.';

alter table public.league_surveys enable row level security;
-- The project's default privileges give new tables to anon and authenticated.
revoke all on table public.league_surveys from public, anon, authenticated;
grant select, insert, update, delete on table public.league_surveys to service_role;

-- ── 2. Who has answered ─────────────────────────────────────────────────────
create table public.league_survey_receipts (
  league_id uuid not null references public.league_surveys(league_id) on delete cascade,
  user_id   uuid not null references public.users(id) on delete cascade,
  primary key (league_id, user_id)
);

comment on table public.league_survey_receipts is
  '#3044 (0277): hvem som har svart, ikke hva. Ingen tidskolonne med vilje. Skrives bare av submit_league_survey; spilleren leser egen rad.';

create index league_survey_receipts_user_id_idx on public.league_survey_receipts (user_id);

alter table public.league_survey_receipts enable row level security;

create policy "league survey receipts read own"
  on public.league_survey_receipts for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.league_survey_receipts from public, anon, authenticated;
grant select on table public.league_survey_receipts to authenticated;
grant select, insert, update, delete on table public.league_survey_receipts to service_role;

-- ── 3. What was answered ────────────────────────────────────────────────────
create table public.league_survey_answers (
  id        uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.league_surveys(league_id) on delete cascade,
  answers   jsonb not null,
  constraint league_survey_answers_shape check (
    jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 32768
  )
);

comment on table public.league_survey_answers is
  '#3044 (0277): svarene, uten navn. Ingen brukerkolonne og ingen tidskolonne med vilje. Skrives bare av submit_league_survey; bare tjenesterollen leser.';

create index league_survey_answers_league_id_idx on public.league_survey_answers (league_id);

alter table public.league_survey_answers enable row level security;

-- No policy and no grant: nobody signed in reads a row, the global admin
-- included. The admin's page reads through the service role and shows the
-- answers per question.
revoke all on table public.league_survey_answers from public, anon, authenticated;
grant select, insert, update, delete on table public.league_survey_answers to service_role;

-- ── 4. Answer ───────────────────────────────────────────────────────────────
-- p_user_id is the signed-in player, from the server's own session check.
-- Returns: saved · already_answered · closed · not_participant
create function public.submit_league_survey(
  p_league_id uuid,
  p_user_id uuid,
  p_answers jsonb
) returns text
language plpgsql
security definer
set search_path = ''
as $function$
  begin
    -- Who can answer: the same players as the count at the end. The player's own
    -- row is held until the answer is in:
    --   * A second send from the same player waits here, and then finds the
    --     receipt below.
    --   * anonymize_user takes the same row before anything else (for update). It
    --     comes first, and the answer is refused; or it comes after, and deletes
    --     the receipt.
    -- Lock order: the player's row, then the questionnaire's. anonymize_user never
    -- locks a questionnaire, so the two cannot wait for each other.
    perform 1
       from public.league_players lp
       join public.users u on u.id = lp.user_id
      where lp.league_id = p_league_id
        and lp.user_id = p_user_id
        and not u.is_guest
        and u.deleted_at is null
        for no key update of u;
    if not found then
      return 'not_participant';
    end if;

    -- Before the deadline check: a player who has answered hears that also
    -- after the questionnaire has closed.
    if exists (
      select 1 from public.league_survey_receipts r
       where r.league_id = p_league_id and r.user_id = p_user_id
    ) then
      return 'already_answered';
    end if;

    -- Holds the row: one answer at a time in a league, and a league that is
    -- deleted at the same moment waits for this answer or refuses it.
    perform 1 from public.league_surveys s
      where s.league_id = p_league_id and s.closes_at > now()
        for update;
    if not found then
      return 'closed';
    end if;

    -- The primary key is the last guard: a receipt that is there is never
    -- answered over.
    insert into public.league_survey_receipts (league_id, user_id)
      values (p_league_id, p_user_id)
      on conflict do nothing;
    if not found then
      return 'already_answered';
    end if;

    insert into public.league_survey_answers (league_id, answers)
      values (p_league_id, p_answers);

    -- Every row of the league is written again, with the answers mixed. The
    -- rows then say nothing about the order the answers came in.
    update public.league_survey_answers a
       set answers = mixed.answers
      from (select s.id, row_number() over (order by s.id) as place
              from public.league_survey_answers s
             where s.league_id = p_league_id) slot
      join (select s.answers, row_number() over (order by random()) as place
              from public.league_survey_answers s
             where s.league_id = p_league_id) mixed on mixed.place = slot.place
     where a.id = slot.id;

    -- Everyone who can answer has answered. The same players as
    -- listSurveyRecipients in lib/league/leagueSurveyStore.ts.
    if not exists (
      select 1
        from public.league_players lp
        join public.users u on u.id = lp.user_id
       where lp.league_id = p_league_id
         and not u.is_guest
         and u.deleted_at is null
         and not exists (
           select 1 from public.league_survey_receipts r
            where r.league_id = p_league_id and r.user_id = lp.user_id
         )
    ) then
      update public.league_surveys set closes_at = now() where league_id = p_league_id;
    end if;
    return 'saved';
  end;
$function$;

comment on function public.submit_league_survey(uuid, uuid, jsonb) is
  '#3044 (0277): lagrer svaret og kvitteringen i samme transaksjon, uten kobling mellom dem, og stenger skjemaet når alle har svart. Bare tjenesterollen.';

revoke all on function public.submit_league_survey(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.submit_league_survey(uuid, uuid, jsonb) to service_role;

-- ── 5. Account deletion ─────────────────────────────────────────────────────
-- 0273's function, with the receipts among the personal rows.
create or replace function public.anonymize_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
  declare
    v_email text;
    v_is_admin boolean;
    v_name text;
    v_nickname text;
    v_deleted_at timestamptz;
  begin
    select email, is_admin, name, nickname, deleted_at
      into v_email, v_is_admin, v_name, v_nickname, v_deleted_at
      from public.users where id = p_user_id for update;

    if not found then
      raise exception 'user not found (public.users.id = %)', p_user_id
        using errcode = 'no_data_found';
    end if;

    if v_is_admin then
      raise exception 'admin accounts cannot be anonymized (public.users.is_admin)'
        using errcode = 'insufficient_privilege';
    end if;

    -- ─── Klubb-vakt (#1910) ───────────────────────────────────────────────
    -- Før noe skrives: eneste eier av en klubb med andre medlemmer ville
    -- etterlatt klubben eierløs, fordi 0110-vakta slipper service-role gjennom.
    if public.is_sole_club_owner(p_user_id) then
      raise exception 'sole_club_owner'
        using
          errcode = 'P0001',
          detail  = 'The account is the only owner of at least one club that has other members.',
          hint    = 'Transfer club ownership (set_club_member_role) before deleting the account.';
    end if;

    -- ─── Other people's rows (0253) ───────────────────────────────────────
    -- Before the withdrawal and the scrub: the roster rows and the real name
    -- are still there to match on. A second run finds the tombstone and skips
    -- (the name is already «Slettet bruker»).
    if v_deleted_at is null then
      perform public.scrub_user_mentions(p_user_id, v_name, v_nickname, v_email);
    end if;

    -- ─── Frafall (#1909) ──────────────────────────────────────────────────
    -- Før scrubben, så radene fortsatt kan finnes på user_id.

    -- (1) Spill som PÅGÅR: raden og scorene består — historikken til
    -- flightkameratene skal ikke endres — men merkes trukket.
    -- endGameCore hopper over withdrawn_at-rader uansett modus, så
    -- arrangøren kan avslutte uten å vente på en levering som aldri kommer.
    -- coalesce ⇒ idempotent: et frafall som alt fantes beholder sitt tidspunkt.
    update public.game_players gp set
      withdrawn_at = coalesce(gp.withdrawn_at, now()),
      withdrawn_by_user_id = coalesce(gp.withdrawn_by_user_id, p_user_id)
    from public.games g
    where gp.game_id = g.id
      and gp.user_id = p_user_id
      and g.status = 'active';

    -- (2) Spill som IKKE har startet: raden fjernes helt, slik webbens
    -- pre-start-frafall gjør. Ingen score finnes å bevare, og et tomt sete er
    -- ærligere enn en «Slettet bruker» i oppsettet.
    delete from public.game_players gp
    using public.games g
    where gp.game_id = g.id
      and gp.user_id = p_user_id
      and g.status in ('draft', 'scheduled');

    -- (3) Cuper som ikke er avsluttet: deltaker-raden fjernes. Uten dette
    -- trekker generate-wizarden (tournament_participants er dens ENESTE
    -- spillerkilde) den slettede brukeren inn i neste runde igjen — frafallet
    -- fra (1)/(2) ville vært midlertidig. Kaptein-/lagrolle følger med raden;
    -- arrangøren utpeker ny. Avsluttede cuper beholder raden (historikk).
    delete from public.tournament_participants tp
    using public.tournaments t
    where tp.tournament_id = t.id
      and tp.user_id = p_user_id
      and t.status <> 'finished';

    -- (4) Ligaer som ikke er avsluttet: medlemskapet fjernes, slik
    -- removeLeaguePlayer gjør. Hindrer re-rostering ved neste runde-
    -- opprettelse. Spilte runder (game_players/scores) består.
    delete from public.league_players lp
    using public.leagues l
    where lp.league_id = l.id
      and lp.user_id = p_user_id
      and l.status <> 'finished';

    -- (5) Kaptein-uttakets seter (0172) i uavsluttede cuper frigjøres.
    -- user_id er NOT NULL, så raden slettes; kapteinen fyller setet på nytt.
    delete from public.cup_lineup_slots s
    using public.cup_lineup_sessions ses, public.tournaments t
    where s.session_id = ses.id
      and ses.tournament_id = t.id
      and s.user_id = p_user_id
      and t.status <> 'finished';

    -- ─── Scrub (0131/0142; level fra 0210) ───────────────────────────────

    update public.users set
      name = 'Slettet bruker',
      nickname = null,
      email = 'slettet+' || p_user_id || '@deleted.tornygolf.no',
      gender = null,
      locale = null,
      last_seen_at = null,
      hcp_index = 54.0,
      level = 'normal',
      friend_code = public.generate_friend_code(),
      product_updates_unsubscribed_at = coalesce(product_updates_unsubscribed_at, now()),
      deleted_at = coalesce(deleted_at, now())
    where id = p_user_id;

    -- Personlige/sosiale rader: CASCADE-reglene deres fyrer aldri når
    -- users-raden består, så de må slettes eksplisitt her.
    delete from public.friendships
      where requester_id = p_user_id or addressee_id = p_user_id;
    delete from public.push_subscriptions where user_id = p_user_id;
    delete from public.apns_tokens where user_id = p_user_id;
    delete from public.fcm_tokens where user_id = p_user_id;
    delete from public.kavalkades where user_id = p_user_id;
    delete from public.kavalkade_shares where user_id = p_user_id;
    -- Handicap-historikken (#2256, 0195). Står etter scrubben: hcp_index = 54.0
    -- der over fyrer ikke historikk-triggeren for en slettet konto, men raden
    -- ryddes uansett her.
    delete from public.handicap_history where user_id = p_user_id;
    -- AI-samtykket (#2561, 0210). Raden følger kontoen; uten den ville et
    -- «ja» eller «nei» blitt stående etter slettingen.
    delete from public.ai_consents where user_id = p_user_id;
    -- Varselvalgene (#2315, 0236). Raden følger kontoen.
    delete from public.notification_preferences where user_id = p_user_id;
    delete from public.notifications where user_id = p_user_id;
    -- Månedsbrevets mottakerlogg (0246, 0247). Raden sier hvilke måneder
    -- kontoen fikk brevet, og følger kontoen som varslene.
    delete from public.product_update_digest_recipients where user_id = p_user_id;
    delete from public.group_members where user_id = p_user_id;
    delete from public.group_join_requests where user_id = p_user_id;
    delete from public.game_registration_requests where user_id = p_user_id;
    delete from public.idea_submissions where user_id = p_user_id;
    delete from public.reactions where user_id = p_user_id;
    -- #3019 (0259): blocks both ways, the accepted terms, and the reports the
    -- account sent or that were about it. A report an admin handled keeps its
    -- row when the admin is deleted, without the pointer.
    delete from public.user_blocks where blocker_id = p_user_id;
    delete from public.user_blocks where blocked_id = p_user_id;
    delete from public.terms_acceptances where user_id = p_user_id;
    delete from public.content_reports where reporter_id = p_user_id;
    delete from public.content_reports where target_user_id = p_user_id;
    update public.content_reports set handled_by = null where handled_by = p_user_id;
    -- #2464 (0273): where the account stood on a course. The course's place
    -- stays; the reports that confirmed it go with the account.
    delete from public.course_position_reports where user_id = p_user_id;
    -- #3044 (0277): that the account answered a league survey. The answer itself
    -- has no name and no link to the account, so it stays.
    delete from public.league_survey_receipts where user_id = p_user_id;

    -- Green pins (#1210, 0142): dugnadsdataen beholdes, sporbarheten fjernes —
    -- samme SET NULL som FK-en ville gjort om users-raden faktisk ble slettet.
    update public.green_pins set user_id = null where user_id = p_user_id;

    -- Invitasjons-rader med den ekte e-posten er PII og slettes. Ved re-kjøring
    -- er v_email allerede randomisert og matcher ingenting.
    delete from public.invitations where lower(email) = lower(v_email);
    delete from public.club_invitations where lower(email) = lower(v_email);

    -- Invitations the account SENT (0253). Each row ties another person's
    -- e-mail address to this account, and an open one would make its receiver
    -- a friend of a deleted account at their next login. The receipts of
    -- «Legg til venn på e-post» (invitation_receipts, 0252) follow by cascade.
    -- Club invitations stay: they belong to the club, and the row holds only
    -- the pointer to the scrubbed account.
    delete from public.invitations where invited_by = p_user_id;
  end;
$function$;

-- ── 6. The kind ─────────────────────────────────────────────────────────────
-- 0271's list plus league_survey. notifications_kind_check_test.sql holds the
-- whole set; lib/notifications/kindCheckParity.test.ts holds it equal to the
-- TypeScript union.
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
    'player_evening_reminder',
    'league_survey'
  ));
