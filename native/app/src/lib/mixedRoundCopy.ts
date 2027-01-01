// #3209: tekstene om Byttelag, tegn for tegn fra `mixedRound` i
// `messages/no.json` (låst i `mixedRoundCopy.test.ts`). Setningene velges i
// `lib/leaderboard/mixedRoundText.ts`, som nettet også bruker. Appen importerer
// ikke kildefila: den er stor, og Metro shaker ikke JSON.
import type { MixedRoundT } from '../../../../lib/leaderboard/mixedRoundText';
import { formatMessage } from './kavalkadeCopy';

export const MIXED_ROUND_TEXT = {
  you: 'Du',
  list: '{a} og {b}',
  figure: '{n, plural, other {#}}',
  playWith: 'Du spiller med {name}',
  playAgainst: 'Du møter {name}',
  playAlone: 'Du spiller alene',
  hasWithdrawn: '{names} har trukket seg',
  all: 'Alle mot alle',
  bestBallAgainst: 'Best ball mot {names}',
  single: 'Singel',
  lowestNet: 'Laveste netto tar hullet',
  lowestGross: 'Laveste score tar hullet',
  points: '{n, plural, other {#\u00a0poeng}}',
  pointsForPart: '{n, plural, other {#\u00a0poeng}} for hull\u00a0{holes}',
  pointsMoved: '{n, plural, other {#\u00a0poeng}}, {moved, plural, other {#}} fra hull\u00a0{holes}',
  noPointsOnHole: 'Hullet gir ingen poeng.',
  needsAllScores: 'Hullet teller når {game, select, singles {begge} other {alle}} har score. Plukket du opp ballen, før scoren du ville fått.',
  holeLabel: 'Hull {hole}:',
  next: {
    teams: 'nye lag',
    opponent: 'ny motstander',
    best_ball: 'best ball',
    singles: 'singler',
    all: 'alle mot alle',
  },
  seat: {
    partner: 'På laget ditt',
    meets: 'Møter {who, select, you {deg} other {{name}}}',
    gets: 'får {n} slag',
    getsAlone: 'Får {n} slag',
  },
  place: '{rank}. plass',
  placeShared: 'Delt {rank}. plass',
  ofPlayers: 'av {size, plural, one {# spiller} other {# spillere}}',
  pointsAfter: '{n, plural, other {# poeng}} etter {holes} hull',
  afterHoles: 'Etter {n} hull',
  noHoles: 'Ingen hull er spilt ennå',
  howPoints: 'Slik kom poengene',
  column: {
    holes: 'Hull',
    game: 'Spill',
  },
  holesLabel: 'Hull {holes}',
  game: {
    best_ball: 'Best ball',
    singles: 'Singler',
    all: 'Alle mot alle',
  },
  missing: 'Hull {holes} mangler score og teller ikke.',
  missingInOne: 'Hull {holes} mangler score i én av singlene og teller ikke der.',
  openAtEnd: 'Hull {holes} mangler score fra {names}. {when, select, now {Avslutter du nå} other {Avslutter du uten å trekke noen}}, gir {what, select, part {hull {part}} other {{count, plural, one {hullet} other {hullene}}}} ingen poeng{one, select, yes { i den singelen} other {}}{moved, select, yes {, og poengene fra hull {movedFrom} faller bort} other {}}.',
  unplayedAtEnd: 'Hull {part} er ikke spilt ferdig. {when, select, now {Avslutter du nå} other {Avslutter du uten å trekke noen}}, gir de ingen poeng{one, select, yes { i den ene singelen} other {}}.',
  partWithoutPoints: 'Ingen fikk poeng i denne delen.',
  standing: {
    leads: '{names} leder med {n} hull. {left} hull igjen.',
    leadsAgainst: '{name} leder med {n} hull mot {other}. {left} hull igjen.',
    level: '{names} står likt. {left} hull igjen.',
    teamsLevel: 'Lagene står likt. {left} hull igjen.',
    sharedLead: '{names} deler ledelsen. {left} hull igjen.',
    allLevel: 'Alle står likt. {left} hull igjen.',
  },
  hidden: 'Poengene er skjult til arrangøren avslutter spillet.',
  withdraw: {
    self: 'Du trekker deg fra et pågående spill. {lost, select, no {Poengene du har vunnet, står, men du får ingen plassering.} other {Du får ingen plassering. {points}}} Scorekortet ditt låses. Du kan angre så lenge spillet pågår.',
    organiser: '{name} får ingen plassering. {lost, select, no {Poengene som er vunnet, står.} other {{points}}}',
    ending: 'Trukne spillere får ingen plassering. {lost, select, no {Poengene de har vunnet, står.} other {Poengene til og med det siste hullet de har score på, står.}}',
    points: {
      kept: 'Poengene til og med hull {hole} står.',
      restForPlayer: '{who, select, you {Du} other {{name}}} får ingen poeng for hullene etter det.',
      restForAll: 'Poeng etter {same, select, yes {det} other {hull {end}}} faller bort for alle.',
      noMore: 'Det blir ikke flere poeng etter {same, select, yes {det} other {hull {end}}}.',
      none: 'Poengene i runden faller bort for {who, select, you {deg} other {{name}}}.',
      nobody: 'Runden gir ingen poeng til noen.',
      holes: 'Poengene på hull {holes} faller bort for alle.',
      part: 'Hull {part} gir da ingen poeng{one, select, yes { i den ene singelen} other {}}.',
      unknown: 'Poengene til og med det siste hullet {who, select, you {du} other {{name}}} har score på, står.',
      ifWithdrawn: '{who, select, you {Hvis du trekker deg} other {Hvis {name} trekkes}}: {points}',
      several: 'Trekkes flere, gjelder det laveste hullet.',
      allButOne: 'Trekkes alle unntatt én, får den siste ingen poeng for hull der de andre mangler score.',
    },
    missing: '{who, select, you {Du} other {{name}}} mangler score på hull {holes}. {count, plural, one {Er det spilt, før scoren først.} other {Er de spilt, før scorene først.}}',
    missingDelivered: '{who, select, you {Du} other {{name}}} mangler score på hull {holes}, og kortet er levert. {count, plural, one {Er hullet spilt} other {Er hullene spilt}}, {who, select, you {må kortet åpnes før {count, plural, one {scoren} other {scorene}} kan føres.} other {åpne kortet og før {count, plural, one {scoren} other {scorene}} først.}}',
    undo: 'Angrer du, regnes runden som om {who, select, you {du aldri trakk deg} other {{name} aldri trakk seg}}. Poeng de andre fikk på hull uten score, kan falle bort.',
    noSeat: 'Spilleren har ingen plass i oppsettet og kan ikke bli med igjen.',
    pointsStand: 'Poengene du har vunnet, står, men du får ingen plassering.{next, select, undo { Du kan angre så lenge spillet er aktivt.} organiser { Er det feil, si fra til arrangøren.} other {}}',
    notice: 'Du har trukket deg. Poengene du har vunnet, står, men du får ingen plassering.',
    finishing: 'Avslutter du nå, blir spillere uten hake stående som ikke levert. Scorene de rakk å registrere, teller fortsatt. {ending} Resten låses, og tavla åpnes for alle.',
    scoresFirst: 'Mangler en spiller score på hull som er spilt, før scorene først.',
  },
} as const;

/** `t` fra `useTranslations('mixedRound')`, med punktum-stier som `'seat.gets'`. */
export const mixedRoundT: MixedRoundT = (key, values) => {
  let node: unknown = MIXED_ROUND_TEXT;
  for (const part of key.split('.')) {
    node = node !== null && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined;
  }
  if (typeof node !== 'string') throw new Error(`mixedRoundT: unknown key «${key}»`);
  return formatMessage(node, values);
};
