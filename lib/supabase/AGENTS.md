# lib/supabase — DB-write principles

Client factories live here (`getServerClient`, `getAdminClient`, `getBrowserClient`).
Every write that flows through them must obey the principles below.
Full rationale: `../../docs/bug-prevention.md`. Live-schema reference: `../../docs/schema-ground-truth.md`.
Audit that established these rules: `../../docs/audits/2026-06-17-health-audit.md`.

## Principle #2 — 0-row write = failure, never silence

PostgREST returns `error == null` for an UPDATE/DELETE that matched zero rows.
`#704` peer-approval silently matched 0 rows, reported success, and the game could never be finished.

Use `expectAffected` / `expectOne` from `./affectedRows.ts` after every mutation:

```ts
import { expectOne } from '@/lib/supabase/affectedRows';

const result = await supabase
  .from('game_players')
  .update({ approved_at: now })
  .eq('game_id', gameId)
  .eq('user_id', userId)
  .select('user_id');

const row = expectOne(result, 'approveScorecard'); // throws if 0 or >1 rows affected
```

## Sister of #2 — a short read = failure too: page unbounded reads with `selectAllRows`

PostgREST cuts a SELECT at the project's «Max rows» (1 000 — measured on staging,
`content-range 0-999/1897`) and returns `error == null`. `data` is just shorter.
`#1894`/`#2050`: a 150-player game has ~2 700 score rows, so an unpaged read drops
holes from leaderboards, reminders and mail, and made cup deletion read a played
match as «never played».

A read whose row count grows with players or games (a whole game, a whole cup,
a player's whole history) goes through `selectAllRows` / `selectAllRowsResult`
from `./selectAllRows.ts`. The factory orders on a unique column and applies the
window it is given:

```ts
const scores = await selectAllRows(
  (from, to) =>
    supabase.from('scores').select(SCORES_SELECT).eq('game_id', gameId)
      .order('id').range(from, to).returns<ScoreRow[]>(),
  'loadScores',
);
```

`scoresReadSites.test.ts` holds every `from('scores')` read to this: a new site
either pages or joins its allowlist with a one-line reason why it is bounded.

A build-time read that one Supabase 502/503/504 or fetch failure would fail (#2013) wraps in `withTransientRetry` from `./transientRetry.ts` and passes its signal on with `.abortSignal(signal)` (else Next replays the memoized error) — idempotent reads only, never writes.

## Principle #3 — RLS is the real authz layer; app guards are not enough

A client can call PostgREST directly and bypass every TypeScript guard.
`#670` self-approve and `#671` anon email oracle both exploited this gap.

- Every write path needs a **matching RLS policy**.
- Column-level rules (e.g. a player cannot self-approve or lower their own handicap post-start) require a **trigger** — see `guard_game_players_self_update` (migrations `0103`/`0106`).
- Test each write path against a hostile direct PATCH with the `#440` RLS test rig, not just through the server action.

## Private columns on `users` — e-post and friend code (#2207)

`users.email` and `users.friend_code` are not SELECT-able for `authenticated` or `anon` (column grants, migration 0186), not even on the caller's own row. RLS decides *which rows* a caller sees; the service role fills in the two private fields, and only for:

- **(a) the caller's own row**: `getPrivateUserFields([userId])` (`../users/privateUserFields.ts`), or the verified auth user's `email`;
- **(b) admin surfaces behind `requireAdmin`**: switch that one query to `getAdminClient()` (an admin sees every row anyway, so the gate in the route is the enforcement);
- **(c) server-side mail/notification sends**: `getPrivateUserFields` for the ids your own client's read returned; the value never reaches the browser.

Where a non-admin surface needs to tell people apart, send `maskEmail(...)` (`../users/maskEmail.ts`), never the address.

- A bare `.select()` after `.update()` asks for `select=*` and fails: ask back `id`.
- **A new column on `users` needs its own `grant select (column) on public.users to anon, authenticated`**, or the app cannot see it. `supabase/tests/users_private_columns_test.sql` goes red for a column that is neither granted nor private.
- `userPrivateColumnReads.test.ts` lists every read of the two columns with the client that runs it; a new site joins its allowlist with its class as the reason.
- Match addresses exactly with `.filter('email', 'imatch', emailMatchPattern(x))` (`./emailMatch.ts`), never `.ilike`: there `_` and `%` are wildcards.

## Principle #5 — multi-step creation is atomic or compensated

`#675` cup/liga inserted a parent then children with no rollback, leaving orphan rows on any network blip.

- Wrap multi-insert flows in a **compensating delete** (mirror `startLeagueRoundFlight`) or a single RPC.
- Ensure an `error.tsx` covers the route (`#680`) — never expose Next's raw English 500.

## Typed-client rule (#672)

**Never call `.from()` on an untyped client.** All four factories in this directory are typed as `SupabaseClient<Database>`. A red squiggle on a column name means the live schema disagrees with `database.types.ts` — check the live DB (Supabase MCP or `npm run gen:types`), do not cast it away.

See `../../docs/schema-ground-truth.md` for the authoritative schema snapshot and non-obvious runtime facts (nullable columns, CHECK constraints, trigger guards, RLS policies per actor).

## If you are unsure

Stop and query the live DB before building. The typed client catches column-name drift at compile time; runtime CHECK and RLS gaps are only visible in the live schema. Trust the DB, not your memory or any doc snapshot.

## RLS — hvem ser hvilke scores

> Flyttet ordrett fra CLAUDE.md (#2100).

Strengt håndhevet i Postgres. Spillere ser:
- Sine egne scores
- Alle scores i et aktivt spill de selv er med i: policyen har en gren for både `live` (0121) og `reveal`, og reveal skjuler netto-stillingen i visningen, ikke i RLS (lest fra `pg_policies` på staging 2026-10-04)
- Ingenting av et utkast (`games.status = 'draft'`) de står på: det ser bare arrangøren og global admin (#2445, 0202)
- Alle scores i spill **de selv er med i**, etter `games.status = 'finished'`

⚠️ Merk siste punkt: finished-grenen i `scores select gating per mode` krever
fortsatt deltakelse i DET spillet. Et ferdig spill er altså ikke world-read (#1542).
Flater som med vilje viser resultater til et bredere publikum — cup-sidene
(`getCupSnapshot`), `/spectate/[token]`, og kamp-leaderboardet OG hull-drilldownen
via `getResultReadClient` (#1632, eiervalg B: begge svarer likt), og
resultatbildet (`leaderboard/share-image`) og CSV-eksporten (`leaderboard/export`)
med samme gate som tavla (innlogget + ferdig; delern fra sesjonen, aldri fra URL-en,
#2312) — leser derfor med service-role og holder autorisasjonen på call-site. Det
samme gjør arrangøren som ikke spiller: mens runden pågår, ser hen tavla og
hull-drilldownen via `getResultReadClient` (#2202, eierens valg C). Døra er
`nonPlayerGameDoor` (flaten `board`), og vilkåret er `organiserFollowsLiveBoard`
(`games.created_by` = seeren og `status = 'active'`). Legger du til en slik
flate: gaten i ruta ER håndhevelsen, det finnes ingen RLS bak den.

Et utkast (`games.status = 'draft'`) ser bare arrangøren og global admin, også om du
står på lista (#2445, migrasjon 0202). RLS-laget er lesereglen for `games` og
`is_in_game` (som bærer «game_players select shared game»). Tjenesteklient-dører
spillere når (påmelding, «Finn turneringer», invitasjonskortet ved innlogging,
landingen etter innlogging, kalenderfila, trekk deg) sjekker `status === 'draft'` selv.
Medspiller-avledningen har to hjem som må endres sammen: `is_invite_eligible` i
databasen og `lib/users/getCoPlayerIds.ts` i app-koden. Et utkast gjør bare
arrangøren til medspiller.

Helper functions er `SECURITY DEFINER` for å unngå rekursjons-feller.

## Hvem leser hvilke `users`-rader (0263)

- To leseregler gjelder sammen: «users select own or shared games» (egen rad, global admin, en felles rad i `game_players`) og «users select players of own games» (arrangøren av en runde leser radene til spillerne i den, også når hen ikke spiller selv). Den andre går gjennom `is_player_in_own_game`, som er SECURITY DEFINER så ingen regel-sirkel kan oppstå (0160). Én vei: spillerne leser ikke radene til arrangøren.
- Hvilke kolonner som kan leses, avgjør kolonnerettighetene (0186), ikke reglene: aldri `email`, `friend_code` eller `guest_created_by`.
- Synlig er ikke det samme som medspiller. En regel om hvem som er medspiller eller en kjent konto, spør `getCoPlayerIds` (`lib/users/getCoPlayerIds.ts`), aldri hvor mange rader RLS viser. Spillervelgeren (`getNewGameFormData`), «Inviter på e-post» (`inviteEmailToGameCore`) og idé-mailen til adminene (`submitIdea`) gjør det.
- Fasit: `supabase/tests/users_creator_select_rls_test.sql`.

## Venner — e-postveien og hvem som teller som venn (0252)

- «Legg til venn på e-post» svarer likt for alle adresser. Oppslaget er `friend_request_by_email`, som bare tjenesterollen kaller, og utfallet forlater aldri serveren: `addByEmail` i `lib/friends/friendActionsCore.ts` svarer `requested` uansett, skriver én rad i `invitations` per adresse og sender varselet eller invitasjonen etter at svaret er gitt. Ikke gi en innlogget klient en funksjon som svarer på om en adresse har konto.
- En forespørsel sendt på e-post (`friendships.by_email`) leses av mottakeren. Avsenderen leser den først når den er godtatt (RLS). Serverlesinger med tjenesterollen ser raden, så lister som bygges for avsenderen, spør `isUnansweredEmailRequestFrom` (`lib/friends/friendGraph.ts`).
- Forespørselen og kvitteringsraden i `invitations` skrives i samme kall og samme transaksjon (`friend_request_by_email`): begge lander, eller ingen.
- Invitasjonsraden til en adresse som alt hadde konto, er bare avsenderens kvittering. Den har et merke i `invitation_receipts`, som bare `friend_request_by_email` setter og bare tjenesterollen leser. Verken kodeforespørselen (`opened_at`-stempelet i `sendLoginCode`) eller innloggingen (`afterLogin`) rører en merket rad; begge spør `lib/auth/invitationConsume.ts`, og kan merkene ikke leses, røres ingen rad uten spill. Aldri avgjør dette ut fra noe en innlogget klient kan skrive (en rad, et tidsstempel). Når forespørselen godtas, merkes kvitteringen godtatt, som når en invitert blir med.
- En invitasjon uten spill skrives av serveren eller av global admin. En innlogget spiller skriver bare spillinvitasjoner til egne spill. Ved hver insert fra en brukerøkt setter databasen `created_at` selv og lar `opened_at` og `accepted_at` stå tomme (`guard_invitations_insert`).
- Bare et godkjent vennskap gjør to personer til venner når et roster fylles. Regelen har to hjem som endres sammen: `is_invite_eligible` i databasen og `getInviteEligibleIds` (`getFriendIds`) i app-koden. `lib/friends/inviteEligibilityRule.test.ts` holder dem like.
- `email_is_registered` og `email_is_in_auth_users` kalles bare av tjenesterollen.
- Fasit: `supabase/tests/friend_requests_by_email_test.sql`.

## Klubber — hvem skriver hva (0248)

- `group_members`: rader skrives bare av RPC-ene (`admin_create_club`, `add_club_member_by_email`, `decide_join_request`, `accept_club_invitations`, `set_club_member_role`). De holder medlemstaket, sluttdatoen og rollereglene. Det finnes ingen INSERT- eller UPDATE-policy for innloggede klienter; ikke legg til en.
- En eier-rad slettes bare av en eier eller global admin (`is_group_owner`). TS-speilet er `lib/clubs/memberRemoval.ts`; de to endres sammen.
- `groups`: bare global admin (eller tjenesteklienten bak `requireAdmin`) oppretter klubber og setter `member_cap` og `valid_until`. Triggeren `guard_groups_locked_fields` låser dem, og `short_id`, `created_by`, `created_at`, `id`, for alle andre.
- En klubb med ligaer eller cuper kan ikke slettes (`ON DELETE RESTRICT` på `leagues.group_id` og `tournaments.group_id`). En liga eller cup uten klubb har et bredere publikum, så slett eller flytt dem først.
- Klubben til en liga eller cup (`group_id`) kan ikke endres av en innlogget klient når den først er satt. Triggeren `guard_club_scope_locked` står på begge tabellene; global admin og tjenesteklienten slipper gjennom.
- Fasit: `supabase/tests/club_roles_and_terms_guard_test.sql`.

## Liga og cup — hvem leser hva (0250)

- `leagues.join_code` og `leagues.spectate_token` kan ikke leses med en innlogget klient (kolonnerettigheter, samme grep som `users.email`). Serveren leser dem med tjenesteklienten bak porten til siden som viser dem: `setLeagueJoinLink`, `setLeagueEmbed` og `getLigaSnapshot`. En skriving spør tilbake `id`, aldri kolonnen, og aldri `*`.
- **En ny kolonne på `leagues` trenger sin egen `grant select (kolonne) on public.leagues to anon, authenticated`**, ellers ser ikke appen den. `supabase/tests/league_cup_read_rules_test.sql` blir rød for en kolonne som verken er gitt eller er en av de to.
- En liga (`leagues`) leses av dem som er med i den: deltakerne, den som opprettet den, ligaens klubb og global admin. `league_players` og `league_rounds` følger ligaen (`can_view_league`). Ligasiden (`/liga/[id]`), bli-med-lenken og tavla til klubbsiden leser med tjenesteklienten bak sin egen port, som før.
- En cup (`tournaments`) leses av dem som er med i den: deltakerne, spillerne i en startet kamp, arrangøren, cupens klubb og global admin. `tournament_participants`, `tournament_plans` og `tournament_side_awards` følger cupen (`can_view_tournament`). De lenke-delte sidene (`/cup/[id]`, `/cup/bli-med/[shortId]`) leser med tjenesteklienten bak sin egen port, som før.
- Den som styrer cupen (`can_manage_tournament`), leser rundekortene, spillerne på dem og slagene deres, og fører slag for alle gruppene uten å spille selv (0276). Det gjelder bare rundekort (`is_round_card`), bare spillere som ikke har levert eller trukket seg, og `entered_by` er alltid den som fører. På et hull der laget deler én ball, stopper det når én på laget har levert (0279). Reglene bor i `manages_round_card` og `can_keep_round_card`. Fasit: `supabase/tests/cup_organiser_round_card_test.sql`.
- Kortet bak en celle i ligatabellen åpnes av deltakerne og dem som styrer ligaen (`canOpenLeagueCards` i `lib/league/canViewLeague.ts`). Porten, lenkene på nettsiden og appens liga-rute leser den ene regelen.
- Fasit: `supabase/tests/league_cup_read_rules_test.sql`.

## Runder, egne rader og gjester — hvem skriver hva (0251)

- `games`: arrangøren sletter sin egen runde bare før start (`draft`, `scheduled`). En runde som pågår eller er ferdig, slettes av global admin. Statusen går aldri bakover for en innlogget ikke-admin (`guard_games_status_transition`); gjenåpning er adminens (`reopenGame`).
- `game_players`: arrangøren fjerner en rad bare før start. Etter start trekkes spilleren. Kolonnene systemet skriver (`result_summary`, `signup_source`, `deliver_reminder_sent_at`, og `score_differential` fra 0117) skrives bare med tjenesteklienten. En rad en innlogget klient setter inn, er en ren plass: ingen resultat-, leverings-, trekk- eller betalingskolonner. På egen rad: `tee_gender` er låst etter start, `rejection_reason` kan bare tømmes, `accepted_at` kan ikke tømmes (å skrive den på nytt er lov: appens nye publiseringsforsøk gjør det). Triggeren heter `guard_game_players_system_columns` og står ved siden av `guard_game_players_self_update`. Tidspunktet i `accepted_at` settes av databasen for en innlogget bruker (0282): første bekreftelse får serverens tid, og en senere flytter den ikke. Bare en global admin som skriver en annens rad, velger tidspunktet. En minicup eller et Byttelag (`mixed_round`, 0284) som har startet, har fire spillere på plass 1–4. Da kan ingen rad legges til, slettes eller bytte plass, heller ikke med tjenesteklienten. Et testspill i disse formatene settes derfor inn som `scheduled` og startes etterpå.
- Forespørsler om å bli med beholder hva de gjelder og hvem de gjelder (0278): `id`, `group_id` og `user_id` på `group_join_requests` (`guard_group_join_requests_self_update`), og `id`, `game_id`, `user_id` og `brought_by_user_id` på `game_registration_requests` (`guard_game_registration_requests_self_update`). På egen spillforespørsel endrer spilleren bare `status`. Har spilleren opprettet spillet selv, gjelder arrangørens regel: alt utenom de faste kolonnene, innenfor reglene i 0280 under. Global admin og tjenesteklienten slipper gjennom. Fasit: `supabase/tests/join_request_row_identity_test.sql`.
- En trukket eller avslått forespørsel er avsluttet (0280): raden endres ikke, og ingen forespørsel går tilbake til `pending`. Bare serveren åpner en rad igjen, når søkeren selv ber på nytt. I en klubb gjelder det trukket og avslått, tidligst etter 7 dager (`requestToJoin`). I et spill gjelder det bare en forespørsel spilleren selv har trukket, og som ikke hører til et lag (`requestApproval`). Et avslag i et spill står. Raden sier det, så serverkoden sletter den ikke (`lib/games/turnedDown.ts`); en lagkamerat som selv takket nei, kan byttes ut. De to vaktene over holder statusen. En innlogget sletter ingen forespørsel, fordi tabellene ikke har noen DELETE-policy. Tjenesteklienten slipper gjennom, så serverkode som avgjør en forespørsel, filtrerer på status i selve skrivingen og bruker bare radene skrivingen returnerte. `decide_join_request` låser raden mens den avgjør, så det andre svaret får `already_decided`. `team_request_id` peker på en forespørsel i samme spill (samme vakt). Når en spiller sender en spillforespørsel, setter spilleren bare spillet, seg selv og meldingen. Insert-policyen (0092) krever at statusen er `pending`. Resten skriver `guard_game_registration_requests_self_insert` over. Oppgir en vanlig spiller en vert (`brought_by_user_id`), avviser `guard_brought_guest` raden først (`not_a_guest`). Global admin og tjenesteklienten slipper gjennom. En ny kolonne må plasseres på en av sidene. Fasit: `supabase/tests/join_request_decision_rules_test.sql`.
- `scores`: en ny rad med `client_updated_at` mer enn 5 minutter fram i tid lagres med serverens klokke (`guard_scores_insert_timestamp`). En oppdatering med samme stempel avvises som før (0109).
- `green_pins`: en pinne kommer fra en spiller i en runde som pågår på banen, og hver spiller gir én per hull i vinduet. `saveGreenPin` svarer «takk» på en gjentatt pinne (`23505`).
- `idea_submissions`: en ny idé har tom `status` og `built_at`.
- Gjester: `users.guest_created_by` sier hvem som la inn gjesten (`createGuestUser` krever det). En ikke-admin setter en gjest på en spillerliste bare når hun la inn gjesten selv, gjesten alt står i en runde hun har opprettet, eller gjesten er påmeldt en cup hun styrer (0276). Regelen har ett hjem, SQL-funksjonen `guest_usable_by`. Triggeren `guard_game_players_guest_owner` spør den for innloggede klienter. Serverstiene som skriver gjesterader med tjenesteklienten (`createGameInternal`, `updateGameInternal`, `mayAddExistingUser`) og spillervelgerne spør den gjennom `lib/games/guestOwnership.ts`. En ny sti som tar imot en bruker-id og skriver med tjenesteklienten, må spørre den selv.
- `users.guest_created_by` er ikke lesbar for klienter (ingen kolonnerettighet, som `email`), og skrives bare av tjenesteklienten og global admin (`guard_users_guest_created_by`).
- Fasit: `supabase/tests/round_and_own_row_rules_test.sql`.

## Sluttspill over to runder — hvem leser og skriver (0289)

- `knockouts` og `knockout_balls` leses gjennom `can_view_knockout`: den som laget det, en spiller i en koblet ball som ikke er utkast, og global admin. Slagene i en annen ball åpnes ikke. Skal en side vise dem, leser serveren med tjenesterollen etter at `can_view_knockout` har svart ja, spurt med innloggingen til den som spør. Med tjenesterollen er `auth.uid()` tom, og svaret er nei.
- Ingen innlogget klient skriver til de to tabellene, og det finnes ingen policy for det. `link_knockout_round` og `award_knockout_match` skriver, og bare tjenesterollen kaller dem. Ruta sjekker hvem som spør, før den kaller.
- Koblingen til en ball står i `knockout_balls` og aldri på `games`, for arrangøren kan skrive til sitt eget spill.
- En koblet ball beholder oppsettet sitt. Andelen av handicap er låst for alle (`knockout_allowance_locked`), `mode_config` og `game_mode` for alle innloggede (`knockout_setup_locked`). En lagring som sender dem uendret, går gjennom. En innlogget kan heller ikke slå på `repeat_weekly` eller sette `tournament_id`, `source_game_id` eller `league_round_id` på den (samme ord). Koblingene kan tømmes. `started_at` står fra den er satt. Tee-tiden flyttes fra flyttesiden (`games/[id]/flytt`). Redigeringsskjemaet sender oppsettet uendret (`editedModeConfig`) og kan lagre resten.
- En spiller står i én ball per runde (`knockout_player_twice`), også for tjenesterollen. Den som trekker seg etter at ballen har startet, står fortsatt i den. Skal en spiller flyttes før start, tar du raden ut av den ene ballen før du legger den inn i den andre.
- Lås i samme rekkefølge som `link_knockout_round`: først `knockouts`, så radene i `games` sortert på id. Triggeren `guard_knockout_ball_roster` må hete noe som kommer før `guard_mini_cup_roster` i alfabetet, for den siste låser `games`.
- Fasit: `supabase/tests/knockouts_test.sql`.

## Lagets slag låses når én på laget har levert (0279)

- På et hull der laget deler én ball, tar databasen ikke imot slag for laget når en aktiv makker har levert. Det gjelder vanlig føring, arrangøren og føringslenken. Global admin slipper gjennom, som på et levert kort.
- Låsen gjelder slagene ved vanlig føring. Oppsettet av runden og spillerradene styres fortsatt av den som opprettet runden.
- Regelen er `team_has_delivered`. To restriktive policyer på `scores` og `save_scoring_link_strokes` spør den. Den svarer nei til en som ikke får lese runden.
- `upsert_score_if_newer` kjenner avslaget på policynavnet i feilen, og svarer som om et nyere tall vant. Endrer du navnet på en av de to policyene, må funksjonen endres i samme migrasjon.
- Oppdateringsregelen er en `WITH CHECK`, ikke en `USING`: da sier `guard_scores_self_update` fra om feil klokke først.
- Et levert kort på et lag som deler ball, åpnes av den som opprettet runden, global admin eller serveren (avvisning). Den som opprettet runden, må åpne hele det aktive laget i én `UPDATE` (`sharedCardUserIds`), ellers sier triggeren `guard_shared_card_reopen` nei.
- Hvilke hull som deles, har to hjem som endres sammen: `team_shares_ball_on_hole` i databasen og `modeCollapsesToTeamCard` i `lib/scoring/modes/types.ts`. `lib/scoring/modes/teamBallDbRule.test.ts` holder dem like.
- Fasit: `supabase/tests/team_card_locked_when_one_delivers_test.sql`.

## En cuprunde og matchene på den — serveren starter og flytter (0283)

- En runde og matchene som leser slagene fra den, er en bunt. En innlogget arrangør kan ikke starte et spill i en bunt eller endre side og flight på det med sin egen klient. Serveren gjør det for hele bunten. Global admin slipper gjennom.
- Regelen gjelder rader som står i bunten. Arrangøren bestemmer selv over spillet sitt, også om det skal stå i bunten.
- Skriv derfor `status = 'active'`, `team_number` og `flight_number` i en bunt med tjenesteklienten, etter at ruta har sjekket arrangøren.
- Hvilke spill som er i en bunt, har to hjem som endres sammen: `game_in_bundle` i databasen og `inBundle` i `lib/games/roundBundle.ts`. `lib/games/roundBundleDbRule.test.ts` holder dem like.
- `INSERT` sjekkes ikke: arrangørens egen klient legger inn spillerne når cuprunden opprettes.
- Fasit: `supabase/tests/bundle_start_and_grouping_test.sql`.

## Føringslenken — skriving uten innlogging (0275)

- `scores` har fortsatt ingen policy for `anon`. En gruppe uten konto skriver gjennom `/api/foring/*`, som kaller `save_scoring_link_strokes` med tjenesteklienten. Funksjonen sjekker nøkkel, runde, gruppe, hull og levert kort i samme transaksjon som den skriver.
- `scoring_links.link_key` leses aldri av en klient, og logges aldri. Slå den opp med `find_scoring_link`: et filter i adressen havner i loggene. Bare arrangøren får den, bak `requireCupManager`.
- Lenken leverer kortet bare for gjester (`mayDeliver`). En spiller med konto leverer selv.
- Lenken virker bare så lenge runden er et rundekort (`games.is_round_card`). Slettes cupen, blir en runde med slag stående som vanlig aktivt spill, og ingen kan slå av lenken fra arrangørsiden.
- Lås runden før lenken i hver funksjon som låser begge. Motsatt rekkefølge gir vranglås når en lenke byttes under en lagring.
- Fasit: `supabase/tests/scoring_links_test.sql` og `app/api/foring/foringRoutes.test.ts`.

## Sletting av konto — navnet i andres rader (0253)

- `anonymize_user` vasker `users`-raden og sletter personens egne rader. Navnet står også som tekst i rader som tilhører andre: `notifications.payload` (navnenøklene, påmeldingsmeldingen, fornavnene i arrangørens kveldsstatus), `games.round_report`, `admin_audit_log.actor_name` og andres `kavalkades`. Dem tar `scrub_user_mentions`, som `anonymize_user` kaller før den endrer noe. En `BEFORE DELETE`-trigger på `users` kaller den samme funksjonen, så hard sletting (en konto som aldri har spilt, en gjest) rydder likt. Vipps-nummeret eller betalingslenken (`games.payment_link`, og kopien i varselet `payment_reminder`) følger kontoen som laget runden: `anonymize_user` tømmer begge steder (0290). Slettes en runde, tar triggeren `clear_payment_link_from_reminders` nummeret ut av varslene for den.
- På hard sletting søkes navnet og kallenavnet bare for en konto med fullført profil som ikke er gjest. En konto uten fullført profil søkes likevel på den maskerte adressen, som er det andre så i stedet for et navn. En gjest matches bare på id-en.
- Et kampreferat fjernes når det har fornavnet, etternavnet eller kallenavnet som helt ord, med eller uten genitivs-s.
- En navnenøkkel med id-en ved siden av (`player_id`, `submitter_id`, `actor_id`, påmeldingens `request_id`) matches på id-en. En nøkkel uten id matches på teksten. Legg derfor id-en ved siden av navnet i en ny payload.
- Verdien som skrives er «Slettet bruker», den samme som `users.name` får. Flere navnenøkler er ikke nullbare i skjemaene, og apper som alt er installert leser dem.
- Lista over navnenøkler har to hjem: skjemaene i `lib/notifications/types.ts` og `c_person_keys` i funksjonen. `lib/notifications/personKeysDbScrub.test.ts` blir rød for en ny `*_name`-nøkkel som ikke står i ett av dem. En ny tabell som lagrer et personnavn som tekst, legges til i funksjonen i en ny migrasjon.
- Invitasjonene kontoen sendte (`invitations.invited_by`) slettes. Klubbinvitasjoner blir stående: de er klubbens.
- «Last ned dataene dine» (`lib/profile/exportCore.ts`) leser med tjenesteklienten bare det RLS skjuler for eieren selv (`SERVICE_ROLE_READS`); filteret på bruker-id-en er da den eneste tilgangskontrollen. Vennskap er ikke blant dem: en ubesvart forespørsel sendt på e-post skal ikke stå i fila (0252), så den lesingen går gjennom brukerens egen økt.
- Fasit: `supabase/tests/users_anonymize_mentions_test.sql` og `users_anonymize_fk_coverage_test.sql`.
