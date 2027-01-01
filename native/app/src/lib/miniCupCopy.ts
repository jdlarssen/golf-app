// #3199: tekstene om matchene i en minicup, tegn for tegn fra `miniCup` i
// `messages/no.json` (låst i `miniCupCopy.test.ts`). Setningene velges i
// `lib/leaderboard/miniCupText.ts`, som nettet også bruker. Appen importerer
// ikke kildefila: den er stor, og Metro shaker ikke JSON.
import { knockoutMatchName } from '../../../../lib/knockout/bracket';
import { matchNameNo } from '../../../../lib/knockout/matchNameNo';
import type { KnockoutBracket } from '../../../../lib/knockout/setup';
import type { MiniCupT } from '../../../../lib/leaderboard/miniCupText';
import { formatMessage } from './kavalkadeCopy';

export const MINI_CUP_TEXT = {
  unknownSetup: 'Appen kjenner ikke dette oppsettet ennå',
  unknownSetupWeb: 'Nettsiden kjenner ikke dette oppsettet ennå',
  unknownSetupUpdate: 'Oppdater appen.',
  unknownSetupBody: 'Du kan fortsatt føre slag.',
  level: 'Likt',
  up: '{n} opp',
  against:
    '{match, select, round_of_16 {Åttedelsfinale} quarter_final {Kvartfinale} semifinal {Semifinale} final {Finale} placing {Plasskamp} for_place {Om {place}. plass} other {Bronsefinale}} mot {name}',
  forPlaceAgainst: 'Kamp om {place}. plass mot {name}',
  matchName:
    '{match, select, round_of_16 {Åttedelsfinale} quarter_final {Kvartfinale} semifinal {Semifinale} final {Finale} placing {Plasskamp} for_place {Om {place}. plass} other {Bronsefinale}}',
  versus: '{a} mot {b}',
  startsNow: 'Matchen starter nå',
  levelAfter: 'Likt etter hull {hole}',
  youLead: 'Du leder med {n} hull etter hull {hole}',
  otherLeads: '{name} leder med {n} hull etter hull {hole}',
  upAfter: '{n} opp etter hull {hole}',
  downAfter: '{n} ned etter hull {hole}',
  holeLabel: 'Hull {hole}:',
  holes: 'Hull {from}–{to}',
  next: {
    finals: 'finaler',
    match: 'neste match',
    named:
      '{match, select, quarter_final {kvartfinale} semifinal {semifinale} final {finale} placing {plasskamp} for_place {om {place}. plass} other {bronsefinale}}',
  },
  youPlayNext:
    '{match, select, quarter_final {Du er i kvartfinalen} semifinal {Du er i semifinalen} final {Du er i finalen} placing {Du spiller plasskamp} for_place {Du spiller om {place}. plass} other {Du spiller bronsefinale}}',
  youWonBy:
    'Du vant {match, select, round_of_16 {åttedelsfinalen} quarter_final {kvartfinalen} placing {plasskampen} other {semifinalen}} {margin}',
  youLostBy:
    'Du tapte {match, select, round_of_16 {åttedelsfinalen} quarter_final {kvartfinalen} placing {plasskampen} other {semifinalen}} {margin}',
  otherWonBy:
    '{name} vant {match, select, round_of_16 {åttedelsfinalen} quarter_final {kvartfinalen} placing {plasskampen} other {semifinalen}} {margin}',
  otherLostBy:
    '{name} tapte {match, select, round_of_16 {åttedelsfinalen} quarter_final {kvartfinalen} placing {plasskampen} other {semifinalen}} {margin}',
  onHole: 'på hull {hole}',
  youEndedLevel: 'Du og {name} endte likt.',
  endedLevel: '{a} og {b} endte likt.',
  tieShort: {
    last_hole_won: '{who, select, you {Du} other {{name}}} vant et hull sist.',
    fewest_strokes: '{who, select, you {Du} other {{name}}} hadde færrest slag netto.',
    lowest_handicap: '{who, select, you {Du} other {{name}}} har lavest handicap.',
    setup_order: '{who, select, you {Du} other {{name}}} står først i oppsettet.',
  },
  otherMatch: '{match, select, final {Finale} other {Bronse}}:',
  youWonMatch:
    'Du vant {match, select, round_of_16 {åttedelsfinalen} quarter_final {kvartfinalen} semifinal {semifinalen} final {finalen} placing {plasskampen} for_place {kampen om {place}. plass} other {bronsefinalen}}',
  youLostMatch:
    'Du tapte {match, select, round_of_16 {åttedelsfinalen} quarter_final {kvartfinalen} semifinal {semifinalen} final {finalen} placing {plasskampen} for_place {kampen om {place}. plass} other {bronsefinalen}}',
  marginAgainst: '{margin} mot {name}',
  otherWon: '{name} vant {margin}',
  finalsWait: 'Finalene venter',
  nextMatchWaits: 'Neste match venter',
  matchWaits:
    '{match, select, quarter_final {Kvartfinalen} semifinal {Semifinalen} final {Finalen} placing {Plasskampen} for_place {Kampen om {place}. plass} other {Bronsefinalen}} venter',
  ownMatchLacks:
    '{match, select, round_of_16 {Åttedelsfinalen} quarter_final {Kvartfinalen} placing {Plasskampen} other {Semifinalen}} din mangler slag på hull {hole}.',
  matchLacks:
    '{match, select, round_of_16 {Åttedelsfinalen} quarter_final {Kvartfinalen} placing {Plasskampen} other {Semifinalen}} mellom {a} og {b} mangler slag på hull {hole}.',
  notDecided: 'Ikke avgjort',
  openFinals:
    '{match, select, final {Finalen har ingen vinner ennå. Avslutter du nå, står den uten vinner.} bronze {Bronsefinalen har ingen vinner ennå. Avslutter du nå, står den uten vinner.} other {Finalen og bronsefinalen har ingen vinner ennå. Avslutter du nå, står de uten vinner.}}',
  openMatches:
    '{n, plural, one {{match, select, round_of_16 {Åttedelsfinalen} quarter_final {Kvartfinalen} semifinal {Semifinalen} final {Finalen} placing {Plasskampen} for_place {Kampen om {place}. plass} other {Bronsefinalen}} har ingen vinner ennå. Avslutter du nå, {later, select, yes {kan du avgjøre den etterpå} other {står den uten vinner}}.} other {{n} matcher har ingen vinner ennå. Avslutter du nå, {later, select, yes {kan du avgjøre dem etterpå} other {står de uten vinner}}.}}',
  byOrganiser: 'Avgjort av arrangøren',
  seat: {
    meets: 'Møter {who, select, you {deg} other {{name}}}',
    won: 'Vant mot {who, select, you {deg} other {{name}}}',
    lost: 'Tapte mot {who, select, you {deg} other {{name}}}',
    level: 'Likt mot {name} etter hull {hole}',
    up: '{n} opp mot {name} etter hull {hole}',
    down: '{n} ned mot {name} etter hull {hole}',
    gets: 'får {n} slag',
  },
  boardTitle: 'Stillingen',
  noHoles: 'Ingen hull er spilt ennå',
  afterHole: 'Etter hull {hole}',
  leadsAfter: '{name} leder etter hull {hole}',
  startsOn: 'Starter på hull {hole}',
  rowStart: 'starter på hull {hole}',
  rowAfter: 'etter hull {hole}',
  finalsNotSet: 'Finalene settes opp når begge semifinalene er avgjort.',
  matchesNotSet:
    'Matchene settes opp når begge {match, select, round_of_16 {åttedelsfinalene} quarter_final {kvartfinalene} placing {plasskampene} other {semifinalene}} er avgjort.',
  finalsNeverSet:
    'Finalene ble ikke satt opp. {open, select, one {En semifinale} other {Semifinalene}} ble ikke avgjort.',
  matchesNeverSet:
    'Matchene ble ikke satt opp. {open, select, one {{match, select, round_of_16 {En åttedelsfinale} quarter_final {En kvartfinale} placing {En plasskamp} other {En semifinale}}} other {{match, select, round_of_16 {Åttedelsfinalene} quarter_final {Kvartfinalene} placing {Plasskampene} other {Semifinalene}}}} ble ikke avgjort.',
  openSeat: 'Ledig plass',
  aWon: '{name} vant',
  versusWord: 'mot',
  section: {
    match:
      '{match, select, round_of_16 {Åttedelsfinale} quarter_final {Kvartfinale} semifinal {Semifinale} final {Finale} placing {Plasskamp} for_place {Om {place}. plass} other {Bronsefinale}} · hull {from}–{to}',
    finals: 'Finaler · hull {from}–{to}',
    first:
      '{match, select, round_of_16 {Åttedelsfinaler} quarter_final {Kvartfinaler} placing {Plasskamper} other {Semifinaler}} · hull {from}–{to}',
  },
  tie: {
    last_hole_won:
      '{name} {match, select, semifinal {gikk videre} other {vant}} på sist vunnet hull, hull {hole}.',
    fewest_strokes:
      '{name} {match, select, semifinal {gikk videre} other {vant}} med færrest slag netto, {a} mot {b}.',
    lowest_handicap: '{name} {match, select, semifinal {gikk videre} other {vant}} med lavest handicap.',
    setup_order:
      '{name} {match, select, semifinal {gikk videre} other {vant}}. Alt var likt, og {name} står først i oppsettet.',
  },
  wonCup: '{name} vant <gold>sluttspillet</gold>',
  finalSummary: '{match, select, for_place {Om {place}. plass} other {Finalen}}: {margin} mot {name}',
  finalSummaryLevel: '{match, select, for_place {Om {place}. plass} other {Finalen}}: likt mot {name}',
  finalSummaryOrganiser:
    '{match, select, for_place {Om {place}. plass} other {Finalen}} mot {name}: avgjort av arrangøren',
  secondInBall: '{name} er nr. 2 i ball {ball}',
  hero: {
    won: '{name} vant\nsluttspillet',
    next: '{name} er\n{match, select, final {i finalen} other {i semifinalen}}',
    place: '{name} fikk\n{place}. plass',
    done: 'Du er ferdig. Delt {place}. plass',
  },
  place: 'Plass',
  player: 'Spiller',
  roundOneOfTwo: 'Runde 1 av 2',
  orderInBall: 'Nr.',
  playerInBall: 'Spiller i ball {ball}',
  orderHeading: 'Rekkefølgen i ball {ball}',
  you: 'Du',
  list: {
    round: 'Runde {round}',
    matchesDone: '{n, plural, one {1 match ferdig} other {{n} matcher ferdige}}',
    ball: 'Ball {ball}',
    ballPlaces: 'Ball {ball} · plass {from}–{to}',
    inBall: 'ball {ball}',
    clock: 'kl. {time}',
    meets: 'Du møter {name} {match, select, round_of_16 {i åttedelsfinalen} quarter_final {i kvartfinalen} semifinal {i semifinalen} final {i finalen} placing {i plasskampen} for_place {om {place}. plass} other {i bronsefinalen}}',
    round2NotSet: 'Runde 2 er ikke satt opp ennå',
    place: 'Du fikk {place}. plass',
    shared: 'Ferdig. Delt {place}. plass',
    waits: 'Du er ferdig i ball {ball}',
    waitsWhy: 'Resten er klart når ballen er avsluttet og alle matchene har en vinner.',
    noSeat: 'Du har ingen match ennå',
    noSeatWhy: 'Arrangøren må gi deg en plass.',
    out: 'Du er ikke med i runde 2',
    outWhy: 'En annen spiller har plassen.',
    winnerOf: 'vinneren av ball {ball}',
    rankIn: 'nr. {rank} i ball {ball}',
    winnersMeet: 'vinnerne møtes',
    losersMeet: 'taperne møtes',
    leads: '{name} leder med {n} hull',
    level: 'likt',
    decide: 'Avgjør matchen',
    changeDecision: 'Endre valget',
    corrected: 'Rettet etter at runde 2 ble satt opp',
    ballDeleted: 'Ballen er slettet',
    round2BallDeleted: 'En ball er slettet. Plassene i den ballen avgjøres ikke.',
    stopped: 'En ball er slettet. Sluttspillet kan ikke fortsette.',
    organiserGone: 'Arrangøren er ikke med lenger.',
  },
  home: {
    deleted: 'En ball er slettet',
    stopped: 'kan ikke fortsette',
    setUpRound2: 'Runde 1 er ferdig. Sett opp runde 2',
    players: '{n} spillere',
    noWinner: 'En match har ingen vinner ennå',
    canDecide: 'du kan avgjøre den',
    underWay:
      '{match, select, round_of_16 {Åttedelsfinalen} quarter_final {Kvartfinalen} semifinal {Semifinalen} final {Finalen} placing {Plasskampen} for_place {Kampen om {place}. plass} other {Bronsefinalen}} mot {name} er i gang',
    round: 'runde {round}',
    round2On: 'runde 2 spilles {day}',
    round2NotSet: 'runde 2 er ikke satt opp ennå',
  },
  tree: {
    column: '{match, select, round_of_16 {Åttedelsfinaler} quarter_final {Kvartfinaler} semifinal {Semifinaler} other {Finale}}',
    either: '{a} eller {b}',
    winnerOfEither: 'vinneren av ball {a} eller {b}',
    openSeat: 'ledig plass',
    places: 'Matchene om plass',
    placings: 'Plasskampene i runde 1',
    semifinalLosers: 'taperne i semifinalene',
  },
  sheet: {
    noBoth: 'Ingen hull har slag fra begge ennå',
    lacks: 'Hull {holes} mangler slag.',
    and: '{list} og {last}',
    after: 'Avgjort på hull {hole}. Hull {holes} teller ikke i matchen.',
    hole: 'Hull',
    par: 'Par',
    standing: 'Stilling',
    won: 'Vant hullet',
    gets: 'Får {n} slag på hullet',
    spoken: {
      hole: 'Hull {hole}, par {par}.',
      strokes: '{name} {n} slag.',
      strokesGets: '{name} {n} slag, får {gets} slag på hullet.',
      gets: '{name} får {n} slag på hullet.',
      lacks: '{name} mangler slag.',
      notPlayed: 'Ikke spilt.',
      won: '{name} vant hullet.',
      halved: 'Delt.',
      notCounted: 'Teller ikke i matchen.',
    },
  },
} as const;

/** Varselet når en retting bytter finalistene. Bare appen har det, så det står ikke i `MINI_CUP_TEXT`. */
export const FINALS_CHANGED_TEXT = {
  /** De fire, matchen om de beste plassene først. `bracket`: ballen i et sluttspill over to runder. */
  changed: ([a, b, c, d]: readonly string[], bracket?: KnockoutBracket | null) => {
    const [first, second] = (['final', 'bronze'] as const).map((id) =>
      matchNameNo(knockoutMatchName(bracket, id)),
    );
    return `${first[0].toUpperCase()}${first.slice(1)} er endret. Nå møtes ${a} og ${b} i ${first}, og ${c} og ${d} i ${second}.`;
  },
  why: 'Et tall på hull 1–9 er endret.',
  dismiss: 'OK',
} as const;

/** `t` fra `useTranslations('miniCup')`, med punktum-stier som `'seat.won'`. */
export const miniCupT: MiniCupT = (key, values) => {
  let node: unknown = MINI_CUP_TEXT;
  for (const part of key.split('.')) {
    node = node !== null && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined;
  }
  if (typeof node !== 'string') throw new Error(`miniCupT: unknown key «${key}»`);
  return formatMessage(node, values);
};
