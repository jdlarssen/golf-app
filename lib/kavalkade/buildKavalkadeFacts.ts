/**
 * Fakta-byggeren for Kavalkaden (#2127, epic #1040).
 *
 * Samme prinsipp som runde-rapporten (#1008): en **ren** funksjon regner ut hvert
 * eneste tall som havner på kortene, og språkmodellen (K2) får bare denne
 * JSON-en. Modellen regner aldri selv, og ser aldri rå scorer — da kan den heller
 * ikke dikte opp en birdie som ikke ble slått.
 *
 * Tre regler styrer hva som teller med:
 *
 *  1. **Året** bøttes på Oslo-kalender via `effectiveYear` (planlagt utslag, ellers
 *     avslutning) — samme regel som «Mine tall» og sesong-recapen, ett hjem.
 *  2. **Frysegrensen:** bare spill avsluttet FØR `KAVALKADE_CUTOFF` teller. En runde
 *     som ble ferdig på selveste julaften kommer ikke med, uansett når kavalkaden
 *     åpnes.
 *  3. **Terskelen:** personlige kort krever 3 runder med EGEN ball i året. Under det
 *     får spilleren bare gjengens kavalkade (eierens beslutning 2026-09-16).
 *  4. **Én-ball-lagrunder** (scramble-familien, alternate shot, patsome) holdes helt
 *     utenfor de personlige tallene og utenfor gjengens birdie-, snowman- og
 *     oppgjørskort. I de formatene eier lag-kapteinen hele lagets scores-rader
 *     (`modeCollapsesToTeamCard`), så et personlig «beste runde» ville vært lagets
 *     ball, og lagets birdier ville fått kapteinens navn. De runder teller i stedet
 *     som LAG, i sitt eget fakta-sett (`TeamFacts`) der alle på laget får dem
 *     (eierens beslutning 2026-09-20).
 *
 * Brutto-disiplinen følger resten av huben: snitt, beste runde og oppgjørsmarginer
 * regnes KUN over komplette 18-hulls-runder, mens antall runder teller alle ferdige.
 * Bragder (birdie/snowman) og nemesis-hullet regnes per hull mot kjønns-par, så de
 * er uavhengige av modus og av om runden var komplett.
 *
 * Ren og I/O-fri (Type A, jf. `lib/scoring/AGENTS.md`). Lasteren
 * (`loadKavalkadeInput.ts`) eier all databasekontakt.
 */
import { computeRoundScore, strokesBelongToMatches } from '@/lib/games/roundScore';
import { playerFirstName } from '@/lib/names/playerName';
import type { ResultSummary } from '@/lib/scoring/resultSummary';
import type { CardMode, GameMode } from '@/lib/scoring/modes/types';
import { isTeamBallRound as isTeamCardRound } from '@/lib/stats/ownRoundScores';
import { countRoundAchievements, type HoleScore } from '@/lib/stats/achievements';
import { isWinningSummary } from '@/lib/stats/clubStats';
import {
  computeSeasonStats,
  type SeasonRoundInput,
  type SeasonSummary,
} from '@/lib/stats/seasonStats';
import {
  summarizeTrendRounds,
  type TrendRound,
  type TrendSummary,
} from '@/lib/stats/scoringTrend';

/** En komplett 18-hulls-runde — samme grense som «Mine tall» og formkurven. */
const COMPLETE_ROUND_HOLES = 18;

/** Ferdige runder som kreves for en personlig kavalkade (eieren, 2026-09-16). */
export const KAVALKADE_ROUNDS_NEEDED = 3;

/** Minste antall spilte ganger før et hull kan kalles nemesis. */
const NEMESIS_MIN_PLAYED = 3;

/** Antall runder i formtopp-vinduet. */
const FORM_PEAK_WINDOW = 3;

/**
 * Felles komplette lagrunder før noen kan kalles «beste lagkamerat». Én runde er
 * flaks, ikke et makkerskap — to er det minste som kan kalles et mønster.
 */
const TEAMMATE_MIN_ROUNDS = 2;

// ---------------------------------------------------------------------------
// Inn
// ---------------------------------------------------------------------------

/** Én spillers deltakelse i én ferdig runde, slik lasteren leverer den. */
export type KavalkadePlayerRound = {
  userId: string;
  /** Full `users.name`. Never stored as is: `kavalkadeCardName` shortens it. */
  name: string | null;
  /** #2561 game-name guard, and the card name for a player without a name. */
  nickname?: string | null;
  /** `withdrawn_at` — satt ⇒ spilleren trakk seg og utelates helt. */
  withdrawnAt: string | null;
  /** Lagret, modus-riktig utfall (#572). `null` ⇒ spillet teller ikke som seier. */
  resultSummary: ResultSummary | null;
  /** Slagene spilleren fikk, for netto. `null` ⇒ netto ukjent for runden. */
  courseHandicap: number | null;
  /** `team_number` — hvem som sto på samme lag. `null` ⇒ ikke lagdelt. */
  teamNumber: number | null;
  /** Hull-for-hull med kjønns-valgt par. Tomt når scorer mangler. */
  holes: HoleScore[];
};

/** Én ferdig runde med alle spillerne sine. */
export type KavalkadeGame = {
  gameId: string;
  gameName: string;
  /** `games.course_id`. The worst hole is counted per course + hole number. */
  courseId: string | null;
  courseName: string | null;
  /** Spillemodus — avgjør om laget delte én ball (`modeCollapsesToTeamCard`). */
  gameMode: GameMode;
  /** `cardModeOf` av spillet (#3174); utelatt = `gameMode`. Lagball-hullene er alt ute av `holes`. */
  cardMode?: CardMode;
  /** Oslo-kalenderåret runden hører til (`effectiveYear`). */
  year: number | null;
  /** `ended_at`. `null` ⇒ frysegrensen kan ikke etterprøves, runden utelates. */
  endedAt: Date | null;
  /** Effektiv runde-dato (`effectiveDate`) — datoen kortene viser. */
  playedAt: Date | null;
  players: KavalkadePlayerRound[];
  /** #2712: runden er en ligaflight (ingen seier). */
  leagueFlight?: boolean;
};

export type KavalkadeInput = {
  /** Spilleren kavalkaden er for. */
  viewerUserId: string;
  /** Året som fortelles om (`KAVALKADE_YEAR`). */
  year: number;
  /** Frysegrensen (`KAVALKADE_CUTOFF`). Strengt før: `endedAt < cutoff`. */
  cutoff: Date;
  games: KavalkadeGame[];
};

// ---------------------------------------------------------------------------
// Ut
// ---------------------------------------------------------------------------

/** En navngitt spiller på et kort. */
export type KavalkadePlayerRef = { userId: string; name: string | null };

/** Beste runde i året — laveste brutto over komplette 18. */
export type BestRoundFact = {
  gameId: string;
  gameName: string;
  courseName: string | null;
  brutto: number;
  /** ISO-tid, eller `null` når runden er udaterbar. */
  playedAt: string | null;
};

/**
 * Hullet som tok flest slag fra deg i år — ett hull på én bane. Bare hull med
 * snitt OVER par kan bli dette kortet; ellers ville det stått «-0,3 over par».
 */
export type NemesisHoleFact = {
  holeNumber: number;
  /**
   * Banen hullet ligger på. `null` når runden mangler bane-navn. Valgfri fordi
   * fakta lagret før audit 20.11 ikke har feltet (og appens fixtures deler typen).
   */
  courseName?: string | null;
  /** Antall ganger hullet ble spilt i året. Alltid ≥ `NEMESIS_MIN_PLAYED`. */
  played: number;
  /** Snitt mot par, positivt = over par. Avrundet til to desimaler. */
  averageToPar: number;
  /** Flest slag på hullet i året — det verste enkeltbesøket. */
  worstStrokes: number;
};

/** Regnskapet mot den du møtte oftest. */
export type RivalFact = {
  userId: string;
  name: string | null;
  /** Ferdige runder dere begge var med i. */
  met: number;
  /** Runder der begge har et sammenliknbart lagret utfall. */
  decided: number;
  wins: number;
  losses: number;
  ties: number;
};

/** Formtoppen: det beste strekket, og hele sesongen sett under ett. */
export type FormPeakFact = {
  /**
   * Beste sammenhengende 3-rundersstrekk (laveste snitt-brutto over komplette 18).
   * `null` når året har færre enn tre komplette runder.
   */
  stretch: {
    rounds: number;
    /** Snitt brutto over vinduet, avrundet. */
    averageBrutto: number;
    fromDate: string | null;
    toDate: string | null;
  } | null;
  /**
   * Start / nå / beste for brutto og netto over årets komplette runder, fra
   * `summarizeTrendRounds`. `null` når året ikke har noen komplett runde.
   */
  season: TrendSummary | null;
};

export type PersonalFacts = {
  /** Runder med egen ball i året (alle, ikke bare komplette 18). */
  rounds: number;
  /**
   * Årets totaler fra `computeSeasonStats` — samme aggregat som sesong-recapen på
   * `/profile/historikk`, så kavalkaden og huben ikke kan si ulike tall. `null` er
   * i praksis umulig her (terskelen garanterer minst tre daterte runder), men
   * typen holder muligheten åpen.
   */
  season: SeasonSummary | null;
  bestRound: BestRoundFact | null;
  nemesisHole: NemesisHoleFact | null;
  rival: RivalFact | null;
  formPeak: FormPeakFact;
};

/** Én lagrunde, tilskrevet HELE laget — aldri kapteinen alene. */
export type TeamRoundFact = {
  gameId: string;
  gameName: string;
  courseName: string | null;
  playedAt: string | null;
  /** Lagets brutto over en komplett 18-hulls-runde. */
  brutto: number;
  /** De andre på laget den runden. */
  teammates: KavalkadePlayerRef[];
};

/** En lagkamerat, og hvordan laget scoret med hen. */
export type TeammateFact = KavalkadePlayerRef & {
  /** Lagrunder dere sto på samme lag. */
  rounds: number;
  /** Lagets snitt-brutto over de komplette av dem, avrundet. `null` ⇒ ingen. */
  averageBrutto: number | null;
  /** Hvor mange av de felles rundene som hadde komplett lag-brutto. */
  scoredRounds: number;
};

/** «Som lag» — året i formatene der dere delte ball. */
export type TeamFacts = {
  /** Lagrunder spilleren gikk. */
  rounds: number;
  /** Lagets beste runde. `null` når ingen lagrunde var komplett. */
  bestRound: TeamRoundFact | null;
  /** Alle lagkamerater i året, best først. */
  teammates: TeammateFact[];
  /**
   * Den eller de du scoret best sammen med — laveste snitt lag-brutto, blant dem
   * dere delte minst `TEAMMATE_MIN_ROUNDS` komplette lagrunder. Tom når ingen når
   * terskelen. Flere oppføringer betyr ekte likhet.
   */
  bestTeammates: TeammateFact[];
};

/**
 * Én rad på et «mest av noe»-kort. Spilleren i `userId`/`name` står først;
 * resten som deler tallet står i `tiedWith` (#3020).
 */
export type GangLeaderFact = KavalkadePlayerRef & {
  count: number;
  /** Andre med samme tall, i visningsrekkefølge. Mangler eller tom ⇒ ingen likhet. */
  tiedWith?: KavalkadePlayerRef[];
};

/** Tetteste oppgjør — minste brutto-gap mellom de to beste i samme runde. */
export type TightestFinishFact = {
  gameId: string;
  gameName: string;
  courseName: string | null;
  playedAt: string | null;
  /** Slag mellom beste og nest beste brutto. `0` ⇒ delt ledelse. */
  strokeMargin: number;
  leader: KavalkadePlayerRef & { brutto: number };
  runnerUp: KavalkadePlayerRef & { brutto: number };
};

export type GangFacts = {
  /** Spillere i kretsen, spilleren selv medregnet. */
  members: number;
  /** Ferdige runder kretsen delte i året. */
  games: number;
  topWinner: GangLeaderFact | null;
  mostBirdies: GangLeaderFact | null;
  mostSnowmen: GangLeaderFact | null;
  tightestFinish: TightestFinishFact | null;
};

export type KavalkadeFacts = {
  year: number;
  /** Frysegrensen fakta ble regnet mot, som ISO. */
  cutoff: string;
  /** Alle ferdige runder i året — med egen ball og som lag. */
  rounds: number;
  /** Runder der spilleren førte sin egen ball. Terskelen måles på denne. */
  soloRounds: number;
  /** Én-ball-lagrunder. Disse bor i `team`, aldri i `personal`. */
  teamRounds: number;
  /** Terskelen for personlige kort. */
  roundsNeeded: number;
  /** `null` når spilleren har færre enn `roundsNeeded` runder med egen ball. */
  personal: PersonalFacts | null;
  /** `null` når spilleren ikke gikk en eneste lagrunde i året. */
  team: TeamFacts | null;
  /** `null` når ingen ferdige runder i året ble funnet. */
  gang: GangFacts | null;
};

// ---------------------------------------------------------------------------
// Byggeren
// ---------------------------------------------------------------------------

/**
 * Bygger hele fakta-JSON-en for én spillers kavalkade.
 *
 * Kallstedet sender rå-ish runder inn; her filtreres de på år og frysegrense, og
 * resten er ren aggregering. Ingen kast: mangler data for et kort, blir kortet
 * `null` og K3 hopper over det.
 */
export function buildKavalkadeFacts(input: KavalkadeInput): KavalkadeFacts {
  const { viewerUserId, year, cutoff } = input;

  const games = input.games
    .filter((game) => isWithinCavalcade(game, year, cutoff))
    .sort(byPlayedAtAscending)
    .map(withCardNames);

  // Runder der spilleren selv faktisk deltok (og ikke trakk seg).
  const mine = games
    .map((game) => ({ game, me: activePlayer(game, viewerUserId) }))
    .filter((row): row is MyRound => row.me != null);

  // Skillet som styrer alt under: førte jeg min egen ball, eller lagets?
  const solo = mine.filter((row) => !isTeamBallRound(row.game));
  const asTeam = mine.filter((row) => isTeamBallRound(row.game));

  return {
    year,
    cutoff: cutoff.toISOString(),
    rounds: mine.length,
    soloRounds: solo.length,
    teamRounds: asTeam.length,
    roundsNeeded: KAVALKADE_ROUNDS_NEEDED,
    // Rival-regnskapet er det ene personlige kortet som IKKE handler om ball:
    // det leser lagrede utfall, og en lagrunde er et like ekte møte. Derfor får
    // `buildPersonalFacts` hele `mine` til det kortet, og bare `solo` til resten.
    personal:
      solo.length >= KAVALKADE_ROUNDS_NEEDED
        ? buildPersonalFacts(solo, mine, viewerUserId)
        : null,
    team: asTeam.length > 0 ? buildTeamFacts(asTeam, viewerUserId) : null,
    gang: mine.length > 0 ? buildGangFacts(mine.map((row) => row.game), viewerUserId) : null,
  };
}

/**
 * The name a Kavalkade card shows: «Marte H.» — the first name and the
 * last-name initial — when the name has a last name, the first name alone for
 * a one-word name, and the nickname only when there is no name (owner 20.11,
 * audit cards 2 and 3). The order is the house rule in `lib/names/playerName.ts`
 * (#2813). The last name is the last word, as in `nameInitials`; its first
 * letter is upper-cased on its own, and kept as it is when upper case would
 * change its length («ß»). The name is NFC-normalised first, so a decomposed
 * «Å» stays one letter.
 *
 * The facts are stored once and shared as images, so a full name never enters
 * them. Done here, once, so every card, the in-app deck, the app's share card
 * and the narrative get the same name.
 */
function kavalkadeCardName(player: KavalkadePlayerRound): string | null {
  const name = player.name?.normalize('NFC') ?? null;
  const first = playerFirstName({ ...player, name });
  const words = name?.trim().split(/\s+/) ?? [];
  if (first == null || words.length < 2) return first;
  const letter = Array.from(words[words.length - 1])[0];
  if (!letter) return first;
  const upper = letter.toUpperCase();
  return `${first} ${Array.from(upper).length === 1 ? upper : letter}.`;
}

/** The round with every player's name cut by `kavalkadeCardName`. */
function withCardNames(game: KavalkadeGame): KavalkadeGame {
  return {
    ...game,
    players: game.players.map((p) => ({ ...p, name: kavalkadeCardName(p) })),
  };
}

/**
 * Delte hele laget én ball denne runden?
 *
 * Spør repoets egen regel (`lib/stats/ownRoundScores.ts`) i stedet for å føre en
 * egen liste over formater — den samme regelen hull-siden og `foldTeamRows`
 * bruker for «hvem eier scores-radene her». Hull 18 er spørsmålet: patsome
 * bytter form midtveis, og en runde som ender som foursomes er en lagrunde.
 */
function isTeamBallRound(game: KavalkadeGame): boolean {
  return isTeamCardRound(game.cardMode ?? game.gameMode);
}

/** Rett år, avsluttet, og avsluttet strengt før frysegrensen. */
function isWithinCavalcade(
  game: KavalkadeGame,
  year: number,
  cutoff: Date,
): boolean {
  if (game.year !== year) return false;
  if (game.endedAt == null) return false;
  return game.endedAt.getTime() < cutoff.getTime();
}

/**
 * Eldste runde først, `gameId` som stabil tiebreaker.
 *
 * En udatert runde regnes som eldst — samme konvensjon som recency-avgjørelsene
 * i rival- og oppgjørs-kortene, så «udatert» ikke betyr «nyest» ett sted og
 * «eldst» et annet. Lasteren kan ikke produsere en: `playedAt` faller tilbake på
 * `ended_at`, og en runde uten `ended_at` slipper aldri gjennom frysegrensen.
 */
function byPlayedAtAscending(a: KavalkadeGame, b: KavalkadeGame): number {
  const at = a.playedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
  const bt = b.playedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
  if (at !== bt) return at - bt;
  return a.gameId < b.gameId ? -1 : a.gameId > b.gameId ? 1 : 0;
}

/** Spillerens rad i runden, eller `null` om hen ikke var med / trakk seg. */
function activePlayer(
  game: KavalkadeGame,
  userId: string,
): KavalkadePlayerRound | null {
  const row = game.players.find((p) => p.userId === userId);
  return row && row.withdrawnAt == null ? row : null;
}

/** Alle som faktisk gikk runden. */
function activePlayers(game: KavalkadeGame): KavalkadePlayerRound[] {
  return game.players.filter((p) => p.withdrawnAt == null);
}

/** Hull med slag ført — de eneste som teller noe sted. */
function playedHoles(player: KavalkadePlayerRound): HoleScore[] {
  return player.holes.filter((h) => h.strokes != null);
}

/**
 * Brutto for en komplett 18-hulls-runde, ellers `null`. Bruker `computeRoundScore`,
 * samme kilde som Hjem og historikk, så tallene ikke kan drifte fra hverandre.
 */
function completeBrutto(player: KavalkadePlayerRound): number | null {
  const holes = playedHoles(player);
  if (holes.length !== COMPLETE_ROUND_HOLES) return null;
  const { brutto } = computeRoundScore(
    holes.map((h) => h.strokes),
    player.courseHandicap,
  );
  return brutto;
}

function toIso(date: Date | null): string | null {
  return date ? date.toISOString() : null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// --- Personlig --------------------------------------------------------------

type MyRound = { game: KavalkadeGame; me: KavalkadePlayerRound };

function buildPersonalFacts(
  solo: MyRound[],
  all: MyRound[],
  viewerUserId: string,
): PersonalFacts {
  // Alle runder her er allerede filtrert til ETT år, så recapen gir én bøtte.
  // Den er sannhetskilden for årets totaler; `bestRound` under legger bare
  // runde-navnet og banen på det samme tallet (testen holder de to i lås).
  const seasonRounds: SeasonRoundInput[] = solo.map(({ game, me }) => ({
    year: game.year,
    completeBrutto: completeBrutto(me),
    achievements: countRoundAchievements(me.holes),
  }));

  return {
    rounds: solo.length,
    season: computeSeasonStats(seasonRounds)[0] ?? null,
    bestRound: findBestRound(solo),
    nemesisHole: findNemesisHole(solo),
    rival: findRival(all, viewerUserId),
    formPeak: buildFormPeak(solo),
  };
}

/** Laveste brutto over komplette runder. Ved likhet vinner den tidligste — rekorden
 *  ble satt første gang den ble nådd (samme regel som formkurvens rekord-ring). */
function findBestRound(mine: MyRound[]): BestRoundFact | null {
  let best: BestRoundFact | null = null;
  for (const { game, me } of mine) {
    const brutto = completeBrutto(me);
    if (brutto == null) continue;
    if (best == null || brutto < best.brutto) {
      best = {
        gameId: game.gameId,
        gameName: game.gameName,
        courseName: game.courseName,
        brutto,
        playedAt: toIso(game.playedAt),
      };
    }
  }
  return best;
}

/**
 * Hullet med dårligst snitt mot par over året, minst tre spilte ganger. Et hull
 * er bane + hullnummer: hull 7 på to baner er to ulike hull (audit 20.11). Bare
 * snitt over par teller — en sterk spiller uten noe hull over par får ikke kortet.
 * Ved likt snitt vinner hullet du har spilt flest ganger, så det laveste
 * hullnummeret, så banenavnet — deterministisk, så to kjøringer aldri gir ulikt kort.
 */
function findNemesisHole(mine: MyRound[]): NemesisHoleFact | null {
  type Bucket = {
    holeNumber: number;
    courseName: string | null;
    played: number;
    toParSum: number;
    worstStrokes: number;
  };
  const buckets = new Map<string, Bucket>();

  for (const { game, me } of mine) {
    // A game without a course id falls back to its course name, so two such
    // games on different courses still never share a bucket.
    const course = game.courseId ?? `name:${game.courseName ?? ''}`;
    for (const hole of playedHoles(me)) {
      if (hole.par <= 0 || hole.strokes == null) continue;
      const key = `${course}#${hole.holeNumber}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          holeNumber: hole.holeNumber,
          courseName: game.courseName,
          played: 0,
          toParSum: 0,
          worstStrokes: 0,
        };
        buckets.set(key, bucket);
      }
      bucket.played += 1;
      bucket.toParSum += hole.strokes - hole.par;
      bucket.worstStrokes = Math.max(bucket.worstStrokes, hole.strokes);
    }
  }

  let best: NemesisHoleFact | null = null;
  for (const bucket of buckets.values()) {
    if (bucket.played < NEMESIS_MIN_PLAYED) continue;
    const averageToPar = round2(bucket.toParSum / bucket.played);
    if (averageToPar <= 0) continue;
    const candidate: NemesisHoleFact = {
      holeNumber: bucket.holeNumber,
      courseName: bucket.courseName,
      played: bucket.played,
      averageToPar,
      worstStrokes: bucket.worstStrokes,
    };
    if (best == null || beatsNemesis(candidate, best)) best = candidate;
  }
  return best;
}

function beatsNemesis(a: NemesisHoleFact, b: NemesisHoleFact): boolean {
  if (a.averageToPar !== b.averageToPar) return a.averageToPar > b.averageToPar;
  if (a.played !== b.played) return a.played > b.played;
  if (a.holeNumber !== b.holeNumber) return a.holeNumber < b.holeNumber;
  return (a.courseName ?? '') < (b.courseName ?? '');
}

/**
 * Medspilleren du møtte oftest, og regnskapet mot hen.
 *
 * Utfallet leses av de lagrede `result_summary`-ene (#572), aldri av en ny
 * beregning: det er den samme kilden klubbstatistikken bruker. Bare runder der
 * BEGGE har et utfall av samme form sammenliknes — en placement-rank og et
 * matchplay-utfall er ikke samme skala. Runder uten sammenliknbart utfall teller
 * som møter, men ikke som avgjorte.
 *
 * Ved likt antall møter vinner den du faktisk har hatt et oppgjør med — ellers
 * ville makkeren du alltid spiller på lag med stukket av med rival-kortet og vist
 * et tomt regnskap. Deretter den du spilte med sist, så laveste `userId`.
 */
function findRival(mine: MyRound[], viewerUserId: string): RivalFact | null {
  type Tally = {
    userId: string;
    name: string | null;
    met: number;
    lastMetAt: number;
    wins: number;
    losses: number;
    ties: number;
    decided: number;
  };
  const tallies = new Map<string, Tally>();

  for (const { game, me } of mine) {
    const myRank = comparableRank(me.resultSummary);
    for (const other of activePlayers(game)) {
      if (other.userId === viewerUserId) continue;
      let tally = tallies.get(other.userId);
      if (!tally) {
        tally = {
          userId: other.userId,
          name: other.name,
          met: 0,
          lastMetAt: Number.NEGATIVE_INFINITY,
          wins: 0,
          losses: 0,
          ties: 0,
          decided: 0,
        };
        tallies.set(other.userId, tally);
      }
      tally.met += 1;
      tally.name = tally.name ?? other.name;
      tally.lastMetAt = Math.max(
        tally.lastMetAt,
        game.playedAt?.getTime() ?? Number.NEGATIVE_INFINITY,
      );

      const theirRank = comparableRank(other.resultSummary);
      if (myRank == null || theirRank == null) continue;
      if (myRank.kind !== theirRank.kind) continue;
      if (wereTeammates(myRank, theirRank)) continue;
      tally.decided += 1;
      if (myRank.value < theirRank.value) tally.wins += 1;
      else if (myRank.value > theirRank.value) tally.losses += 1;
      else tally.ties += 1;
    }
  }

  let best: Tally | null = null;
  for (const tally of tallies.values()) {
    if (best == null || beatsRival(tally, best)) best = tally;
  }
  if (best == null) return null;

  return {
    userId: best.userId,
    name: best.name,
    met: best.met,
    decided: best.decided,
    wins: best.wins,
    losses: best.losses,
    ties: best.ties,
  };
}

function beatsRival(
  a: { met: number; decided: number; lastMetAt: number; userId: string },
  b: { met: number; decided: number; lastMetAt: number; userId: string },
): boolean {
  if (a.met !== b.met) return a.met > b.met;
  if (a.decided !== b.decided) return a.decided > b.decided;
  if (a.lastMetAt !== b.lastMetAt) return a.lastMetAt > b.lastMetAt;
  return a.userId < b.userId;
}

/** Et utfall oversatt til en skala der lavere er bedre. */
type ComparableRank = {
  kind: ResultSummary['kind'];
  value: number;
  /** Delte utfallet med et lag — da kan en lik verdi bety «samme side». */
  isTeam: boolean;
};

/**
 * Oversetter et lagret utfall til en sammenliknbar rangering der lavere er bedre.
 * `kind` følger med så vi aldri måler placement mot matchplay.
 */
function comparableRank(summary: ResultSummary | null): ComparableRank | null {
  if (summary == null) return null;
  switch (summary.kind) {
    case 'placement':
      return { kind: 'placement', value: summary.rank, isTeam: summary.isTeam };
    case 'skins':
      return { kind: 'skins', value: summary.rank, isTeam: false };
    case 'matchplay':
      return {
        kind: 'matchplay',
        value:
          summary.outcome === 'win' ? 1 : summary.outcome === 'tie' ? 2 : 3,
        isTeam: true, // fourball/foursomes: en side kan ha to spillere
      };
    default:
      return null;
  }
}

/**
 * Sto de to på samme side? Da er runden et møte, men ikke et oppgjør.
 *
 * Uten denne ville makkeren din i fourball blitt «rivalen» du aldri har slått:
 * dere deler utfall, så hver eneste runde hadde havnet i uavgjort-kolonnen. To
 * spillere kan ikke begge vinne eller begge tape den samme matchen, så et likt
 * vinner- eller taper-utfall betyr med sikkerhet samme side. Et likt
 * uavgjort-utfall gjør det ikke — en match som endte all square er et ekte
 * oppgjør, og den teller.
 *
 * For lag-plasseringer er lik plassering nesten alltid samme lag. To lag kan dele
 * plassering i en ekte deling; da mister vi én uavgjort, og det er den billige
 * feilen å gjøre: kortet påstår heller for lite enn noe som ikke skjedde.
 */
function wereTeammates(mine: ComparableRank, theirs: ComparableRank): boolean {
  if (!mine.isTeam || !theirs.isTeam) return false;
  if (mine.value !== theirs.value) return false;
  // Matchplay: bare avgjorte matcher kan avsløre samme side (win=1, loss=3).
  if (mine.kind === 'matchplay') return mine.value !== 2;
  return true;
}

/**
 * Formtoppen, i to former så K3 kan velge: det beste sammenhengende
 * 3-rundersstrekket, og hele sesongen sett under ett (`summarizeTrendRounds`).
 * Begge regnes bare over komplette 18-runder, eldste først.
 */
function buildFormPeak(mine: MyRound[]): FormPeakFact {
  const complete = mine
    .map(({ game, me }) => {
      const holes = playedHoles(me);
      if (holes.length !== COMPLETE_ROUND_HOLES) return null;
      const { brutto, netto } = computeRoundScore(
        holes.map((h) => h.strokes),
        strokesBelongToMatches(game.cardMode ?? game.gameMode) ? null : me.courseHandicap,
      );
      if (brutto == null) return null;
      return { brutto, netto, playedAt: game.playedAt };
    })
    .filter((r): r is { brutto: number; netto: number | null; playedAt: Date | null } =>
      r != null,
    );

  if (complete.length === 0) return { stretch: null, season: null };

  const trendRounds: TrendRound[] = complete.map((r) => ({
    brutto: r.brutto,
    netto: r.netto,
  }));
  const season = summarizeTrendRounds(trendRounds);

  if (complete.length < FORM_PEAK_WINDOW) return { stretch: null, season };

  // Glidende vindu. Strengt `<` beholder det TIDLIGSTE vinduet ved likhet.
  let bestStart = 0;
  let bestSum = Number.POSITIVE_INFINITY;
  for (let i = 0; i + FORM_PEAK_WINDOW <= complete.length; i++) {
    let sum = 0;
    for (let j = i; j < i + FORM_PEAK_WINDOW; j++) sum += complete[j].brutto;
    if (sum < bestSum) {
      bestSum = sum;
      bestStart = i;
    }
  }

  return {
    stretch: {
      rounds: FORM_PEAK_WINDOW,
      averageBrutto: Math.round(bestSum / FORM_PEAK_WINDOW),
      fromDate: toIso(complete[bestStart].playedAt),
      toDate: toIso(complete[bestStart + FORM_PEAK_WINDOW - 1].playedAt),
    },
    season,
  };
}

// --- Som lag ----------------------------------------------------------------

/**
 * «Som lag»: året i formatene der dere delte ball.
 *
 * Her er poenget at slagene tilhører LAGET. I scramble, foursomes og patsome er
 * det kapteinen som eier scores-radene i basen (`teamScoreOwnerId`), men det er
 * en lagringsdetalj — på kortet får alle på laget runden, og ingen får en
 * personlig rekord av den.
 */
function buildTeamFacts(asTeam: MyRound[], viewerUserId: string): TeamFacts {
  type Tally = {
    userId: string;
    name: string | null;
    rounds: number;
    scoredRounds: number;
    bruttoSum: number;
  };
  const tallies = new Map<string, Tally>();
  let bestRound: TeamRoundFact | null = null;

  for (const { game, me } of asTeam) {
    const members = teamMembers(game, me);
    const mates = members
      .filter((m) => m.userId !== viewerUserId)
      .map((m) => ({ userId: m.userId, name: m.name }));
    const brutto = teamBrutto(members);

    for (const mate of mates) {
      let tally = tallies.get(mate.userId);
      if (!tally) {
        tally = {
          userId: mate.userId,
          name: mate.name,
          rounds: 0,
          scoredRounds: 0,
          bruttoSum: 0,
        };
        tallies.set(mate.userId, tally);
      }
      tally.rounds += 1;
      tally.name = tally.name ?? mate.name;
      if (brutto != null) {
        tally.scoredRounds += 1;
        tally.bruttoSum += brutto;
      }
    }

    if (brutto != null && (bestRound == null || brutto < bestRound.brutto)) {
      bestRound = {
        gameId: game.gameId,
        gameName: game.gameName,
        courseName: game.courseName,
        playedAt: toIso(game.playedAt),
        brutto,
        teammates: mates,
      };
    }
  }

  const teammates: TeammateFact[] = [...tallies.values()]
    .map((t) => ({
      userId: t.userId,
      name: t.name,
      rounds: t.rounds,
      scoredRounds: t.scoredRounds,
      averageBrutto:
        t.scoredRounds > 0 ? Math.round(t.bruttoSum / t.scoredRounds) : null,
    }))
    .sort(byTeammateQuality);

  const eligible = teammates.filter(
    (t) => t.scoredRounds >= TEAMMATE_MIN_ROUNDS && t.averageBrutto != null,
  );
  const bestAverage = eligible.length > 0 ? eligible[0].averageBrutto : null;

  return {
    rounds: asTeam.length,
    bestRound,
    teammates,
    bestTeammates:
      bestAverage == null
        ? []
        : eligible.filter((t) => t.averageBrutto === bestAverage),
  };
}

/**
 * Laget spilleren sto på. `team_number` er gruppa; uten den kan vi ikke skille
 * lagkamerat fra motstander, og da rapporterer vi heller ingen lagkamerater enn
 * å gjette feil (en scramble med to lag ville ellers gjort motstanderne til
 * makkere).
 */
function teamMembers(
  game: KavalkadeGame,
  me: KavalkadePlayerRound,
): KavalkadePlayerRound[] {
  if (me.teamNumber == null) return [me];
  return activePlayers(game).filter((p) => p.teamNumber === me.teamNumber);
}

/**
 * Lagets brutto: kortet rad-eieren førte. I en én-ball-runde er det bare ett
 * medlem som har alle 18 hullene; de andre har ingen eller bare sin egen halvdel
 * (patsome, hull 1–6). Vi tar derfor medlemmet med flest førte hull, med
 * `userId` som stabil tiebreaker, og krever komplett 18 som ellers.
 */
function teamBrutto(members: KavalkadePlayerRound[]): number | null {
  let owner: KavalkadePlayerRound | null = null;
  let ownerHoles = -1;
  for (const member of members) {
    const count = playedHoles(member).length;
    if (
      count > ownerHoles ||
      (count === ownerHoles && owner != null && member.userId < owner.userId)
    ) {
      owner = member;
      ownerHoles = count;
    }
  }
  return owner ? completeBrutto(owner) : null;
}

/** Best først: laveste snitt, så flest felles runder, så laveste `userId`.
 *  Lagkamerater uten komplett runde havner bakerst. */
function byTeammateQuality(a: TeammateFact, b: TeammateFact): number {
  if ((a.averageBrutto == null) !== (b.averageBrutto == null)) {
    return a.averageBrutto == null ? 1 : -1;
  }
  if (a.averageBrutto != null && b.averageBrutto != null && a.averageBrutto !== b.averageBrutto) {
    return a.averageBrutto - b.averageBrutto;
  }
  if (a.rounds !== b.rounds) return b.rounds - a.rounds;
  return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
}

// --- Gjengen ----------------------------------------------------------------

/**
 * Gjengens kavalkade, regnet over rundene spilleren delte med dem i året.
 *
 * Kretsen er «alle du har fullført minst ett spill med i året» (eieren,
 * 2026-09-16), og tallene kommer fra nettopp de rundene. Vi henter bevisst ikke
 * medspillernes ANDRE runder: et ferdig spill er ikke world-read (#1542), og
 * kavalkaden skal ikke bli en bakvei inn i tall spilleren ellers ikke ser.
 */
function buildGangFacts(games: KavalkadeGame[], viewerUserId: string): GangFacts {
  const names = new Map<string, string | null>();
  const wins = new Map<string, number>();
  const birdies = new Map<string, number>();
  const snowmen = new Map<string, number>();
  const played = new Map<string, number>();

  for (const game of games) {
    // Lagets ball gir ingen et personlig navn på et kort: birdiene og
    // snømennene i en scramble tilhører laget, men ligger lagret på kapteinen.
    // Seire teller derimot for alle — et lag-utfall er ekte for hvert medlem.
    const ownBall = !isTeamBallRound(game);

    for (const player of activePlayers(game)) {
      if (!names.has(player.userId) || names.get(player.userId) == null) {
        names.set(player.userId, player.name);
      }
      bump(played, player.userId, 1);
      if (isWinningSummary(player.resultSummary, { leagueFlight: game.leagueFlight })) {
        bump(wins, player.userId, 1);
      }

      if (!ownBall) continue;
      const achievements = countRoundAchievements(player.holes);
      bump(birdies, player.userId, achievements.birdie);
      bump(snowmen, player.userId, achievements.snowman);
    }
  }

  return {
    members: names.size,
    games: games.length,
    topWinner: pickLeader(wins, played, names, viewerUserId),
    mostBirdies: pickLeader(birdies, played, names, viewerUserId),
    mostSnowmen: pickLeader(snowmen, played, names, viewerUserId),
    tightestFinish: findTightestFinish(games.filter((g) => !isTeamBallRound(g))),
  };
}

function bump(counts: Map<string, number>, userId: string, by: number): void {
  if (by === 0) return;
  counts.set(userId, (counts.get(userId) ?? 0) + by);
}

/**
 * Alle med høyest tall (#3020, eieren 28.11: likt tall gir alle navnene). Den
 * første står i `userId`/`name`, resten i `tiedWith`, så et appbygg som bare
 * leser `name` fortsatt viser ett gyldig navn.
 *
 * Rekkefølgen er visningsrekkefølgen: den som åpner kavalkaden først når hen er
 * med, så flest spilte runder, så navnet (uten navn sist), så `userId`. Da står
 * spilleren selv alltid blant de tre navnene kortet viser.
 *
 * `null` når ingen har mer enn null — et tomt kort er bedre enn et kort som
 * kårer en tilfeldig «vinner» med 0.
 */
function pickLeader(
  counts: Map<string, number>,
  played: Map<string, number>,
  names: Map<string, string | null>,
  viewerUserId: string,
): GangLeaderFact | null {
  const top = Math.max(0, ...counts.values());
  if (top <= 0) return null;

  const tied: KavalkadePlayerRef[] = [...counts]
    .filter(([, count]) => count === top)
    .map(([userId]) => ({ userId, name: names.get(userId) ?? null }))
    .sort((a, b) => {
      if ((a.userId === viewerUserId) !== (b.userId === viewerUserId)) {
        return a.userId === viewerUserId ? -1 : 1;
      }
      const byPlayed = (played.get(b.userId) ?? 0) - (played.get(a.userId) ?? 0);
      if (byPlayed !== 0) return byPlayed;
      if ((a.name == null) !== (b.name == null)) return a.name == null ? 1 : -1;
      const byName = a.name != null && b.name != null ? a.name.localeCompare(b.name, 'nb') : 0;
      if (byName !== 0) return byName;
      return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
    });

  const [first, ...rest] = tied;
  return rest.length > 0 ? { ...first, count: top, tiedWith: rest } : { ...first, count: top };
}

/**
 * Tetteste oppgjør: runden der de to laveste komplette brutto-totalene lå nærmest
 * hverandre. Kallstedet har allerede silt bort én-ball-lagrunder — der ville de
 * to «spillerne» vært to kapteiner, og kortet hadde satt navnet deres på lagets
 * ball.
 *
 * Marginen måles i SLAG, ikke i modus-margin. En matchplay-margin («3&2») og en
 * plassering lar seg ikke sammenlikne på tvers av modi, mens et slag-gap betyr det
 * samme i alle runder. Bare komplette 18-runder er med, av samme grunn som resten
 * av brutto-tallene. Ved lik margin vinner den nyeste runden.
 */
function findTightestFinish(games: KavalkadeGame[]): TightestFinishFact | null {
  let best: TightestFinishFact | null = null;
  let bestPlayedAt = Number.NEGATIVE_INFINITY;

  for (const game of games) {
    const scored = activePlayers(game)
      .map((player) => {
        const brutto = completeBrutto(player);
        return brutto == null
          ? null
          : { userId: player.userId, name: player.name, brutto };
      })
      .filter((r): r is { userId: string; name: string | null; brutto: number } =>
        r != null,
      )
      .sort((a, b) =>
        a.brutto !== b.brutto
          ? a.brutto - b.brutto
          : a.userId < b.userId
            ? -1
            : 1,
      );

    if (scored.length < 2) continue;

    const [leader, runnerUp] = scored;
    const strokeMargin = runnerUp.brutto - leader.brutto;
    const playedAt = game.playedAt?.getTime() ?? Number.NEGATIVE_INFINITY;

    const tighter = best == null || strokeMargin < best.strokeMargin;
    const sameButNewer =
      best != null && strokeMargin === best.strokeMargin && playedAt > bestPlayedAt;
    if (!tighter && !sameButNewer) continue;

    best = {
      gameId: game.gameId,
      gameName: game.gameName,
      courseName: game.courseName,
      playedAt: toIso(game.playedAt),
      strokeMargin,
      leader,
      runnerUp,
    };
    bestPlayedAt = playedAt;
  }

  return best;
}
