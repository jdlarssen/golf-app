-- 0267_rare_shot_shared_notification.sql
-- =============================================================================
-- #2894 (PR 3 of 3) - when a round is finished, a player's gross hole-in-one
-- or albatross is told to everyone in Tørny, not only to friends and the
-- league. The finish pipeline writes one notification of kind
-- 'rare_shot_shared' per recipient per player (lib/games/notifyEveryoneOfRareShots.ts),
-- with the service role. Eagle is never told to everyone (the owner's answer 1).
--
-- Who is told is decided in code (rareShotRecipients in
-- lib/games/friendAchievements.ts): every user who is not a guest and not
-- deleted, except the player, everyone in the same game, everyone who gets
-- 'friend_achievement' about the same player, and anyone with a block
-- (user_blocks, 0259) between them and the player. A player who turned off
-- «Del sjeldne slag med alle» (notification_preferences.share_rare_shots,
-- 0238) is not told about at all.
--
-- One new kind in the kind CHECK, same drop and re-add as 0234, 0243, 0260
-- and 0265. The list is 0265's plus 'rare_shot_shared';
-- supabase/tests/notifications_kind_check_test.sql holds the whole set, so no
-- older kind can fall out. The payload (player_id, player_name, course_name,
-- moments; no game id) is validated in lib/notifications/types.ts. lib/notifications/kindCheckParity.test.ts holds
-- the list equal to the TypeScript union. player_name is already one of
-- scrub_user_mentions' person keys (0253) and is matched on player_id, so a
-- deleted account's name leaves these notices too.
--
-- DEPLOY ORDER: additive, and it goes on BEFORE the code is merged. The old
-- code never writes the new kind. Without it the CHECK refuses every insert,
-- `notify` only logs it, and nobody hears about the hole-in-one.
--
-- Staging got this kind on 28.11 from an earlier draft numbered 0260 (version
-- 20261128221005), before main's 0260 and 0265 were written; its CHECK
-- already holds this exact set, so this file changes nothing there.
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
    'kavalkade_open',
    'course_change_proposed',
    'course_change_decided',
    'rare_shot_shared'
  ));
