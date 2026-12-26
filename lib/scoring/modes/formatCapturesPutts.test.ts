import { describe, it, expect } from 'vitest';
import { formatCapturesPutts } from './types';
import type { GameMode } from './types';

/**
 * Type-A: putt-fangst-scope. `formatCapturesPutts` styrer om hullsidene viser
 * putts-feltet. Putter startet som individuelle slag-/stableford-format (#939,
 * eier-valg 2026-06-29), men eieren valgte «Skjul» 2026-12-01 (#3042 funn 1):
 * ingen format fanger putter nå. Dataene i `scores.putts` står urørt.
 */

// Hele GameMode-unionen, eksplisitt listet så testen fanger en ny mode som
// glemmes (den må legges til her OG i predikatet — ellers feiler en av testene).
const ALL_MODES: GameMode[] = [
  'best_ball',
  'stableford',
  'modified_stableford',
  'singles_matchplay',
  'solo_strokeplay',
  'texas_scramble',
  'ambrose',
  'florida_scramble',
  'fourball_matchplay',
  'foursomes_matchplay',
  'greensome_matchplay',
  'chapman_matchplay',
  'wolf',
  'nassau',
  'skins',
  'bingo_bango_bongo',
  'nines',
  'round_robin',
  'acey_deucey',
  'shamble',
  'patsome',
  'gruesome_matchplay',
  'mini_cup',
  'mixed_round',
];

describe('formatCapturesPutts', () => {
  it.each(ALL_MODES)('returns false for every format, putts are hidden (#3042): %s', (mode) => {
    expect(formatCapturesPutts(mode)).toBe(false);
  });

  it('returns false for a mode the union does not know (fail closed, #1887)', () => {
    // Runtime-veien forbi `never`: en eldre app-binær eller en format-seed som
    // lander før deployen kan sende en modus unionen ikke har. Da skal
    // predikatet si nei, ikke gi tilbake modus-strengen (som er truthy).
    expect(formatCapturesPutts('future_mode' as unknown as GameMode)).toBe(false);
  });

  it('no format is in scope after the owner chose «Skjul» (#3042)', () => {
    const captured = ALL_MODES.filter((m) => formatCapturesPutts(m));
    expect(captured).toEqual([]);
  });
});
