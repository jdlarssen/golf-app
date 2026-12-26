import {
  cardModeOf,
  isAlternateShotMatchplay,
  isScrambleFamily,
  modeCollapsesToTeamCard,
  type GameMode,
} from '@/lib/scoring/modes/types';
import { halfForRange, type HoleRange } from '@/lib/scoring/holeSegment';

/**
 * Leverer én levering hele laget i dette formatet? (#1453)
 *
 * Sant i formatene der laget fører én ball hele runden: scramble-familien og
 * alternate-shot-matchplay. Der markerer leverings-kjernen alle lagets aktive,
 * uleverte rader i ett, så hvem som helst på laget kan levere lagets kort.
 * Patsome er bevisst utenfor: det bytter mellom egen ball og felles ball
 * midtveis, og hver spiller leverer sitt eget kort.
 *
 * Det ene hjemmet for regelen (#2200): leverings-kjernen og påminnelses-sveipen
 * spør begge her, så en påminnelse aldri går til noen som ikke kan levere.
 */
export function deliveryCoversWholeTeam(mode: GameMode): boolean {
  return isScrambleFamily(mode) || isAlternateShotMatchplay(mode);
}

/**
 * #3174: hva er låst på et hull? Det ene hjemmet; hullsiden på nett og i app spør her.
 *
 * En levering låser raden til den som leverte, og på et hull med felles ball
 * raden til laget. `hole` er hele hullet: runden er ikke i gang, mitt eget kort
 * er levert, eller alle radene er levert. `ownTeam`: en lagkamerat har levert,
 * men ikke jeg, så raden til laget er låst og kortet mitt er fortsatt åpent.
 *
 * Leverer én for hele laget (`deliveryCoversWholeTeam`), er lagets levering min.
 */
export function holeLockOf(args: {
  gameMode: GameMode;
  /** Runden er i gang. */
  active: boolean;
  /** Hullet har én rad per lag (`modeCollapsesToTeamCard`). */
  teamRows: boolean;
  /** Mitt eget kort er levert. */
  ownDelivered: boolean;
  /** Raden til laget mitt er levert. Leses bare når `teamRows` er sann. */
  ownRowDelivered: boolean;
  /** Hver rad på hullet: levert eller ikke. */
  rowsDelivered: readonly boolean[];
}): { hole: boolean; ownTeam: boolean } {
  const { gameMode, active, teamRows, ownDelivered, ownRowDelivered, rowsDelivered } = args;
  if (!active) return { hole: true, ownTeam: false };
  if (teamRows && deliveryCoversWholeTeam(gameMode)) return { hole: ownRowDelivered, ownTeam: false };
  if (ownDelivered) return { hole: true, ownTeam: false };
  return {
    hole: rowsDelivered.length > 0 && rowsDelivered.every(Boolean),
    ownTeam: teamRows && ownRowDelivered,
  };
}

/**
 * K11-3 (#3042): kortene «Lever scorekort» venter på etter eier, når et slag
 * serveren har avvist, ikke lenger skal sperre for andre spilleres kort. `null`
 * når leveringen låser et helt lagkort, og da teller hvert slag i køen som før.
 *
 * Samme to regler som leverings-kjernen (`submitScorecardCore.ts`):
 * - `teamSubmit`: et énball-lagformat der jeg har lag, låser hele lagets kort.
 * - #1466: en levering på andre halvdel av en delt cup-dag leverer også første
 *   halvdel, og hele laget der når søskenet er et énball-lagformat og jeg har
 *   lag. Lagets slag der ligger på kapteinens id, ikke på kortene under.
 *
 * Ellers: mitt kort og makkerkortene i leveringen (`alsoFor`), og hullene der
 * laget deler ball (#3174). Der kan lagets slag ligge på en lagkamerats rad, så
 * hullet står som «spiller:hull». Nett og app spør begge her.
 */
export function queueGateCards(args: {
  userId: string;
  gameMode: GameMode;
  /** Kolonnen som den er: et rundekort sier her hvilke hull laget deler. */
  modeConfig: unknown;
  holeRange: HoleRange;
  /** Alle på laget mitt, også jeg; tom uten lag. */
  teamIds: readonly string[];
  sibling: { gameMode: GameMode; myTeamNumber: number | null } | null;
  mateIds: readonly string[];
}): string[] | null {
  if (deliveryCoversWholeTeam(args.gameMode) && args.teamIds.length > 0) return null;
  const sibling = args.sibling;
  if (
    halfForRange(args.holeRange) === 'back9' &&
    sibling != null &&
    deliveryCoversWholeTeam(sibling.gameMode) &&
    sibling.myTeamNumber != null
  ) {
    return null;
  }
  const mode = cardModeOf(args.gameMode, args.modeConfig);
  const shared = Array.from({ length: 18 }, (_, i) => i + 1).filter((hole) => modeCollapsesToTeamCard(mode, hole));
  const teammates = args.teamIds.filter((id) => id !== args.userId);
  return [args.userId, ...args.mateIds, ...teammates.flatMap((id) => shared.map((hole) => `${id}:${hole}`))];
}
