import {
  formerTeamRowOwnerIds,
  pickTeamCaptain,
  teamScoreOwnerId,
} from './teamCaptain';
import { strokesForHole } from '@/lib/scoring/strokeAllocation';
import { scrambleHandicapConfig, scrambleTeamHandicapFor } from '@/lib/scoring/teamHandicap';
import {
  alternateShotSideExtras,
  matchStrokeField,
  matchStrokeHandicap,
} from '@/lib/scoring/allocatedStrokes';
import { computeStablefordPoints } from '@/lib/scoring/modes/stableford';
import type { StablefordPointsFn } from '@/lib/scoring/modes/stableford';
import {
  classifyMatchplayHole,
  computeMatchplayRunningStatus,
} from '@/lib/scoring/modes/singlesMatchplay';
import {
  isStablefordFamily,
  isScrambleFamily,
  isAlternateShotMatchplay,
} from '@/lib/scoring/modes/types';
import type { GameMode, ScoringHole } from '@/lib/scoring/modes/types';
import type { GameForHole, PlayerForHole } from './getGameWithPlayers';
import { parForPlayer, type HoleParByGender } from './parDisplay';
import type { TeeGender } from './teeRating';
import { shouldHideNetto, type RevealState } from './visibility';

/**
 * Player som vises i en kolonne på Layout B. `displayName` brukes til
 * footer-totaler («Du: ... · Partner: ...»). `initial` til kolonne-headeren.
 * `courseHandicap` til netto-utregning: handicapet motoren fordeler over SI
 * (etter allowance og brutto-valg, #2218), ikke nødvendigvis det frosne
 * banehandicapet. `isCurrentUser` styrer hvilken kolonne som er leftmost.
 */
export interface ScorecardColumnPlayer {
  userId: string;
  initial: string;
  displayName: string;
  /**
   * Handicapet motoren fordeler over SI for kolonnen (`matchStrokeHandicap`):
   * allowance, brutto-valg, eller forskjellen i en ny singel-match. Bare til
   * `strokesForHole` — vises aldri som «handicap».
   */
  courseHandicap: number;
  isCurrentUser: boolean;
  /**
   * Spillerens `game_players.team_number`. Brukes av Layout B for å gruppere
   * kolonner i 2+2 (fourball) — me's side til venstre, motstander til høyre.
   * Bevart som `number | null` for å være kompatibel med solo-modi der team
   * ikke er meningsfull (null) — selv om Layout B i praksis alltid har et
   * team_number siden modi som krever sider validerer kolonnen ved publish.
   */
  teamNumber: number | null;
  /**
   * #2209: kolonnens tee-sett (`game_players.tee_gender`). Stableford-poengene
   * i cellene og footeren regnes mot DENNE spillerens par, som motoren gjør
   * (`parFor(hole, p.teeGender)`). Foursomes/greensome-sidene bruker
   * sidekapteinens, som motoren (`lib/scoring/modes/types.ts`).
   */
  teeGender: TeeGender;
}

/**
 * Layout-spesifikasjon for scorekort-flaten.
 *
 *  - `variant: 'a'` — single-player tabell (solo-modi + Texas + reveal-fallback).
 *  - `variant: 'b'` — side-om-side (best-ball, par-stableford team, matchplay).
 *
 * `scoreUserIds` styrer hvilke user_ids vi henter scorer for. For Layout A
 * er det én (me eller captain). For Layout B er det me + partner(e) /
 * motstander. I lag-radformatene kommer lagets trukne medlemmer i tillegg
 * (#2067): hullene en kaptein førte før kontoslettingen, ligger på dem, og
 * siden folder dem inn med `foldTeamScoreRows`. Authz-sjekk skjer på
 * call-site (`me ∈ players`), helperen gjør ingen sikkerhetsbeslutninger.
 */
export interface ScorecardLayout {
  variant: 'a' | 'b';
  /** Kolonner som rendres i Layout B. Tom for Layout A. */
  columns: ScorecardColumnPlayer[];
  /** Alle user_ids vi henter scorer for (én for solo/Texas, N for team-modi). */
  scoreUserIds: string[];
  /** Layout A: hvilken userId vi viser scorer for (én kolonne). */
  primaryUserId: string;
  /**
   * Layout A: handicapet brukt til netto-utregning, slik motoren fordeler
   * det over SI (allowance og brutto-valg, #2218). For Texas brukes
   * lag-handicap (sum av medlemmer × pct), ikke individuell. I en ny
   * singel-match er det forskjellen (0 for laveste handicap, revisjonen
   * 20.11). Bare til `strokesForHole` — vises aldri som «handicap».
   *
   * `null` in a minicup (#3199): the strokes belong to each match, so the card
   * shows no net and no strokes given.
   */
  primaryHandicap: number | null;
  /** True for par-stableford (Layout B viser poeng istedenfor netto). */
  isStableford: boolean;
  /** True for matchplay (footer viser match-status istedenfor lag-total). */
  isMatchplay: boolean;
  /**
   * True for fourball matchplay (2v2). Layout B med 4 kolonner: me + partner
   * (samme `team_number`) + 2 motstandere. Footer viser match-status basert
   * på lag-best-netto per side, ikke individuell netto som singles_matchplay.
   *
   * Når true er `isMatchplay` også true — fourball er en variant av matchplay.
   * Konsumenter velger fourball-spesifikk total-utregning via dette flagget
   * uten å bryte singles-matchplay-grenen.
   */
  isFourball: boolean;
  /**
   * True for foursomes matchplay (2v2 alternate-shot). Layout B med 2 kolonner:
   * me's side (kaptein-userId, lex-min) + motstander-siden (kaptein-userId).
   * Hver kolonne representerer ett LAG, ikke én spiller — `displayName` rendres
   * som «Per/Knut» og score-input ruter til kaptein-userId via primaryUserId.
   * `courseHandicap` per kolonne = lagets effective extra-HCP (high side får
   * diff via WHS-formelen, low side får 0).
   *
   * Når true er `isMatchplay` også true — foursomes er en variant av matchplay
   * og bruker singles' 2-kolonne `computeMatchplayRunningStatus`-grenen for
   * match-status. Konsumenter velger foursomes-spesifikk rendering (tee-starter-
   * banner, lag-fokusert display) via dette flagget.
   */
  isFoursomes: boolean;
  /**
   * For Layout B (fourball + foursomes + singles matchplay + best-ball +
   * par-stableford): me sitt `team_number`. Brukes til å skille side 1 (me's
   * lag) fra side 2 (motstander-laget) i match-status-beregningen.
   */
  meTeamNumber: number | null;
}

/**
 * What Layout A shows of the strokes received. A card whose strokes belong to
 * the matches has no net and no strokes given: a round card with a team ball
 * (#3174), and a minicup, where the layout has no number (#3199). Nor has a
 * hidden round under way.
 */
export function scorecardStrokeView({
  primaryHandicap,
  teamBallCard,
  state,
}: {
  primaryHandicap: ScorecardLayout['primaryHandicap'];
  teamBallCard: boolean;
  state: RevealState;
}): { handicap: number; showNetto: boolean; showStrokesGiven: boolean } {
  const shown = primaryHandicap !== null && !teamBallCard && !shouldHideNetto(state);
  return { handicap: primaryHandicap ?? 0, showNetto: shown, showStrokesGiven: shown };
}

/**
 * Hvem eier lagets delte rader (#2067): det lex-minste AKTIVE medlemmet,
 * `teamScoreOwnerId`, som hull-siden skriver til. Et helt trukket lag faller
 * tilbake på lex-min av alle, som før. `formerOwnerIds` er `formerTeamRowOwnerIds`,
 * som i disse formatene er de trukne: de kan holde hull ført før de ble trukket.
 */
function teamRowOwners(
  teamMembers: readonly PlayerForHole[],
  mode: GameMode,
): {
  ownerId: string;
  formerOwnerIds: string[];
} {
  return {
    ownerId:
      teamScoreOwnerId(teamMembers) ??
      pickTeamCaptain(teamMembers.map((m) => m.user_id)),
    formerOwnerIds: formerTeamRowOwnerIds(teamMembers, mode),
  };
}

interface ColumnFormatter {
  initials(player: PlayerForHole): string;
  displayName(player: PlayerForHole, fallback: string): string;
}

/** A roster row as the engine's team handicaps read it (#2997: with the unrounded value). */
function sidePlayer(p: PlayerForHole): { courseHandicap: number; rawCourseHandicap: number | null } {
  return { courseHandicap: p.course_handicap ?? 0, rawCourseHandicap: p.raw_course_handicap ?? null };
}

/** A side player as `alternateShotSideExtras` reads it: the handicaps, and the id and tee that give the captain's par (#2941). */
function alternateShotPlayer(p: PlayerForHole) {
  return { ...sidePlayer(p), userId: p.user_id, teeGender: p.tee_gender };
}

/**
 * Bestemmer scorekort-layout basert på spillmodus, spillerlista og
 * reveal-state. Ren funksjon (ingen DB-tilgang) — call-site fetcher
 * scorer basert på `layout.scoreUserIds`.
 *
 * Regler:
 *  - Texas scramble: Layout A med lagets rad-eier (lex-min aktive) som primær.
 *    Lag-handicapet kommer fra motorens hjem, `scrambleTeamHandicapFor`, over
 *    hele laget, også et trukket medlem (#2067): NGFs vekting per spiller med
 *    `team_handicap_rule: 'ngf_weighted'` (#3002), ellers prosenten av summen,
 *    der et lag med færre enn `team_size` får samme prosent av snittet (#2569).
 *  - Reveal-active (visibility=reveal + status=active): Layout A med me,
 *    uansett modus. Beholder reveal-prinsippet om å skjule andres data.
 *  - Solo-modi (stableford team_size=1, solo strokeplay): Layout A med me.
 *  - Best-ball, par-stableford (team_size=2): Layout B med me + partner
 *    på samme team_number.
 *  - Matchplay (1v1): Layout B med me + motstander (annet team_number).
 *  - Defensiv fallback: hvis team-modus mangler partner (skal ikke skje
 *    under aktivt spill) → Layout A med me.
 */
export function resolveScorecardLayout(
  game: GameForHole,
  players: PlayerForHole[],
  me: PlayerForHole,
  revealActive: boolean,
  fmt: ColumnFormatter,
  /**
   * #2941: the holes in scope (`holesForRange`), with par per tee. A new
   * match gives the higher par extra strokes over them, as the engine does.
   * Empty (the default) gives no par strokes.
   */
  scopeHoles: readonly ScoringHole[] = [],
): ScorecardLayout {
  const mode = game.game_mode;
  const cfg = game.mode_config;

  if (isScrambleFamily(mode)) {
    const teamMembers = players.filter((p) => p.team_number === me.team_number);
    const { ownerId: captainId, formerOwnerIds } =
      teamMembers.length > 0
        ? teamRowOwners(teamMembers, mode)
        : { ownerId: me.user_id, formerOwnerIds: [] };
    // #2997 (F25): the unrounded course handicaps when the start froze them.
    // #3002 (F23): the game's rule, from the engine's home.
    const teamHandicap = scrambleTeamHandicapFor(
      scrambleHandicapConfig(cfg),
      teamMembers.map(sidePlayer),
    );
    return {
      variant: 'a',
      columns: [],
      scoreUserIds: [...new Set([captainId, ...formerOwnerIds])],
      primaryUserId: captainId,
      primaryHandicap: teamHandicap,
      isStableford: false,
      isMatchplay: false,
      isFourball: false,
      isFoursomes: false,
      meTeamNumber: me.team_number ?? null,
    };
  }

  if (mode === 'patsome') {
    // Patsome er hybrid: hull 1–6 per spiller (4BBB), hull 7–18 én lagball
    // (kaptein-eid, som Texas). Scorekort-oversikten klarer ikke å uttrykke
    // per-segment-handicap i én verdi, så vi viser lagets kort fra kapteinen
    // (lex-min) uten strokes-dotter. De handicap-justerte poengene og hele
    // segment-fordelingen vises på leaderboard (PatsomeView).
    const teamMembers = players.filter((p) => p.team_number === me.team_number);
    const { ownerId: captainId, formerOwnerIds } =
      teamMembers.length > 0
        ? teamRowOwners(teamMembers, mode)
        : { ownerId: me.user_id, formerOwnerIds: [] };
    return {
      variant: 'a',
      columns: [],
      scoreUserIds: [...new Set([captainId, ...formerOwnerIds])],
      primaryUserId: captainId,
      primaryHandicap: 0,
      isStableford: false,
      isMatchplay: false,
      isFourball: false,
      isFoursomes: false,
      meTeamNumber: me.team_number ?? null,
    };
  }

  if (isAlternateShotMatchplay(mode)) {
    // Alternate-shot-familien (foursomes + greensome + chapman) adopterer Texas
    // captain-pattern (én ball per lag, kaptein-userId eier scores-radene) men
    // rendres som 2-kolonne head-to-head matchplay-scorekort. Allowance via
    // WHS-diff-formel: lavlaget får 0 strokes, høylaget får round(|sideDiff| ×
    // allowance_pct / 100) strokes. Side-HCP: foursomes = sum; greensome +
    // chapman = 60/40-blanding (0,6×laveste + 0,4×høyeste).
    const mySidePlayers = players.filter(
      (p) => p.team_number === me.team_number,
    );
    const oppSidePlayers = players.filter(
      (p) => p.team_number !== me.team_number && p.team_number !== null,
    );

    // Defensiv fallback: må ha begge sider med 2 spillere hver. Solo-shell
    // hindrer kræsj hvis draft-state mangler partner/motstander.
    if (mySidePlayers.length !== 2 || oppSidePlayers.length !== 2) {
      return {
        variant: 'a',
        columns: [],
        scoreUserIds: [me.user_id],
        primaryUserId: me.user_id,
        primaryHandicap: me.course_handicap ?? 0,
        isStableford: false,
        isMatchplay: false,
        isFourball: false,
        isFoursomes: false,
        meTeamNumber: me.team_number ?? null,
      };
    }

    // Rad-eieren per side (#2067): lex-min aktive, som hull-siden skriver
    // til. Sidene teller fortsatt et trukket medlem (2-2-sjekken over og
    // side-handicapet under), som scoring-motoren.
    const mySideOwners = teamRowOwners(mySidePlayers, mode);
    const oppSideOwners = teamRowOwners(oppSidePlayers, mode);
    const mySideCaptainId = mySideOwners.ownerId;
    const oppSideCaptainId = oppSideOwners.ownerId;

    // WHS-diff: high side får (sideDiff × allowance_pct/100) som lag-strokes,
    // low side 0. #2218: side-HCP, arrangørens egne lag-slag (greensome
    // `team_strokes_override`, #1441) og allowance kommer fra samme hjem som
    // hull-siden, bundet til motoren med test. Sidene mappes til side 1/2
    // etter team_number, som i motoren.
    // #2941: with each side's captain tee and the holes in scope, for the par strokes.
    const chs = (sidePlayers: PlayerForHole[]) => sidePlayers.map(alternateShotPlayer);
    const meIsSide2 = me.team_number === 2;
    const { side1Extra, side2Extra } = alternateShotSideExtras(
      mode,
      cfg,
      meIsSide2 ? chs(oppSidePlayers) : chs(mySidePlayers),
      meIsSide2 ? chs(mySidePlayers) : chs(oppSidePlayers),
      scopeHoles,
    );
    const mySideExtra = meIsSide2 ? side2Extra : side1Extra;
    const oppSideExtra = meIsSide2 ? side1Extra : side2Extra;

    // Sort each side deterministisk på userId for stabil rendering. Kaptein
    // ender opp først hvis dens userId er lex-min — som er konvensjonen.
    const mySideSorted = [...mySidePlayers].sort((a, b) =>
      a.user_id.localeCompare(b.user_id),
    );
    const oppSideSorted = [...oppSidePlayers].sort((a, b) =>
      a.user_id.localeCompare(b.user_id),
    );

    const mySideDisplay =
      mySideSorted
        .map((p) => fmt.displayName(p, 'Partner'))
        .join('/') || 'Ditt lag';
    const oppSideDisplay =
      oppSideSorted
        .map((p) => fmt.displayName(p, 'Motstander'))
        .join('/') || 'Motstander';

    // Kolonne-initial: bruk kapteinens initialer. Layout B rendrer dette i
    // header-celler — fullt navn vises i footer-totaler.
    const mySideCaptain = mySideSorted.find((p) => p.user_id === mySideCaptainId);
    const oppSideCaptain = oppSideSorted.find(
      (p) => p.user_id === oppSideCaptainId,
    );

    const mySideColumn: ScorecardColumnPlayer = {
      userId: mySideCaptainId,
      initial: mySideCaptain ? fmt.initials(mySideCaptain) : '?',
      displayName: mySideDisplay,
      courseHandicap: mySideExtra,
      isCurrentUser: true,
      teamNumber: me.team_number ?? null,
      teeGender: mySideCaptain?.tee_gender ?? 'mens',
    };
    const oppSideColumn: ScorecardColumnPlayer = {
      userId: oppSideCaptainId,
      initial: oppSideCaptain ? fmt.initials(oppSideCaptain) : '?',
      displayName: oppSideDisplay,
      courseHandicap: oppSideExtra,
      isCurrentUser: false,
      teamNumber: oppSidePlayers[0].team_number,
      teeGender: oppSideCaptain?.tee_gender ?? 'mens',
    };

    return {
      variant: 'b',
      columns: [mySideColumn, oppSideColumn],
      scoreUserIds: [
        ...new Set([
          mySideCaptainId,
          oppSideCaptainId,
          ...mySideOwners.formerOwnerIds,
          ...oppSideOwners.formerOwnerIds,
        ]),
      ],
      primaryUserId: mySideCaptainId,
      primaryHandicap: mySideExtra,
      isStableford: false,
      isMatchplay: true,
      isFourball: false,
      isFoursomes: true,
      meTeamNumber: me.team_number ?? null,
    };
  }

  const isStablefordTeam =
    isStablefordFamily(mode) &&
    (cfg.kind === 'stableford' || cfg.kind === 'modified_stableford') &&
    cfg.team_size === 2;
  const isBestBall = mode === 'best_ball';
  const isMatchplaySingles = mode === 'singles_matchplay';
  const isFourball = mode === 'fourball_matchplay';
  const isMatchplay = isMatchplaySingles || isFourball;
  const isTeamMode = isBestBall || isStablefordTeam || isMatchplay;

  // #2218: the handicap the engine spreads over SI for one player —
  // fourball/round robin allowance, 0 for the gross options, the difference
  // to the lowest on a new singles, four-ball or Round Robin match (audit
  // 2026-11-20, #2997), raw elsewhere.
  // #2941: with each tee and the holes in scope, for a new match's par strokes.
  const matchField = matchStrokeField(
    mode,
    players.map((p) => ({
      teamNumber: p.team_number,
      courseHandicap: p.course_handicap,
      rawCourseHandicap: p.raw_course_handicap ?? null,
      withdrawnAt: p.withdrawn_at,
      teeGender: p.tee_gender,
    })),
    scopeHoles,
  );
  const strokeHandicap = (p: PlayerForHole): number | null =>
    matchStrokeHandicap(
      mode,
      cfg,
      {
        courseHandicap: p.course_handicap,
        rawCourseHandicap: p.raw_course_handicap ?? null,
        teeGender: p.tee_gender,
      },
      matchField,
    );

  if (!isTeamMode || revealActive) {
    return {
      variant: 'a',
      columns: [],
      scoreUserIds: [me.user_id],
      primaryUserId: me.user_id,
      primaryHandicap: strokeHandicap(me),
      isStableford: false,
      isMatchplay: false,
      isFourball: false,
      isFoursomes: false,
      meTeamNumber: me.team_number ?? null,
    };
  }

  // Partner-utvalg per modus:
  //  - Best-ball / par-stableford: alle på samme team_number unntatt me selv
  //  - Singles matchplay: motstander (annet team_number) — 1 spiller
  //  - Fourball matchplay (2v2): partner (samme team_number) + motstanderne
  //    (annet team_number) — totalt 3 spillere ved siden av me. Kolonne-
  //    rekkefølge: me → partner → motstander 1 → motstander 2 slik at lag
  //    1 og lag 2 visuelt grupperes i 2+2-layout.
  let partners: PlayerForHole[];
  if (isFourball) {
    const myPartner = players.filter(
      (p) => p.team_number === me.team_number && p.user_id !== me.user_id,
    );
    const opponents = players
      .filter((p) => p.team_number !== me.team_number)
      .sort((a, b) => a.user_id.localeCompare(b.user_id));
    partners = [...myPartner, ...opponents];
  } else if (isMatchplaySingles) {
    partners = players.filter((p) => p.team_number !== me.team_number);
  } else {
    partners = players.filter(
      (p) => p.team_number === me.team_number && p.user_id !== me.user_id,
    );
  }

  if (partners.length === 0) {
    return {
      variant: 'a',
      columns: [],
      scoreUserIds: [me.user_id],
      primaryUserId: me.user_id,
      primaryHandicap: strokeHandicap(me),
      isStableford: false,
      isMatchplay: false,
      isFourball: false,
      isFoursomes: false,
      meTeamNumber: me.team_number ?? null,
    };
  }

  const meColumn: ScorecardColumnPlayer = {
    userId: me.user_id,
    initial: fmt.initials(me),
    displayName: fmt.displayName(me, 'Du'),
    // Layout B is for formats that have a number.
    courseHandicap: strokeHandicap(me) ?? 0,
    isCurrentUser: true,
    teamNumber: me.team_number ?? null,
    teeGender: me.tee_gender,
  };
  const partnerColumns: ScorecardColumnPlayer[] = partners.map((p) => {
    const fallback = isFourball
      ? p.team_number === me.team_number
        ? 'Partner'
        : 'Motstander'
      : isMatchplaySingles
        ? 'Motstander'
        : 'Partner';
    return {
      userId: p.user_id,
      initial: fmt.initials(p),
      displayName: fmt.displayName(p, fallback),
      courseHandicap: strokeHandicap(p) ?? 0,
      isCurrentUser: false,
      teamNumber: p.team_number ?? null,
      teeGender: p.tee_gender,
    };
  });

  return {
    variant: 'b',
    columns: [meColumn, ...partnerColumns],
    scoreUserIds: [meColumn.userId, ...partnerColumns.map((p) => p.userId)],
    primaryUserId: me.user_id,
    primaryHandicap: strokeHandicap(me),
    isStableford: isStablefordTeam,
    isMatchplay,
    isFourball,
    isFoursomes: false,
    meTeamNumber: me.team_number ?? null,
  };
}

// ─── Footer-totals for Layout B ─────────────────────────────────────────

export interface LayoutBHoleInput {
  hole_number: number;
  /** #2209: par per tee-sett — hver kolonne regnes mot sin egen. */
  parByGender: HoleParByGender;
  stroke_index: number;
}

export interface LayoutBPlayerTotal {
  userId: string;
  holesPlayed: number;
  brutto: number;
  netto: number;
  points: number;
}

export interface LayoutBTotals {
  perPlayer: LayoutBPlayerTotal[];
  /** Sum av per-hull lag-best-netto. Brukes til best-ball-footer. */
  teamTotalNetto: number;
  /** Sum av per-hull MAX-stableford-poeng. Brukes til par-stableford-footer. */
  teamTotalPoints: number;
  /** Antall hull der minst én spiller har skåret (for footer-tellingen). */
  playedTeamHoles: number;
  /** Match-status fra me's perspektiv. Null for ikke-matchplay. */
  matchStatus: string | null;
}

/**
 * Ren totals-utregning for Layout B-footeret. Tester (alle 4 team-modi)
 * verifiserer at per-spiller- og lag-tall stemmer mot fixture-data.
 *
 *  - Best-ball: lag-best = MIN(netto) per hull, lag-total = sum av lag-best.
 *  - Par-stableford: lag-poeng = MAX(stableford-poeng) per hull, lag-total
 *    = sum av lag-poeng.
 *  - Singles matchplay (1v1): ingen lag-total — i stedet match-status
 *    «X up etter N hull» basert på individuell netto.
 *  - Fourball matchplay (2v2): match-status basert på lag-best-netto per side
 *    (MIN av partnernes netto), sett fra me's perspektiv. `meTeamNumber` +
 *    `fourballAssignments` per kolonne nødvendig for å dele de 4 spillerne
 *    i to sider.
 *
 * `scoresByUserHole` har nøkkel `${userId}#${holeNumber}` → strokes | null.
 * `columns[0]` antas å være me (matchplay holes-up regnes fra me's perspektiv).
 */
export function computeLayoutBTotals(
  holes: readonly LayoutBHoleInput[],
  scoresByUserHole: ReadonlyMap<string, number | null>,
  columns: readonly ScorecardColumnPlayer[],
  opts: {
    isStableford: boolean;
    isMatchplay: boolean;
    isFourball?: boolean;
    /** For fourball: me's team_number. Bestemmer hvilken side som er «vi». */
    meTeamNumber?: number | null;
    /**
     * Poeng-tabell for stableford-poeng. Default standard-tabellen; modified
     * stableford (#281) sender `computeModifiedStablefordPoints`. Ignorert når
     * `isStableford` er false.
     */
    pointsFn?: StablefordPointsFn;
  },
): LayoutBTotals {
  const { isStableford, isMatchplay } = opts;
  const isFourball = opts.isFourball === true;
  const pointsFn = opts.pointsFn ?? computeStablefordPoints;

  const perPlayer: LayoutBPlayerTotal[] = columns.map((c) => ({
    userId: c.userId,
    holesPlayed: 0,
    brutto: 0,
    netto: 0,
    points: 0,
  }));

  let teamTotalNetto = 0;
  let teamTotalPoints = 0;
  let playedTeamHoles = 0;

  for (const hole of holes) {
    const nettos: number[] = [];
    const pointsPerPlayer: (number | null)[] = [];
    let hasAnyScore = false;

    columns.forEach((c, idx) => {
      const strokes =
        scoresByUserHole.get(`${c.userId}#${hole.hole_number}`) ?? null;
      if (strokes === null) {
        pointsPerPlayer.push(null);
        return;
      }
      hasAnyScore = true;
      const extra = strokesForHole(c.courseHandicap, hole.stroke_index);
      const netto = strokes - extra;
      perPlayer[idx].holesPlayed += 1;
      perPlayer[idx].brutto += strokes;
      perPlayer[idx].netto += netto;
      nettos.push(netto);
      if (isStableford) {
        const pts = pointsFn({
          par: parForPlayer(hole.parByGender, c.teeGender),
          netStrokes: netto,
        });
        perPlayer[idx].points += pts;
        pointsPerPlayer.push(pts);
      } else {
        pointsPerPlayer.push(null);
      }
    });

    if (isStableford) {
      // Lag-hull-poeng = MAX av spillernes poeng, der ikke-spilt teller som 0
      // (pointsFn(null) = 0). Speiler scoring-motoren i stableford.ts. Ingen
      // 0-gulv: modified stableford (#281) kan ha negativ lag-MAX når alle
      // partnere spilte og fikk minuspoeng — da skal teamPoints være negativ,
      // ikke klemt til 0, ellers drifter scorekort-footeren fra leaderboard.
      const teamPoints = Math.max(...pointsPerPlayer.map((p) => p ?? 0));
      teamTotalPoints += teamPoints;
      if (hasAnyScore) playedTeamHoles += 1;
    } else if (!isMatchplay) {
      // Best-ball: lag-best = MIN(netto). Matchplay-grenen bruker shared
      // helper utenfor løkken (issue #205).
      if (nettos.length > 0) {
        teamTotalNetto += Math.min(...nettos);
        playedTeamHoles += 1;
      }
    }
  }

  // Matchplay: deleger running-status til shared helper i singlesMatchplay
  // (issue #205) slik at scorekort og leaderboard ikke kan drifte fra
  // hverandre på win/loss/tied-klassifisering. Status-stringen er fortsatt
  // scorekortets ansvar — leaderboard bruker «1up»/«AS»/«3&2», vi bruker
  // «Du er X up etter N hull».
  let matchStatus: string | null = null;
  if (
    isFourball &&
    columns.length === 4 &&
    opts.meTeamNumber != null
  ) {
    // Fourball-matchplay: 2v2. Side 1 (me's side) = kolonner med
    // `teamNumber === meTeamNumber`; side 2 = de andre to. Per-hull side-best
    // = MIN av side-spillernes individuelle netto. Match-status sammenligner
    // side1Best vs side2Best via samme `classifyMatchplayHole` som leaderboard
    // og scoring-laget — ingen drift mellom flatene.
    const meTeamNumber = opts.meTeamNumber;
    const meSideCols = columns.filter((c) => c.teamNumber === meTeamNumber);
    const oppSideCols = columns.filter((c) => c.teamNumber !== meTeamNumber);

    let meWins = 0;
    let oppWins = 0;
    let fourballHolesPlayed = 0;

    for (const hole of holes) {
      const netForSide = (sideCols: readonly ScorecardColumnPlayer[]): number | null => {
        const nettos: number[] = [];
        for (const c of sideCols) {
          const gross =
            scoresByUserHole.get(`${c.userId}#${hole.hole_number}`) ?? null;
          if (gross === null) continue;
          const extra = strokesForHole(c.courseHandicap, hole.stroke_index);
          nettos.push(gross - extra);
        }
        return nettos.length > 0 ? Math.min(...nettos) : null;
      };
      const meBest = netForSide(meSideCols);
      const oppBest = netForSide(oppSideCols);
      const r = classifyMatchplayHole(meBest, oppBest);
      if (r === 'side1_wins') {
        meWins += 1;
        fourballHolesPlayed += 1;
      } else if (r === 'side2_wins') {
        oppWins += 1;
        fourballHolesPlayed += 1;
      } else if (r === 'tied') {
        fourballHolesPlayed += 1;
      }
    }

    const holesUp = meWins - oppWins;
    if (fourballHolesPlayed === 0) {
      matchStatus = 'Ingen hull spilt ennå';
    } else if (holesUp === 0) {
      matchStatus = `AS (${fourballHolesPlayed} hull spilt)`;
    } else if (holesUp > 0) {
      matchStatus = `Laget ditt er ${holesUp} up etter ${fourballHolesPlayed} hull`;
    } else {
      matchStatus = `Laget ditt er ${-holesUp} down etter ${fourballHolesPlayed} hull`;
    }
  } else if (isMatchplay && columns.length === 2) {
    const status = computeMatchplayRunningStatus(
      holes.map((h) => ({ number: h.hole_number, strokeIndex: h.stroke_index })),
      { userId: columns[0].userId, courseHandicap: columns[0].courseHandicap },
      { userId: columns[1].userId, courseHandicap: columns[1].courseHandicap },
      scoresByUserHole,
    );
    if (status.holesPlayed === 0) {
      matchStatus = 'Ingen hull spilt ennå';
    } else if (status.holesUp === 0) {
      matchStatus = `AS (${status.holesPlayed} hull spilt)`;
    } else if (status.holesUp > 0) {
      matchStatus = `Du er ${status.holesUp} up etter ${status.holesPlayed} hull`;
    } else {
      matchStatus = `Du er ${-status.holesUp} down etter ${status.holesPlayed} hull`;
    }
  }

  return {
    perPlayer,
    teamTotalNetto,
    teamTotalPoints,
    playedTeamHoles,
    matchStatus,
  };
}
