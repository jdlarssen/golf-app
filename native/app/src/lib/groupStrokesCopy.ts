// #3042 K17: tekstene i arket «Slag i gruppa» og summen på hullsiden. Tallet og
// mønsteret regnes i `groupStrokes.ts`.

export const GROUP_STROKES_TEXT = {
  groupTitle: 'Slag i gruppa',
  matchTitle: 'Slag i matchen',
  playersIntro: 'Så mange slag får hver spiller på runden.',
  teamsIntro: 'Så mange slag får hvert lag på runden.',
  lowest: 'Færrest slag i matchen',
  close: 'Lukk',
} as const;

/** Under tittelen i et matchspill med forskjell. */
export function differenceIntro(seats: number): string {
  const others = seats === 2 ? 'Den andre får forskjellen.' : 'De andre får forskjellen.';
  return `Den som har færrest slag, får ingen. ${others}`;
}

/** «12», eller «+2» for et sete som gir slag tilbake, som «Dine slag». */
export function roundTotalValue(total: number): string {
  return total < 0 ? `+${-total}` : String(total);
}

/**
 * Summen i en setning på hullsiden: «24 slag på runden», eller «+2 på runden».
 * Etter hullets slag står den kortere: «Får 1 slag · 24 på runden».
 */
export function roundTotalPhrase(total: number, afterHoleStrokes: boolean): string {
  return afterHoleStrokes || total < 0
    ? `${roundTotalValue(total)} på runden`
    : `${total} slag på runden`;
}

/**
 * Hullets slag og summen: «Får 1 slag · 24 på runden», «8 slag på runden», eller
 * bare hullets slag når runden ikke viser en sum. `null` når det ikke er noe å
 * si; et sete uten slag på runden har `total` 0, og da står ingen sum.
 */
export function holeAndRoundStrokes(
  holeText: string | null,
  total: number | null,
): string | null {
  if (total === null || total === 0) return holeText;
  const round = roundTotalPhrase(total, holeText !== null);
  return holeText === null ? round : `${holeText} · ${round}`;
}
