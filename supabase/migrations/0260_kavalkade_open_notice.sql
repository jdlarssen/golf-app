-- 0260_kavalkade_open_notice.sql
-- =============================================================================
-- #3043 - when Kavalkaden opens on 24 December, Tørny tells every player who
-- has one to open: «Kavalkaden er klar. Golfåret 2026 ditt er samlet i kort.
-- Bla gjennom dem og del dem du liker.» The varsel opens /kavalkade/2026.
--
-- ONE NEW KIND in the kind CHECK, same drop and re-add as 0226, 0227, 0234,
-- 0241 and 0243 (whose list, with 'tee_time_changed', this one keeps):
--   'kavalkade_open'   to each player with a finished round in the year, once
--                      per player and year, from the sweep in 0261
--                      (app/api/cron/kavalkade-open). Written by the server
--                      only: notifications has no insert policy (0092).
-- The payload ({ year }) is validated in lib/notifications/types.ts.
-- lib/notifications/kindCheckParity.test.ts holds the list equal to the
-- TypeScript union.
--
-- ONE PLAYER, ONE VARSEL PER YEAR. The unique partial index below refuses a
-- second kavalkade_open row for the same player and year, also when two runs
-- of the sweep meet. The sweep reads who already has the row and sends only
-- to the rest; a run that loses the race gets 23505 on the insert, and
-- notify() then sends neither push nor mail.
--
-- DEPLOY ORDER: additive, and it goes on BEFORE the code deploys. The old code
-- never writes the new kind. The new code writes it only from 24 December.
-- No existing row has kind 'kavalkade_open', so the index builds empty.
-- =============================================================================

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
    'kavalkade_open'
  ));

create unique index notifications_kavalkade_open_once
  on public.notifications (user_id, (payload ->> 'year'))
  where kind = 'kavalkade_open';
