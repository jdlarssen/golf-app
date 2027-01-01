// #2204: hvorfor en planlagt runde ikke starter, slik appens venterom ser det.
//
// Serveren og appen spør samme regel: `startBlockReason`
// (`lib/games/startBlockReason.ts`), som starten selv kjører før den skriver.
// Her bygges inputen fra bundelen spill-hjem alt har, og de uferdige profilene
// hentes med `incomplete_profile_ids` (SECURITY DEFINER, gitt til
// `authenticated`, 0185) med appens egen klient. Bare lesing.
//
// #3174: cupens status, trekkene og runden en match leser, står i bundelen.
// `startStateOf` svarer for dem uten nett, så venterommet spør ikke hit om dem.
//
// Én ting vet appen ikke like godt som serveren, og det er akseptert:
// - `hasUser` er alltid sann. Bundelen slår `users`-embeden sammen til
//   navn/kallenavn og kan ikke skille «RLS skjulte raden» fra «ingen bruker».
//   FK-en garanterer brukerraden, og serveren leser med service-rolle, der
//   embeden aldri mangler. Da gir begge samme `tee_missing_rating`.
//
// Kaster aldri. Feil eller offline gir `undefined` («ukjent»), ikke `null`
// («ingen sperre»): venterommet beholder da forrige svar i stedet for å vippe
// tilbake til «Starter snart» fordi ett kall feilet.
import { startBlockReason, type StartBlockInput } from '../../../../lib/games/startBlockReason';
import { hasProfileTeeGenders, ratedTeeGender } from '../../../../lib/games/teeChoice';
import { STRUCTURAL_BLOCK_REASONS } from '../../../../lib/games/startBlockReasons';
import type { TeeBoxRatings, TeeGender } from '../../../../lib/games/teeRating';
import type { WaitingRoomBlock } from '../lib/waitingRoom';
import { supabase } from '../supabase';
import type { BundleTeeRatings, GameBundle } from './gameBundle';

/**
 * Bundelens camelCase-rating til kjernens snake_case. Lengden er ikke med.
 * Eksportert for «+ Gjest» under «Styr spillere» (#3097): skjemaet viser bare
 * kategoriene teen rater (`teeAvailabilityOf`).
 */
export function toTeeBoxRatings(tee: BundleTeeRatings | null | undefined): TeeBoxRatings | null {
  if (!tee) return null;
  return {
    slope_mens: tee.slopeMens,
    course_rating_mens: tee.courseRatingMens,
    par_total_mens: tee.parTotalMens,
    slope_ladies: tee.slopeLadies,
    course_rating_ladies: tee.courseRatingLadies,
    par_total_ladies: tee.parTotalLadies,
    slope_juniors: tee.slopeJuniors,
    course_rating_juniors: tee.courseRatingJuniors,
    par_total_juniors: tee.parTotalJuniors,
  };
}

/**
 * #3174: står det en spiller på rundekortet som ikke er med i noen match? Som
 * `playersOutsideMatches` på serveren: bare de som ikke er trukket fra runden, og
 * en som er trukket fra matchen, er fortsatt med i den. Ikke lest: `undefined`.
 */
function outsideMatches({ game, players, roundMatches }: GameBundle): boolean | undefined {
  if (!game.isRoundCard || !roundMatches) return undefined;
  const inMatch = new Set(roundMatches.matches.flatMap((match) => match.players.map((p) => p.userId)));
  return players.some((p) => p.withdrawnAt == null && !inMatch.has(p.userId));
}

/** Bundelen som `startBlockReason`-input. Ren, så testen kan låse den. */
export function startBlockInput(bundle: GameBundle, pendingUserIds: string[]): StartBlockInput {
  const { game } = bundle;
  const roundTee = toTeeBoxRatings(bundle.teeRatings);
  const fromProfile = hasProfileTeeGenders(game);
  return {
    gameMode: game.gameMode,
    modeConfig: game.modeConfig,
    isRoundCard: game.isRoundCard === true,
    teeBoxId: game.teeBoxId,
    tee: roundTee,
    tournamentId: game.tournamentId,
    tournamentStatus: game.cupStatus ?? null,
    scheduledTeeOffAt: game.scheduledTeeOffAt,
    playerOutsideMatches: outsideMatches(bundle),
    roster: bundle.players.map((p) => {
      // #3105: spillerens egen tee; null = rundens, som kjernen leser det.
      const tee = toTeeBoxRatings(p.teeRatings);
      const teeGender = p.teeGender as TeeGender;
      return {
        userId: p.userId,
        // #3174: starten klemmer kategorien fra profilen mot teen, og skriver den da.
        teeGender: fromProfile ? ratedTeeGender(teeGender, tee ?? roundTee) : teeGender,
        tee,
        teamNumber: p.teamNumber,
        flightNumber: p.flightNumber,
        withdrawnAt: p.withdrawnAt,
        hasUser: true,
      };
    }),
    pendingUserIds,
  };
}

/**
 * Må arrangøren ordne noe før runden kan starte? `null` = nei. `undefined` =
 * ukjent (feil eller offline), og da står forrige svar.
 */
export async function fetchStartBlock(
  bundle: GameBundle,
): Promise<WaitingRoomBlock | undefined> {
  try {
    const activeIds = bundle.players.filter((p) => p.withdrawnAt == null).map((p) => p.userId);
    let pendingUserIds: string[] = [];
    if (activeIds.length > 0) {
      const { data, error } = await supabase.rpc('incomplete_profile_ids', {
        p_user_ids: activeIds,
      });
      if (error || !data) return undefined;
      pendingUserIds = (data as { id: string }[]).map((row) => row.id);
    }
    const block = startBlockReason(startBlockInput(bundle, pendingUserIds));
    return block && STRUCTURAL_BLOCK_REASONS.has(block.reason) ? 'structural' : null;
  } catch {
    return undefined;
  }
}
