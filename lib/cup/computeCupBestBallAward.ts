import { strokesForHole } from '@/lib/scoring/strokeAllocation';
import { bestBallForHole } from '@/lib/scoring/modes/bestBall';

/**
 * Splittet-cup-dagens best-ball-cup-poeng (#1441, D4/D11): en av de fire
 * cup-konkurransene per flight er back9-best-ball-en, poengsatt på netto
 * LAGTOTAL (lavest vinner) — ikke hull-for-hull som matchplay-familien
 * (`computeCupMatchResult`). Egen fil (ikke en gren i
 * `computeCupMatchResult.ts`): den filens `MATCHPLAY_CONFIG`-dispatch er
 * bygget rundt matchplay-ens `winner: 'side1'|'side2'|'tied'`-per-hull-shape
 * via `ScoringContext`/`GameModeConfig`; best-ball-cup-poenget er en helt
 * annen sammenligning (sum vs. sum, ingen hull-for-hull-vinner) og trenger
 * ikke `ScoringContext`s fulle shape — en slankere egen input holder.
 *
 * Allowance (#1539/#1551): denne funksjonen anvender INGEN allowance selv. Den
 * leser `courseHandicap` rått — nøyaktig som motorens egen `compute()` i
 * `lib/scoring/modes/bestBall.ts`, som driver kampens leaderboard. Allowancen
 * er alt anvendt én gang, da `startScheduledGame` frøs
 * `game_players.course_handicap` med `games.hcp_allowance_pct`
 * (`cupMatchAllowance` sørger for at cup-best-ball-matcher får arrangørens
 * prosent der).
 *
 * Funksjonen anvendte tidligere `mode_config.allowance_pct` selv. Det ga to
 * hjem for samme regel: kampens tavle brukte den frosne verdien mens
 * cup-poenget la en ny allowance oppå — samme kamp, to ulike antall slag
 * (Ryder Cup 2026: 85 % ble effektivt ~72 % i cup-poenget).
 */

export type CupBestBallSidePlayer = { userId: string; courseHandicap: number };

export type CupBestBallAwardInput = {
  side1: CupBestBallSidePlayer[];
  side2: CupBestBallSidePlayer[];
  holes: Array<{ number: number; strokeIndex: number }>;
  scores: Array<{ userId: string; holeNumber: number; gross: number | null }>;
};

export type CupBestBallAwardResult = {
  winnerSide: 1 | 2 | 'tied';
  /** «{side1Total}–{side2Total}» netto lagtotaler, ALLTID i den rekkefølgen
   * (ikke vinner-først) — en ren resultattavle, speiler ikke matchplay-ens
   * marginformat. */
  formatted: string;
};

/**
 * Ren funksjon — tar INGEN stilling til `games.status`. Kalleren (F3b:
 * getCupSnapshot) avgjør om host-matchen er `'finished'` før den stoler på
 * resultatet, akkurat som `computeCupMatchResult` gjør for matchplay-familien.
 *
 * Returnerer `null` når en rettferdig sammenligning ikke er mulig:
 *  - `side1`/`side2` har ikke nøyaktig 2 spillere hver,
 *  - `holes` er tom, eller
 *  - ETT ELLER BEGGE lag mangler netto på minst ett hull (en partial sum kan
 *    ikke sammenlignes rettferdig mot en komplett sum).
 */
export function computeCupBestBallAward(
  input: CupBestBallAwardInput,
): CupBestBallAwardResult | null {
  const run = runCupBestBall(input);
  if (!run || run.holesPlayed < input.holes.length) return null;

  const formatted = `${run.side1Total}–${run.side2Total}`;
  if (run.side1Total < run.side2Total) return { winnerSide: 1, formatted };
  if (run.side2Total < run.side1Total) return { winnerSide: 2, formatted };
  return { winnerSide: 'tied', formatted };
}

/**
 * The two net team totals over the holes both teams have a score on: the
 * standing while the match is played (#3174). A hole only one team has
 * finished waits, or the other team would look ahead for having played less.
 * `null` = a side does not have two players, or there are no holes.
 */
export function runCupBestBall(
  input: CupBestBallAwardInput,
): { side1Total: number; side2Total: number; holesPlayed: number; emptyHoles: number[] } | null {
  if (input.side1.length !== 2 || input.side2.length !== 2) return null;
  if (input.holes.length === 0) return null;

  const grossByKey = new Map<string, number | null>();
  for (const s of input.scores) {
    grossByKey.set(`${s.userId}#${s.holeNumber}`, s.gross);
  }

  const teamNet = (side: CupBestBallSidePlayer[], hole: { number: number; strokeIndex: number }) =>
    bestBallForHole(
      side.map((p) => ({
        userId: p.userId,
        gross: grossByKey.get(`${p.userId}#${hole.number}`) ?? null,
        extraStrokes: strokesForHole(p.courseHandicap, hole.strokeIndex),
      })),
    ).teamNet;

  const run = { side1Total: 0, side2Total: 0, holesPlayed: 0, emptyHoles: [] as number[] };
  for (const hole of input.holes) {
    const net1 = teamNet(input.side1, hole);
    const net2 = teamNet(input.side2, hole);
    if (net1 === null || net2 === null) {
      run.emptyHoles.push(hole.number);
      continue;
    }
    run.side1Total += net1;
    run.side2Total += net2;
    run.holesPlayed += 1;
  }
  return run;
}
