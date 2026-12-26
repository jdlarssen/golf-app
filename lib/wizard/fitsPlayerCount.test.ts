/**
 * Type-A pure-logic tests for fitsPlayerCount.
 *
 * One test per rule cluster; it.each covers representative counts including
 * boundary, off-by-one, odd-vs-even, and multiple-of-N edges.
 *
 * Does NOT assert UI behaviour — that lives in GameWizard.test.tsx.
 */

import { describe, it, expect } from 'vitest';
import {
  fitsPlayerCount,
  registrationPlayerCap,
  soloPlayerCap,
} from './fitsPlayerCount';
import type { GameMode } from '@/lib/scoring/modes/types';

// ── stableford / modified_stableford: 1+ (solo OR par config) ────────────────

describe('fitsPlayerCount — stableford', () => {
  it.each([
    [1, true],
    [2, true],
    [3, true],
    [8, true],
  ])('stableford n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('stableford', n)).toBe(expected);
  });

  it('stableford n=0 → false', () => {
    expect(fitsPlayerCount('stableford', 0)).toBe(false);
  });
});

describe('fitsPlayerCount — modified_stableford', () => {
  it.each([
    [1, true],
    [2, true],
    [4, true],
  ])('modified_stableford n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('modified_stableford', n)).toBe(expected);
  });
});

// ── solo_strokeplay: 1+ ──────────────────────────────────────────────────────

describe('fitsPlayerCount — solo_strokeplay', () => {
  it.each([
    [1, true],
    [2, true],
    [8, true],
  ])('solo_strokeplay n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('solo_strokeplay', n)).toBe(expected);
  });

  it('solo_strokeplay n=0 → false', () => {
    expect(fitsPlayerCount('solo_strokeplay', 0)).toBe(false);
  });
});

// ── singles_matchplay: exactly 2 ─────────────────────────────────────────────

describe('fitsPlayerCount — singles_matchplay', () => {
  it.each([
    [1, false],
    [2, true],
    [3, false],
    [4, false],
  ])('singles_matchplay n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('singles_matchplay', n)).toBe(expected);
  });
});

// ── best_ball: even 2–40 (#374, #2148) ───────────────────────────────────────

describe('fitsPlayerCount — best_ball (even 2–40 per #2148)', () => {
  it.each([
    [1, false],
    [2, true],
    [3, false],
    [4, true],
    [5, false],
    [6, true],
    [7, false],
    [8, true],
    [9, false],
    [10, true], // five pairs (#2148)
    [12, true],
    [40, true], // 20 pairs
    [41, false],
    [42, false], // over the cap
  ])('best_ball n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('best_ball', n)).toBe(expected);
  });
});

// ── texas_scramble: 4–40 — needs ≥2 teams to be a tournament (#467, #2148) ───
// Teams of 2, 3 or 4; a single team is not a competition, so the floor is 4.
// The 40-player cap from teamFormatLimits is the ceiling.

describe('fitsPlayerCount — texas_scramble (2–4 per lag, minst 2 lag, opptil 40 spillere, #467 + #2148)', () => {
  it.each([
    [1, false],
    [2, false],  // bare 1 lag à 2 — ingen turnering
    [3, false],  // bare 1 lag à 3 — ingen turnering
    [4, true],   // 2 lag à 2
    [5, true],   // 3/2 (#2569)
    [6, true],   // 3 lag à 2 ELLER 2 lag à 3
    [7, true],   // 4/3 (#2569)
    [8, true],   // 4 lag à 2 ELLER 2 lag à 4
    [9, true],   // 3 lag à 3 (#2009)
    [10, true],  // 5 lag à 2 (#2148)
    [12, true],  // 4 lag à 3 (#2009)
    [14, true],  // 7 lag à 2
    [16, true],  // 4 lag à 4
    [17, true],  // 4/4/3/3/3 (#2569)
    [20, true],  // 10 par / 5 lag à 4
    [40, true],  // 20 par / 10 lag à 4
    [42, false], // over taket
  ])('texas_scramble n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('texas_scramble', n)).toBe(expected);
  });
});

// ── ambrose: 4–40 — needs ≥2 teams (#467, #2148) ─────────────────────────────
// Teams of 2 or 4, mechanically identical to Texas. Was previously permissive
// (return true) since it was klubb-only; now in the Kompis catalog it needs a
// real floor.

describe('fitsPlayerCount — ambrose (2–4 per lag, minst 2 lag, opptil 40 spillere, #467 + #2148)', () => {
  it.each([
    [1, false],
    [2, false],
    [3, false],
    [4, true],   // 2 lag à 2
    [5, true],   // 3/2 (#2569)
    [6, true],   // 3 lag à 2 ELLER 2 lag à 3
    [8, true],   // 2 lag à 4 ELLER 4 lag à 2
    [9, true],   // 3 lag à 3 (#2009)
    [10, true],  // 5 lag à 2 (#2148)
    [12, true],  // 4 lag à 3 (#2009)
    [16, true],  // 4 lag à 4
    [17, true],  // 4/4/3/3/3 (#2569)
    [39, true],  // 13 lag à 3
    [42, false], // over taket
  ])('ambrose n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('ambrose', n)).toBe(expected);
  });
});

// ── florida_scramble: 6–40 — teams of 3 or 4, needs ≥2 teams (#467, #2148) ────
// Florida ("step-aside") uses teams of 3 or 4, so the smallest competition is
// 2 lag à 3 = 6. Was previously permissive (return true) as a klubb-only format.

describe('fitsPlayerCount — florida_scramble (3–4 per lag, minst 2 lag, opptil 40 spillere, #467 + #2148)', () => {
  it.each([
    [1, false],
    [2, false],
    [3, false],  // 1 lag à 3 — ingen turnering
    [4, false],  // 1 lag à 4 — ingen turnering
    [5, false],
    [6, true],   // 2 lag à 3
    [7, true],   // 4/3 (#2569)
    [8, true],   // 2 lag à 4
    [9, true],   // 3 lag à 3 (#2009)
    [10, true],  // 4/3/3 (#2569); à 3 ville gitt et lag på 1
    [12, true],  // 4 lag à 3 ELLER 3 lag à 4
    [16, true],  // 4 lag à 4
    [17, true],  // 4/4/3/3/3 (#2569)
    [20, true],  // 5 lag à 4 (#2148)
    [40, true],  // 10 lag à 4
    [44, false], // over taket
  ])('florida_scramble n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('florida_scramble', n)).toBe(expected);
  });
});

// ── wolf: 3–5 (#465) ─────────────────────────────────────────────────────────

describe('fitsPlayerCount — wolf', () => {
  it.each([
    [2, false],
    [3, true],
    [4, true],
    [5, true],
    [6, false],
  ])('wolf n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('wolf', n)).toBe(expected);
  });
});

// ── nassau: 2–16 (#460) ──────────────────────────────────────────────────────

describe('fitsPlayerCount — nassau', () => {
  it.each([
    [1, false],
    [2, true],
    [3, true],
    [4, true],
    [5, true],
    [8, true],
    [16, true],
    [17, false],
  ])('nassau n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('nassau', n)).toBe(expected);
  });
});

// ── skins: 2–16 (#460) ───────────────────────────────────────────────────────

describe('fitsPlayerCount — skins', () => {
  it.each([
    [1, false],
    [2, true],
    [4, true],
    [5, true],
    [8, true],
    [16, true],
    [17, false],
  ])('skins n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('skins', n)).toBe(expected);
  });
});

// ── nines: exactly 3 ─────────────────────────────────────────────────────────

describe('fitsPlayerCount — nines', () => {
  it.each([
    [2, false],
    [3, true],
    [4, false],
  ])('nines n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('nines', n)).toBe(expected);
  });
});

// ── round_robin: exactly 4 ───────────────────────────────────────────────────

describe('fitsPlayerCount — round_robin', () => {
  it.each([
    [3, false],
    [4, true],
    [5, false],
  ])('round_robin n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('round_robin', n)).toBe(expected);
  });
});

// ── acey_deucey: exactly 4 ───────────────────────────────────────────────────

describe('fitsPlayerCount — acey_deucey', () => {
  it.each([
    [3, false],
    [4, true],
    [5, false],
  ])('acey_deucey n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('acey_deucey', n)).toBe(expected);
  });
});

// ── mini_cup: exactly 4 (#3199) ──────────────────────────────────────────────

describe('fitsPlayerCount — mini_cup', () => {
  it.each([
    [3, false],
    [4, true],
    [5, false],
    [8, false],
  ])('mini_cup n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('mini_cup', n)).toBe(expected);
  });
});

// ── mixed_round: exactly 4 (#3209) ───────────────────────────────────────────

describe('fitsPlayerCount — mixed_round', () => {
  it.each([
    [3, false],
    [4, true],
    [5, false],
    [8, false],
  ])('mixed_round n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('mixed_round', n)).toBe(expected);
  });
});

// ── bingo_bango_bongo: 2–4, one flight ───────────────────────────────────────────

describe('fitsPlayerCount — bingo_bango_bongo', () => {
  it.each([
    [1, false],
    [2, true],
    [3, true],
    [4, true],
    [5, false],
    [8, false],
    [16, false],
  ])('bingo_bango_bongo n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('bingo_bango_bongo', n)).toBe(expected);
  });
});

// ── fourball_matchplay / foursomes_matchplay / greensome_matchplay /
//    chapman_matchplay / gruesome_matchplay: exactly 4 (2v2) ──────────────────

describe('fitsPlayerCount — 2v2 matchplay family (exactly 4)', () => {
  const MODES = [
    'fourball_matchplay',
    'foursomes_matchplay',
    'greensome_matchplay',
    'chapman_matchplay',
    'gruesome_matchplay',
  ] as const;

  it.each(MODES)('%s n=4 → true', (mode) => {
    expect(fitsPlayerCount(mode, 4)).toBe(true);
  });

  it.each(MODES)('%s n=3 → false', (mode) => {
    expect(fitsPlayerCount(mode, 3)).toBe(false);
  });

  it.each(MODES)('%s n=5 → false', (mode) => {
    expect(fitsPlayerCount(mode, 5)).toBe(false);
  });
});

// ── patsome: even 4–40 (#2148) ───────────────────────────────────────────────

describe('fitsPlayerCount — patsome', () => {
  it.each([
    [2, false],
    [3, false],
    [4, true],
    [5, false],
    [6, true],
    [8, true],
    [10, true],
    [40, true],
    [42, false], // over the cap (#2148)
  ])('patsome n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('patsome', n)).toBe(expected);
  });
});

// ── shamble: 6–40 — teams of 3 or 4, needs ≥2 teams (#469, #2148) ────────────
// Same scramble-family principle as #467: a single team is not a tournament.
// Teams of 3 or 4 → smallest competition is 2 lag à 3 = 6. The cap is now four
// teams / 16 players (#2009), so 12 (4 lag à 3) is buildable.

describe('fitsPlayerCount — shamble (3–4 per lag, minst 2 lag, opptil 40 spillere, #469 + #2148)', () => {
  it.each([
    [1, false],
    [2, false],
    [3, false],  // 1 lag à 3 — ingen turnering
    [4, false],  // 1 lag à 4 — ingen turnering
    [5, false],
    [6, true],   // 2 lag à 3
    [7, true],   // 4/3 (#2569)
    [8, true],   // 2 lag à 4
    [9, true],   // 3 lag à 3 (#2009)
    [12, true],  // 4 lag à 3 ELLER 3 lag à 4
    [16, true],  // 4 lag à 4
    [17, true],  // 4/4/3/3/3 (#2569)
    [20, true],  // 5 lag à 4 (#2148)
    [40, true],  // 10 lag à 4
    [44, false], // over taket
  ])('shamble n=%i → %s', (n, expected) => {
    expect(fitsPlayerCount('shamble', n)).toBe(expected);
  });
});

// ── permissive fallback for unknown / future modes ───────────────────────────
// Modes with no explicit case fall through to `default: return true` (we'd
// rather show a possibly-unfitting format than hide a fitting one). Cast a
// non-existent mode to exercise the branch without coupling to a real format.

describe('fitsPlayerCount — permissive fallback', () => {
  const unknownMode = 'some_future_format' as GameMode;

  it('unknown mode n=4 → true (permissive default)', () => {
    expect(fitsPlayerCount(unknownMode, 4)).toBe(true);
  });

  it('unknown mode n=0 → false (n<=0 guard wins)', () => {
    expect(fitsPlayerCount(unknownMode, 0)).toBe(false);
  });
});

// ── soloPlayerCap (#661) ─────────────────────────────────────────────────────
// Returns the upper player-count cap for solo formats that have a hard ceiling.
// Used by registerForOpenGame to block signup before INSERT.

describe('soloPlayerCap (#661)', () => {
  it.each([
    ['wolf', 5],
    ['nines', 3],
    ['round_robin', 4],
    ['acey_deucey', 4],
    ['mini_cup', 4],
    ['mixed_round', 4],
    ['nassau', 16],
    ['skins', 16],
    ['bingo_bango_bongo', 4],
  ] as [GameMode, number][])('%s → %i', (mode, expected) => {
    expect(soloPlayerCap(mode)).toBe(expected);
  });

  it.each([
    'stableford',
    'modified_stableford',
    'solo_strokeplay',
    // matchplay family excluded (side-cap handles it separately)
    'singles_matchplay',
    'fourball_matchplay',
    'foursomes_matchplay',
    // team formats excluded
    'texas_scramble',
    'best_ball',
    'patsome',
  ] as GameMode[])('%s → null (no cap)', (mode) => {
    expect(soloPlayerCap(mode)).toBeNull();
  });
});

// ── registrationPlayerCap (#2011) ────────────────────────────────────────────
// The cap the self-registration actions enforce: solo formats keep their fixed
// ceiling (#661), team formats get the grid cap from teamFormatLimits.

describe('registrationPlayerCap (#2011)', () => {
  it.each([
    ['wolf', { team_size: 1 }, 5], // solo branch still answers
    ['best_ball', { team_size: 2 }, 40],
    ['texas_scramble', { team_size: 3 }, 39],
    ['fourball_matchplay', { team_size: 2 }, null], // side capacity rules instead
  ] as [GameMode, { team_size?: number }, number | null][])(
    '%s (%j) → %s',
    (mode, modeConfig, expected) => {
      expect(registrationPlayerCap(mode, modeConfig)).toBe(expected);
    },
  );
});
