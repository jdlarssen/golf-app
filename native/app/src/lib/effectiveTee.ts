// #3105: teen en spiller spiller fra.
//
// `game_players.tee_box_id` er et unntak fra rundens tee (`games.tee_box_id`):
// null betyr rundens. Nettet løser det med `coalesce(...)`, kjernen med
// `playerTee` (`lib/games/teeRating.ts`). Denne fila er appens ene sted for
// svaret, så billetten, scorekortet og rundekortet aldri blander navnet fra en
// tee med ratingen fra en annen.
//
// Egen ren fil, ikke i `data/gameBundle.ts`: den fila drar inn Supabase-klienten,
// og den kaster uten env-variabler. Reglene i `lib/` skal kunne prøves uten.
import { playerTee } from '../../../../lib/games/teeRating';
import type { BundlePlayer, BundleTeeRatings, GameBundle } from '../data/gameBundle';

export interface EffectiveTee {
  name: string | null;
  ratings: BundleTeeRatings | null;
}

/**
 * Egen tee når `teeBoxId` er satt, ellers rundens. Navn og rating følger alltid
 * samme tee. Et `teeBoxName` uten `teeBoxId` er rester og teller ikke.
 */
export function effectiveTee(
  bundle: Pick<GameBundle, 'teeBoxName' | 'teeRatings'>,
  player: Pick<BundlePlayer, 'teeBoxId' | 'teeBoxName' | 'teeRatings'> | null | undefined,
): EffectiveTee {
  const round: EffectiveTee = { name: bundle.teeBoxName, ratings: bundle.teeRatings ?? null };
  const own: EffectiveTee | null = player?.teeBoxId
    ? { name: player.teeBoxName ?? null, ratings: player.teeRatings ?? null }
    : null;
  return playerTee(own, round) ?? round;
}
