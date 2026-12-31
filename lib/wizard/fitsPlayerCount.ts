/**
 * fitsPlayerCount — predikat for om et format kan spilles av n spillere.
 *
 * Wizard-filtreringen (steg 2, Kompis-intent) leser herfra. Grensene selv har
 * egne hjem: formatene med fast spillertall leser `START_COUNT_RANGES`
 * (`lib/games/startPlayerCount.ts`, #2222), lagformatene `teamFormatLimits`.
 * Ingen UI-avhengigheter — ren logikk.
 *
 * Design-regler:
 *  - Returnerer true hvis DET FINNES ÉN GYLDIG konfigurasjon for antallet.
 *    Eksempel: stableford passer n=2 fordi par-stableford (team_size=2)
 *    er gyldig; det passer også n=1 fordi solo-stableford (team_size=1)
 *    er gyldig.
 *  - Ukjente GameMode-verdier (f.eks. fremtidige formater) gir true
 *    (permissivt) — bedre å vise et format som muligens ikke passer enn å
 *    skjule et som gjør det.
 *  - n=0 gir alltid false.
 */

import type { GameMode } from '@/lib/scoring/modes/types';
import { fitsTeamFormat, teamModePlayerCap } from '@/lib/games/teamFormatLimits';
import { fitsStartCount, startPlayerCountRange } from '@/lib/games/startPlayerCount';
import { isMatchplayMode } from '@/lib/games/matchplaySides';
import { MINI_CUP_PLAYERS } from '@/lib/games/miniCup';

export function fitsPlayerCount(gameMode: GameMode, n: number): boolean {
  if (n <= 0) return false;

  switch (gameMode) {
    // ── 1+ (solo ELLER par/lag-konfiguration finnes) ────────────────────────
    case 'stableford':
    case 'modified_stableford':
    case 'solo_strokeplay':
      return n >= 1;

    // ── Nøyaktig 2 ──────────────────────────────────────────────────────────
    case 'singles_matchplay':
      return n === 2;

    // ── Partall 2–40 (#374, #2148: taket eies av teamFormatLimits) ──────────
    case 'best_ball':
      return n >= 2 && n <= teamModePlayerCap(gameMode, 2)! && n % 2 === 0;

    // ── Scramble-familien: krever ≥2 lag for å være en turnering (#467) ─────
    // En scramble er et lag-format. Ett lag er ingen konkurranse, så
    // antall-filteret i Kompis skjuler oppsett med bare ett lag.
    //
    // Lagstørrelsene og taket eies av `lib/games/teamFormatLimits.ts` (#2009):
    // texas/ambrose 2–4 per lag, florida/shamble 3–4, minst 2 lag og opptil 40
    // spillere (#2148). Byggbare størrelser er dermed alt fra 4 (2 lag à 2) til
    // 40 som går opp i en støttet lagstørrelse.
    case 'texas_scramble':
    case 'ambrose':
    case 'florida_scramble':
      return fitsTeamFormat(gameMode, n);

    // ── Fast spillertall: grensen eies av `START_COUNT_RANGES` (#2222) ───────
    // Wolf (#465), Round Robin, Acey Deucey, Nines og de antalls-agnostiske
    // individuelle formatene (#460: skins-carryover, nassau-segment, BBB-poeng).
    // Publisering, påmeldingstak og startvakt leser de samme tallene.
    case 'wolf':
    case 'round_robin':
    case 'acey_deucey':
    case 'nines':
    case 'nassau':
    case 'skins':
    case 'bingo_bango_bongo':
    case 'mini_cup':
    case 'mixed_round':
      return fitsStartCount(gameMode, n);

    // ── Nøyaktig 4 (2v2-matchplay) ──────────────────────────────────────────
    case 'fourball_matchplay':
    case 'foursomes_matchplay':
    case 'greensome_matchplay':
    case 'chapman_matchplay':
    case 'gruesome_matchplay':
      return n === 4;

    // ── shamble: krever ≥2 lag (lag på 3 eller 4) (#469) ────────────────────
    // Samme scramble-familie-prinsipp som #467: ett lag er ingen turnering.
    // Grensene leses fra `teamFormatLimits` som for resten av familien (#2009).
    case 'shamble':
      return fitsTeamFormat(gameMode, n);

    // ── Partall 4–40 (lag à 2, minst 2 lag, taket fra teamFormatLimits) ─────
    case 'patsome':
      return n >= 4 && n <= teamModePlayerCap(gameMode, 2)! && n % 2 === 0;

    // ── Permissivt fallback for fremtidige GameMode-verdier ─────────────────
    // Bevisst IKKE en exhaustiveness-/never-sjekk: GameMode-unionen vokser
    // ofte (nye formater), og de fleste nye modusene er ikke i Kompis-
    // katalogen. En never-assertion her ville brutt Vercel-bygget hver gang
    // en ny GameMode ble lagt til. Permissivt default (true) holder filteret
    // trygt — vi viser heller et format som muligens ikke passer enn å skjule
    // ett som gjør det. Legg til en eksplisitt case over når et nytt Kompis-
    // format har en streng antalls-regel.
    default:
      return true;
  }
}

/**
 * soloPlayerCap — øvre spillertak for solo-formater som har en hard grense.
 *
 * Used by the self-registration action (`registerForOpenGame`, through
 * `registrationPlayerCap`, which adds the team formats' grid cap — #2011) to
 * turn away player N+1 BEFORE INSERT. For a self-registration game the signup
 * cap is the only player-count gate before the game starts: for an open or
 * manual_approval game, and a club tournament with individual signup (#2433,
 * `rosterOptionalAtPublish`), `buildGameInsertPayload` runs the mode validator
 * with effectiveMode 'draft', so none of its `too_many_players_for_mode`
 * checks run when the organiser saves, in any format.
 *
 * Returnerer:
 *  - øvre grense fra `START_COUNT_RANGES` for formatene med fast spillertall
 *    (wolf, nines, round_robin, acey_deucey, nassau, skins, bingo_bango_bongo —
 *    #2222: samme tall som publiseringen og startvakta)
 *  - `null` for formater uten relevant tak (unbounded, lag-format, matchplay-
 *    familien — disse har egne side-cap-logikker eller team_size-validering)
 *
 * Matchplay-familien ekskluderes bevisst — side-kapasitet håndteres av
 * `isMatchplayMode` + den eksisterende tellingen i `registerForOpenGame`.
 */
export function soloPlayerCap(gameMode: GameMode): number | null {
  return startPlayerCountRange(gameMode)?.max ?? null;
}

/**
 * The player cap `registerForOpenGame` enforces: the solo formats' fixed
 * ceiling (#661) OR the team formats' grid cap (#2011). `null` = no cap on this
 * axis (unbounded formats; the matchplay family uses side capacity instead).
 *
 * Not the only reader of the team cap: `submitTeamRegistration` calls
 * `teamModePlayerCap` directly, because it counts reserved team seats rather
 * than rows.
 */
export function registrationPlayerCap(
  gameMode: GameMode,
  modeConfig: { team_size?: number } | null | undefined,
): number | null {
  return soloPlayerCap(gameMode) ?? teamModePlayerCap(gameMode, modeConfig?.team_size);
}

/**
 * #2482: the bounds of the organiser's own cap («Antall plasser» on «Klar?»
 * and in «Rediger»). The DB CHECK `games_registration_cap_check` (0239) says
 * the same; `registrationCapDbCheck.test.ts` fails when they drift.
 */
export const REGISTRATION_CAP_MIN = 2;
export const REGISTRATION_CAP_MAX = 200;

/**
 * #2482: the cap self-registration enforces — the lower of the format's cap
 * (`registrationPlayerCap`) and the organiser's (`games.registration_cap`).
 * `null` = no cap. The rule's one home: the seat claim, the team signup, the
 * signup page, the terminliste and the organiser's inbox all read this.
 *
 * The matchplay family fills per side (`isMatchplaySideFull`), so the
 * organiser's cap does not apply there.
 */
export function effectiveRegistrationCap(
  gameMode: GameMode,
  modeConfig: { team_size?: number } | null | undefined,
  organizerCap: number | null | undefined,
): number | null {
  if (isMatchplayMode(gameMode)) return null;
  const formatCap = registrationPlayerCap(gameMode, modeConfig);
  if (organizerCap == null) return formatCap;
  return formatCap === null ? organizerCap : Math.min(formatCap, organizerCap);
}

/**
 * #2482: how far − and + go on «Antall plasser»: from 2 up to 200 or the
 * format's cap, whichever is lower. `null` on matchplay, which has no
 * organiser cap.
 *
 * #3199, #3209: mini_cup and mixed_round start at their four players, since a
 * round that is full with fewer can never start. The other formats with a lowest count keep 2: a round
 * of theirs can have a lower cap saved, and a higher bound would move that
 * number the next time the organiser saves something else (`capInBounds`).
 */
export function organizerCapBounds(
  gameMode: GameMode,
  modeConfig: { team_size?: number } | null | undefined,
): { min: number; max: number } | null {
  if (isMatchplayMode(gameMode)) return null;
  const formatCap = registrationPlayerCap(gameMode, modeConfig);
  const startsWithFourSeats = gameMode === 'mini_cup' || gameMode === 'mixed_round';
  return {
    min: startsWithFourSeats ? MINI_CUP_PLAYERS : REGISTRATION_CAP_MIN,
    max: formatCap === null ? REGISTRATION_CAP_MAX : Math.min(REGISTRATION_CAP_MAX, formatCap),
  };
}
