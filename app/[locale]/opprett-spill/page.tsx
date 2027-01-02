import { first } from '@/lib/url/searchParams';
import { isUuid } from '@/lib/url/isUuid';
import { Suspense, type ReactNode } from 'react';
import { redirect } from '@/i18n/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { SmartLink } from '@/components/ui/SmartLink';
import { AppShell } from '@/components/ui/AppShell';
import { Banner } from '@/components/ui/Banner';
import { GameWizard } from '@/app/[locale]/admin/games/new/GameWizard';
import { WizardFallback } from '@/app/[locale]/admin/games/new/WizardFallback';
import type { InitialValues } from '@/app/[locale]/admin/games/new/GameForm';
import {
  createGameDraft,
  createAndPublishGame,
} from '@/app/[locale]/admin/games/new/actions';
import { APP_SETUP_ONLY_FORMATS } from '@/lib/formats/formatVisibility';
import { offersRematch } from '@/lib/games/rematch';
import { findForeignGuestIds } from '@/lib/games/guestOwnership';
import { getCreateGamePlayerRoster } from '@/lib/games/getCreateGamePlayerRoster';
import { getServerClient } from '@/lib/supabase/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { getRoleContext } from '@/lib/admin/auth';
import { parseIntent, type Intent } from '@/lib/wizard/intent';
import { prefillPlayerCount } from '@/lib/wizard/playerCount';
import { DRAFT_ID_PARAM, NEW_DRAFT_PARAM } from '@/lib/wizard/draftParams';
import { resolveWizardDeepLink, type WizardDeepLink } from '@/lib/wizard/formatDeepLink';
import { PRESET_INTENT } from '@/lib/seo/arrangePresets';
import {
  getFormatsForIntent,
} from '@/lib/formats/getFormatsForIntent';
import { getOrganiserWizardMountData } from '@/lib/wizard/getWizardMountData';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { defaultTeeOffAt } from '@/lib/games/defaultTeeOff';
import {
  buildRevansjeInitialValues,
  type RevansjeGameRow,
  type RevansjePlayerRow,
} from '@/lib/games/buildRevansjeInitialValues';
import { onlyStandaloneGames } from '@/lib/games/arrangedGames';
import { formatDisplayLabelKey } from '@/lib/games/formatLabel';
import {
  carriedGameName,
  shouldOfferLastRound,
  type LastRoundPerson,
} from '@/lib/wizard/lastRoundOffer';
import { LastRoundCard, type LastRoundOffer } from './LastRoundCard';

// Opprett-spill-ruten for ALLE innloggede brukere (#427 — tidligere bare
// admin/trusted per #198). Gjenbruker GameWizard fra admin-flyten, men kjører
// i AppShell (ikke AdminShell/Sekretariatet) så vanlige brukere aldri ser
// admin-shellen. Validerings-/publiseringsfeil vises av veiviseren selv
// (#1379: server-actionene returnerer feilen som state, ingen redirect hit).
// #2260: veiviseren står som egen skjerm rett på lin-bakgrunnen og eier
// toppen selv (pil, kicker, stripe, tittel). Ingen TopBar, sidetittel, kort
// eller versjonsfot rundt den; bannerne går inn som `notice`.

type SearchParams = Promise<{
  // A round started from a button: `ny=1` asks for a new draft, `utkast=<id>` is it (lib/wizard/draftParams.ts).
  ny?: string | string[];
  utkast?: string | string[];
  // #442: klubb-side kan dyplenke med forhåndsvalgt klubb.
  klubb?: string | string[];
  // #892: Klubbhuset kan dyplenke «… eller en cup» med ?intent=cup.
  intent?: string | string[];
  // #1007: «Revansje?»-knappen på et avsluttet spill dyplenker hit med
  // kilde-spillets id. Serverside-validert i loadRevansjeContext — en
  // param som peker på en ugyldig kilde (ikke deltaker, ikke finished,
  // cup/liga) ignoreres stille og gir en helt vanlig tom veiviser.
  fra?: string | string[];
  // #2446: «Som sist» on step 1 links here with the newest such round:
  // `?sist=<id>&step=5` for «Bruk samme oppsett», `?sist=<id>` for «Endre».
  // The same gate as `?fra=` (loadRevansjeContext); on top of the revansje
  // prefill it brings the tee-off default and the name the round was given.
  // `?fra=` wins when both are set.
  sist?: string | string[];
  // #1023: «Arranger en runde på …» på de offentlige banesidene dyplenker hit
  // med banens id. Serverside-validert i loadBaneCourseId; ugyldig/ukjent id
  // ignoreres stille. `?fra=` vinner når begge er satt (revansje er rikere).
  bane?: string | string[];
  // #2328: «Lag en runde med dette» on /spillformater dyplenker hit med
  // formatet, og antallet når svaret var 2, 3 eller 4. Validert i
  // loadFormatDeepLink; ugyldige verdier ignoreres stille.
  format?: string | string[];
  antall?: string | string[];
  // #2331: «Bruk dette oppsettet» on the guides (/arranger-golfturnering/…)
  // dyplenker hit med målgruppen. Validert i loadWizardDeepLink; beats
  // ?format=, steps aside for ?fra=/?klubb=/?intent=.
  oppsett?: string | string[];
}>;

type RevansjeContext = {
  initialValues: InitialValues;
  initialIntent: Intent;
  sourceName: string;
  // #2446: what «Som sist» reads besides the prefill, from the same read: the
  // card's line and the course the name rule compares against.
  source: {
    courseId: string;
    teeName: string;
    formatKey: string;
    players: LastRoundPerson[];
  };
};

/**
 * #1007 — laster prefill-context for «Revansje?»-knappen. Returnerer `null`
 * (stille ignorert, vanlig tom veiviser) med mindre ALLE gates passerer:
 * spillet finnes, brukeren er en av deltakerne, status er 'finished', og
 * spillet er hverken en cup-match (`tournament_id`), en liga-runde
 * (`league_round_id`) eller et format som bare settes opp i appen. Ingenting
 * bygges før authz-sjekken (ingen data-lekkasje for en gjettet id). En id uten UUID-form (`?fra=abc`, `?sist=abc`) er også
 * en ugyldig kilde: oppslaget ville kastet Postgres `22P02` og veltet hele
 * opprett-døra til feilsiden (#2446, samme vakt som #2244).
 */
async function loadRevansjeContext(
  fraId: string,
  currentUserId: string,
): Promise<RevansjeContext | null> {
  if (!isUuid(fraId)) return null;
  const gwp = await getGameWithPlayers(fraId);
  if (!gwp) return null;

  const isParticipant = gwp.players.some((p) => p.user_id === currentUserId);
  if (!isParticipant) return null;

  const { game } = gwp;
  if (!offersRematch(game)) return null;

  // Slim direct-fetch (à la loadCupContext/admin/games/new/page.tsx) for the
  // few EditGameRow fields NOT carried by the game-${id} cache (hcp_allowance_pct,
  // registration_*, let_friends_skip_gate). Admin client: authz is already
  // settled above (participant + finished + standalone), same doctrine as the
  // cached read.
  const { data: extra, error } = await getAdminClient()
    .from('games')
    .select(
      'hcp_allowance_pct, registration_mode, registration_type, let_friends_skip_gate, evening_reminder',
    )
    .eq('id', fraId)
    .single<{
      hcp_allowance_pct: number;
      registration_mode: 'invite_only' | 'manual_approval' | 'open';
      registration_type: 'solo' | 'team' | 'both';
      let_friends_skip_gate: boolean;
      evening_reminder: boolean;
    }>();
  // Best-effort by design (#1445): revansje-prefill er en bekvemmelighet. Å
  // kaste her ville velte hele opprett-døra fordi ett valgfritt oppslag glapp
  // — brukeren skal få veiviseren, bare uten forhåndsutfylling.
  if (error || !extra) {
    if (error) {
      console.error('[loadRevansjeContext] game-extra lookup failed', error);
    }
    return null;
  }

  const gameRow: RevansjeGameRow = {
    id: game.id,
    name: game.name,
    courses: null,
    status: game.status,
    course_id: game.course_id,
    tee_box_id: game.tee_box_id,
    scheduled_tee_off_at: game.scheduled_tee_off_at,
    hcp_allowance_pct: extra.hcp_allowance_pct,
    require_peer_approval: game.require_peer_approval,
    score_visibility: game.score_visibility,
    side_tournament_enabled: game.side_tournament_enabled,
    side_ld_count: game.side_ld_count,
    side_ctp_count: game.side_ctp_count,
    side_ld_holes: game.side_ld_holes ?? null,
    side_ctp_holes: game.side_ctp_holes ?? null,
    side_disabled_categories: game.side_disabled_categories ?? [],
    game_mode: game.game_mode,
    mode_config: game.mode_config,
    registration_mode: extra.registration_mode,
    registration_type: extra.registration_type,
    let_friends_skip_gate: extra.let_friends_skip_gate,
    // #2450: the rematch keeps «Minn gjengen på runden» as the organiser left it.
    evening_reminder: extra.evening_reminder,
    // #3198: a rematch plays the holes the last one did.
    hole_from: game.hole_from,
    hole_to: game.hole_to,
  };
  // Audit 20.11 (0251): another organiser's guest does not follow into your
  // round. The roster picker leaves the same guests out, and the save refuses
  // them. A failed lookup leaves every guest out.
  const sourceGuestIds = gwp.players.filter((p) => p.users?.is_guest).map((p) => p.user_id);
  let leftOutGuests = new Set<string>();
  if (sourceGuestIds.length > 0) {
    try {
      leftOutGuests = await findForeignGuestIds(currentUserId, sourceGuestIds);
    } catch (lookupError) {
      console.error('[loadRevansjeContext] guest lookup failed', lookupError);
      leftOutGuests = new Set(sourceGuestIds);
    }
  }
  const playerRows: RevansjePlayerRow[] = gwp.players
    .filter((p) => !leftOutGuests.has(p.user_id))
    .map((p) => ({
    user_id: p.user_id,
    team_number: p.team_number,
    flight_number: p.flight_number,
    tee_gender: p.tee_gender,
    // The category is read against the tee the player played from.
    tee_box_id: p.tee_box_id ?? null,
    withdrawn_at: p.withdrawn_at,
  }));

  const initialValues = buildRevansjeInitialValues(gameRow, playerRows);

  // group_id → klubb-arrangement; ellers derivér fra hvilken intent-katalog
  // formatet er synlig i (kompis foretrekkes — matcher #892-presedensen der
  // en eksplisitt signal vinner over gjetting). Cup er aldri et resultat her
  // siden game.tournament_id === null er allerede verifisert over.
  let initialIntent: Intent;
  if (game.group_id !== null) {
    initialIntent = 'klubb';
    initialValues.group_id = game.group_id;
  } else {
    // getFormatsForIntent er unstable_cache-wrappet (24t revalidate) —
    // begge kallene er cache-hits i praksis, samme katalog GameFormBody
    // uansett henter for wizard-en selv.
    const [kompisFormats, klubbFormats] = await Promise.all([
      getFormatsForIntent('kompis'),
      getFormatsForIntent('klubb'),
    ]);
    if (kompisFormats.some((f) => f.slug === game.game_mode)) {
      initialIntent = 'kompis';
    } else if (klubbFormats.some((f) => f.slug === game.game_mode)) {
      initialIntent = 'klubb';
    } else {
      initialIntent = 'solo';
    }
  }

  return {
    initialValues,
    initialIntent,
    sourceName: game.name,
    source: {
      courseId: game.course_id,
      teeName: game.tee_box.name,
      formatKey: formatDisplayLabelKey(game.game_mode, game.mode_config),
      players: gwp.players
        .filter((p) => p.withdrawn_at === null)
        .map((p) => ({ name: p.users?.name ?? null, nickname: p.users?.nickname ?? null })),
    },
  };
}

/**
 * #2446 — the course's name, for the «Som sist» card and the name rule.
 * Courses are world-readable, so the user's client reads it. Best-effort
 * (#1445): `null` when the lookup fails.
 */
async function loadCourseName(
  courseId: string,
  supabase: Awaited<ReturnType<typeof getServerClient>>,
): Promise<string | null> {
  const { data, error } = await supabase
    .from('courses')
    .select('name')
    .eq('id', courseId)
    .maybeSingle<{ name: string }>();
  if (error) console.error('[loadCourseName] course lookup failed', error);
  return data?.name ?? null;
}

/**
 * #2446 — `?sist=<id>` from the «Som sist» card: the revansje prefill behind
 * the same gate, plus the tee-off default and the round's own name unless the
 * wizard wrote it (`carriedGameName`). `null` for an id that fails the gate,
 * and the wizard opens blank, as for `?fra=`.
 */
async function loadSomSistContext(
  sistId: string,
  currentUserId: string,
  supabase: Awaited<ReturnType<typeof getServerClient>>,
  teeOffDefault: string,
): Promise<RevansjeContext | null> {
  const context = await loadRevansjeContext(sistId, currentUserId);
  if (!context) return null;
  console.log('[opprett-spill] som-sist-prefill', sistId);
  const name = carriedGameName(
    context.sourceName,
    await loadCourseName(context.source.courseId, supabase),
  );
  return {
    ...context,
    initialValues: {
      ...context.initialValues,
      scheduled_tee_off_at: teeOffDefault,
      ...(name ? { name } : {}),
    },
  };
}

/**
 * #2446 — the newest finished round you played that is neither a cup match
 * nor a league round, for the «Som sist» card. The query is only a pre-filter
 * through your own client (RLS); `loadRevansjeContext` decides, as it does for
 * «Revansje?». Should the newest fail it, there is no card: we do not try an
 * older round. Best-effort (#1445): any failure is logged and gives no card,
 * never a broken door, and the promise never rejects (the card awaits it).
 */
async function loadLastRound(
  currentUserId: string,
  supabase: Awaited<ReturnType<typeof getServerClient>>,
): Promise<LastRoundOffer | null> {
  try {
    const { data, error } = await onlyStandaloneGames(
      supabase
        .from('games')
        .select('id, game_players!inner(user_id)')
        .eq('game_players.user_id', currentUserId)
        .eq('status', 'finished')
        // #3199: a format the web cannot set up must not hide the round before it.
        .not('game_mode', 'in', `(${[...APP_SETUP_ONLY_FORMATS].join(',')})`),
    )
      // NULLS LAST: Postgres puts NULL first in DESC (#2269).
      .order('ended_at', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle<{ id: string }>();
    if (error || !data) {
      if (error) console.error('[loadLastRound] games lookup failed', error);
      return null;
    }
    const context = await loadRevansjeContext(data.id, currentUserId);
    if (!context) return null;
    const courseName = await loadCourseName(context.source.courseId, supabase);
    if (!courseName) return null;
    return {
      gameId: data.id,
      name: context.sourceName,
      courseName,
      teeName: context.source.teeName,
      formatKey: context.source.formatKey,
      players: context.source.players,
    };
  } catch (error) {
    console.error('[loadLastRound] failed', error);
    return null;
  }
}

/**
 * #1023 — validates the `?bane=` deep-link from the public course pages.
 * Returns the course id when the course exists (RLS: courses are
 * world-readable, so any authed user resolves it), otherwise `null` and the
 * wizard opens empty. A malformed value (not a UUID) makes PostgREST error;
 * that is swallowed into the same silent-ignore path.
 */
async function loadBaneCourseId(
  baneId: string,
  supabase: Awaited<ReturnType<typeof getServerClient>>,
): Promise<string | null> {
  const { data, error } = await supabase
    .from('courses')
    .select('id')
    .eq('id', baneId)
    .maybeSingle<{ id: string }>();
  // Best-effort by design (#1445): samme avveining som revansje-prefillen over
  // — bane-prefill er valgfri, veiviseren åpner tom hvis oppslaget glapp.
  if (error || !data) {
    if (error) {
      console.error('[loadBaneCourseId] course lookup failed', error);
    }
    return null;
  }
  return data.id;
}

/**
 * #2328/#2331 — the suggestion links: `?format=…&antall=…` from the format
 * helper on /spillformater, and `?oppsett=<audience>` from the guides' «Bruk
 * dette oppsettet». Both open step 2 of the Kompis wizard with the format
 * chosen: the format link with the count when it fits, the setup with its team
 * size. Which one wins, and when another prefill source or `?intent=` turns
 * them off, has one home: `resolveWizardDeepLink`.
 */
async function loadWizardDeepLink(sp: Awaited<SearchParams>): Promise<WizardDeepLink | null> {
  const oppsett = first(sp.oppsett);
  const format = first(sp.format);
  if (!oppsett && !format) return null;
  const kompisFormats = await getFormatsForIntent('kompis');
  return resolveWizardDeepLink(
    {
      oppsett,
      format,
      antall: first(sp.antall),
      fra: first(sp.fra),
      klubb: first(sp.klubb),
      intent: first(sp.intent),
    },
    kompisFormats.map((f) => f.slug),
  );
}

/**
 * What a suggestion link seeds in the wizard. `?format=` seeds the format and
 * its count (`null` = without a count). `?oppsett=` seeds the format and the
 * team size, and always opens without a count («Vis alle»), so the count
 * can't filter its format away and step 2 recommends nothing else than the
 * guide does (#2331). `key` remounts the wizard when the link changes.
 */
function deepLinkSeed(deepLink: WizardDeepLink): {
  values: Pick<InitialValues, 'game_mode' | 'team_size'>;
  expectedPlayerCount: number | null;
  key: string;
} {
  if (deepLink.kind === 'preset') {
    return {
      values: { game_mode: deepLink.gameMode, team_size: deepLink.teamSize },
      expectedPlayerCount: null,
      key: `oppsett-${deepLink.audience}`,
    };
  }
  return {
    values: { game_mode: deepLink.gameMode },
    expectedPlayerCount: deepLink.expectedPlayerCount,
    key: `format:${deepLink.gameMode}:${deepLink.expectedPlayerCount ?? ''}`,
  };
}

/**
 * #1007/#2328/#2331/#2446: remount når prefill-kilden endres
 * (useGameFormState leser initialValues kun ved mount — key-remount-fella).
 * «Som sist» får sitt eget prefiks, så revansje og «Som sist» for samme spill
 * gir to monteringer. #2485: `?bane=` er ikke med lenger. Veiviseren velger
 * banen selv fra URL-en (useCourseFromUrl) og fjerner parameteren etterpå, så
 * en nøkkel på den ville montert veiviseren på nytt ved neste steg.
 * The club and the intent are read at mount too, and Next keeps one page for every link here.
 * Only what the address says goes in: a lookup can fail on the way from one step to the next.
 */
function wizardKeyFor({
  draftId,
  fraId,
  sistId,
  seedKey,
  klubb,
  intent,
}: {
  draftId: string | undefined;
  fraId: string | undefined;
  sistId: string | undefined;
  seedKey: string | undefined;
  klubb: string | undefined;
  intent: Intent | undefined;
}): string {
  const source = fraId ?? (sistId ? `sist:${sistId}` : (seedKey ?? 'blank'));
  return [source, klubb, intent, draftId].join('|');
}

/** The same address with a new draft id in the place of `?ny=1`. */
function withNewDraft(sp: Awaited<SearchParams>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    const one = first(value);
    if (one && key !== NEW_DRAFT_PARAM) params.set(key, one);
  }
  params.set(DRAFT_ID_PARAM, crypto.randomUUID());
  return `/opprett-spill?${params}`;
}

/**
 * The count step 2 opens on. #2449: a rematch or «Som sist» opens on the
 * roster's size, not on 4, and only a Kompis round has a count on step 2. The
 * prefill wins over a suggestion link, as it does for the values. #2328/#2331:
 * a suggestion link sends its own count (`null` = the format without a count).
 * `undefined` = the wizard's default 4.
 */
function initialExpectedCount(
  prefill: RevansjeContext | null,
  seed: { expectedPlayerCount: number | null } | null,
  intent: Intent | undefined,
): number | null | undefined {
  if (!prefill) return seed ? seed.expectedPlayerCount : undefined;
  if (intent !== 'kompis') return undefined;
  return prefillPlayerCount({
    rosterSize: prefill.initialValues.players?.length,
    mode: prefill.initialValues.game_mode,
  });
}

export default async function OpprettSpillPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  // Gate FØR vi rendrer noe — enhver innlogget bruker slipper inn (#427).
  const locale = await getLocale();
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect({ href: '/login', locale });
  const currentUserId = user.id;
  // #477: «Solo / Test»-arrangementet vises kun for admin i veiviseren.
  const { isAdmin } = await getRoleContext(supabase);

  const sp = await searchParams;
  // A button that names a round was pressed: the round gets a draft of its own.
  if (first(sp[NEW_DRAFT_PARAM]) && (first(sp.fra) || first(sp.sist))) {
    redirect({ href: withNewDraft(sp), locale });
  }
  const draftParam = first(sp[DRAFT_ID_PARAM]);
  const draftId = draftParam && isUuid(draftParam) ? draftParam : undefined;
  const t = await getTranslations({ locale, namespace: 'wizard' });

  // #2438: a new game gets the same tee-off suggestion as the admin route
  // (#1171): the first upcoming Saturday 09:00 Oslo. Computed once on the
  // server, after the request-time reads above (cookies, searchParams), so
  // cacheComponents never prerenders a frozen date and SSR and client read
  // the same string. Revansje keeps an empty date on purpose (#1007); «Som
  // sist» takes this one (#2446).
  const teeOffDefault = defaultTeeOffAt(new Date());

  // #1007: «Revansje?» — kilde-spillets id fra game-home. Ugyldig/uautorisert
  // param (ikke deltaker, ikke finished, cup/liga) gir `null` og faller
  // stille tilbake til en helt vanlig tom veiviser (ingen feilmelding — det
  // ville lekket informasjon om spillets eksistens til en ikke-deltaker).
  const fraId = first(sp.fra);
  const revansje = fraId
    ? await loadRevansjeContext(fraId, currentUserId)
    : null;
  if (revansje) {
    console.log('[opprett-spill] revansje-prefill', fraId);
  }

  // #2446: «Som sist». `?fra=` wins when both are set.
  const sistId = fraId ? undefined : first(sp.sist);
  const sist = sistId
    ? await loadSomSistContext(sistId, currentUserId, supabase, teeOffDefault)
    : null;
  const prefill = revansje ?? sist;

  // #1023: `?bane=` from the public course pages prefills course_id only
  // (tee box and players use the wizard's own defaults; tee-off gets the
  // #2438 default above). Revansje and «Som sist» win when both params
  // resolve; an invalid bane id falls back silently to a blank wizard.
  const baneParam = first(sp.bane);
  const baneCourseId =
    !prefill && baneParam
      ? await loadBaneCourseId(baneParam, supabase)
      : null;

  const deepLink = await loadWizardDeepLink(sp);
  const seed = deepLink ? deepLinkSeed(deepLink) : null;

  // #892: en eksplisitt ?intent= (f.eks. cup fra Klubbhusets «… eller en cup»)
  // vinner; ellers en ?klubb=-dyplenke gir klubb-intent; revansje-derivert
  // intent er svakest presedens (den er et forslag, ikke et eksplisitt valg)
  // men vinner over "ingen signal i det hele tatt".
  const initialIntent: Intent | undefined =
    // #2328/#2331: both suggestion links open a Kompis round.
    (deepLink ? PRESET_INTENT : undefined) ??
    parseIntent(first(sp.intent)) ??
    (first(sp.klubb) ? 'klubb' : undefined) ??
    prefill?.initialIntent;

  const expectedPlayerCount = initialExpectedCount(prefill, seed, initialIntent);

  // #2446: «Som sist» on a blank start or `?intent=kompis`. The read starts
  // here and the card awaits it inside the wizard's Suspense boundary, so it
  // runs alongside the mount data and the card arrives with the wizard.
  const stepOneLead = shouldOfferLastRound(sp) ? (
    <LastRoundCard
      offer={loadLastRound(currentUserId, supabase)}
      teeOffDefault={teeOffDefault}
    />
  ) : undefined;

  // Bannerne står mellom stripen og tittelen; hvert banner bærer sin egen
  // toppmarg, så et banner som ikke vises, ikke etterlater et hull.
  const notice = (
    <>
      {prefill && (
        <div className="mt-4">
          <Banner tone="info" testId="revansje-banner">
            {t('createDoor.revansjeBanner', { name: prefill.sourceName })}
          </Banner>
        </div>
      )}
      <Suspense fallback={null}>
        <PlayerShortageBanner userId={currentUserId} />
      </Suspense>
    </>
  );

  return (
    <AppShell showVersion={false}>
      <Suspense fallback={<WizardFallback backHref="/" />}>
        <GameFormBody
          defaultGroupId={first(sp.klubb)}
          initialIntent={initialIntent}
          initialValues={
            prefill?.initialValues ?? {
              ...(baneCourseId ? { course_id: baneCourseId } : {}),
              ...seed?.values,
              scheduled_tee_off_at: teeOffDefault,
            }
          }
          initialExpectedPlayerCount={expectedPlayerCount}
          draftId={draftId}
          wizardKey={wizardKeyFor({
            draftId,
            fraId,
            sistId,
            seedKey: seed?.key,
            klubb: first(sp.klubb),
            intent: parseIntent(first(sp.intent)),
          })}
          userId={currentUserId}
          isAdmin={isAdmin}
          notice={notice}
          stepOneLead={stepOneLead}
        />
      </Suspense>
    </AppShell>
  );
}

/**
 * #1794: banneret skal bare stå der når det faktisk ER spillermangel.
 *
 * Terskelen var `< 8`, som ropte «du har bare 7 registrerte spillere» til
 * en arrangør med mer enn nok folk til hvilket som helst format — og som
 * dermed lærte brukeren å overse banneret. Ny terskel: `<= 1`, altså kun når
 * det ikke finnes noen å spille med.
 *
 * #2018: tellingen er den sammenslåtte lista veiviseren under viser —
 * medspillere ∪ venner ∪ klubbmedlemmer (`getCreateGamePlayerRoster`). Før telte
 * banneret bare medspillerne, så en bruker med venner, men uten felles spill,
 * fikk «du har bare 1 registrert spiller» over en velger med alle vennene.
 *
 * `=== 0` er bevisst IKKE terskelen: arrangøren er alltid selv en rad blant
 * medspillerne (users-tabellen), og sammenslåingen tar hen med nøyaktig én gang,
 * så lista har minst ett element. En null-gren ville vært død kode (og var det).
 *
 * Kjent avvik: lista er et supersett av det en ikke-admin faktisk kan velge
 * (`selectablePlayers`: venner/ventende ∪ valgt klubb). Har du tidligere
 * medspillere, men ingen venner, står banneret borte mens kompis-velgeren bare
 * viser deg selv. Steg 4 har sin egen tom-tilstand (`PickerSourceEmptyHint`) for
 * nettopp det — den er picker-kildens problem, dette er rosterets.
 */
async function PlayerShortageBanner({ userId }: { userId: string }) {
  // Samme cachede hjelper, med samme `userId`-streng, som GameFormBody — React
  // `cache` deler rundturene mellom de to Suspense-grensene.
  const { players } = await getCreateGamePlayerRoster(userId);
  if (players.length > 1) return null;
  const t = await getTranslations('wizard');
  // Alltid nøyaktig én (se doc-kommentaren over) — derfor entall, uten
  // bøynings-parametre å regne ut.
  const bannerText = t('createDoor.shortageBannerSome', {
    count: players.length,
    suffix: '',
    plural: '',
  });
  return (
    <div className="mt-4">
      <Banner tone="info" testId="player-shortage-banner">
        {bannerText}{' '}
        {t('createDoor.shortageBannerNote')}{' '}
        <SmartLink href="/profile/venner" className="underline hover:no-underline">
          {t('createDoor.shortageBannerLink')}
        </SmartLink>
        {t('createDoor.shortageBannerSuffix')}
      </Banner>
    </div>
  );
}

async function GameFormBody({
  defaultGroupId,
  initialIntent,
  initialValues,
  wizardKey,
  draftId,
  userId,
  isAdmin,
  notice,
  stepOneLead,
  initialExpectedPlayerCount,
}: {
  defaultGroupId: string | undefined;
  initialIntent: Intent | undefined;
  // #2328: the format deep link's count (`null` = without a count; the
  // #2331 setup always sends `null`). Left out → the wizard's default 4.
  initialExpectedPlayerCount: number | null | undefined;
  // #1007/#1023/#2438: the revansje prefill, or the tee-off default (plus
  // course_id for `?bane=`). This page always sends a value.
  initialValues: InitialValues;
  // #1007: remounts GameWizard when the `?fra=` source changes — useGameFormState
  // only reads initialValues once at mount (key-remount-fella, kjent memory-trap).
  wizardKey: string;
  draftId: string | undefined;
  userId: string;
  isAdmin: boolean;
  notice: ReactNode;
  // #2446: the «Som sist» card, on a blank start only.
  stepOneLead: ReactNode;
}) {
  const {
    courses,
    players,
    clubs,
    friendPlayerIds,
    earlierGuests,
    clubMemberIdsByClub,
    isClubAdmin,
    formatsByIntent,
    formatGuide,
    recentCourses,
    teeOffNow,
  } = await getOrganiserWizardMountData(userId);
  return (
    <GameWizard
      key={wizardKey}
      courses={courses}
      players={players}
      mode={{
        kind: 'create',
        createDraftAction: createGameDraft,
        createAndPublishAction: createAndPublishGame,
      }}
      initialValues={initialValues}
      formatsByIntent={formatsByIntent}
      clubs={clubs}
      defaultGroupId={defaultGroupId}
      // #892/#1007: eksplisitt intent (cup) vinner; en ?klubb=-dyplenke eller
      // revansje-derivert klubb-tilknytning gir klubb-intent så ClubPicker
      // (kun for klubb-intent) viser den forhåndsvalgte klubben (#50-fix).
      initialIntent={initialIntent}
      initialExpectedPlayerCount={initialExpectedPlayerCount}
      friendPlayerIds={friendPlayerIds}
      earlierGuests={earlierGuests}
      clubMemberIdsByClub={clubMemberIdsByClub}
      currentUserId={userId}
      draftId={draftId}
      isAdmin={isAdmin}
      isClubAdmin={isClubAdmin}
      formatGuide={formatGuide}
      recentCourses={recentCourses}
      teeOffNow={teeOffNow}
      backHref="/"
      notice={notice}
      stepOneLead={stepOneLead}
    />
  );
}
