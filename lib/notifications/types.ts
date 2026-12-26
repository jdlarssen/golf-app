import { z } from 'zod';
import { safeInternalPath } from '@/lib/url/safeInternalPath';
import { IDEA_BUILT_LINK_MAX, IDEA_BUILT_SUMMARY_MAX, isIdeaBuiltLink } from './ideaBuiltInput';
import { CANCEL_MESSAGE_MAX } from '@/lib/games/cancelMessage';
import { SHOWN_CHANGES, type CourseChange } from '@/lib/courses/courseChangeSummary';

/**
 * In-app notification-kindene som støttes. Polymorf `notifications`-tabell
 * (migrasjon 0032, utvidet 0035) bruker dette som CHECK-discriminator, og
 * payload-shape per kind valideres her i TypeScript-laget før insert.
 *
 * A key that holds a PERSON's name (`player_name`, `invited_by_name`, …) is
 * replaced with «Slettet bruker» in other people's rows when that person
 * deletes the account (`scrub_user_mentions`, migration 0253). The database
 * has its own list of those keys; `personKeysDbScrub.test.ts` fails when a
 * new `*_name` key here is in neither that list nor the test's «not a person»
 * list. Put the person's id next to the name where you can (`player_id`): the
 * scrub then matches on the id instead of the text.
 */
export type NotificationKind =
  | 'invite'
  | 'peer_approval_request'
  | 'scorecard_submitted'
  | 'scorecard_approved'
  | 'scorecard_rejected'
  | 'scorecard_reopened'
  | 'game_finished'
  | 'game_reopened'
  | 'product_update'
  | 'team_invite'
  | 'registration_request'
  | 'registration_approved'
  | 'registration_rejected'
  | 'registration_expired'
  | 'team_member_withdrew'
  | 'deliver_reminder'
  | 'missing_score_reminder'
  | 'all_scorecards_delivered'
  | 'game_stale_reminder'
  | 'league_round_open'
  | 'league_round_closing'
  | 'league_marker_request'
  | 'league_survey'
  | 'cup_finished'
  | 'cup_started'
  | 'cup_signup'
  | 'cup_lineup_revealed'
  | 'club_join_request'
  | 'club_role_changed'
  | 'friend_request'
  | 'friend_accepted'
  | 'player_added'
  | 'game_started'
  | 'game_moved'
  | 'auto_start_blocked'
  | 'achievement_unlocked'
  | 'idea_built'
  | 'payment_reminder'
  | 'game_cancelled'
  | 'friend_achievement'
  | 'organizer_evening_status'
  | 'player_evening_reminder'
  | 'tee_time_changed'
  | 'kavalkade_open'
  | 'course_change_proposed'
  | 'course_change_decided'
  | 'rare_shot_shared';

// `z.guid()` aksepterer enhver UUID-shaped string (8-4-4-4-12 hex), inkludert
// nil-UUID og ikke-versjonerte kanoniske test-sentinels som "11111111-...".
// `z.string().uuid()` i Zod 4 håndhever RFC 9562-versjonert UUID, hvilket
// avviser test-sentinels — vi vil ha en mer permissiv sjekk her siden vi
// uansett mottar UUID fra Supabase (`gen_random_uuid()` → v4) eller fra
// kjente DB-rader.
const uuid = z.guid();

// #2451: `tee_off_at` is the player's own start time (ISO) when the round has
// more than one start group (`playerTeeOff`). Optional: a round with one
// group, and rows written before #2451, have none, and the card reads as
// before. The card formats it in the recipient's locale and Oslo time (#583).
const inviteSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  invited_by_name: z.string().min(1),
  tee_off_at: z.string().refine((v) => !Number.isNaN(Date.parse(v))).optional(),
  // #3099: the round's zone (`games.timezone`); absent = a row from before, which is Oslo.
  timezone: z.string().min(1).optional(),
});

// submitter_name / player_name / approver_name / game_name nullable: the card
// fills the locale fallback at render time (#583, #1364) so the payload never
// carries Norwegian prose written in the ACTOR's context to a recipient who
// reads in another locale.
// #2263: `submitter_id` / `player_id` are the CARD OWNER's id (since #2200 one
// player can deliver a flightmate's card). The inbox uses them to tell two
// cards from one person apart and to see when a card no longer waits. Optional:
// rows written before #2263 fall back to the name.
const peerApprovalRequestSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  submitter_name: z.string().min(1).nullable().optional(),
  submitter_id: uuid.optional(),
});

const scorecardSubmittedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  player_name: z.string().min(1).nullable().optional(),
  player_id: uuid.optional(),
});

// scorecard_approved: både medspiller-attestering og arrangør-/admin-overstyring
// produserer denne. Medspiller-sporet og appens rute går via
// `lib/games/reviewScorecardCore.ts`, der porten i ruta kan gi begge roller
// (#2215); webbens overstyring er `adminApproveScorecard` i
// admin/games/[id]/actions.ts.
// `approver_role` sier hvilken av de to det var, slik at kortet kan velge
// RIKTIG fallback når godkjenneren mangler profilnavn: «Arrangøren» for
// organizer, «En spiller» for peer (#1598). Historiske payloads uten feltet
// (skrevet før #1598) faller tilbake til den nøytrale spiller-teksten som før.
const scorecardApprovedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1).nullable().optional(),
  approver_name: z.string().min(1).nullable().optional(),
  approver_role: z.enum(['peer', 'organizer']).nullable().optional(),
});

// scorecard_rejected: en attestant (medspiller, oppretter eller admin) avviste
// scorekortet (#1358). Til den som leverte. UPDATE-en nullstiller submitted_at,
// så spilleren MÅ rette og levere på nytt før spillet kan avsluttes — dette er
// et handlingsvarsel, ikke bare en beskjed. Deeplinker til /games/[game_id] der
// rejection-banneret allerede står med begrunnelse og veien videre.
// rejecter_name + game_name nullable: buildNotificationText fyller locale-fallbacken
// ved render (#583, #1364). `reason` utelates når attestanten ikke skrev noe —
// kortet viser da en lokalisert defaultReason i stedet for en plassholdertekst.
// #2200: `player_name` is set on the copy sent to the one who delivered the
// card for someone else, so their card says whose card it is. #2759: `player_id`
// is that card's owner, so the row stands until THAT card is delivered again.
// A copy from before #2759 has only the name.
const scorecardRejectedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1).nullable().optional(),
  rejecter_name: z.string().min(1).nullable().optional(),
  reason: z.string().optional(),
  player_name: z.string().min(1).nullable().optional(),
  player_id: uuid.optional(),
});

// scorecard_reopened: en arrangør åpnet et allerede levert (og kanskje
// godkjent) scorekort igjen (#1363). Til spilleren som eier kortet. UPDATE-en
// nullstiller submitted_at, så kortet MÅ leveres på nytt før spillet kan
// avsluttes — handlingsvarsel, ikke bare en beskjed. Deeplinker til
// /games/[game_id] der hullene rettes og leveringen gjøres om igjen.
// actor_name er optional: kortet fyller den lokaliserte fallbacken ved render
// (#583), så payloaden holder seg locale-agnostisk.
const scorecardReopenedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  actor_name: z.string().min(1).nullable().optional(),
});

// report_start (#2632): the start of the AI round report, for the push text
// only. Optional — most rounds have no report. Capped under the push body
// limit; the writer (`reportStart`) keeps it at 160.
const gameFinishedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  report_start: z.string().min(1).max(200).optional(),
});

// game_reopened: en arrangør flippet et ferdig spill tilbake til aktivt
// (#1363). Fan-out til alle aktive (ikke-trukkede) deltakere — resultatlista
// forsvinner for alle, og alle kan redigere igjen, så alle trenger beskjeden.
// Samme payload som scorecard_reopened; deeplinker til /games/[game_id].
const gameReopenedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  actor_name: z.string().min(1).nullable().optional(),
});

// Product-update payload (issue #202). Source-id refererer til
// product_updates-raden så banner + innboks kan deeplinke til samme
// authoritative content. Link er valgfri intern rute (`safeInternalPath`),
// håndhevet her som defense-in-depth mot phishing-misbruk via banner/mail.
const productUpdateSchema = z.object({
  source_id: uuid,
  title: z.string().min(1),
  body: z.string().min(1),
  link: z.string().refine((v) => safeInternalPath(v) !== null).optional(),
  cta_label: z.string().min(1).optional(),
});

// Selv-påmelding payload-skjemaer (issue #199).

// team_invite: kapteinen ber en kjent Tørny-bruker bli med i lag.
// request_id peker til game_registration_requests-raden invitéen kan akseptere/avslå.
// game_short_id er nødvendig for å deeplinke til /signup/[shortId]/team.
const teamInviteSchema = z.object({
  game_id: uuid,
  game_short_id: z.string().regex(/^[0-9a-z]{8}$/),
  game_name: z.string().min(1),
  // team_name + invited_by_name nullable: buildNotificationText fills the locale
  // fallback at render time so payloads stay locale-agnostic (#583).
  team_name: z.string().min(1).nullable().optional(),
  invited_by_name: z.string().min(1).nullable().optional(),
  request_id: uuid,
});

// registration_request: noen meldte seg på et `open`-spill, ELLER ba om å
// bli med i et `manual_approval`-spill. Sendes til admin/creator.
// `request_id` er kun satt for manual_approval (deeplinker til godkjennings-
// siden); for open-modus utelates den fordi det ikke eksisterer en request-rad
// — admin trenger ingen handling, kun en heads-up at en spiller har joined.
const registrationRequestSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  // requester_name nullable + optional team_name: the card composes the display
  // name («Navn (kaptein for Lag)») at render time in the recipient locale (#583).
  requester_name: z.string().min(1).nullable().optional(),
  team_name: z.string().min(1).optional(),
  request_id: uuid.optional(),
  message: z.string().optional(),
});

// registration_approved: admin godkjente forespørsel. Til søker.
const registrationApprovedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  // #2482: the seat came from the waiting list, not the organiser's «Godta».
  fromWaitlist: z.boolean().optional(),
});

// registration_rejected: admin avslo forespørsel. Til søker.
const registrationRejectedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  // reason = free-text DB content (admin rejection), rendered verbatim.
  // reason_code = app-generated reason, localised at render time (#583).
  reason: z.string().optional(),
  reason_code: z.enum(['team_removed']).optional(),
});

// registration_expired: spillet startet før admin fikk avgjort forespørselen
// (#1055). Fyres fra startScheduledGame — ALLE fortsatt-pending requests for
// spillet flippes til 'rejected' og hver søker får dette varselet i stedet
// for registration_rejected (som impliserer en aktiv admin-avgjørelse). Slank
// payload som registration_approved — ingen reason, siden "runden startet"
// ER grunnen.
const registrationExpiredSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
});

// team_member_withdrew: medspiller trakk seg pre-start. Til kaptein.
// game_short_id for deeplink til /signup/[shortId]/team for å invitere ny medspiller.
const teamMemberWithdrewSchema = z.object({
  game_id: uuid,
  game_short_id: z.string().regex(/^[0-9a-z]{8}$/),
  game_name: z.string().min(1),
  // nullable: buildNotificationText fills the locale fallback at render time (#583).
  withdrawn_player_name: z.string().min(1).nullable().optional(),
  team_name: z.string().min(1).nullable().optional(),
});

// deliver_reminder: spilleren har registrert alle 18 hull men ikke levert
// scorekortet. Fyres automatisk (sveipen, #2200) eller manuelt fra admin-
// purringen. Deeplinker til /games/[game_id]/submit. Samme slanke payload
// som game_finished — game_name brukes i innboks-detalj + mail. (#376)
// #2200: `others_count` er satt når påminnelsen gjelder kort mottakeren har
// ført for andre; da har varselet sin egen tekst («Lever kortene du har ført»).
// #2759: `card_user_ids` er alle kortene påminnelsen gjelder, så raden står til
// de er levert. Rader fra før #2759 har bare antallet.
// #2814: `marker_name` er satt når en flightkamerat har ført kortet i en
// simulatorliga og overlevert det. Da har varselet sin egen tekst («Mia har
// ført kortet ditt»), og mottakeren leverer sitt eget kort.
const deliverReminderSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  others_count: z.number().int().positive().optional(),
  card_user_ids: z.array(uuid).min(1).optional(),
  marker_name: z.string().min(1).optional(),
});

// missing_score_reminder (#2268): arrangøren trykket «Påminn» på en hull-rad i
// arrangørpulten. Spilleren har ført senere hull, men mangler slag på `holes`
// (ekte hullnumre, i rekkefølge). Deeplinker til det første hullet. Egen kind,
// ikke deliver_reminder: mark-read, push-taggen og «avgjort»-regelen leser kind.
const missingScoreReminderSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  holes: z.array(z.number().int().min(1).max(18)).min(1),
});

// all_scorecards_delivered (#2203): alle aktive kort i spillet er levert (og
// godkjent, med kortgodkjenning), så arrangøren kan avslutte. Til
// `games.created_by`, én gang per spill (kravet på
// `games.organizer_all_delivered_notified_at`). Deeplinker til
// /games/[game_id]/avslutt. Samme slanke payload som game_finished.
const allScorecardsDeliveredSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
});

// game_stale_reminder (#2203): et aktivt spill har stått et døgn uten nye
// slag, leveringer, godkjenninger eller tilbaketrekkinger. Til arrangøren, én
// gang per spill (kravet på `games.organizer_stale_reminder_sent_at`, sendt av
// timessveipen). Deeplinker til /games/[game_id]/avslutt. Spillet avslutter
// seg aldri selv (eierens valg 2026-09-25).
const gameStaleReminderSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
});

// league_round_open / league_round_closing (#2638 Del 3): en ligarunde er
// åpnet, eller stenger om under 48 timer og mottakeren har verken levert eller
// er i gang. Til hver deltaker i en aktiv liga, én gang per runde (kravene på
// `league_rounds.opening_notice_sent_at` og `closing_reminder_sent_at`, sendt av
// timessveipen `league-round-reminder`). Deeplinker til /liga/[league_id], og i
// en simulatorliga (#2666) til rundens startside der Trackman-sjekklista står.
// `closes_at` er rundens frist som ISO-tid; kortet formaterer den ved render, i
// mottakerens språk og Oslo-tid, så payloaden holder seg locale-agnostisk (#583).
// `round_label` er rundens navn fra databasen («Runde 3»), som game_name.
// #2666: `is_simulator`, `course_name` og `tee_name` er valgfrie, så rader
// sendt før feltene fantes fortsatt parser og gir den gamle teksten og lenken.
// Sveipen setter dem bare for en simulatorliga.
const leagueRoundNoticeSchema = z.object({
  league_id: uuid,
  league_name: z.string().min(1),
  round_id: uuid,
  round_label: z.string().min(1),
  closes_at: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
  is_simulator: z.boolean().optional(),
  course_name: z.string().min(1).optional(),
  tee_name: z.string().min(1).optional(),
});

// league_marker_request (#2661): en spiller i en simulatorliga leverte kortet
// og valgte mottakeren som markør. Til markøren, én gang per levert kort (også
// når kortet leveres på nytt etter en avvisning). Deeplinker til markørens
// godkjenningsside /liga/[league_id]/godkjenn/[game_id]/[player_id].
// `player_id` er kortets eier; `player_name` er nullable som de andre
// navnefeltene, så kortet fyller reserven i mottakerens språk (#1364).
const leagueMarkerRequestSchema = z.object({
  league_id: uuid,
  league_name: z.string().min(1),
  game_id: uuid,
  player_id: uuid,
  player_name: z.string().min(1).nullable(),
});

// league_survey (#3044): the questionnaire to a league's players is open, or
// closes soon and the player has not answered (`reminder`). Sent when the
// global admin taps send, once each (`leagueSurveyNotices.ts`). Deeplinks to
// /liga/[league_id]/sporreskjema. `closes_at` is the deadline as an instant;
// the card formats it at render, like the league round's. `shown_at` on the first
// notice: the player has had the questionnaire open, so it does not open by
// itself again (`lib/league/surveyOpening.ts`).
const leagueSurveySchema = z.object({
  league_id: uuid,
  league_name: z.string().min(1),
  closes_at: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
  reminder: z.boolean(),
  shown_at: z.string().optional(),
});

// cup_finished: en cup (tournament av matcher) er avsluttet. Fyres til alle
// cup-deltakere fra `finishTournament` — in-app først, mail kun til off-app
// (samme prinsipp som game_finished). Slank payload speiler game_finished:
// tournament_name brukes i innboks-detalj, tournament_id i deeplink til
// /cup/[id]/resultater — resultatsiden (#1468), ikke cup-siden; den viser
// kampene uten fasit. (#377, #1499)
const cupFinishedSchema = z.object({
  tournament_id: uuid,
  tournament_name: z.string().min(1),
});

// cup_started: en cup (tournament av matcher) er startet. Fyres til alle
// cup-deltakere fra `startTournament` — in-app først, mail kun til off-app
// (symmetrisk søster av cup_finished, #417). Identisk slank payload:
// tournament_name brukes i innboks-detalj, tournament_id i deeplink til
// /cup/[id].
const cupStartedSchema = z.object({
  tournament_id: uuid,
  tournament_name: z.string().min(1),
});

// cup_signup: en spiller meldte seg på ELLER av en cup via den delbare
// påmeldingslenken (#1490). Sendes til cupens skaper — en heads-up, ingen
// handling påkrevd (søster av club_join_request). ÉN kind med retningsfelt
// framfor to: mottakeren har samme sted å gå uansett, og et par/av-par ville
// duplisert både payload, deeplink og ikon.
// `action` avgjør tittelen ved render. `group_id` velger hvilket Spillere-rom
// deeplinken peker på (klubb-chrome vs. admin-chrome) — null for personlig cup.
// participant_name nullable: kortet fyller den lokaliserte fallbacken ved
// render (#583), så payloaden holder seg locale-agnostisk.
const cupSignupSchema = z.object({
  tournament_id: uuid,
  tournament_name: z.string().min(1),
  group_id: uuid.nullable().optional(),
  participant_name: z.string().min(1).nullable().optional(),
  action: z.enum(['joined', 'left']),
});

// cup_lineup_revealed: begge kapteiner har levert uttaket for en økt, og
// matchene er nettopp opprettet (#1884). Fyres til alle cupens deltakere —
// avdekkingen ER seremonien, og den som står over denne økta vil vite det like
// mye som den som spiller. In-app only (mail er utenfor scope), best-effort.
// `session_label` er formatets norske navn slik matchene heter («Foursome»),
// ikke fri prosa: kortet setter setningen sammen ved render, så payloaden er
// locale-agnostisk som resten (#583).
const cupLineupRevealedSchema = z.object({
  tournament_id: uuid,
  tournament_name: z.string().min(1),
  session_format: z.string().min(1),
  match_count: z.number().int().positive(),
});

// club_join_request: noen ba om å bli med i en klubb via del-lenken. Sendes til
// klubbens eier(e)/admin(er). group_id deeplinker til /klubber/[group_id]/administrer hvor
// forespørselen godkjennes/avslås. (#442)
// requester_name nullable: the card fills the localized fallback at render
// (#583), so the payload stays locale-agnostic.
const clubJoinRequestSchema = z.object({
  group_id: uuid,
  group_name: z.string().min(1),
  requester_name: z.string().min(1).nullable(),
});

// club_role_changed: en klubb-eier endret et medlems rolle. Sendes til den
// berørte. group_id deeplinker til /klubber/[group_id]. new_role er den nye
// rollen. (#50)
const clubRoleChangedSchema = z.object({
  group_id: uuid,
  group_name: z.string().min(1),
  new_role: z.enum(['owner', 'admin', 'member']),
});

// friend_request: noen sendte deg en venneforespørsel. Sendes til mottaker.
// Vennelista (/profile/venner) samler godta/avslå; actor_name vises i kortet.
// actor_name is optional (null) — buildNotificationText renders the catalog fallback
// at render time in the correct locale (§4 payload-fallback, i18n phase 2e).
const friendRequestSchema = z.object({
  actor_id: uuid,
  actor_name: z.string().min(1).nullable().optional(),
});

// friend_accepted: noen godtok venneforespørselen din. Sendes til avsender. (#369)
// actor_name is optional (null) — same render-time fallback as friend_request.
// #2263: `via` says how the friendship came about — 'link' when they used your
// friend link, 'accept' when they accepted your request. The inbox words the
// row from it; rows without it keep the neutral «ble venn med deg».
const friendAcceptedSchema = z.object({
  actor_id: uuid,
  actor_name: z.string().min(1).nullable().optional(),
  via: z.enum(['link', 'accept']).optional(),
});

// player_added: en arrangør la deg til i et spill uten at du meldte deg på
// selv. Mottaker oppfordres til å bekrefte deltakelse. Deeplinker til
// /games/[game_id] — å åpne spillet auto-bekrefter. (#463)
const playerAddedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  added_by_name: z.string().min(1),
});

// game_started: et planlagt spill flippet til aktivt (#502). Fyres til alle
// aktive spillere fra stien som vant status-flippen (cron-sweep, E1-fallback
// eller admin-knappen) — kun in-app, ingen mail (start-øyeblikket er
// tidskritisk på minutt-nivå; blir push-kandidat når #24 bygges). Samme
// slanke payload som game_finished, deeplinker til /games/[game_id].
const gameStartedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
});

// game_moved (#2480): arrangøren (eller en admin) flyttet en planlagt runde til
// ny dag eller tid. Til hver aktive spiller på lista (ikke gjester, ikke den
// som flyttet), fra «Flytt runden» og fra «Rediger». Ett varsel per flytting;
// eldre uleste for samme spill merkes lest når et nytt skrives
// (`notifyGameMoved`). `tee_off_at` er ISO, og kortet formaterer den i
// mottakerens språk og Oslo-tid (#583: ingen prosa fra avsenderens språk).
// `course_changed` sier om bane eller tee også ble endret (bare fra
// «Rediger»); uten den står «Samme bane og tee». `moved_by_name` er nullable
// som de andre navnefeltene. Deeplinker til /games/[game_id].
// #2451: `own_tee_off_at` is the player's own start time when it is not the
// round's tee-off (a later flight), so a moved round sends one varsel, not a
// `tee_time_changed` as well. Optional, like the invite's.
const gameMovedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  tee_off_at: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
  course_changed: z.boolean(),
  moved_by_name: z.string().min(1).nullable(),
  own_tee_off_at: z.string().refine((v) => !Number.isNaN(Date.parse(v))).optional(),
  // #3099: the round's zone (`games.timezone`); absent = a row from before, which is Oslo.
  timezone: z.string().min(1).optional(),
});

// tee_time_changed (#2451): the player's own start time in a scheduled round
// moved because the organiser changed the flights, the teams or the minutes
// between the flights (`teeTimeChanges`). To each player whose time changed,
// not the one who made the change, not guests, not withdrawn players; never
// mail, as `game_moved`. Older unread rows for the same game are marked read
// when a new one is written (`notifyTeeTimeChanged`). `tee_off_at` is the new
// time, ISO; the card formats it (#583). Deeplinks to /games/[game_id].
const teeTimeChangedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  tee_off_at: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
  // #3099: the round's zone (`games.timezone`); absent = a row from before, which is Oslo.
  timezone: z.string().min(1).optional(),
});

// kavalkade_open (#3043): Kavalkaden has opened, and the player has one to open.
// To each player with a finished round in `year` (`listKavalkadePlayerIds`),
// not guests, not deleted accounts, once per player and year (the unique
// index from 0260; sent by the sweep `kavalkade-open`). Only the year: the
// card and the mail build the text, so the payload holds no words in the
// sender's language (#583). Deeplinks to /kavalkade/[year].
const kavalkadeOpenSchema = z.object({
  year: z.number().int(),
});

// One line of what a course proposal changes (#3104), as
// `summarizeCourseChange` gives it. Words come from the catalog (#583).
const gender = z.enum(['mens', 'ladies', 'juniors']);
const teeRatingLine = z.object({
  gender,
  slope: z.number(),
  courseRating: z.number(),
});
const courseChangeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('name'), from: z.string(), to: z.string() }),
  z.object({ kind: z.literal('holeCount'), nineHoles: z.boolean() }),
  z.object({ kind: z.literal('teeAdded'), name: z.string(), ratings: z.array(teeRatingLine) }),
  z.object({ kind: z.literal('teeChanged'), name: z.string(), ratings: z.array(teeRatingLine) }),
  z.object({ kind: z.literal('teeRemoved'), name: z.string() }),
  z.object({
    kind: z.literal('par'),
    hole: z.number().int(),
    gender,
    from: z.number().int(),
    to: z.number().int(),
  }),
  z.object({
    kind: z.literal('index'),
    hole: z.number().int(),
    from: z.number().int(),
    to: z.number().int(),
  }),
]) satisfies z.ZodType<CourseChange>;

// course_change_proposed (#3104 B6): a player sent a change to a course they
// cannot fix themselves. To every admin (not deleted), once per proposal
// (`notifyAdminsOfCourseProposal`). The card has «Godkjenn» and «Avvis»
// (`decideFromInbox`). `changes` are the first SHOWN_CHANGES lines of
// `summarizeCourseChange`, `more_changes` counts the rest. `finished_rounds`
// is the number of finished rounds on the course when the proposal changes
// par or index (those rounds get new points), else 0. `requester_*` is the
// player who proposed it (`requester_name` is scrubbed on deletion, 0253).
// Deeplinks to /admin/courses/[course_id]/edit.
const courseChangeProposedSchema = z.object({
  proposal_id: uuid,
  course_id: uuid,
  course_name: z.string().min(1),
  requester_id: uuid.nullable(),
  requester_name: z.string().min(1).nullable(),
  changes: z.array(courseChangeSchema).max(SHOWN_CHANGES),
  more_changes: z.number().int().nonnegative(),
  finished_rounds: z.number().int().nonnegative(),
});

// course_change_decided (#3104 B6): the admin approved or rejected the
// player's proposal. To the player who proposed it. Deeplinks to
// /opprett-spill?bane=[course_id], a round with the course chosen.
const courseChangeDecidedSchema = z.object({
  course_id: uuid,
  course_name: z.string().min(1),
  course_slug: z.string().min(1),
  outcome: z.enum(['approved', 'rejected']),
});

// auto_start_blocked: cron-sweepen fikk ikke startet spillet på tee-tid
// (#502). Fyres maks én gang per spill til oppretteren, med årsaken fra
// startScheduledGame (incomplete_sides, pending_players, …). `reason` er
// bevisst løst typet — kortet oversetter kjente verdier og har generisk
// fallback, så nye reasons ikke krever schema-endring.
const autoStartBlockedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  reason: z.string().min(1),
});

// achievement_unlocked: spilleren låste opp ≥1 notabelt øyeblikk i en runde
// (#947). Fyres ved spill-avslutning, kun til spilleren selv, og bundlet til
// ÉTT varsel som oppsummerer alle øyeblikkene (`selectNotableMoments`). `moments`
// er aldri tom — fire-helperen sender ikke uten minst ett øyeblikk. Birdie er
// aldri med (for vanlig). Deeplinker til /profile/historikk (badge-veggen).
// `hole_numbers` er hullene øyeblikkene kom på (tre per turkey). De vises ikke;
// de gjør at en runde som avsluttes på nytt, ikke melder dem igjen
// (`lib/games/toldShots.ts`). Eldre varsler har dem ikke.
const achievementUnlockedSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  moments: z
    .array(
      z.object({
        kind: z.enum(['hole_in_one', 'eagle', 'turkey', 'snowman']),
        count: z.number().int().positive(),
        hole_numbers: z.array(z.number().int().min(1).max(18)).min(1).optional(),
      }),
    )
    .min(1),
});

// idea_built: innsenderen av en idé (#984) fikk idéen sin bygd. Fyres når admin
// markerer en `idea_submissions`-rad som bygd. `submission_id` lagres for
// sporbarhet. `summary` er admins linje om hva som ble bygget, og `link` en
// intern sti dit (#2568, regelen bor i `./ideaBuiltInput`). Begge er valgfrie
// så rader skrevet før #2568 fortsatt parses; da er kortet den faste «Vi bygde
// det du foreslo»-teksten uten dyplenke. Tom lenke godtas ikke: action-en
// utelater `link` når admin ikke fylte den ut.
const ideaBuiltSchema = z.object({
  submission_id: uuid,
  summary: z.string().trim().min(1).max(IDEA_BUILT_SUMMARY_MAX).optional(),
  link: z.string().max(IDEA_BUILT_LINK_MAX).refine(isIdeaBuiltLink).optional(),
});

// payment_reminder: arrangøren purrer en spiller som mangler å betale
// startkontingenten (#1049). Fyres manuelt fra betaling-cockpiten
// (remindUnpaidPlayers) — in-app + mail-if-off-app. IKKE status-gatet: kan
// sendes uansett spillstatus (draft/scheduled/active/finished). Deeplinker
// til /games/[game_id] der PaymentInfo viser beløp + betalingsmåte i alle
// statuser (#1068: full boks i scheduled/draft/finished, kompakt
// ubetalt-kun linje i active), så landingen er alltid meningsfull. Payload
// bærer beløp + lenke så kort/mail kan vise dem uten et ekstra oppslag;
// payment_link er nullable (kontingent uten oppgitt lenke er lov).
const paymentReminderSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  entry_fee_kr: z.number().int().nonnegative(),
  payment_link: z.string().min(1).nullable().optional(),
});

// game_cancelled (#2481): the organiser cancelled a scheduled round from its
// delete page («Avlys og si fra»). Fired after the game is deleted, to every
// player on the list except the one who cancels (`cancellationRecipients`).
// No game_id: the game is gone when the row is read, so nothing may try to
// look it up, and the row carries everything the card says. Language-neutral
// (#583): the date is formatted, and a missing organiser name filled, at
// render time. `message` is the organiser's own words, rendered verbatim.
const gameCancelledSchema = z.object({
  game_name: z.string().min(1),
  tee_off_at: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)))
    .nullable(),
  course_name: z.string().min(1).nullable().optional(),
  organizer_name: z.string().min(1).nullable().optional(),
  message: z.string().min(1).max(CANCEL_MESSAGE_MAX).optional(),
  // #3099: the round's zone (`games.timezone`); absent = a row from before, which is Oslo.
  timezone: z.string().min(1).optional(),
});

// friend_achievement (#2800): a player got a gross hole-in-one, albatross or
// eagle, told when the game is finished (`notifyFriendsOfAchievements`). It goes
// to the player's friends and, in a league round, to every league player; never
// to anyone from the same game, so no recipient can open the game (RLS, #1542)
// and the payload carries what the card says. `league_id` is set only on the
// notice to a league player (it links the league). One notice per player per
// recipient per round: `moments` holds every hole, sorted, never empty.
// Language-neutral (#583): a missing player name is filled at render time.
const friendAchievementSchema = z.object({
  game_id: uuid,
  player_id: uuid,
  player_name: z.string().min(1).nullable(),
  course_name: z.string().min(1).nullable(),
  league_id: uuid.nullable(),
  moments: z
    .array(
      z.object({
        kind: z.enum(['hole_in_one', 'albatross', 'eagle']),
        hole_number: z.number().int().min(1).max(18),
      }),
    )
    .min(1),
});

// rare_shot_shared (#2894): a player got a gross hole-in-one or albatross,
// told to everyone in Tørny when the game is finished
// (`notifyEveryoneOfRareShots`). Never to the player, anyone from the same
// game, or anyone who gets `friend_achievement` about the same player
// (`rareShotRecipients`). The recipient does not know the player and cannot
// open the game (RLS, #1542), so there is no link into it: the card says it
// all, and the app opens Æreslista. `game_id` is what a round finished again
// knows its told shots by (`lib/games/toldShots.ts`); older notices have none. `player_name` is already the public form («Marte L.»,
// `formatPublicName`); `player_id` is what deleting the account scrubs the
// name by (0253). One notice per player per recipient per round: `moments`
// holds every hole, sorted, never empty. Eagle is never told to everyone.
const rareShotSharedSchema = z.object({
  game_id: uuid.optional(),
  player_id: uuid,
  player_name: z.string().min(1).nullable(),
  course_name: z.string().min(1).nullable(),
  moments: z
    .array(
      z.object({
        kind: z.enum(['hole_in_one', 'albatross']),
        hole_number: z.number().int().min(1).max(18),
      }),
    )
    .min(1),
});

// organizer_evening_status (#2483): the evening before a scheduled round, from
// 18:00 Oslo, the organiser hears how many have confirmed and who has not
// answered. To `games.created_by`, once per round (the claim on
// `games.organizer_evening_notice_sent_at`, sent by the sweep
// `evening-before`). The payload is a picture of that evening: the page it
// links to (/admin/games/[game_id]/i-morgen) always shows the list as it is
// now. `unanswered_names` are first names, at most three
// (`summarizeUnanswered`); `unanswered_more` counts the rest, also those
// without a name, so the payload holds no text in the sender's language
// (#583). `tee_off_at` is ISO, kept for the card and the mail to format.
const organizerEveningStatusSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  tee_off_at: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
  confirmed: z.number().int().nonnegative(),
  total: z.number().int().positive(),
  unanswered_names: z.array(z.string().min(1)),
  unanswered_more: z.number().int().nonnegative(),
});

// player_evening_reminder (#2450): the evening before a scheduled round, from
// 20:00 Oslo, each player on the list hears when, where and with whom. To
// every player not withdrawn, not a guest and not the organiser
// (`playerReminderTargets`), once per round (the claim on
// `games.player_evening_reminder_sent_at`, sent by the sweep `evening-before`).
// `tee_off_at` is the player's own start time (`playerTeeOff`), else the
// round's, ISO; the card formats it on the round's clock (`timezone`).
// `tee_name` is the player's effective tee (`playerTee`). `flight_number` is the
// player's start group, null when the round goes out as one group;
// `flight_mates` are up to three first names of the others in it
// (`summarizeFlightMates`), and `flight_mates_more` counts the rest, nameless
// ones included, so the payload holds no text in the sender's language (#583).
// The first names leave the list when that person deletes the account
// (`scrub_user_mentions`, 0271). Deeplinks to /games/[game_id].
const playerEveningReminderSchema = z.object({
  game_id: uuid,
  game_name: z.string().min(1),
  tee_off_at: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
  timezone: z.string().min(1),
  course_name: z.string().min(1).nullable(),
  tee_name: z.string().min(1).nullable(),
  flight_number: z.number().int().positive().nullable(),
  flight_mates: z.array(z.string().min(1)),
  flight_mates_more: z.number().int().nonnegative(),
});

const schemas = {
  invite: inviteSchema,
  peer_approval_request: peerApprovalRequestSchema,
  scorecard_submitted: scorecardSubmittedSchema,
  scorecard_approved: scorecardApprovedSchema,
  scorecard_rejected: scorecardRejectedSchema,
  scorecard_reopened: scorecardReopenedSchema,
  game_finished: gameFinishedSchema,
  game_reopened: gameReopenedSchema,
  product_update: productUpdateSchema,
  team_invite: teamInviteSchema,
  registration_request: registrationRequestSchema,
  registration_approved: registrationApprovedSchema,
  registration_rejected: registrationRejectedSchema,
  registration_expired: registrationExpiredSchema,
  team_member_withdrew: teamMemberWithdrewSchema,
  deliver_reminder: deliverReminderSchema,
  missing_score_reminder: missingScoreReminderSchema,
  all_scorecards_delivered: allScorecardsDeliveredSchema,
  game_stale_reminder: gameStaleReminderSchema,
  league_round_open: leagueRoundNoticeSchema,
  league_round_closing: leagueRoundNoticeSchema,
  league_marker_request: leagueMarkerRequestSchema,
  league_survey: leagueSurveySchema,
  cup_finished: cupFinishedSchema,
  cup_started: cupStartedSchema,
  cup_signup: cupSignupSchema,
  cup_lineup_revealed: cupLineupRevealedSchema,
  club_join_request: clubJoinRequestSchema,
  club_role_changed: clubRoleChangedSchema,
  friend_request: friendRequestSchema,
  friend_accepted: friendAcceptedSchema,
  player_added: playerAddedSchema,
  game_started: gameStartedSchema,
  game_moved: gameMovedSchema,
  auto_start_blocked: autoStartBlockedSchema,
  achievement_unlocked: achievementUnlockedSchema,
  idea_built: ideaBuiltSchema,
  payment_reminder: paymentReminderSchema,
  game_cancelled: gameCancelledSchema,
  friend_achievement: friendAchievementSchema,
  organizer_evening_status: organizerEveningStatusSchema,
  player_evening_reminder: playerEveningReminderSchema,
  tee_time_changed: teeTimeChangedSchema,
  kavalkade_open: kavalkadeOpenSchema,
  course_change_proposed: courseChangeProposedSchema,
  course_change_decided: courseChangeDecidedSchema,
  rare_shot_shared: rareShotSharedSchema,
} as const;

/**
 * Every kind, from the schema map (which the compiler keeps complete). The
 * CHECK constraint in the newest migration must list exactly these
 * (`kindCheckParity.test.ts`).
 */
export const NOTIFICATION_KINDS = Object.keys(schemas) as NotificationKind[];

export type NotificationPayload<K extends NotificationKind = NotificationKind> =
  z.infer<(typeof schemas)[K]>;

export type ParsedNotification<K extends NotificationKind = NotificationKind> = {
  kind: K;
  payload: NotificationPayload<K>;
};

/**
 * Validér payload mot zod-skjema for gitt kind. Kastes hvis payload
 * mangler felter eller har feil typer — caller skal aldri lagre ugyldig
 * data i `notifications.payload`-JSONB-en (innboks-UI-en stoler på shape-en).
 */
export function parseNotificationPayload<K extends NotificationKind>(
  kind: K,
  raw: unknown,
): ParsedNotification<K> {
  const schema = schemas[kind];
  const payload = schema.parse(raw) as NotificationPayload<K>;
  return { kind, payload };
}
