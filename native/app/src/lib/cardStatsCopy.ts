// #3042 K16-3: ordene i statistikken under kortet etter runden. Ordene for
// birdie, par og bogey er hullsidens (`TERM_LABELS`), så de leses likt.
// Under formene står «Dobbel», som på knappene på hullsiden (`SHORT_LABELS`):
// med fem grupper er hver bare 60 pt bred, og «Dobbeltbogey» ble delt midt i
// ordet. Skjermleseren får hele ordet.
import type { CardStrokeGroups } from '../../../../lib/scorecard/cardStats';
import { SHORT_LABELS, TERM_LABELS } from './strokeTermText';

export const CARD_STATS_TEXT = {
  /** Skjermleserens innledning før tallene. */
  spokenIntro: 'Hullene',
  labels: {
    eagle: 'Eagle eller bedre',
    birdie: TERM_LABELS.birdie,
    par: TERM_LABELS.par,
    bogey: TERM_LABELS.bogey,
    double: 'Dobbeltbogey eller verre',
  } satisfies Record<keyof CardStrokeGroups, string>,
  /** Det som står under formene. */
  shown: {
    eagle: 'Eagle eller bedre',
    birdie: TERM_LABELS.birdie,
    par: TERM_LABELS.par,
    bogey: TERM_LABELS.bogey,
    double: `${SHORT_LABELS.doubleBogey} eller verre`,
  } satisfies Record<keyof CardStrokeGroups, string>,
} as const;

/** «Hullene: Birdie 1, Par 4, Bogey 8, Dobbeltbogey eller verre 3». */
export function cardStatsSpoken(groups: CardStrokeGroups, shown: readonly (keyof CardStrokeGroups)[]): string {
  const parts = shown.map((key) => `${CARD_STATS_TEXT.labels[key]} ${groups[key]}`);
  return `${CARD_STATS_TEXT.spokenIntro}: ${parts.join(', ')}`;
}
