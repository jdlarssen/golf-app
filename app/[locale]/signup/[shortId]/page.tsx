import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { getServerClient } from '@/lib/supabase/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { inBundle } from '@/lib/games/roundBundle';
import { getGameByShortId } from '@/lib/games/getGameByShortId';
import { readSeatFacts } from '@/lib/games/loadSignupFacts';
import type { SignupRefusal } from '@/lib/games/appRoundInviteView';
import { signupRefusal, type OldRequest } from '@/lib/games/oldRequestAnswer';
import { localizeGameName } from '@/lib/games/autoGameName';
import { getFriendIds } from '@/lib/friends/getFriendIds';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { Card } from '@/components/ui/Card';
import { Banner } from '@/components/ui/Banner';
import { LinkButton } from '@/components/ui/Button';
import { gameModeSupportsTeams } from '@/lib/games/registration';
import { asksOrganiser, signupView, type SignupView } from '@/lib/games/signupOffer';
import { isCupRound, signupClosure } from '@/lib/games/signupClosed';
import { formatOsloDateTimeLocal } from '@/lib/games/gamePayload';
import { formatTeeOffLongDate } from '@/lib/format/teeOff';
import { SeatsLine } from './SeatsLine';
import { isMatchplayMode, countSidePlayers } from '@/lib/games/matchplaySides';
import { pendingRequestView, type PendingRequestRow } from './pendingRequestView';
import { shouldShowTeamInvitePointer } from './teamInvitePointer';
import { AlreadyRegisteredView, RequestSentView } from './RegisteredViews';
import { hasTeamPage } from '@/lib/games/teamPageModel';
import {
  loadInviterTeams,
  resolveCertainTeamInvitation,
} from './team/captainLookup';
import { loadTeamFriendPicker, type TeamFriendPickerData } from '@/lib/games/teamFriendPicker';
import { suggestTeamName } from '@/lib/games/teamName';
import type { GameSeats } from '@/lib/games/seatCapacity';
import { firstName } from '@/lib/firstName';
import { nameInitials } from '@/lib/names/initials';
import { formatDate, formatShortDayMonthLocale, formatTeeOffClockLocale } from '@/lib/i18n/format';
import { OSLO_ZONE, zoneParts } from '@/lib/format/zoneTime';
import {
  isPubliclyViewable,
  signupSourceFromParam,
} from '@/lib/games/publicSignupVisibility';
import { getPublicSignupRoster } from '@/lib/games/getPublicSignupRoster';
import { getPaidPotKr } from '@/lib/games/getPaidPotKr';
import { getGameSocialProof } from '@/lib/games/getGameSocialProof';
import { InvitationCard } from '@/components/games/InvitationCard';
import { PaymentInfo } from '@/components/PaymentInfo';
import { PublicLandingView } from './PublicLandingView';
import { PremiebordCard } from '@/components/PremiebordCard';
import { safeParsePrizes } from '@/lib/games/prizes';
import { readTestLinks } from '@/lib/app/testLinks';
import { RegistrationForm, type MatchplaySideData } from './RegistrationForm';
import { TeamRegistrationForm } from './TeamRegistrationForm';
import { emailMatchPattern } from '@/lib/supabase/emailMatch';
import { OpenInAppButton } from '@/components/app/OpenInAppButton';
import { roundInviteLinkPath } from '@/lib/appLinks/appLinkPaths';
import { appLinkLanding, type AppLinkQuery } from '@/lib/appLinks/openInApp';
import { playerName } from '@/lib/names/playerName';

type Params = Promise<{ shortId: string; locale: string }>;
type SearchParams = Promise<{ src?: string | string[] } & AppLinkQuery>;

export async function generateMetadata({ params }: { params: Params }) {
  const { locale, shortId } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: 'signup' });

  // #1022: for offentlig synlige spill får link-previews spillnavnet og en
  // invitasjon som og:title/description (og:image kommer fra filkonvensjonen
  // opengraph-image.tsx). Fane-tittelen for innloggede beholdes uendret.
  const game = await getGameByShortId(shortId);
  if (game && isPubliclyViewable(game)) {
    const gameName = localizeGameName(
      game.name,
      game.courses?.name ?? null,
      locale as AppLocale,
    );
    return {
      title: t('metaTitle'),
      description: t('public.ogDescription'),
      openGraph: {
        title: gameName,
        description: t('public.ogDescription'),
      },
    };
  }
  return { title: t('metaTitle') };
}

/**
 * Offentlig landing-side for selv-påmelding (#199 chunk 5).
 *
 * URL: `/signup/[shortId]` der shortId er 8-char base32 fra
 * `games.short_id`-kolonnen. Whitelisted i proxy.ts slik at uautentiserte
 * brukere får besøke siden — vi redirecter dem selv til /login med
 * `next=/signup/[shortId]` så de havner tilbake etter OTP-verify.
 *
 * Branch-logikken kjører serverside i prioritetsrekkefølge:
 *   1. Ikke logget inn + offentlig synlig spill (#1022: scheduled + open/
 *      manual_approval + påmelding ikke stengt) → offentlig landingsside med
 *      «Bli med»-CTA inn i login-flyten. Alle andre uinnloggede → redirect
 *      /login med next-param (#559 — en ugyldig lenke skal gate til login,
 *      ikke 404). `?src=`-parameteren (plakat/offentlig side) følger med
 *      next-parameteren rundt OTP-runden for kilde-attribusjon.
 *   2. Ugyldig/manglende short_id → notFound().
 *   3. (#1176) Profil-løse ser siden — påmeldingen (mutasjonen) gater profil,
 *      ikke visningen. Se registerForOpenGame/attach-actionene.
 *   4. Allerede påmeldt (game_players-rad finnes) → "du er med"-melding.
 *   5. Pending request finnes → "venter på godkjenning"-melding, ELLER (#1422)
 *      en peker til lag-siden når raden er kaptein-opprettet (`team_request_id`).
 *   6. game.status er active/finished → "påmelding stengt".
 *   7. registration_mode = 'invite_only' → "krever invitasjon"-melding,
 *      med fallback hvis bruker har pending invitation-rad.
 *   8. Lag-only registration_type → "kommer i neste versjon"-placeholder.
 *   9. registration_mode = 'open' → "Meld meg på"-form.
 *   10. registration_mode = 'manual_approval' → "Be om å bli med"-form.
 */
export default async function PåmeldingPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { shortId } = await params;
  const query = await searchParams;
  const { src } = query;
  const locale = await getLocale();
  const t = await getTranslations('signup');
  const tModes = await getTranslations('modes');

  // #1022: allowlist-validert rå `?src=`-verdi (public|plakat) — beholdes
  // gjennom login-runden og ender som game_players.signup_source ved insert.
  const srcRaw =
    typeof src === 'string' && signupSourceFromParam(src) != null ? src : null;

  const openInAppProps = {
    path: `${roundInviteLinkPath(shortId)}${srcRaw ? `?src=${srcRaw}` : ''}`,
    locale,
    ...appLinkLanding(query),
  };

  // /signup ligger i PUBLIC_PATH_PATTERN (proxy.ts slipper alle gjennom), så
  // vi gater selv her. Spill-oppslaget skjer FØR auth-grenen fordi offentlig
  // synlige spill (#1022) skal rendre landingsside for uinnloggede — men
  // #559-regelen står: uinnloggede med ugyldig ELLER ikke-synlig lenke sendes
  // til /login med next-param, aldri 404.
  const game = await getGameByShortId(shortId);

  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    // Kilde-attribusjon (#1022): validert `?src=` beholdes i next-parameteren
    // så den overlever OTP-runden og når påmeldings-skjemaet.
    const srcSuffix = srcRaw ? `?src=${srcRaw}` : '';

    if (game && isPubliclyViewable(game)) {
      // #1175: roster + innbetalt pott parallelt (to slanke admin-count/-select).
      // getPaidPotKr returnerer kun ETT aggregert tall — per-spiller paid_at
      // forlater aldri serveren mot en uinnlogget besøkende.
      const [roster, potKr] = await Promise.all([
        getPublicSignupRoster(game.id),
        getPaidPotKr(game.id, game.entry_fee_kr),
      ]);
      return (
        <PublicLandingView
          gameName={localizeGameName(
            game.name,
            game.courses?.name ?? null,
            locale,
          )}
          gameMode={game.game_mode}
          modeConfig={game.mode_config}
          courseName={game.courses?.name ?? null}
          teeName={game.tee_box?.name ?? null}
          teeOffAt={game.scheduled_tee_off_at}
          teeOffZone={game.timezone}
          roster={roster}
          joinHref={`/login?next=${encodeURIComponent(`/signup/${shortId}${srcSuffix}`)}`}
          posterHref={`/signup/${shortId}/plakat`}
          entryFeeKr={game.entry_fee_kr}
          paymentLink={game.payment_link}
          potKr={potKr}
          prizes={safeParsePrizes(game.prizes)}
          openInApp={<OpenInAppButton {...openInAppProps} className="mb-4" />}
        />
      );
    }

    // next-param URL-encodes per the proxy.ts auth-gate convention
    // (`?next=${encodeURIComponent(...)}`) so /login round-trips it cleanly.
    redirect({
      href: `/login?next=${encodeURIComponent(`/signup/${shortId}${srcSuffix}`)}`,
      locale,
    });
  }

  if (!game) {
    notFound();
  }
  // #2445: a draft answers like a game that does not exist, for everyone.
  if (game.status === 'draft') {
    notFound();
  }

  // Bruk admin-client for profil/membership-sjekker. Vi er allerede authed
  // og verifisert via auth.getUser() — admin-bypass er bare for å unngå at
  // RLS skygger over rader vi har lov til å se (game_players SELECT er
  // gated på admin/membership; brukeren er ikke nødvendigvis et medlem ennå).
  const admin = getAdminClient();

  // #1176: vi henter fortsatt profil-raden (email brukes i invite_only-sjekken
  // + kaptein-visningen nedenfor), men gater IKKE visningen på
  // profile_completed_at lenger — en profil-løs, invitert spiller skal se hva
  // de er invitert til. Selve påmeldingen (registerForOpenGame / lag-attach)
  // beholder sin egen profil-gate, siden en påmelding eksponerer navnet ditt.
  const { data: profile, error: profileError } = await admin
    .from('users')
    .select('profile_completed_at, email, name')
    .eq('id', user.id)
    .maybeSingle<{ profile_completed_at: string | null; email: string; name: string | null }>();
  // A failed read must surface as the PostgREST error, not as a null TypeError
  // further down (#2224).
  if (profileError) throw profileError;
  if (!profile) throw new Error('[signup] profile row missing for signed-in user');

  const { data: existingPlayer, error: playerError } = await admin
    .from('game_players')
    .select('game_id')
    .eq('game_id', game.id)
    .eq('user_id', user.id)
    .maybeSingle<{ game_id: string }>();
  // #3199: a read that fails is not «not in the round» or «not invited».
  if (playerError) throw playerError;

  // #1422: `team_request_id` skiller en kaptein-opprettet child-rad fra en
  // selv-sendt forespørsel — to helt ulike situasjoner i samme `pending`-status.
  const { data: existingRequest, error: requestError } = await admin
    .from('game_registration_requests')
    .select('id, game_id, user_id, status, decided_by_user_id, team_request_id, is_team_captain, team_name')
    .eq('game_id', game.id)
    .eq('user_id', user.id)
    .maybeSingle<PendingRequestRow & OldRequest & { id: string; team_name: string | null }>();
  if (requestError) throw requestError;

  if (existingPlayer == null && existingRequest) {
    existingRequest.captain_status = await loadCaptainStatus(admin, existingRequest);
  }

  // #442: er brukeren medlem av spillets klubb? Klubb-medlemmer kan melde seg
  // på klubb-spill direkte uansett registration_mode (medlemskap ER
  // invitasjonen). Den autoritative authz-en gjentas i registerForOpenGame.
  let isClubMember = false;
  if (game.group_id) {
    const { data: clubMembership, error: clubError } = await admin
      .from('group_members')
      .select('user_id')
      .eq('group_id', game.group_id)
      .eq('user_id', user.id)
      .maybeSingle<{ user_id: string }>();
    if (clubError) throw clubError;
    isClubMember = clubMembership != null;
  }

  // Har brukeren en ventende invitation-rad (matchende email + game_id)?
  // To grener trenger svaret, så oppslaget kjører for alle påmeldingsmåter:
  //  - invite_only: fallback-melding «du har en invitasjon» i stedet for den
  //    generiske «krever invitasjon».
  //  - lag-skjemaet (#1344): en spiller som allerede er invitert til et lag
  //    får en peker til laget sitt, så de ikke oppretter et duplikat-lag.
  //    Pekeren krever i tillegg et sikkert lag-treff (#1425, under).
  // Ren SELECT via admin-client, ingen sideeffekter; `users.email` er NOT NULL
  // så oppslaget for alle modi gir ingen ny null-flate.
  // #3174: on a cup round with matches an invitation gives no place, and a
  // request can only be declined.
  const setInCup = await inBundle(admin, game.id, game);
  let hasPendingInvitation = false;
  let hasCertainTeamInvitation = false;
  if (profile.email) {
    // #1425: ingen unique på (email, game_id) — både arrangøren og en kaptein
    // kan ha invitert samme e-post. `.maybeSingle()` feilet da med PGRST116 og
    // ga `data = null`, altså ingen peker for nettopp de spillerne som trengte
    // den mest. Vi henter alle åpne og lar pickerne velge, som `team/page.tsx`.
    // #1437: en utløpt invitasjon skal ikke gi lag-peker — samme
    // utløpssemantikk som login-porten (#1348).
    const { data: invitationRows, error: invitationError } = await admin
      .from('invitations')
      .select('id, invited_by')
      .filter('email', 'imatch', emailMatchPattern(profile.email))
      .eq('game_id', game.id)
      .is('accepted_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .returns<{ id: string; invited_by: string }[]>();
    if (invitationError) throw invitationError;
    const openInvitations = invitationRows ?? [];
    hasPendingInvitation = openInvitations.length > 0 && !setInCup;

    // #1425: lag-pekeren krever et SIKKERT lag-treff — inviteren må selv være
    // kaptein i spillet. Er invitasjonen fra arrangøren, vet vi ikke hvilket
    // lag den gjelder, og /team svarer med stopp-skjermen som sender brukeren
    // hit igjen. Solo-spill har ingen kapteiner, så spørringen hoppes over.
    if (openInvitations.length > 0 && game.registration_type !== 'solo') {
      const { data: captainRows } = await admin
        .from('game_registration_requests')
        .select('id, user_id')
        .eq('game_id', game.id)
        .eq('is_team_captain', true)
        .in('status', ['pending', 'approved'])
        .order('created_at', { ascending: false })
        .returns<{ id: string; user_id: string }[]>();
      // #2358: en kaptein som har gitt fra seg bindet, står fortsatt på laget.
      const inviterTeams = await loadInviterTeams(
        admin,
        game.id,
        (captainRows ?? []).map((r) => r.id),
      );
      hasCertainTeamInvitation =
        resolveCertainTeamInvitation(openInvitations, captainRows ?? [], inviterTeams) !=
        null;
    }
  }

  const gameLocked = game.status === 'active' || game.status === 'finished';
  const isAlreadyRegistered = existingPlayer != null;
  // #2840 del 5: after a team signup the page renders again without the form's
  // receipt, so it carries the way to the team page itself.
  const ownTeam = existingRequest && hasTeamPage(existingRequest) ? { name: existingRequest.team_name } : null;
  const requestView = pendingRequestView(existingRequest);
  // #3192: only the organiser can let the player in, so the page shows no form.
  const refusal =
    existingPlayer == null && existingRequest && requestView === 'none'
      ? await signupRefusal(existingRequest, 'signup')
      : null;
  // #2837: a full round asks instead, on the count the seat claim uses.
  const { isFull, seats } = await readSeatFacts(game);

  // #369: er brukeren en akseptert venn av spill-eieren? Brukes til å vise
  // «Meld meg på» i stedet for «Be om å bli med» for manual_approval-spill
  // med let_friends_skip_gate=true. Sjekken hoppes over for andre modi.
  let viewerIsFriend = false;
  if (
    game.registration_mode === 'manual_approval' &&
    game.let_friends_skip_gate === true &&
    game.created_by
  ) {
    const friendIds = await getFriendIds(user.id);
    viewerIsFriend = friendIds.includes(game.created_by);
  }

  // Vennene i lagskjemaet (#362): #2840 bare vennene dine, med dem som alt er
  // i runden og lenken din til «Legg til venn». Hentes bare når lagskjemaet
  // faktisk skal rendres — ellers er det unødige spørringer.
  const willRenderTeamForm =
    (game.registration_type === 'team' || game.registration_type === 'both') &&
    game.registration_mode !== 'invite_only' &&
    !isAlreadyRegistered &&
    !gameLocked &&
    gameModeSupportsTeams(game.game_mode);
  const teamPicker: TeamFriendPickerData | null = willRenderTeamForm
    ? await loadTeamFriendPicker(user.id, game.id)
    : null;
  const teamForm: TeamFormProps | null = teamPicker
    ? {
        picker: teamPicker,
        suggestedName: suggestTeamName(firstName(profile.name) ?? '', locale),
        ownInitials: nameInitials(profile.name),
        meta: teamFormMeta(t, locale as AppLocale, {
          teeOffAt: game.scheduled_tee_off_at,
          teeOffZone: game.timezone,
          courseName: game.courses?.name ?? null,
          seats,
        }),
      }
    : null;

  // #544: side-velger for åpne matchplay-spill. Henter en slank roster
  // (team_number + bruker-navn) slik at velgeren kan vise hvem som allerede
  // er påmeldt per side og beregne ledige plasser.
  let matchplaySideData: MatchplaySideData | null = null;
  if (
    isMatchplayMode(game.game_mode) &&
    !gameLocked &&
    !isAlreadyRegistered &&
    (game.registration_mode === 'open' || isClubMember || viewerIsFriend)
  ) {
    const { data: rosterRows } = await admin
      .from('game_players')
      .select('team_number, withdrawn_at, users!game_players_user_id_fkey(name, nickname)')
      .eq('game_id', game.id)
      .is('withdrawn_at', null);

    type RosterItem = {
      team_number: number | null;
      withdrawn_at: string | null;
      users: { name: string | null; nickname: string | null } | null;
    };

    const rows: RosterItem[] = rosterRows ?? [];
    const teamSize = (game.mode_config as { team_size?: number } | null)?.team_size ?? 1;
    const { side1: side1Count, side2: side2Count } = countSidePlayers(rows);

    const nameOf = (r: RosterItem) => playerName(r.users);

    matchplaySideData = {
      teamSize,
      side1: {
        count: side1Count,
        playerNames: rows
          .filter((r) => r.team_number === 1)
          .map(nameOf)
          .filter((n): n is string => n != null),
      },
      side2: {
        count: side2Count,
        playerNames: rows
          .filter((r) => r.team_number === 2)
          .map(nameOf)
          .filter((n): n is string => n != null),
      },
    };
  }

  // #1193: sosialt bevis over påmeldings-skjemaet — venne-navn for gjensidige
  // venner som er påmeldt, ellers et ekte antall, ingenting ved 0 (ekskludert
  // deg selv). Ett roster- + ett venne-oppslag; navnene resolveres serverside.
  // #1175: hentes parallelt med den innbetalte potten (aggregert count) som
  // ankerlinjen i PaymentInfo nedenfor bruker.
  const [socialProof, potKr] = await Promise.all([
    getGameSocialProof(game.id, user.id),
    getPaidPotKr(game.id, game.entry_fee_kr),
  ]);

  return (
    <AppShell>
      <TopBar backHref="/" back="history" kicker={t('kicker')} />

      <div className="space-y-5">
        <OpenInAppButton {...openInAppProps} />

        {/* #2266: the invitation card is the top of the page; everything
            below it (registered, waiting, closed, the forms) is unchanged. */}
        <InvitationCard
          variant="member"
          gameName={localizeGameName(
            game.name,
            game.courses?.name ?? null,
            locale,
          )}
          gameMode={game.game_mode}
          modeConfig={game.mode_config}
          teeOffAt={game.scheduled_tee_off_at}
          teeOffZone={game.timezone}
          courseName={game.courses?.name ?? null}
          teeName={game.tee_box?.name ?? null}
          socialProof={socialProof}
          expiresLine={null}
        />

        <PaymentInfo
          entryFeeKr={game.entry_fee_kr}
          paymentLink={game.payment_link}
          potKr={potKr}
        />

        {(() => {
          const prizes = safeParsePrizes(game.prizes);
          return prizes.length > 0 ? <PremiebordCard prizes={prizes} /> : null;
        })()}

        <Card>
          {renderBody({
            t,
            tModes,
            game,
            view: signupView({
              game,
              isAlreadyRegistered,
              requestView,
              hasPendingInvitation,
              isClubMember,
              viewerIsFriend,
              isFull,
            }),
            hasCertainTeamInvitation,
            refusal,
            setInCup,
            ownTeam,
            teamForm,
            matchplaySideData,
            src: srcRaw,
            seats,
            locale: locale as AppLocale,
          })}
        </Card>
      </div>
    </AppShell>
  );
}

type TeamFormProps = {
  picker: TeamFriendPickerData;
  suggestedName: string;
  ownInitials: string;
  meta: string | null;
};

type SignupT = ReturnType<typeof getTranslations<'signup'>> extends Promise<infer R> ? R : never;

/**
 * The line under the team name (#2840 del 5): «Ons 19. nov kl. 17:30 ·
 * Byneset North · 8 av 12 plasser». Parts that are not there stay out.
 */
function teamFormMeta(
  t: SignupT,
  locale: AppLocale,
  {
    teeOffAt,
    teeOffZone,
    courseName,
    seats,
  }: {
    teeOffAt: string | null;
    teeOffZone?: string | null;
    courseName: string | null;
    seats: GameSeats | null;
  },
): string | null {
  const parts: string[] = [];
  const d = teeOffAt ? new Date(teeOffAt) : null;
  if (d && !Number.isNaN(d.getTime())) {
    // #3099: the round's clock. `formatShortDayMonthLocale` is Oslo-pinned, so
    // it gets noon UTC of the round's calendar day (the same day in Oslo).
    const zone = teeOffZone || OSLO_ZONE;
    const p = zoneParts(d, zone);
    const roundDay = new Date(Date.UTC(p.year, p.month, p.day, 12));
    const weekday = formatDate(d, locale, { timeZone: zone, weekday: 'short' }).replace(/\.$/, '');
    parts.push(
      t('teamForm.when', {
        weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
        date: formatShortDayMonthLocale(roundDay, locale),
        time: formatTeeOffClockLocale(d, locale, zone),
      }),
    );
  }
  if (courseName) parts.push(courseName);
  if (seats?.kind === 'capped') parts.push(t('teamForm.seats', { held: seats.held, cap: seats.cap }));
  return parts.length > 0 ? parts.join(' · ') : null;
}

function renderBody({
  t,
  tModes,
  game,
  view,
  hasCertainTeamInvitation,
  refusal,
  setInCup,
  ownTeam,
  teamForm,
  matchplaySideData,
  src,
  seats,
  locale,
}: {
  t: SignupT;
  tModes: ReturnType<typeof getTranslations<'modes'>> extends Promise<infer R> ? R : never;
  game: NonNullable<Awaited<ReturnType<typeof getGameByShortId>>>;
  /** Which branch: the rule's one home is `lib/games/signupOffer.ts` (#2748). */
  view: SignupView;
  hasCertainTeamInvitation: boolean;
  /** #3192: why a request or a team from this player is refused; null when it is not. */
  refusal: SignupRefusal | null;
  /** #3174: the players are set in the cup, so the organiser can only decline a request. */
  setInCup: boolean;
  /** Your team in the round when you have a team page (`hasTeamPage`), else null. */
  ownTeam: { name: string | null } | null;
  /** Null when the team form is not rendered (`willRenderTeamForm`). */
  teamForm: TeamFormProps | null;
  matchplaySideData: MatchplaySideData | null;
  src: string | null;
  /** #2482: the seats line over the forms; null without a cap. */
  seats: GameSeats | null;
  locale: AppLocale;
}) {
  const seatsLine = seats?.kind === 'capped' ? <SeatsLine seats={seats} /> : null;
  // #2482: an open round with the waiting list on («Venteliste når det er fullt»).
  const hasWaitlist = game.registration_mode === 'open' && game.waitlist_enabled === true && !isCupRound(game);
  // #3164: for «Hent appen» under the receipts.
  const testLinks = readTestLinks();
  const cupBanner = <Banner tone="info" testId="signups-closed-cup">{t('signupsClosedCupBanner')}</Banner>;
  if (setInCup && (view === 'captain_invited' || view === 'self_request' || view === 'team_awaiting_approval')) return cupBanner;
  if (refusal && asksOrganiser(view)) {
    return (
      <Banner tone="info" testId="signup-refused">
        {t(`errors.${refusal}`)}
      </Banner>
    );
  }
  const lockedBanner = (
    <Banner tone="warning" testId="signup-locked">
      {t('gameLockedBanner', {
        status: game.status === 'active' ? t('gameLockedActive') : t('gameLockedFinished'),
      })}
    </Banner>
  );
  const closure = signupClosure(game);
  // #2482: past the deadline the banner says when the signup closed.
  const closedAt =
    closure?.reason === 'deadline' ? formatTeeOffLongDate(formatOsloDateTimeLocal(closure.at), locale) : null;
  const closedBanner =
    closure?.reason === 'cup' ? (
      cupBanner
    ) : (
      <Banner tone="info" testId={closedAt ? 'signups-closed-deadline' : undefined}>
        {closedAt ? t('signupsClosedDeadlineBanner', { when: closedAt }) : t('signupsClosedBanner')}
      </Banner>
    );
  switch (view) {
    case 'already_registered':
      return (
        <AlreadyRegisteredView
          shortId={game.short_id}
          gameId={game.id}
          team={ownTeam}
          testLinks={testLinks}
        />
      );

    // #1422: en kaptein som har satt deg på laget sitt lager en child-rad med
    // samme `pending`-status som en selv-sendt forespørsel. «Forespørsel sendt»
    // var da en blindvei — svaret ditt (ja eller nei) ligger på lag-siden.
    // #3192: kan ingen svare lenger, står grunnen, som på lagsiden og i appen.
    case 'captain_invited':
      return (
        <div className="space-y-4">
          {game.status !== 'scheduled' ? (
            lockedBanner
          ) : closure ? (
            closedBanner
          ) : (
            <Banner tone="info" testId="captain-invited-pointer">
              {t('captainInvitedBanner')}
            </Banner>
          )}
          <LinkButton href={`/signup/${game.short_id}/team`} full>
            {t('goToTeamButton')}
          </LinkButton>
        </div>
      );

    case 'self_request':
      return (
        <RequestSentView
          shortId={game.short_id}
          withTeam={ownTeam != null}
          testId="request-pending"
          waitlist={hasWaitlist && ownTeam == null}
          testLinks={testLinks}
        />
      );

    // #2061: du har sagt ja til laget, og laget venter på arrangøren. Samme
    // beskjed som en sendt forespørsel — ikke påmeldingsskjemaet igjen.
    case 'team_awaiting_approval':
      return (
        <RequestSentView
          shortId={game.short_id}
          withTeam
          testId="team-awaiting-approval"
          testLinks={testLinks}
        />
      );

    case 'locked':
      return lockedBanner;

    // #543: arrangøren har stengt påmeldingen manuelt — viser en melding uten
    // skjema. Gjelder scheduled spill der arrangøren gjør siste justeringer.
    case 'closed':
      return closedBanner;

    // #442: er du medlem av spillets klubb, kan du melde deg på direkte uansett
    // påmeldingsmåte — også invite_only. Solo-flyt; lag-klubb-spill faller
    // gjennom til lag-logikken under.
    case 'club_member_form':
      return (
        <div className="space-y-4">
          {seatsLine}
          <p className="font-sans text-sm leading-relaxed text-text">
            {t('clubMemberDirectIntro')}
          </p>
          <RegistrationForm
            testLinks={testLinks}
            mode="open"
            shortId={game.short_id}
            sideData={matchplaySideData}
            src={src}
          />
        </div>
      );

    // #369: er du venn av arrangøren og spillet har «Slipp venner direkte inn»
    // aktivert, kan du melde deg på direkte selv om modus er manual_approval.
    case 'friend_form':
      return (
        <div className="space-y-4">
          {seatsLine}
          <p className="font-sans text-sm leading-relaxed text-text">
            {t('friendSkipGateIntro')}
          </p>
          <RegistrationForm
            testLinks={testLinks}
            mode="open"
            shortId={game.short_id}
            sideData={matchplaySideData}
            src={src}
          />
        </div>
      );

    case 'invite_has_invitation':
      return (
        <Banner tone="info">
          {t('inviteHasPendingBanner')}
        </Banner>
      );

    // Lag-spill via invitasjon (#685): invite_only er den private modusen, så en
    // uinvitert kan ikke melde seg på selv — det er meningen. Banneret forklarer
    // hva de skal gjøre (be arrangøren invitere laget). Tidligere var det en
    // stille blindvei uten vei videre; nå får de en knapp tilbake til forsiden.
    case 'invite_team_only':
      return (
        <div className="space-y-4">
          <Banner tone="info">
            {t('inviteTeamOnlyBanner')}
          </Banner>
          <LinkButton href="/" full variant="secondary">
            {t('notFoundButton')}
          </LinkButton>
        </div>
      );

    // Gjør blindveien til en handling (#368): du har lenken, så du kan be
    // arrangøren om plass. Gjenbruker forespørsel-flyten — `requestApproval`
    // godtar nå invite_only. Spillet forblir uoppdagbart i «Finn turneringer».
    case 'invite_request_form':
      return (
        <div className="space-y-4" data-testid="invite-only-banner">
          <p className="font-sans text-sm leading-relaxed text-text">
            {t('inviteNotInvitedIntro')}
          </p>
          <RegistrationForm mode="manual_approval" shortId={game.short_id} testLinks={testLinks} />
        </div>
      );

    case 'team_unsupported_mode':
      return (
        <Banner tone="warning">
          {t('teamUnsupportedModeBanner', {
            mode: tModes(game.game_mode as Parameters<typeof tModes>[0]),
          })}
        </Banner>
      );

    case 'team_form': {
      const teamSize = game.mode_config?.team_size ?? 4;
      if (teamSize < 2) {
        return (
          <Banner tone="warning">
            {t('badTeamSizeBanner')}
          </Banner>
        );
      }
      return (
        <div className="space-y-4">
          {/* #1344: er du allerede invitert til et lag, ligger «Bli med på lag»
              på /team — ikke i skjemaet under. Pekeren står over skjemaet, men
              stenger det ikke: invitasjonen kan være foreldet, og du kan
              legitimt ville stille med eget lag. */}
          {shouldShowTeamInvitePointer({
            typeViewKind: 'team_form',
            hasCertainTeamInvitation,
          }) && (
            <div className="space-y-3">
              <Banner tone="info" testId="team-invite-pointer">
                {t('teamInvitePointerBanner')}
              </Banner>
              <LinkButton
                href={`/signup/${game.short_id}/team`}
                full
                variant="secondary"
              >
                {t('goToTeamButton')}
              </LinkButton>
            </div>
          )}
          {teamForm && (
            <TeamRegistrationForm
              testLinks={testLinks}
              shortId={game.short_id}
              teamSize={teamSize}
              friends={teamForm.picker.friends}
              friendLinkPath={teamForm.picker.friendLinkPath}
              suggestedName={teamForm.suggestedName}
              ownInitials={teamForm.ownInitials}
              meta={teamForm.meta}
            />
          )}
        </div>
      );
    }

    // #2837: alle plassene er tatt. I stedet for «Meld meg på», som bare ville
    // feilet, sender du en forespørsel til arrangøren, som på en runde med
    // godkjenning.
    // #2482: with the waiting list on, the request is a place on the list:
    // the seats line and «Sett meg på ventelista», as the artboard draws it.
    case 'solo_open_full':
      if (hasWaitlist) {
        return (
          <div className="flex flex-col gap-2" data-testid="game-full-waitlist">
            {seatsLine}
            <RegistrationForm mode="manual_approval" shortId={game.short_id} waitlist testLinks={testLinks} />
          </div>
        );
      }
      return (
        <div className="space-y-4">
          {seatsLine}
          <Banner tone="info" testId="game-full-request">
            {t('soloOpenFullBanner')}
          </Banner>
          <RegistrationForm mode="manual_approval" shortId={game.short_id} testLinks={testLinks} />
        </div>
      );

    // registration_type 'solo', eller 'both' på en modus uten lag-konsept.
    case 'solo_open_form':
    case 'solo_manual_form': {
      const mode = view === 'solo_open_form' ? 'open' : 'manual_approval';
      return (
        <div className="space-y-4">
          {seatsLine}
          {/* For matchplay + open mode, sideData drives the side-picker which replaces
              the standard intro text — we skip the generic text in that case. */}
          {!(mode === 'open' && matchplaySideData) && (
            <p className="font-sans text-sm leading-relaxed text-text">
              {mode === 'open'
                ? t('soloOpenIntro')
                : t('soloManualIntro')}
            </p>
          )}
          <RegistrationForm
            testLinks={testLinks}
            mode={mode}
            shortId={game.short_id}
            sideData={mode === 'open' ? matchplaySideData : null}
            src={src}
          />
        </div>
      );
    }
  }
}

/**
 * #2061: a teammate who said yes before the organiser approved the captain has
 * an approved row but no game_players row yet. Only the captain's status tells
 * that apart from a player the organiser removed. Called only when the viewer
 * has no game_players row; other rows need no lookup.
 */
async function loadCaptainStatus(
  admin: ReturnType<typeof getAdminClient>,
  row: PendingRequestRow,
): Promise<PendingRequestRow['status'] | null> {
  if (row.status !== 'approved' || !row.team_request_id) return null;
  const { data: captainRequest } = await admin
    .from('game_registration_requests')
    .select('status')
    .eq('id', row.team_request_id)
    .maybeSingle<{ status: PendingRequestRow['status'] }>();
  return captainRequest?.status ?? null;
}
