// #3199: tekstene om matchene i en minicup, tegn for tegn fra `miniCup` i
// `messages/no.json` (låst i `miniCupCopy.test.ts`). Setningene velges i
// `lib/leaderboard/miniCupText.ts`, som nettet også bruker. Appen importerer
// ikke kildefila: den er stor, og Metro shaker ikke JSON.
import type { MiniCupT } from '../../../../lib/leaderboard/miniCupText';
import { formatMessage } from './kavalkadeCopy';

export const MINI_CUP_TEXT = {
  unknownSetup: 'Appen kjenner ikke dette oppsettet ennå',
  unknownSetupWeb: 'Nettsiden kjenner ikke dette oppsettet ennå',
  unknownSetupBody: 'Du kan fortsatt føre slag.',
  level: 'Likt',
  up: '{n} opp',
  against: '{match, select, semifinal {Semifinale} final {Finale} other {Bronsefinale}} mot {name}',
  matchName: '{match, select, final {Finale} other {Bronsefinale}}',
  versus: '{a} mot {b}',
  startsNow: 'Matchen starter nå',
  levelAfter: 'Likt etter hull {hole}',
  youLead: 'Du leder med {n} hull etter hull {hole}',
  otherLeads: '{name} leder med {n} hull etter hull {hole}',
  upAfter: '{n} opp etter hull {hole}',
  downAfter: '{n} ned etter hull {hole}',
  holeLabel: 'Hull {hole}:',
  next: {
    finals: 'finaler',
    final: 'finale',
    bronze: 'bronsefinale',
  },
  inFinal: 'Du er i finalen',
  inBronze: 'Du spiller bronsefinale',
  youWonSemifinal: 'Du vant semifinalen {margin}',
  youLostSemifinal: 'Du tapte semifinalen {margin}',
  otherWonSemifinal: '{name} vant semifinalen {margin}',
  otherLostSemifinal: '{name} tapte semifinalen {margin}',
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
  youWonMatch: 'Du vant {match, select, semifinal {semifinalen} final {finalen} other {bronsefinalen}}',
  youLostMatch: 'Du tapte {match, select, semifinal {semifinalen} final {finalen} other {bronsefinalen}}',
  marginAgainst: '{margin} mot {name}',
  otherWon: '{name} vant {margin}',
  finalsWait: 'Finalene venter',
  finalWaits: 'Finalen venter',
  bronzeWaits: 'Bronsefinalen venter',
  ownSemifinalLacks: 'Semifinalen din mangler slag på hull {hole}.',
  semifinalLacks: 'Semifinalen mellom {a} og {b} mangler slag på hull {hole}.',
  notDecided: 'Ikke avgjort',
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
  finalsNotSet: 'Finalene settes opp når begge semifinalene er avgjort.',
  finalsNeverSet:
    'Finalene ble ikke satt opp. {open, select, one {En semifinale} other {Semifinalene}} ble ikke avgjort.',
  openSeat: 'Ledig plass',
  aWon: '{name} vant',
  versusWord: 'mot',
  section: {
    final: 'Finale · hull {from}–{to}',
    bronze: 'Bronsefinale · hull {from}–{to}',
    finals: 'Finaler · hull {from}–{to}',
    semifinals: 'Semifinaler · hull {from}–{to}',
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
  openFinals:
    '{match, select, final {Finalen har ingen vinner ennå. Avslutter du nå, står den uten vinner.} bronze {Bronsefinalen har ingen vinner ennå. Avslutter du nå, står den uten vinner.} other {Finalen og bronsefinalen har ingen vinner ennå. Avslutter du nå, står de uten vinner.}}',
  wonCup: '{name} vant <gold>sluttspillet</gold>',
  finalSummary: 'Finalen: {margin} mot {name}',
  finalSummaryLevel: 'Finalen: likt mot {name}',
  place: 'Plass',
  player: 'Spiller',
  you: 'Du',
} as const;

/** Varselet når en retting bytter finalistene. Bare appen har det, så det står ikke i `MINI_CUP_TEXT`. */
export const FINALS_CHANGED_TEXT = {
  /** De fire, finalen først. */
  changed: ([a, b, c, d]: readonly string[]) =>
    `Finalen er endret. Nå møtes ${a} og ${b} i finalen, og ${c} og ${d} i bronsefinalen.`,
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
