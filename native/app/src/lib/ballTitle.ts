// #3199: navnet på en ball i et sluttspill, «Helgecupen, runde 1, ball A», på
// radene i Rundedagboka og på Hjem. Hvilken ball det er, skal alltid stå, så er
// navnet for langt for to linjer, kortes navnet på sluttspillet.
import { splitBallName } from '../../../../lib/knockout/roundPlan';
import type { KnockoutBracket } from '../../../../lib/knockout/setup';

/** Bredden av et tegn i Inter 600 på 15 pt, litt over snittet for norske navn. */
const CHAR = 9;
/** Så mye går bort når linje 1 brytes mellom to ord. */
const WRAP = 4;

/** `width`: bredden navnet har på skjermen. `fontScale`: tekststørrelsen på telefonen. */
export function ballTitle(name: string, bracket: KnockoutBracket, width: number, fontScale: number): string {
  const split = splitBallName(name, bracket);
  // Hardt mellomrom, så bokstaven aldri står alene på en linje.
  const ball = split.ball.replace(/ (\S+)$/, '\u00A0$1');
  const room = Math.floor(width / (CHAR * fontScale)) * 2 - WRAP - split.ball.length;
  const chars = Array.from(split.name);
  if (ball === '' || chars.length <= room) return `${split.name}${ball}`;
  return `${chars.slice(0, Math.max(room, WRAP) - 1).join('').trimEnd()}…${ball}`;
}
