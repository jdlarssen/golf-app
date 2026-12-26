> **SNAPSHOT, NOT AUTHORITY. Hand-written sections verified 2026-06-18 via Supabase MCP; the generated snapshot at the bottom carries its own date.**
> The live DB is the source of truth — regenerate with `npm run gen:types` / query via MCP when in doubt.
> Facts here go stale (e.g. `team_number` was `1..4`, now `>=1`).

See also: [docs/bug-prevention.md](bug-prevention.md) · [docs/audits/2026-06-17-health-audit.md](audits/2026-06-17-health-audit.md)

---

# Schema Ground Truth

Non-obvious, runtime/CHECK/RLS facts the typed Supabase client **cannot** catch.
Typed clients (#672) make wrong column names a compile error — treat a red squiggle on a column as
"go check the live schema", not "cast it away".

---

## `course_holes`

- Columns: **`par_mens`**, **`par_ladies`**, **`par_juniors`** — all `NOT NULL`. There is **no `par` column** and **no `par_seniors`**.
- Per-gender par. `CHECK` on each: `3..6`.
- `hole_number` `CHECK 1..18`.
- `stroke_index` `CHECK 1..18`.

---

## `course_position_reports` (0273, #2464)

- One row per player and course (`primary key (course_id, user_id)`): where the phone was, rounded to 2 decimals, when the player tapped «Fortsett» and said yes to the phone in a round on that course today. Only the server writes (`app/api/courses/[id]/position-report`); a signed-in player reads own rows (RLS «course position reports read own»); anon has no rights. `lib/geo/resolveCoursePosition.ts` turns the reports into the course's place (`position_source = 'players'`). `anonymize_user` deletes the rows.

## `courses` place (0269, #2464)

- `courses.lat` / `lng` (double precision, both or neither), `position_source` (`'osm'` or `'players'`) and `position_checked_at` (set once the name is looked up, hit or miss; null = look it up next time). Only the server and admins write them (`guard_courses_fixed_columns`); a new name clears a place that came from the map. Courses that existed before 0269 are stamped as checked.

## `courses.fixed_at` and `course_change_proposals` (0265, #3104)

- `courses.fixed_at` set = a fixed course («fast bane»); `fixed_by` is the admin who took it in, null when a round by someone other than the creator fixed it (trigger `games_fix_course_on_foreign_use`). Only admins and our own SECURITY DEFINER code change `fixed_at`, `fixed_by` or `created_by` (`guard_courses_fixed_columns`).
- `can_edit_course_directly(course_id)`: admin, or the creator while `fixed_at` is null. The creator policies on `courses`, `course_holes` and `tee_boxes` use it; its TS twin is `lib/courses/courseAccess.ts`.
- `course_change_proposals`: `payload` is the whole course as it should become (`ParsedCourseForm`), `status` `pending | approved | rejected`, one pending row per player and course. Only `approve_course_proposal`, `reject_course_proposal` (and `fix_course`) decide; all three refuse non-admins.

---

## `game_players`

- There is **no `status` column**. Lifecycle is encoded in timestamp columns:
  `accepted_at`, `submitted_at`, `approved_at`, `withdrawn_at`
  (plus `approved_by_user_id`, `withdrawn_by_user_id`, `rejection_reason`, `deliver_reminder_sent_at`).

- **`submitted_by_user_id`** (migration 0191, #2200): who delivered the card: the player, or the
  flightmate who kept score and delivered it for them. FK `users(id)`, no cascade. Owned by the
  trigger `game_players_set_submitted_by`: a client-sent value is overwritten with `auth.uid()`
  (the service role keeps what the server wrote). `null` for rows delivered before 0191 and
  whenever `submitted_at` is null (reopen/rejection clears it).

- **`team_number`**: nullable `int`. `CHECK = (team_number IS NULL OR team_number >= 1)`.
  **No upper bound.** The audit-era `1..4` was widened to `>=1` by migration 0101 (#669).
  Any doc that says `1..4` is **stale**.

- **`flight_number`**: nullable `int`. `CHECK = (NULL OR >= 1)`. No upper bound.

- **`game_players_team_flight_consistency` CHECK**: `team_number NOT NULL` implies `flight_number NOT NULL`.

- **`course_handicap`**: nullable `int`. **`tee_gender`**: `NOT NULL` enum (`player_tee_gender`).

- **`course_handicap` is the PLAYING handicap**: the course handicap after the game's share
  (`effectiveHcpAllowancePct`) and a league flight's cap, frozen at start. **`full_course_handicap`**
  (nullable `int`, migration 0254, audit 20.11 F1) is the full course handicap (100 %), frozen
  next to it by `startScheduledGameCore` and `recomputeCourseHandicapForUser`. The score
  differential's net double bogey reads `full_course_handicap` (WHS 3.1b); null = not frozen
  (rows from before 0254, or a round started by an app build from before #2215). The finish
  recovers it when exactly one full number fits the frozen playing handicap
  (`planFullCourseHandicap`); otherwise no differential until
  `scripts/backfillFullCourseHandicap.ts` runs again. Guard: `guard_game_players_system_columns` refuses a signed-in non-admin a
  non-null value on INSERT and any change unless the round is `scheduled` (a league flight
  starts with the player's own client).

- **`raw_course_handicap`** (nullable `double precision`, migration 0258, #2997 F16/F25): the
  unrounded course handicap (100 %, before share and cap), frozen at start next to the two
  integers; `full_course_handicap = round(raw_course_handicap)`. The formats with their own
  percentage in `mode_config` (four-ball, Round Robin, the foursomes family, the scramble family,
  patsome, Byttelag) take it of this number and round once (`strokeBasis`, `sideHandicap`); null = not
  frozen, the engines use `course_handicap`. Same two guard checks as `full_course_handicap`.
  Every select that feeds an engine reads it (`lib/games/gamePlayersScoringSelects.test.ts`).

- **`tee_box_id`** (nullable `uuid`, FK `tee_boxes(id)` `on delete set null`, migration 0266,
  #3105): the player's own tee when it differs from the round's. Null = the round's tee
  (`games.tee_box_id`); the effective tee is `coalesce(game_players.tee_box_id, games.tee_box_id)`
  (`playerTee` in `lib/games/teeRating.ts`), and `tee_gender` picks the category on it. The start
  freezes the course handicap from it, and the finish computes the score differential from it.
  Embed with the hint `tee_boxes!game_players_tee_box_id_fkey`. Guard
  `guard_game_players_tee_box`: the tee belongs to the round's course (every caller); a
  signed-in non-admin never changes it once the round is `active`/`finished`, and before that
  only the round's organiser sets it. A tee a player uses is archived, not deleted, by a course
  save (`planTeeRemovals`).

- **Side and flight in a bundle are changed by the server** (0283, #3174):
  `guard_game_players_bundle_grouping` refuses a signed-in non-admin that changes `team_number` or
  `flight_number` on a game in a bundle (`game_in_bundle`, see `games`). Writing the same value
  again passes, and an INSERT is not checked.

- **Guard trigger `guard_game_players_self_update`** (migrations 0103/0106, #670/#704):
  - A player cannot self-approve their own scorecard or change their own `course_handicap` post-start.
  - A peer may only touch approval columns on another player's row. Since 0191 the peer allowlist
    is `approved_at`, `approved_by_user_id`, `rejection_reason`, `submitted_at`, `submitted_by_user_id`.
  - A peer may not approve a card they delivered themselves (0191, #2200): someone else in the
    flight, or the organiser, approves it. Clearing an approval stays allowed. The rule reads the
    end state, so approving first and delivering after, or writing the deliverer in as approver,
    is refused too.
  - No signed-in player (a peer, or the card's owner on their own row) may leave an approval
    standing on an undelivered card: approve it open, or un-deliver it while approved (0191). The
    service role skips the guard, so this is what stops the app route from completing such a card
    with the deliverer as approver. The delivery core's compensating reverts clear the approval
    with the delivery for the same reason.
  - A signed-in non-admin may not move a row to another game or to another player; the guard's
    lookups read `old.game_id` (0191). Flows that put a row under another player (sign-up, the
    guest claim, the cup swap) run as the service role or delete and insert.
- `approved_by_user_id` is owned by trigger `game_players_set_approved_by` (BEFORE INSERT OR
  UPDATE, 0191): the signed-in caller who approves is recorded as the approver, the value stays
  while the approval does, and it clears with `approved_at`. The service role keeps what it wrote.
- `guard_game_players_insert` (BEFORE INSERT, 0191): a signed-in non-admin cannot insert a row
  that is already approved.
  - The game **creator** is explicitly exempted so roster editing still works.
  - A `BEFORE UPDATE` trigger enforcing column-level rules that RLS `USING`/`WITH CHECK` clauses can't express on their own (it inspects which columns changed).

- **Trigger `game_players_set_submitted_by`** (0191, #2200): `BEFORE INSERT OR UPDATE`, sets
  `submitted_by_user_id` (see above). Its name sorts before `guard_*`, and Postgres fires
  same-event triggers in name order, so the guard sees the final value.

---

## `users`

- **Private columns** (migration 0186, #2207): `authenticated` and `anon` have column-level SELECT on every column **except `email` and `friend_code`**; there is no table-level SELECT grant. RLS still decides which rows. `guest_created_by` (0251, who made a guest) has no client grant either, on purpose. A new column needs its own `grant select (column)`, or the app cannot read it (`supabase/tests/users_private_columns_test.sql` guards this). The server reads the two with the service role: `lib/users/privateUserFields.ts`, admin pages behind `requireAdmin`, mail sends.
- **Guard trigger `guard_users_self_update`** (0107, last redefined in 0185): a non-admin cannot change `is_admin`, `is_guest`, `deleted_at` or `email` on their own row (42501). The service role and global admins pass.
- **Guard trigger `guard_users_admin_delete`** (migration 0179, #1903): `BEFORE DELETE` refuses any row with `is_admin = true`, service-role included (no `auth.uid() is null` escape). The `auth.users` cascade rolls back with it, so `auth.admin.deleteUser(adminId)` returns an error. To retire an admin: `update public.users set is_admin = false` first.

---

## `scores`

- **`strokes`**: `NULLABLE int`. `CHECK (strokes >= 1 AND strokes <= 20)` applies when not null (null = hole not yet entered).
- `hole_number` `CHECK 1..18`.
- **`client_updated_at`** + **`updated_at`**: `NOT NULL`. Last-write-wins key = `client_updated_at`.
- Real write path: `SECURITY INVOKER` RPC **`upsert_score_if_newer`**. The 0102 frozen-card guard is gone since 0123: RLS (`scores update by flight`) filters an UPDATE on a submitted/withdrawn card or an inactive round to 0 rows, and the RPC then answers an all-NULL row with no error. The client reads that as a refusal (`interpretUpsertReply` in `lib/sync/upsertReply.ts`, #2211); an INSERT on a locked card raises the RLS violation instead, and on a finished game the 0148 trigger raises «only putts may be changed».
- **Who may enter strokes for others** (0286): the two flight policies use `can_enter_strokes_for` and apply to `authenticated`. Same group rule as `can_score_for` (same flight, or at most four active players, or wolf), but the person entering may have withdrawn. The row written to must still belong to an active player with an undelivered card in an active round. Delivering, approving, side contests and tee shots stay on `can_score_for`, which takes an active player.
- **`scoring_link_id`** (0275, #3174): `uuid NULL`, `ON DELETE SET NULL`. The scoring link the stroke came through, NULL when a signed-in user kept it. `guard_scores_scoring_link` keeps a signed-in client from setting it, and clears it when they change the number.
- **A stroke keeps its `game_id`, `user_id` and `hole_number`** (0276): `guard_scores_self_update` refuses a signed-in non-admin that changes one of them (42501). A policy cannot hold this rule, because it never sees the old and the new row together.
- **Second write path: `save_scoring_link_strokes`** (0275): service role only, one outcome per stroke. `entered_by` is the player's own id.
- **A team's strokes are locked once one of the team has delivered** (0279, #3174), on the holes where the team shares a ball. `team_has_delivered(game, player, hole)` is asked by two restrictive policies (INSERT and UPDATE, global admins pass) and by `save_scoring_link_strokes`, which answers `locked`. `upsert_score_if_newer` answers this one refusal as a stroke that lost to a newer one (`was_applied` false, the stored strokes, a stamp 1 ms after the phone's), so every queue settles it. The policies decide the right to write first: without it the answer is the one above. The link answers `locked` only for a stroke that would have changed the row. A delivered card on such a team is opened by the round's creator, a global admin or the server, and by the creator only for the whole active team in one statement (trigger `guard_shared_card_reopen`). Which holes are shared is `team_shares_ball_on_hole`, the mirror of `modeCollapsesToTeamCard`; `lib/scoring/modes/teamBallDbRule.test.ts` holds the two alike.

---

## Requests to join: `group_join_requests` and `game_registration_requests` (0278, 0280, #3192)

- A request keeps what it is for and whom it is for (0278). A withdrawn or rejected request does not change, and none goes back to `pending` (0280). `team_request_id` points at a request in the same game. Triggers: `guard_group_join_requests_self_update` and `guard_game_registration_requests_self_update`.
- A player who asks to join a game sets the game, themself and the message; `guard_game_registration_requests_self_insert` (0280) writes over the rest. The club twin is `guard_group_join_requests_self_insert` (0255).
- `decide_join_request` locks the request while it decides (0280). The service role and global admins pass the guards, so server code filters on status in the write itself.

---

## `scoring_links` (0275, #3174)

- One link per group's scorecard. `link_key` is the whole permission: `CHECK` 27 characters `[A-Za-z0-9_-]` (160 bits). RLS on, no policy, no grants to `anon`/`authenticated`.
- At most one row per game with `revoked_at IS NULL` (`scoring_links_one_active_per_game`). The rows go with the game.
- Look a key up with the RPC `find_scoring_link`, never `.eq('link_key', …)`: a filter puts the key in the request address, and those are logged.

---

## `league_surveys`, `league_survey_receipts`, `league_survey_answers` (0277, #3044)

- The questionnaire to a league's players. `league_surveys` has one row per league that has been asked (`league_id` is the primary key, and so the lock against sending twice). `sending_since` is set while notices go out, and is free again after two minutes. Who has been told is read from `notifications`, never stored here. The row is never deleted on its own: someone may have answered. RLS on, no policy, no grants to `anon`/`authenticated`.
- **Who** answered is `league_survey_receipts` (`league_id`, `user_id`); a player reads their own row. **What** was answered is `league_survey_answers` (`id`, `league_id`, `answers jsonb`); no policy and no grant, so only the service role reads it. The two share the league and nothing else. Never add a user or time column: `league_surveys_rls_test.sql` goes red.
- Only write path: `submit_league_survey` (service role), which writes both in one transaction and answers `saved`, `already_answered`, `closed` or `not_participant`. A guest or a deleted account is `not_participant`, also when the row in `league_players` is still there. It holds the player's `users` row, so a second send and `anonymize_user` wait for it. Each time it also writes the league's answers again in a random order, and sets `closes_at` to now when every player with an account has answered.
- The admin's page fetches the answers only when the questionnaire has been closed for 60 seconds and at least three others than a global admin have answered (`surveyAnswersHeld` in `lib/league/survey.ts`). The players are promised at least three before they answer. The questionnaire cannot be opened for a league with fewer than three such players with an account (`enoughSurveyPlayers`). These rules live in TypeScript only, and the count is made at every read, from who is a global admin then.
- An answer in a questionnaire that closed under the limit stays stored, and is never shown.
- `anonymize_user` deletes the receipts. The answers stay.

---

## Status type mismatch across entities

| Table | `status` type |
|-------|---------------|
| `games` | `enum game_status` (USER-DEFINED, `NOT NULL`) |
| `tournaments` | `TEXT` |
| `leagues` | `TEXT` |

Do **not** assume one shape across the three. `games.status` is a typed enum; the other two are free text.

---

## `games` — other CHECKs

- `score_visibility IN ('live', 'reveal')`
- `short_id ~ ^[0-9a-z]{8}$`
- **Which holes a game counts** (0274, #3174): `hole_from` / `hole_to smallint NOT NULL`, default
  1 and 18, CHECK `games_hole_range_valid` (`1 <= hole_from <= hole_to <= 18`). Read these two.
  `hole_segment` stays for old readers: `IN ('full', 'front9', 'back9', 'range')`
  (`games_hole_segment_valid`), and `games_hole_segment_matches_range` ties it to the two columns,
  so an UPDATE of the holes must send the segment name too. Only the match play modes and
  `best_ball` can count fewer than 18 holes (`games_hole_range_modes`; TS: `supportsHoleSegment`).
- **Round card** (0274, #3174): `is_round_card boolean NOT NULL DEFAULT false`, the one scorecard a
  group keeps in a cup round; the matches read it through `source_game_id`. CHECK
  `games_round_card_shape`: in a cup, no source game, holes 1 to 18. It is never a cup match, so a
  query that counts matches filters `is_round_card = false`.
- **A match's own cup points** (0274, #3174): `cup_win_points` / `cup_tie_points numeric NULL`, NULL
  = `tournaments.win_points` / `tie_points`. One decimal, win > 0, tie >= 0
  (`games_cup_win_points_valid`, `games_cup_tie_points_valid`; TS: `lib/cup/pointsToWin.ts`).
- **Trigger `games_keep_hole_range_shape`** (0274): an INSERT that only knows `front9` / `back9`
  gets its holes, and a round card that loses its cup becomes an ordinary round.
- **Guard trigger `guard_games_competition_links`** (0185, #2207): a non-null, new or changed
  `tournament_id` or `source_game_id` only from someone who manages the cup
  (`can_manage_tournament`, the mirror of the tournaments UPDATE policy; a derived game's source
  must be in the same cup), and `group_id` only from a club member. Changing a link to `NULL`
  is never checked (ON DELETE SET NULL). Service role and global admins pass.
- **A game in a bundle is started by the server** (0283, #3174): `guard_games_bundle_start` refuses
  a signed-in non-admin that sets `status` to `active` on a round card, a match that reads a round,
  or a cup game that a match reads (`game_in_bundle`, the mirror of `inBundle` in
  `lib/games/roundBundle.ts`; `lib/games/roundBundleDbRule.test.ts` holds the two alike). Finish,
  name and course are not checked here. The sides and flights have the same rule on `game_players`.
- **Guard trigger `guard_games_league_round_id`** (0186, #2207): a non-null, new or changed
  `league_round_id` only from the service role or a global admin; the flight start inserts
  through the admin client. Clearing it is never checked.
- **«Gjenta hver uke»** (0240, #2460): `repeat_weekly boolean NOT NULL DEFAULT false` (the
  organiser's switch; the existing creator/admin UPDATE policies cover it) and
  `repeated_from_game_id uuid UNIQUE REFERENCES games(id) ON DELETE SET NULL` (the weekly
  successor's link; the unique constraint keeps it to one successor per round, also after a
  reopen). CHECK `games_repeat_weekly_standalone`: `NOT repeat_weekly OR (tournament_id,
  league_round_id, source_game_id all NULL)`; the club rule is TS (`canRepeatWeekly`). Guard
  trigger `guard_games_repeated_from_game_id`: a non-null, new or changed link only from the
  service role or a global admin. Clearing it is never checked.
- **Påminnelse kvelden før** (0271, #2450): `evening_reminder boolean NOT NULL DEFAULT true` (the
  organiser's switch «Minn gjengen på runden»; the existing creator/admin UPDATE policies cover
  it, `supabase/tests/games_evening_reminder_test.sql`) and `player_evening_reminder_sent_at
  timestamptz NULL` (the players' reminder's claim stamp, once per round, set by the service role
  in the `evening-before` sweep and cleared when the tee-off moves). The same migration adds
  `player_evening_reminder` to `notifications_kind_check` and teaches `scrub_user_mentions` the
  flight mates' first names.
- **Starttid per flight** (0243, #2451): `tee_interval_minutes smallint NULL`, no default, CHECK
  `games_tee_interval_minutes_choices` (8, 10 or 12). NULL = every start group goes out at
  `scheduled_tee_off_at`. The time per group is never stored: `lib/games/flightTeeTimes.ts`
  works it out (the cup's 10-minute stagger goes through the same rule). The creator/admin
  UPDATE policies cover it. The same migration adds `tee_time_changed` to
  `notifications_kind_check`.
- **Lagnavn** (0270, #2479): `team_names jsonb NOT NULL DEFAULT '{}'`, CHECK
  `games_team_names_object`. Key = team number as text, value = the name (3-40 characters after
  trim, no blocked word), checked in `guard_games_blocked_words` when the column changes. The
  creator/admin UPDATE policies cover it. `set_game_team_name(game, team, name)` merges one key
  (service role only), used by the signup approval and open signup.
- **Rundens tidssone** (0264, #3099): `timezone text NOT NULL DEFAULT 'Europe/Oslo'`, CHECK
  `games_timezone_valid` (`public.is_time_zone(timezone)`: Postgres knows the name). The IANA
  zone of the device that made the round; `scheduled_tee_off_at` is shown as that wall clock.
  Set at creation, never written after by any client; not locked in the DB. Rounds from before
  0264, and app builds that do not send it, get the default. Computed column
  `tee_off_local(games)` → `'YYYY-MM-DDTHH24:MI'` in the round's zone, null without a tee-off.

## `knockouts` and `knockout_balls` — a knockout over two rounds

- **0289 (#3199).** Eight or sixteen players in balls of four. Each ball is an ordinary `mini_cup`
  game; the two tables only say which game is which ball. A knockout for four has no row here.
- `knockouts`: `size IN (8, 16)`, `tie IN ('last_hole_won', 'fewest_strokes')`, `draw IN ('random',
  'handicap', 'manual')`, `round2_for IN ('all', 'top_four')`, everything `NOT NULL`. TS mirror:
  `lib/knockout/setup.ts`. No status and no winner: both follow from the balls. The name follows
  the word filter and the cap of 120 (`guard_name_blocked_words`).
- `knockout_balls`: primary key `(knockout_id, round_no, ball_no)`, `game_id UNIQUE`. `places` is the
  four players in the order they finished, NULL until the next round is set up. It counts only while a
  ball in round 2 exists: after every one of them is deleted, the old order stays in the column. A
  deleted game takes its link along, so a missing ball in round 1 means that a game was deleted.
- **Read:** `can_view_knockout(uuid)` for both tables: the one who made it, a player in a linked ball
  that is not a draft, and global admin. It opens no strokes: `scores`, `games` and `game_players`
  keep their own policies. **Written** only by the two functions below (service role only).
- `link_knockout_round(knockout, round, games, knockout_row, previous)` links drafts as the balls of
  a round and schedules them. Round 2 needs `ended_at` and `mode_config` for every ball in round 1
  exactly as they were read when the order was worked out. Send `ended_at` as the string that came
  back: a JavaScript `Date` drops the microseconds, and the call is refused.
- `award_knockout_match(game, match, seat)` writes one entry in `mode_config.awarded` and is refused
  once the next round exists.
- A linked ball keeps its setup (`guard_knockout_ball_setup` on `games`): `hcp_allowance_pct` stands
  for every writer (`knockout_allowance_locked`), `mode_config` and `game_mode` for everybody signed
  in (`knockout_setup_locked`). Sending the same value again goes through. Nor does anybody signed in
  turn on `repeat_weekly` or set `tournament_id`, `source_game_id` or `league_round_id` there (same
  word); the links can be cleared. `started_at` stands once it is set.
- A player is in one ball per round (`guard_knockout_ball_roster` on `game_players`, every writer,
  `knockout_player_twice`). Who withdrew after the ball started still counts there. To move a player
  between two balls before they start, take them out of the first one first.
- Each refusal is `P0001` with its own word (`knockout_*`), listed above the functions in 0289.
  Fasit: `supabase/tests/knockouts_test.sql`.

## `tournaments` — allowance defaults

- **`fourball_allowance_pct`**: `NOT NULL smallint`, default **90** since migration 0258 (#2997
  F18, NGF vedlegg C s. 75; 85 before). A cup keeps the share it was created with. The app code's
  mirror is `ALLOWANCE_DEFAULTS.fourball` in `lib/cup/allowance.ts`.

## `tournament_participants`

- **`group_number`** (0276, #3174): `smallint NULL`, `CHECK >= 1`, and only with a `team_number`. The group the organiser put the player in, before the round exists. Service role only: the role route writes one player, `save_cup_groups` a whole round (players left out get NULL). That a group takes two players per team is checked in `lib/cup/cupGroups.ts`, not in the database.

## `format_intent_mapping` — operational data, drift from the snapshot is expected

The wizard format catalog is admin-curated at runtime; **prod is the source of truth** and
migration 0081 is only a seed for empty databases (#1650, decided 2026-08-29). Value drift
between prod and 0081 — or between prod and a stale staging — is expected and is NOT a
schema deviation: don't file it, don't re-snapshot on every diff. Staging was one-time
synced to prod's values 2026-08-29 (md5 checksums equal). Compare live catalogs with
`md5(string_agg(format_slug||':'||intent||':'||is_visible::text||':'||is_primary::text||':'||sort_order::text, ',' order by format_slug, intent))`.

---

## RLS — the real authorization boundary

RLS is the enforcement layer; app-layer TypeScript guards are not sufficient. A direct PostgREST `PATCH`
bypasses every TS guard — only RLS + the guard trigger stop it.

**«Dine data» describes these rules to the player (#2332).** When you change who can read `users`,
`roster_candidates`, `handicap_history`, `invitations`, `games` (incl. `round_report`, `payment_link`),
`game_players` (incl. `paid_at`), `scores`, `reactions`, `friendships`, `group_members`, `ai_consents`,
`kavalkades`, `kavalkade_shares`, `notifications`, `notification_preferences`, the push-token tables or `idea_submissions` — or
widen a service-role surface over them (spectate, embeds, the finished-game board, the app's honour
board `/api/aeresbrett`, whose rare shots obey `notification_preferences.share_rare_shots`, 0238) — update
`messages/*.json → profile.data`, `DATA_TEXT` and the source comment above `DATA_ROWS` in
`native/app/src/lib/profileCopy.ts` in the same PR.

**`game_players` per-actor policies:**

| Actor | Operation | Policy |
|-------|-----------|--------|
| creator | INSERT / UPDATE | authenticated |
| creator | DELETE | authenticated — `game_players creator delete`; not in cup matches (`games.tournament_id` set) since 0178 (#1937) |
| global admin | INSERT | public — `game_players admin insert` (0177; was the admin branch of the removed `self register open`) |
| self (pre-active) | DELETE (withdraw) | public — `game_players self withdraw pre active` (admin branch included); not in cup matches since 0178 (#1937) |
| self | UPDATE (mark accepted) | authenticated |
| self | UPDATE (submit scorecard) | public |
| peer (flightmate) | UPDATE (approve scorecard) | authenticated — added migration 0106 (#704) |

Cup matches have **no non-admin DELETE path** since 0178: a missing row leaves the side short and blocks
auto-start (#1814). Leaving or swapping goes through the cup withdrawal and `swapCupMatchPlayer`, both on
the service role.

There is **no self-INSERT policy** since migration 0177 (#2062). Open self-registration writes
with the service role: capped formats go through the `SECURITY DEFINER` RPC
**`claim_open_registration_seat`** (service_role only), which locks the `games` row, counts held seats
(1 per player outside a team, `max(rows, team size)` per team, withdrawn rows excluded), refuses past
the cap passed in from TypeScript, picks the lowest free team number in `1..MAX_TEAMS` and inserts the
row — so concurrent registrations cannot overfill a game or share a team number (#2060). Since 0187
(#2209) it also takes `p_tee_gender` (default `mens`) and writes it to the row; the caller passes
`profileTeeGender` (`lib/games/teeChoice.ts`), the same rule every other insert path uses.

**`scores`:** INSERT / UPDATE by flight (authenticated, 0286) and SELECT by flight (public).

**Round cards and the cup's organiser (0276, #3174):** whoever `can_manage_tournament` reads the round
cards of the cup without playing: `games`, `game_players`, the players' `users` rows and `scores`
(`manages_round_card`, `is_player_on_managed_round_card`). They write strokes on it in their own name
while `can_keep_round_card` holds: the round is active, and the player has not delivered or withdrawn.
On a hole where the team shares a ball, that ends when one of the team has delivered (0279).
The matches that read the card stay closed. The restrictive policy
`scores insert own strokes only as a player` is needed because `scores insert by flight` lets a user
write their own strokes in any active game they can read.

---

## How to verify

1. **Typed types:** `npm run gen:types` regenerates `lib/database.types.ts` from the live schema.
   A column mismatch becomes a compile error immediately.

2. **Supabase MCP:** query the live DB directly — use `execute_sql` or `list_tables` against
   project `glofubopddkjhymcbaph` to inspect CHECK constraints, nullability, and RLS policies.

3. **CI schema-drift job (#673):** the pre-push gate runs type generation and flags drift before
   it reaches prod. See the health audit for status.

---

Cross-links: [docs/bug-prevention.md](bug-prevention.md) · [docs/audits/2026-06-17-health-audit.md](audits/2026-06-17-health-audit.md)

---

<!-- GENERERT-SEKSJON-START — ikke rediger for hånd. Regenereres av dok-avstemmeren
     (docs/loops/dok-avstemmeren.md, steg 1) fra prod via den kanoniske spørringen. -->

## Generert snapshot — RLS / CHECK / triggere / SECURITY DEFINER

**Kilde: prod (`glofubopddkjhymcbaph`), målt 2026-12-27.** Staging matcher prod på alt under bortsett fra uventede avvik som er rapportert i eget issue (se dok-skjema-kjøringen).

**Totaler:** 60 tabeller · 171 CHECK-constraints · 78 triggere · 132 SECURITY DEFINER-funksjoner.

### RLS og policy-antall per tabell (alle 60 har RLS på)

| Tabell | Policies |
|---|---|
| admin_action_rate_limit | 0 ⛔ |
| admin_audit_log | 0 ⛔ |
| ai_consents | 3 |
| apns_tokens | 4 |
| bingo_bango_bongo_holes | 4 |
| club_invitations | 3 |
| contact_messages | 3 |
| content_reports | 3 |
| course_change_proposals | 3 |
| course_holes | 7 |
| course_position_reports | 1 |
| courses | 7 |
| cup_lineup_sessions | 0 ⛔ |
| cup_lineup_slots | 0 ⛔ |
| fcm_tokens | 4 |
| format_intent_mapping | 4 |
| formats | 4 |
| friendships | 1 |
| game_gir_claims | 1 |
| game_players | 11 |
| game_registration_requests | 3 |
| game_side_claims | 1 |
| game_side_winners | 5 |
| games | 9 |
| green_pins | 3 |
| group_join_requests | 3 |
| group_members | 2 |
| groups | 4 |
| handicap_history | 1 |
| idea_submissions | 4 |
| invitation_receipts | 0 ⛔ |
| invitations | 7 |
| kavalkade_shares | 1 |
| kavalkades | 1 |
| league_players | 4 |
| league_rounds | 4 |
| league_survey_answers | 0 ⛔ |
| league_survey_receipts | 1 |
| league_surveys | 0 ⛔ |
| leagues | 4 |
| notification_preferences | 3 |
| notifications | 2 |
| patsome_tee_starters | 4 |
| product_update_digest_recipients | 0 ⛔ |
| product_update_digests | 0 ⛔ |
| product_updates | 1 |
| push_subscriptions | 4 |
| reactions | 3 |
| scores | 10 |
| scoring_links | 0 ⛔ |
| team_tee_shots | 1 |
| tee_boxes | 7 |
| terms_acceptances | 2 |
| tournament_participants | 1 |
| tournament_plans | 1 |
| tournament_side_awards | 1 |
| tournaments | 4 |
| user_blocks | 3 |
| users | 6 |
| wolf_hole_choices | 4 |

⛔ = RLS på uten policies → deny-all for anon/authenticated; kun service-role
når tabellen (bevisst lockdown for admin-/agent-tabeller). ⚠️ RLS AV = RLS ikke
aktivert (skal aldri skje på public-tabeller — undersøkes umiddelbart).

### CHECK-constraints per tabell (171 totalt)

apns_tokens 1 · bingo_bango_bongo_holes 1 · contact_messages 4 · content_reports 4 · course_change_proposals 3 · course_holes 5 · course_position_reports 2 · courses 4 · cup_lineup_sessions 2 · cup_lineup_slots 2 · format_intent_mapping 2 · friendships 2 · game_gir_claims 2 · game_players 4 · game_registration_requests 4 · game_side_claims 5 · game_side_winners 2 · games 27 · green_pins 4 · group_join_requests 1 · groups 2 · idea_submissions 2 · kavalkade_shares 2 · kavalkades 2 · league_rounds 4 · league_survey_answers 1 · league_surveys 2 · leagues 18 · notification_preferences 1 · notifications 1 · patsome_tee_starters 1 · reactions 1 · scores 3 · scoring_links 1 · team_tee_shots 2 · tee_boxes 12 · terms_acceptances 1 · tournament_participants 4 · tournament_plans 1 · tournament_side_awards 6 · tournaments 17 · user_blocks 1 · users 2 · wolf_hole_choices 3

Fulle definisjoner: kjør den kanoniske spørringen (docs/loops/dok-avstemmeren.md).

### Triggere (78, ingen interne)

- `ai_consents`: ai_consents_set_answered_at
- `bingo_bango_bongo_holes`: bingo_bango_bongo_holes_set_updated_at, guard_bbb_holes_write
- `course_change_proposals`: stamp_course_change_proposal
- `courses`: courses_set_slug, guard_courses_blocked_words, guard_courses_fixed_columns
- `format_intent_mapping`: format_intent_mapping_set_updated_at
- `formats`: formats_set_updated_at
- `friendships`: guard_friendships_block
- `game_players`: game_players_set_approved_by, game_players_set_submitted_by, game_players_withdraw_guests_of_removed_hosts, guard_bbb_roster_size, guard_game_players_guest_owner, guard_game_players_handed_over, guard_game_players_insert, guard_game_players_invite_eligibility, guard_game_players_league_marker, guard_game_players_score_differential, guard_game_players_self_update, guard_game_players_system_columns, guard_game_players_tee_box, guard_game_players_tee_shots, guard_mini_cup_roster, guard_shared_card_reopen, set_game_players_accepted_at
- `game_registration_requests`: guard_brought_guest, guard_game_registration_requests_self_insert, guard_game_registration_requests_self_update, guard_registration_blocked_words
- `game_side_winners`: game_side_winners_active_winner_guard
- `games`: games_fix_course_on_foreign_use, games_keep_hole_range_shape, guard_bbb_start_size, guard_games_blocked_words, guard_games_competition_links, guard_games_finish_pipeline_at, guard_games_league_hcp, guard_games_league_round_id, guard_games_repeated_from_game_id, guard_games_status_transition, guard_mini_cup_start
- `green_pins`: green_pins_gate
- `group_join_requests`: guard_group_join_requests_self_insert, guard_group_join_requests_self_update
- `group_members`: guard_group_members_last_owner_delete
- `groups`: guard_groups_locked_fields
- `invitations`: guard_invitations_insert, guard_invitations_self_update
- `league_players`: guard_league_players_self_update
- `league_rounds`: guard_league_rounds_frozen_default_insert, guard_league_rounds_sim_settings_lock, league_rounds_notice_stamps
- `leagues`: guard_leagues_group_id, guard_leagues_locked_fields
- `notification_preferences`: notification_preferences_set_updated_at
- `patsome_tee_starters`: guard_patsome_tee_starters_write, patsome_tee_starters_set_updated_at
- `scores`: guard_scores_finished_putts_only, guard_scores_insert_timestamp, guard_scores_scoring_link, guard_scores_self_update
- `tee_boxes`: guard_tee_boxes_blocked_words, guard_tee_boxes_proposed_columns
- `terms_acceptances`: terms_acceptances_set_accepted_at
- `tournament_participants`: guard_tournament_participants_block
- `tournaments`: guard_tournaments_blocked_words, guard_tournaments_group_id
- `user_blocks`: user_blocks_end_friendship
- `users`: guard_users_admin_delete, guard_users_blocked_words, guard_users_guest_created_by, guard_users_self_update, users_record_handicap_history, users_scrub_mentions_on_delete
- `wolf_hole_choices`: guard_wolf_hole_choices_write, wolf_hole_choices_set_updated_at

### SECURITY DEFINER-funksjoner (132)

accept_club_invitations · add_club_member_by_email · admin_create_club · admin_key_metrics · anonymize_user · approve_course_proposal · befriend_inviter · can_edit_course_directly · can_enter_strokes_for · can_keep_round_card · can_manage_tournament · can_react_in_game · can_score_for · can_see_proposed_tee · can_view_league · can_view_tournament · claim_apns_token · claim_fcm_token · claim_open_registration_seat · claim_push_subscription · connect_via_friend_code · consume_admin_rate_limit · create_course_with_layout · decide_join_request · edit_product_update · email_is_in_auth_users · email_is_invited · email_is_registered · fix_course · foreign_guest_ids · friend_request_by_email · game_side_winners_active_winner_guard · games_fix_course_on_foreign_use · green_pins_gate · guard_bbb_holes_write · guard_bbb_roster_size · guard_bbb_start_size · guard_brought_guest · guard_club_scope_locked · guard_friendships_block · guard_game_players_guest_owner · guard_game_players_handed_over · guard_game_players_insert · guard_game_players_invite_eligibility · guard_game_players_league_marker · guard_game_players_score_differential · guard_game_players_self_update · guard_game_players_system_columns · guard_game_players_tee_box · guard_game_players_tee_shots · guard_game_registration_requests_self_insert · guard_game_registration_requests_self_update · guard_games_competition_links · guard_games_finish_pipeline_at · guard_games_league_hcp · guard_games_league_round_id · guard_games_repeated_from_game_id · guard_games_status_transition · guard_group_join_requests_self_insert · guard_group_join_requests_self_update · guard_group_members_last_owner_delete · guard_groups_locked_fields · guard_invitations_insert · guard_invitations_self_update · guard_league_players_self_update · guard_league_rounds_sim_settings_lock · guard_leagues_locked_fields · guard_mini_cup_roster · guard_mini_cup_start · guard_patsome_tee_starters_write · guard_scores_finished_putts_only · guard_scores_insert_timestamp · guard_scores_scoring_link · guard_scores_self_update · guard_shared_card_reopen · guard_tournament_participants_block · guard_users_admin_delete · guard_users_guest_created_by · guard_users_self_update · guard_wolf_hole_choices_write · guest_usable_by · handle_new_auth_user · incomplete_profile_ids · incomplete_profiles_for_ids · is_admin · is_blocked_between · is_game_creator_or_admin · is_group_admin · is_group_member · is_group_owner · is_in_game · is_invite_eligible · is_league_participant · is_participant_of_finished_tournament · is_player_in_own_game · is_player_on_managed_round_card · is_sole_club_owner · is_tournament_participant · join_club_league · league_group_id · leave_club_league · manages_round_card · mark_email_receipt_accepted · promote_waitlist_seat · propose_course_change · purge_admin_action_rate_limit · record_gir_claims · record_handicap_history · record_side_claim · reject_course_proposal · remove_friend · respond_friend_request · rls_auto_enable · roster_candidates · same_flight_or_solo · save_cup_groups · scrub_user_mentions · scrub_user_mentions_on_delete · send_friend_request · set_club_member_role · set_game_players_accepted_at · set_team_tee_shot_if_newer · set_tee_starter_if_unset · side_claim_flight_key · side_claims_for_finish · similar_courses · submit_league_survey · team_has_delivered · team_tee_shot_shortfall · transfer_team_captaincy · user_blocks_end_friendship · withdraw_guests_of_removed_hosts

<!-- GENERERT-SEKSJON-SLUTT -->
