// #2255: reglene bak startbilletten på spillets side i appen.
//
// Ingen regel her er ny. Hver del spør stedet regelen allerede bor:
//
//  - **Felt 2** (LAG, SIDE, FLIGHT eller SPILLERE) følger webbens ordbruk: et
//    lagformat har lag (`modeRequiresTeamNumber`), matchplay har sider (#1880),
//    og flight står bare når runden faktisk er delt i flere flighter.
//  - **DINE SLAG** er tallet hodet på scorekortet viser (`scorecardHandicapPart`,
//    #2262). Før start er ikke banehandicapen frosset ennå, og da regnes den
//    samme vei som frysingen gjør (`playingHandicap`, webbens reserve på
//    spillets side), før den går gjennom samme regel som etter start.
//  - **Stubben** velger mellom de samme grenene, i samme rekkefølge, som
//    `PrimarySection` gjorde før billetten: stengt format, ikke spiller,
//    trukket, utkast, planlagt, avsluttet, og i en aktiv runde
//    `computePrimaryCtaState`.
//
// Ren fil: ingen React, ingen nett. Klokka går via `display.ts` (`wallParts`), som bruker
// `Intl` bare for en runde sin egen sone (#3099); uten sone er det enhetens gettere.
import {
  usesGameHcpAllowance,
  effectiveHcpAllowancePct,
  effectiveHcpMaxStrokes,
} from '../../../../lib/games/hcpAllowance';
import { finishedResultBadge } from '../../../../lib/games/finishedResultBadge';
import { computePrimaryCtaState, type PrimaryCtaState } from '../../../../lib/games/primaryCtaState';
import { isUnknownMixedRoundSetup } from '../../../../lib/games/mixedRound';
import { undoWithdrawOpen } from '../../../../lib/games/softWithdrawRule';
import type { GameStatus } from '../../../../lib/games/status';
import { expectedTeamSize, modeRequiresTeamNumber } from '../../../../lib/games/teamScope';
import { flightIsFreeGrouping } from '../../../../lib/games/flightScope';
import { playerTeeOff } from '../../../../lib/games/flightTeeTimes';
import { hasProfileTeeGenders, ratedTeeGender } from '../../../../lib/games/teeChoice';
import { getRatingForGender, type TeeGender } from '../../../../lib/games/teeRating';
import { revealState, shouldHideNetto, type ScoreVisibility } from '../../../../lib/games/visibility';
import { fromSignedHcp } from '../../../../lib/handicap/sign';
import { playingHandicap } from '../../../../lib/scoring/courseHandicap';
import { cardModeOf, isMatchplayFamily, MODE_LABELS, type GameMode } from '../../../../lib/scoring/modes/types';
import type { BundlePlayer, BundleTeeRatings, GameBundle } from '../data/gameBundle';
import { effectiveTee } from './effectiveTee';
import { MAX_AVATARS } from './flightRoster';
import type { GateReason } from './formatGate';
import { HOME_TEXT, finishedResultText } from './homeCopy';
import { formatClock, formatNameList, usableZone } from './display';
import {
  formatStubDate,
  formatWeekdayDayMonth,
  roundDayDate,
  teeOffProximityLocal,
} from './homeDates';
import { teeOffZoneSuffix } from '../../../../lib/format/zoneTime';
import { nextUnfilledHole } from './primaryCtaState';
import type { StartType } from '../../../../lib/games/startType';
import { gameRange, type RoundHole } from './segmentRound';
import { scorecardHandicapPart } from './scorecardHeader';
import { seatRoundStrokes, type GroupStrokes } from './groupStrokes';
import { ROUND_MATCH_TEXT } from './roundMatchesCopy';
import { TICKET_TEXT, allowancePart, fieldA11y, flightOf, maxStrokesPart, teePart } from './ticketCopy';
import { WHERE_WHEN_TEXT } from './whereWhenCopy';
import { roundHolesLabelKey } from '../../../../lib/games/holeChoice';
import { holeCountForRange } from '../../../../lib/games/holeScope';
import { isFullRound } from '../../../../lib/scoring/holeSegment';
import { strokesForHole } from '../../../../lib/scoring/strokeAllocation';

const SEPARATOR = ' · ';

/** Det felt 2 på billetten viser. */
export type TicketSlot =
  | { kind: 'team'; number: number }
  | { kind: 'side'; number: number }
  /** #3199: the team's name, for a match in a cup. The same name as in the player list. */
  | { kind: 'named'; name: string }
  | { kind: 'flight'; number: number; of: number }
  | { kind: 'players'; count: number };

/** Det billetten trenger av spilleren for å finne hens tee (#3105). */
type TicketViewer = Pick<BundlePlayer, 'teeBoxId' | 'teeBoxName' | 'teeRatings'>;

function isKnownMode(mode: string): mode is GameMode {
  return Object.hasOwn(MODE_LABELS, mode);
}

/**
 * Felt 2. Lag først (lagformat, eller side i matchplay; med navn når cupen eller
 * matchen har det, i samme rekkefølge som spillerlista), så flight når runden
 * er delt i flere flighter, ellers antall spillere. Trukne spillere står ikke
 * på banen og telles ikke, heller ikke som en egen flight.
 */
export function ticketSlot(
  bundle: Pick<GameBundle, 'game' | 'players'>,
  userId: string,
): TicketSlot {
  const mode = bundle.game.gameMode;
  const me = bundle.players.find((p) => p.userId === userId);
  const onCourse = bundle.players.filter((p) => p.withdrawnAt == null);

  if (me?.teamNumber != null && isKnownMode(mode)) {
    if (isMatchplayFamily(mode)) {
      // En side i duellen er 1 eller 2. Alt annet er ikke en side (#1880).
      if (me.teamNumber === 1 || me.teamNumber === 2) {
        const name = (bundle.game.cupTeamNames ?? bundle.game.teamNames)?.[me.teamNumber];
        return name ? { kind: 'named', name } : { kind: 'side', number: me.teamNumber };
      }
    } else {
      const teamSize = expectedTeamSize(bundle.game.modeConfig as { team_size?: number } | null);
      if (modeRequiresTeamNumber(mode, teamSize)) {
        const name = bundle.game.cupTeamNames?.[me.teamNumber];
        return name ? { kind: 'named', name } : { kind: 'team', number: me.teamNumber };
      }
    }
  }

  const flights = new Set(
    onCourse.map((p) => p.flightNumber).filter((n): n is number => n != null),
  );
  if (me?.flightNumber != null && flights.size >= 2) {
    return { kind: 'flight', number: me.flightNumber, of: flights.size };
  }

  return { kind: 'players', count: onCourse.length };
}

/** Etiketten og verdien felt 2 tegner: «Flight» over «2 av 3». */
export function slotField(slot: TicketSlot): { label: string; value: string; isName?: boolean } {
  switch (slot.kind) {
    case 'named':
      return { label: TICKET_TEXT.team, value: slot.name, isName: true };
    case 'team':
      return { label: TICKET_TEXT.team, value: String(slot.number) };
    case 'side':
      return { label: TICKET_TEXT.side, value: String(slot.number) };
    case 'flight':
      return { label: TICKET_TEXT.flight, value: flightOf(slot.number, slot.of) };
    case 'players':
      return { label: TICKET_TEXT.players, value: String(slot.count) };
  }
}

/**
 * Linja i hodet: «Gul tee · Stableford · 85 % handicap». Teen er seerens egen
 * (#3105): en spiller fra rød ser «Rød tee» selv om runden går fra gul. Uten
 * spiller står rundens tee. En match over ni hull sier hvilke (#3198): «Gul tee
 * · Matchplay · Siste ni».
 *
 * Prosenten står bare for formatene som bruker den generelle andelen
 * (`usesGameHcpAllowance`); de andre har sin egen i `mode_config`, og da ville
 * tallet her lyve. En ligaflight med tak får det etter prosenten: «75 %
 * handicap · maks 32 slag» (#2660). Det som mangler, hoppes over.
 */
export function ticketHeaderLine(
  bundle: Pick<GameBundle, 'game' | 'teeBoxName' | 'teeRatings' | 'courseNineHoles'>,
  me?: TicketViewer,
): string {
  const { gameMode, hcpAllowancePct } = bundle.game;
  const maxStrokes = effectiveHcpMaxStrokes(gameMode, bundle.game.hcpMaxStrokes ?? null);
  const teeName = effectiveTee(bundle, me).name;
  // #3174: andelen av handicapet er matchens, så hodet på rundekortet har ingen.
  if (bundle.game.isRoundCard) {
    return [teeName ? teePart(teeName) : null, ROUND_MATCH_TEXT.roundCard].filter(Boolean).join(SEPARATOR);
  }
  return [
    teeName ? teePart(teeName) : null,
    isKnownMode(gameMode) ? MODE_LABELS[gameMode] : null,
    holesPart(bundle),
    hcpAllowancePct != null && usesGameHcpAllowance(gameMode)
      ? allowancePart(hcpAllowancePct)
      : null,
    maxStrokes != null ? maxStrokesPart(maxStrokes) : null,
  ]
    .filter((part): part is string => part != null)
    .join(SEPARATOR);
}

/** Hullene med veiviserens ord, når runden er en av niene. Ellers `null`. */
function holesPart(bundle: Pick<GameBundle, 'game' | 'courseNineHoles'>): string | null {
  const key = roundHolesLabelKey(gameRange(bundle.game), bundle.courseNineHoles === true);
  return key && WHERE_WHEN_TEXT[key];
}

function toTeeBoxRatings(tee: BundleTeeRatings) {
  return {
    slope_mens: tee.slopeMens,
    course_rating_mens: tee.courseRatingMens,
    par_total_mens: tee.parTotalMens,
    slope_ladies: tee.slopeLadies,
    course_rating_ladies: tee.courseRatingLadies,
    par_total_ladies: tee.parTotalLadies,
    slope_juniors: tee.slopeJuniors,
    course_rating_juniors: tee.courseRatingJuniors,
    par_total_juniors: tee.parTotalJuniors,
  };
}

/** «15», eller «+2» for pluss-handicap (lagret negativt), som i Golfbox. */
function handicapValue(value: number): string {
  const { magnitude, isPlus } = fromSignedHcp(value);
  return `${isPlus ? '+' : ''}${magnitude}`;
}

/**
 * DINE SLAG. Fra start er det mitt setes sum fra `groupStrokes` (#3042 K17):
 * summen av slagene på hullene, så tallet stemmer med hullsiden, også i matchspill
 * med forskjell. `null` derfra betyr at motoren ikke kunne svare: «—».
 *
 * Uten sum (`undefined`) står det samme tallet som hodet på scorekortet
 * (#2262). Før start er banehandicapen ikke frosset, og den regnes da fra
 * hcp-indeksen i profilen, teens rating og spillets andel, samme vei som
 * frysingen ved start. Tallet går deretter gjennom samme regel som etter start,
 * så fourball viser 17 og ikke 20 både før og etter tee-off. Går runden ikke over
 * 18 hull, er det slagene som faller på hullene i den (#3198). I en reveal-runde
 * og uten tall: «—».
 */
export function ticketStrokes(opts: {
  bundle: Pick<GameBundle, 'game' | 'teeBoxName' | 'teeRatings' | 'holes'>;
  me: BundlePlayer | undefined;
  /** `users.hcp_index` fra profilen, eller `null` når den ikke er hentet. */
  profileHcpIndex: number | null;
  /** Kortet viser lagets rader (formatet deler én ball), som på scorekortet. */
  teamMode: boolean;
  /** Lagets handicap fra motoren (`teamHandicapFor`), eller `null`. */
  teamHandicap: number | null;
  /** `groupStrokes` for runden, når den viser en sum. */
  group?: GroupStrokes | null;
}): string {
  const { bundle, me } = opts;
  if (!me) return TICKET_TEXT.noValue;
  if (opts.group === null) return TICKET_TEXT.noValue;
  const mine = opts.group?.seats.find((seat) => seat.isMe);
  if (mine) return handicapValue(mine.total);
  // Lagshandicapen finnes først når banehandicapene er frosset ved start.
  // Før det regner motoren de manglende som 0, og laget ville fått 0 slag.
  if (opts.teamMode && me.courseHandicap == null) return TICKET_TEXT.noValue;
  const { game } = bundle;
  const revealActive = shouldHideNetto(
    revealState(game.scoreVisibility as ScoreVisibility, game.status as GameStatus),
  );
  const courseHandicap = me.courseHandicap ?? preStartCourseHandicap(opts);
  const part = scorecardHandicapPart({
    game,
    courseHandicap,
    // Null before the start: the pre-start number is computed, not frozen.
    rawCourseHandicap: me.courseHandicap == null ? null : (me.rawCourseHandicap ?? null),
    teamMode: opts.teamMode,
    teamHandicap: opts.teamHandicap,
    revealActive,
  });
  if (!part) return TICKET_TEXT.noValue;
  if (isFullRound(gameRange(game))) return handicapValue(part.value);
  const own = seatRoundStrokes(bundle, (_holeNumber, strokeIndex) => strokesForHole(part.value, strokeIndex));
  return own ? handicapValue(own.total) : TICKET_TEXT.noValue;
}

function preStartCourseHandicap(opts: {
  bundle: Pick<GameBundle, 'game' | 'teeBoxName' | 'teeRatings'>;
  me: BundlePlayer | undefined;
  profileHcpIndex: number | null;
}): number | null {
  // #3105: spillerens egen tee når hen har en, ellers rundens.
  const { ratings } = effectiveTee(opts.bundle, opts.me);
  if (!ratings || !opts.me || opts.profileHcpIndex == null) return null;
  const tee = toTeeBoxRatings(ratings);
  const teeGender = opts.me.teeGender as TeeGender;
  // #3174: starten klemmer kategorien fra profilen mot teen, så tallet før start gjør det samme.
  const rating = getRatingForGender(tee, hasProfileTeeGenders(opts.bundle.game) ? ratedTeeGender(teeGender, tee) : teeGender);
  if (!rating) return null;
  const { gameMode, hcpAllowancePct, hcpMaxStrokes } = opts.bundle.game;
  return playingHandicap({
    hcpIndex: Number(opts.profileHcpIndex),
    slope: rating.slope,
    courseRating: rating.courseRating,
    par: rating.par,
    // #2210: samme andel frysingen ved start bruker.
    allowancePct: effectiveHcpAllowancePct(gameMode, hcpAllowancePct ?? 100),
    // #2660: og samme tak på slag.
    maxStrokes: effectiveHcpMaxStrokes(gameMode, hcpMaxStrokes ?? null),
  });
}

/**
 * Navnelista ved avatarene: «Du, Marte, Jonas og Kristian». Like mange andre
 * som det står skiver for (`max`; billetten sender `MAX_TICKET_COMPANIONS`),
 * og resten som et tall («og 2 til»): i et klubbspill uten flighter ville en
 * full liste vært over hundre navn.
 */
export function rosterNames(names: readonly string[], max = MAX_AVATARS): string {
  const shown = ['Du', ...names.slice(0, max)];
  const rest = names.length - Math.min(names.length, max);
  if (rest > 0) return `${shown.join(', ')} og ${rest} til`;
  return formatNameList(shown);
}

/**
 * START-feltet: klokkeslettet er verdien («09:30», som i designet), og datoen
 * står under når runden ikke er i dag («Lør 3. okt»). Uten tid: en strek, og
 * «Tid ikke satt» under. Skjermleseren får hele setningen. Uten `zone` er det
 * enhetens lokaltid, som Hjem (`homeDates.ts`). Med `zone` (#3099,
 * `games.timezone`) er klokka og dagen rundens egen, og utenfor Oslo står
 * «lokal tid» under og i setningen. «I dag» regnes fortsatt på telefonens dag.
 */
export function startField(
  iso: string | null,
  now: Date,
  zone?: string | null,
): { value: string; sub: string | null; a11y: string } {
  const clock = formatClock(iso, zone);
  const date = formatStubDate(iso, zone);
  if (!iso || !clock || !date) {
    return {
      value: TICKET_TEXT.noValue,
      sub: HOME_TEXT.noTeeOff,
      a11y: fieldA11y(TICKET_TEXT.start, HOME_TEXT.noTeeOff),
    };
  }
  const today = teeOffProximityLocal(iso, now)?.kind === 'today';
  const suffix = usableZone(zone) ? teeOffZoneSuffix(zone, 'no') : '';
  // Etter kolon midt i setningen: liten forbokstav («Start: lørdag 3. oktober»).
  const day = formatWeekdayDayMonth(roundDayDate(new Date(iso), zone));
  const spoken = `${day.charAt(0).toLowerCase() + day.slice(1)} kl. ${clock}${suffix}`;
  const subParts = [today ? null : date, suffix ? (today ? 'Lokal tid' : 'lokal tid') : null].filter(
    (part): part is string => part != null,
  );
  return {
    value: clock,
    sub: subParts.length > 0 ? subParts.join(' · ') : null,
    a11y: fieldA11y(TICKET_TEXT.start, spoken),
  };
}

/**
 * «Vis på kart»: banenavnet som søk i telefonens kartapp. Banene har ingen
 * koordinater, og et søk trenger ingen ny modul.
 */
export function mapSearchUrl(courseName: string, os: string): string {
  const query = encodeURIComponent(courseName);
  return os === 'ios' ? `https://maps.apple.com/?q=${query}` : `geo:0,0?q=${query}`;
}

/** Minutter ett hull tar i kalenderen: 4 t 30 min for 18 hull, 2 t 15 min for 9. */
const MINUTES_PER_HOLE = 15;

/** Det «Legg til i kalender» fyller inn i systemets ark for ny hendelse. */
export interface CalendarEvent {
  title: string;
  /** Banenavnet, eller `null` når spillet ikke har bane. */
  location: string | null;
  /** ISO-tidspunkt. */
  startDate: string;
  endDate: string;
  /** «Gul tee · Stableford», hodelinja fra billetten. */
  notes: string;
}

/**
 * Hendelsen for «Legg til i kalender», eller `null` når runden ikke har en
 * gyldig tee-off. Da vises ikke knappen: en hendelse uten tid er ikke en
 * hendelse.
 */
export function calendarEvent(
  bundle: Pick<GameBundle, 'game' | 'courseName' | 'courseNineHoles' | 'teeBoxName' | 'teeRatings'>,
  me?: TicketViewer,
): CalendarEvent | null {
  const iso = bundle.game.scheduledTeeOffAt;
  const startMs = iso == null ? Number.NaN : Date.parse(iso);
  if (Number.isNaN(startMs)) return null;
  const minutes = holeCountForRange(bundle.game.holeRange) * MINUTES_PER_HOLE;
  return {
    title: bundle.game.name,
    location: bundle.courseName,
    startDate: new Date(startMs).toISOString(),
    endDate: new Date(startMs + minutes * 60_000).toISOString(),
    notes: ticketHeaderLine(bundle, me),
  };
}

/**
 * #2451: spillerens egen starttid, til linja «Du går ut 09:10 i flight 2.» i
 * venterommet. `flight` der flighten er startgruppen (fri inndeling, best
 * ball), ellers `team` (lagformatene, der to par går ut sammen). Klokka står
 * i rundens egen sone når den har en (#3099), med « lokal tid» etter utenfor
 * Oslo; ellers i enhetens lokaltid, som resten av billetten.
 */
export interface OwnTeeOff {
  clock: string;
  flight: number | null;
  team: number | null;
}

/**
 * Spillerens egen starttid etter den delte regelen (`playerTeeOff`, webbens
 * `lib/games/flightTeeTimes.ts`), eller `null`: ingen tee-off, ingen tid mellom
 * flightene (også en bundel i cachen fra før feltet fantes), én gruppe, eller
 * en spiller uten gruppe.
 */
export function ownTeeOff(bundle: Pick<GameBundle, 'game' | 'players'>, userId: string): OwnTeeOff | null {
  const { game, players } = bundle;
  const me = players.find((p) => p.userId === userId);
  if (!me) return null;
  const gameMode = game.gameMode as GameMode;
  const teamSize = expectedTeamSize(game.modeConfig as { team_size?: number } | null);
  const toRow = (p: BundlePlayer) => ({
    user_id: p.userId,
    flight_number: p.flightNumber,
    team_number: p.teamNumber,
    withdrawn_at: p.withdrawnAt,
  });
  const own = playerTeeOff(
    {
      game_mode: gameMode,
      team_size: teamSize,
      scheduled_tee_off_at: game.scheduledTeeOffAt,
      tee_interval_minutes: game.teeIntervalMinutes ?? null,
      players: players.map(toRow),
    },
    toRow(me),
  );
  const zone = game.timezone;
  const plain = own ? formatClock(own.teeOffAt, zone) : null;
  if (!own || plain === null) return null;
  const clock = `${plain}${usableZone(zone) ? teeOffZoneSuffix(zone, 'no') : ''}`;
  const byFlight = gameMode === 'best_ball' || flightIsFreeGrouping(gameMode, teamSize);
  return { clock, flight: byFlight ? own.group : null, team: byFlight ? null : me.teamNumber };
}

/** Hvilken stubb billetten skal ha. */
export type TicketStub =
  | { kind: 'gated'; reason: GateReason }
  | { kind: 'notPlayer' }
  /** #2752: en avledet kamp i gang. Slagene føres i kampen den er avledet av. */
  | { kind: 'derived'; hostGameId: string; hostName: string | null }
  | { kind: 'withdrawn'; bySelf: boolean; canUndo: boolean }
  /** Trukket fra en cup-kamp før start: bare arrangøren kan angre (#2752, E7). */
  | { kind: 'cupWithdrawn'; bySelf: boolean }
  | { kind: 'draft' }
  /** #2451: `ownTeeOff` er spillerens egen starttid, eller `null` når alle går ut samtidig. */
  | { kind: 'scheduled'; ownTeeOff: OwnTeeOff | null }
  | { kind: 'finished'; result: { text: string; isWin: boolean } | null }
  | {
      kind: 'active';
      state: PrimaryCtaState;
      played: number;
      total: number;
      nextHole: number;
      /** #2752: første halvdel av en delt cup-dag leverer ikke selv, men går hit. */
      bridge?: RoundHole | null;
    }
  /** #3209: et oppsett av Byttelag appen ikke kjenner. Slagene føres ikke her. */
  | { kind: 'unknownSetup' }
  | { kind: 'none' };

/**
 * Stubben, i den rekkefølgen spilleren skal møte grenene. Rekkefølgen er
 * regelen: et stengt format slår alt, og levert slår «Fortsett» (se
 * `computePrimaryCtaState`).
 */
export function ticketStub(opts: {
  /** #2451: spillerens egen starttid (`ownTeeOff`), bare i en planlagt runde. */
  ownTeeOff?: OwnTeeOff | null;
  status: string;
  gate: GateReason | null;
  me: BundlePlayer | undefined;
  /** Hull med slag: mine, eller lagets i formatene som deler kort. */
  filled: readonly number[];
  /** Hullene spillet eier: alle 18, eller segmentets (#2752). */
  holes: readonly number[];
  /** #3174: hullene en lagkamerats levering har låst (`lockedHolesFor`). */
  locked?: ReadonlySet<number>;
  /** Shotgun: «Fortsett på hull N» følger flightens egen start. */
  startType?: StartType;
  /** #2752: broen til hull 10 (`bridgeHole`), ellers `null`. */
  bridge?: RoundHole | null;
  /** #2752: kampen slagene føres i, når spillet er en avledet kamp. */
  host?: { gameId: string; name: string | null } | null;
  /** Stemplene CTA-en regner på: mine, eller lagets når laget deler kort. */
  submittedAt: string | null;
  approvedAt: string | null;
  requirePeerApproval: boolean;
  /** #2712: spillet er en ligaflight (det står «Godkjent», ikke plass eller «Du vant»). */
  leagueFlight?: boolean;
  /** #2752: spillet er en kamp i en cup. */
  cupGame?: boolean;
  /** #2752: formatet, som avgjør om et trekk kan angres. */
  gameMode?: string;
  /** #3174: et rundekort med lagball lar ingen trekke seg underveis. */
  modeConfig?: unknown;
}): TicketStub {
  const { me, status } = opts;
  if (opts.gate !== null) return { kind: 'gated', reason: opts.gate };
  if (!me) return { kind: 'notPlayer' };
  // Foran trukket, som på nettet: en avledet kamp har ingenting å trekke seg fra.
  if (status === 'active' && opts.host) {
    return { kind: 'derived', hostGameId: opts.host.gameId, hostName: opts.host.name };
  }
  if (me.withdrawnAt) {
    const bySelf = me.withdrawnByUserId === me.userId;
    // #2752: før start kan spillet ikke angre trekket, og i en cup er det arrangørens (E7).
    if (opts.cupGame === true && (status === 'scheduled' || status === 'draft')) {
      return { kind: 'cupWithdrawn', bySelf };
    }
    // #2358: bare den som trakk seg selv kan angre. #2752: og bare der spillet lar
    // det angres, ellers er knappen en blindvei.
    return {
      kind: 'withdrawn',
      bySelf,
      canUndo:
        bySelf &&
        undoWithdrawOpen({
          status,
          mode: cardModeOf((opts.gameMode ?? '') as GameMode, opts.modeConfig),
          seat: me.teamNumber,
        }),
    };
  }
  if (status === 'draft') return { kind: 'draft' };
  if (status === 'scheduled') return { kind: 'scheduled', ownTeeOff: opts.ownTeeOff ?? null };
  if (status === 'finished') {
    const summary = me.resultSummary ?? null;
    if (!summary) return { kind: 'finished', result: null };
    const badge = finishedResultBadge(summary, { leagueFlight: opts.leagueFlight ?? false });
    const text = finishedResultText(badge);
    return { kind: 'finished', result: text ? { text, isWin: badge.isWin } : null };
  }
  if (status !== 'active') return { kind: 'none' };

  const { nextHole, nothingLeft } = nextUnfilledHole(opts.filled, opts.holes, opts.startType, opts.locked);
  const state = computePrimaryCtaState({
    strokesCount: opts.filled.length,
    totalHoles: opts.holes.length,
    nothingLeft,
    submittedAt: opts.submittedAt,
    approvedAt: opts.approvedAt,
    requirePeerApproval: opts.requirePeerApproval,
  });
  const enters = state === 'not_started' || state === 'in_progress';
  if (enters && isUnknownMixedRoundSetup(opts.gameMode ?? '', opts.modeConfig)) return { kind: 'unknownSetup' };
  return {
    kind: 'active',
    state,
    played: opts.filled.length,
    total: opts.holes.length,
    nextHole,
    ...(opts.bridge ? { bridge: opts.bridge } : {}),
  };
}
