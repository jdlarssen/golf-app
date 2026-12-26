/**
 * Trekk underveis i en cup — utfallsregelen (#1814). Ren funksjon, zero IO.
 *
 * Eieren valgte Ryder Cup-modellen: **et trekk er et trekk, ikke et bytte**
 * (E1). Ingen erstatter settes inn, og den trukne spillerens ikke-startede
 * kamper spilles ikke. Denne modulen er det ENESTE hjemmet for hva som da
 * skjer med kamppoengene:
 *
 *   E2  Trekk ≥ 30 min før tee-off  → kampen halveres (tie_points til begge).
 *       Trekk < 30 min før tee-off (eller etter) → walkover-tap; motstander-
 *       laget får win_points.
 *   E3  Startede (`active`) og ferdige (`finished`) kamper røres aldri.
 *   E4  I fourball kan makkeren spille alene (én ball mot to) — arrangøren
 *       registrerer valget som `mode_config.withdrawal_play_on`. Foursomes,
 *       greensome, chapman og gruesome deler ball og har ikke valget. Valget
 *       gjelder bare når ÉN side har trukket seg; har begge det, er kampen
 *       halvert uansett lagret valg (#2032 A, #2051).
 *
 * Utfallet LAGRES aldri. Kamp-radenes `status` forblir `scheduled`; alt
 * utledes her fra `game_players.withdrawn_at` mot `games.scheduled_tee_off_at`
 * hver gang cup-snapshotet bygges. Det er derfor «angre trekk» bare er å
 * nulle `withdrawn_at` — ingen poeng å rulle tilbake.
 */

/**
 * Grensa mellom «meldte fra i tide» og «meldte fra på oppløpet», i
 * millisekunder. Ett hjem for 30-tallet — copy og tester leser det herfra.
 */
export const WITHDRAWAL_LATE_WINDOW_MS = 30 * 60 * 1000;

/**
 * Fourball er den eneste lag-modusen der én spiller kan fullføre alene: hver
 * spiller har sin egen ball, så «best ball av én» er hens egen ball. De øvrige
 * lag-modusene deler ball mellom partnerne og har ingen meningsfull
 * alene-variant (E4).
 */
const PLAY_ON_CAPABLE_MODE = 'fourball_matchplay';

/**
 * Leser arrangørens «makkeren spiller alene»-valg ut av `games.mode_config`
 * (#1814, D10-presedensen: kamp-spesifikke overstyringer bor der, ingen ny
 * kolonne). Defensiv mot rå JSON — alt annet enn `true` betyr «etter regelen».
 */
export function readWithdrawalPlayOn(modeConfig: unknown): boolean {
  if (!modeConfig || typeof modeConfig !== 'object') return false;
  return (modeConfig as { withdrawal_play_on?: unknown }).withdrawal_play_on === true;
}

/**
 * Har arrangøren TATT valget ennå? Fravær av nøkkelen betyr «ikke bestemt», mens
 * en eksplisitt `false` betyr «etter regelen» — begge gir samme utfall i
 * regelen over, men bare den første skal mase på arrangøren med et
 * venter-banner (#1814, E4). Derfor skriver `setFourballWithdrawalChoice` en
 * eksplisitt `false` i stedet for å slette nøkkelen.
 */
export function hasWithdrawalPlayOnChoice(modeConfig: unknown): boolean {
  if (!modeConfig || typeof modeConfig !== 'object') return false;
  return typeof (modeConfig as { withdrawal_play_on?: unknown }).withdrawal_play_on === 'boolean';
}

/**
 * "Not started" in the withdrawal flow (#1964): a `draft` or `scheduled` match
 * is something a player can still withdraw from; `active` and `finished` are
 * never touched (E3). This is the rule's one TypeScript home: the withdraw
 * actions, the confirmation context, the roster's «Trukket» flag, the organiser
 * and player withdraw links and `resolveCupMatchWithdrawal` below all call it.
 *
 * Takes `string` because raw PostgREST rows carry the status untyped. An
 * unknown status counts as started, so a withdrawal never writes to it.
 *
 * Not the narrower scheduled-only rule: the play-on choice and the swap panel
 * are only offered on published matches. The SQL in migrations 0042, 0043 and
 * 0174 keeps its own copy.
 */
export function isNotStartedCupMatch(status: string): boolean {
  return status === 'draft' || status === 'scheduled';
}

/**
 * A match that gives no points if the cup is finished now (#3174): it has not
 * started, whether it was left behind or its time has not come. One that a
 * withdrawal decided has its points.
 */
export function losesItsPointsAtFinish(match: { status: string; withdrawal?: object | null }): boolean {
  return isNotStartedCupMatch(match.status) && !match.withdrawal;
}

/**
 * Can the organiser still undo a withdrawal here, or let the partner play
 * alone? A match the withdrawal decided keeps `scheduled` for good, so in a
 * built round (#3174) the status alone would offer both after the group has
 * finished its scorecard. The server refuses them then (`match_not_eligible`).
 */
export function isOpenForWithdrawal(match: { status: string; neverPlayed?: boolean }): boolean {
  return isNotStartedCupMatch(match.status) && match.neverPlayed !== true;
}

/** The round this match started without, because a withdrawal had decided it (#3174). */
export function leftRoundOf(modeConfig: unknown): string | null {
  const id = (modeConfig as { left_round_id?: unknown } | null)?.left_round_id;
  return typeof id === 'string' ? id : null;
}

/**
 * The matches in a cup that a withdrawal leaves alone (#3174): the round they read
 * is finished, or the other singles match started without the best ball
 * (`left_round_id`). A withdrawal from one is not undone, a new one does not
 * change it, and neither holds up the player's other matches. The organiser can
 * still start a match its round started without.
 */
export function neverPlayedMatches(
  games: readonly { id: string; status: string; mode_config: unknown; source_game_id: string | null }[],
): ReadonlySet<string> {
  const finished = new Set(games.filter((game) => game.status === 'finished').map((game) => game.id));
  const left = new Set(games.map((game) => leftRoundOf(game.mode_config)));
  return new Set(
    games
      .filter((game) => isNotStartedCupMatch(game.status))
      .filter((game) => left.has(game.id) || (game.source_game_id !== null && finished.has(game.source_game_id)))
      .map((game) => game.id),
  );
}

/** Én spillerrad i kampen, redusert til det regelen faktisk trenger. */
export type CupWithdrawalPlayer = {
  userId: string;
  /** `game_players.team_number` — rader utenfor {1, 2} hører til ingen side. */
  side: 1 | 2;
  /** `game_players.withdrawn_at`, ISO-streng. `null` = aktiv spiller. */
  withdrawnAt: string | null;
};

export type CupWithdrawalInput = {
  status: 'draft' | 'scheduled' | 'active' | 'finished';
  /** `games.game_mode` — fri tekst fra DB, kun fourball får alene-valget. */
  gameMode: string;
  /** `games.scheduled_tee_off_at`. `null` (eldre cup uten plan) = ingen frist. */
  scheduledTeeOffAt: string | null;
  /** `mode_config.withdrawal_play_on === true` (E4). Fravær/false = etter regelen. */
  playOn: boolean;
  players: readonly CupWithdrawalPlayer[];
};

export type CupMatchWithdrawal = {
  outcome: 'halved' | 'walkover';
  /** Hvem som får poengene: motstandersiden ved walkover, `'tied'` ved halvert. */
  winnerSide: 1 | 2 | 'tied';
  withdrawnSide: 1 | 2 | 'both';
  /** Alle trukne spillere i kampen, i radrekkefølge — driver «{navn} trakk seg». */
  withdrawnUserIds: string[];
  /** True når minst én trukket side meldte fra innenfor 30-minutters-vinduet. */
  late: boolean;
};

/**
 * True når et trekk registrert `withdrawnAt` faller innenfor 30-minutters-
 * vinduet foran `teeOff` (eller etter tee-off). Grensa er «mindre enn»:
 * nøyaktig 30 minutter før er i tide. Uten planlagt tee-off finnes ingen frist
 * å bryte, og trekket er aldri sent.
 */
function isLate(withdrawnAt: string, teeOff: string | null): boolean {
  if (!teeOff) return false;
  const teeOffMs = Date.parse(teeOff);
  const withdrawnMs = Date.parse(withdrawnAt);
  if (Number.isNaN(teeOffMs) || Number.isNaN(withdrawnMs)) return false;
  return withdrawnMs > teeOffMs - WITHDRAWAL_LATE_WINDOW_MS;
}

/**
 * Avgjør om en cup-kamp er avgjort ved trekk, og med hvilket utfall.
 * Returnerer `null` når kampen fortsatt skal spilles.
 */
export function resolveCupMatchWithdrawal(
  input: CupWithdrawalInput,
): CupMatchWithdrawal | null {
  // E3: en startet eller ferdig kamp står som den står — et trekk registrert
  // underveis flagger bare de øvrige, ikke-startede kampene.
  if (!isNotStartedCupMatch(input.status)) return null;

  const sides = [1, 2] as const;
  const withdrawnBySide = sides.map((side) =>
    input.players.filter((p) => p.side === side && p.withdrawnAt != null),
  );
  const activeBySide = sides.map((side) =>
    input.players.filter((p) => p.side === side && p.withdrawnAt == null),
  );

  const withdrawnSides = sides.filter((side) => withdrawnBySide[side - 1].length > 0);
  if (withdrawnSides.length === 0) return null;

  // E4: fourball med arrangørens «makkeren spiller alene»-valg. Kampen spilles
  // bare når ÉN side har trukket seg og den siden fortsatt har en spiller
  // igjen. Trekker begge på samme side seg, er det ingen ball igjen å slå. Har
  // begge sider trukket seg, er kampen alltid halvert (under), også når valget
  // ble tatt før den andre siden trakk seg (#2032 A, #2051).
  if (
    input.playOn &&
    input.gameMode === PLAY_ON_CAPABLE_MODE &&
    withdrawnSides.length === 1 &&
    activeBySide[withdrawnSides[0] - 1].length > 0
  ) {
    return null;
  }

  const withdrawnUserIds = input.players
    .filter((p) => p.withdrawnAt != null && (p.side === 1 || p.side === 2))
    .map((p) => p.userId);

  const lateBySide = sides.map((side) =>
    withdrawnBySide[side - 1].some((p) => isLate(p.withdrawnAt as string, input.scheduledTeeOffAt)),
  );
  const late = withdrawnSides.some((side) => lateBySide[side - 1]);

  // Begge sider trukket → alltid halvert. Ingen av lagene stilte opp, så ingen
  // skal få gratis poeng — heller ikke om den ene meldte fra senere enn den
  // andre.
  if (withdrawnSides.length === 2) {
    return {
      outcome: 'halved',
      winnerSide: 'tied',
      withdrawnSide: 'both',
      withdrawnUserIds,
      late,
    };
  }

  const withdrawnSide = withdrawnSides[0];
  if (!lateBySide[withdrawnSide - 1]) {
    return {
      outcome: 'halved',
      winnerSide: 'tied',
      withdrawnSide,
      withdrawnUserIds,
      late: false,
    };
  }

  return {
    outcome: 'walkover',
    winnerSide: withdrawnSide === 1 ? 2 : 1,
    withdrawnSide,
    withdrawnUserIds,
    late: true,
  };
}

/**
 * Can the organiser's «makkeren spiller alene» choice be taken at all? (#2051)
 *
 * True for a not-started fourball where someone has withdrawn and the choice
 * would get the match played. False when one player on each side has withdrawn
 * (always halved), when a whole side is gone, or for shared-ball modes.
 *
 * One home for the question: `setFourballWithdrawalChoice` refuses the choice
 * and the confirmation page hides the checkbox off the same answer.
 */
export function isPlayOnAvailable(input: CupWithdrawalInput): boolean {
  return (
    isNotStartedCupMatch(input.status) &&
    input.gameMode === PLAY_ON_CAPABLE_MODE &&
    input.players.some((p) => p.withdrawnAt != null) &&
    resolveCupMatchWithdrawal({ ...input, playOn: true }) === null
  );
}

/**
 * Does the match wait on the organiser's play-on choice? (#1814 E4, #1967)
 *
 * True while the rule decides the match right now, nobody has recorded the
 * choice (the `withdrawal_play_on` key is missing), and «spiller alene» would
 * get the match played. Only a published (`scheduled`) match is offered the
 * choice; `setFourballWithdrawalChoice` refuses anything else.
 *
 * One home for the rule: `cupMatchEntry` (organiser surfaces and the cup page)
 * and the waiting room both call it, so the player surfaces say «valg venter»
 * exactly when the organiser is asked to choose.
 *
 * False when one player on EACH side has withdrawn: that match is always
 * halved and never waits on a choice (#2032, owner choice A).
 */
export function isPlayOnChoicePending(
  input: CupWithdrawalInput,
  modeConfig: unknown,
): boolean {
  if (input.status !== 'scheduled' || hasWithdrawalPlayOnChoice(modeConfig)) {
    return false;
  }
  const decided = resolveCupMatchWithdrawal(input);
  return (
    decided !== null &&
    decided.withdrawnSide !== 'both' &&
    resolveCupMatchWithdrawal({ ...input, playOn: true }) === null
  );
}

/**
 * Is the match decided by a withdrawal for good? (#2033)
 *
 * A withdrawal outcome only counts as final once nobody is waiting on the
 * organiser's play-on choice. While the choice is pending the rule outcome is
 * provisional and the match may still be played, so it stays open for the
 * players in it. A missing `playOnChoicePending` means "not pending".
 *
 * Takes a structural match rather than `CupMatchInput`: `computeCupLeaderboard`
 * imports from this module, and the rule module keeps zero imports. Not the
 * scoreboard's `isCupMatchSettled`, which counts a pending match as settled
 * with provisional points on purpose.
 */
export function isDecidedByWithdrawal(match: {
  withdrawal?: CupMatchWithdrawal | null;
  playOnChoicePending?: boolean;
}): boolean {
  return match.withdrawal != null && match.playOnChoicePending !== true;
}

/** A withdrawal as the matches on a round card carry it (#3174). */
export type RoundCardWithdrawal = Pick<CupMatchWithdrawal, 'winnerSide' | 'withdrawnUserIds'> & {
  /** The organiser can still let the partner play alone, so the outcome may change. */
  playOnPending: boolean;
};

/**
 * The rule on raw rows, a `games` row and its `game_players`, for readers that
 * have nothing else (#3174). `null` = the match is played.
 */
export function withdrawalOfGameRow(
  game: {
    status: string;
    game_mode: string;
    mode_config: unknown;
    scheduled_tee_off_at: string | null;
  },
  players: readonly { user_id: string; team_number: number | null; withdrawn_at: string | null }[],
): RoundCardWithdrawal | null {
  const input: CupWithdrawalInput = {
    status: game.status as CupWithdrawalInput['status'],
    gameMode: game.game_mode,
    scheduledTeeOffAt: game.scheduled_tee_off_at,
    playOn: readWithdrawalPlayOn(game.mode_config),
    players: players.flatMap((p) =>
      p.team_number === 1 || p.team_number === 2
        ? [{ userId: p.user_id, side: p.team_number, withdrawnAt: p.withdrawn_at }]
        : [],
    ),
  };
  const decided = resolveCupMatchWithdrawal(input);
  return (
    decided && {
      winnerSide: decided.winnerSide,
      withdrawnUserIds: decided.withdrawnUserIds,
      playOnPending: isPlayOnChoicePending(input, game.mode_config),
    }
  );
}
