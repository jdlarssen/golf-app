import type { HoleRange } from '@/lib/scoring/holeSegment';

/**
 * Ett startet spill med troppen sin, slik varsel-fasen i cron-sweepen
 * (`/api/cron/start-scheduled-games`) ser det (#1450).
 */
export type StartedGameForNotify = {
  id: string;
  name: string;
  /** `null` for frittstående spill — de dedupes aldri mot noe. */
  tournamentId: string | null;
  holeRange: HoleRange;
  /** Satt for avledede cup-matcher (#1441 D3) — de varsler aldri selv. */
  sourceGameId: string | null;
  /** Aktive spillere (trukkede allerede filtrert bort av kalleren). */
  playerIds: string[];
};

/**
 * Spillet ett sett spillere skal varsles om. `game` bærer `sourceGameId`
 * videre selv om selektoren allerede har filtrert bort avledede spill: da kan
 * kalleren sende den ekte verdien til `notifyPlayersGameStarted` i stedet for
 * å påstå `null`, og guarden der (regelens ene hjem) fyrer fortsatt om
 * filteret her noen gang skulle bli fjernet.
 */
export type StartNotificationTarget = {
  game: { id: string; name: string; sourceGameId: string | null };
  playerIds: string[];
};

/**
 * Rekkefølgen hullene spilles i: det spillet som begynner først, og ved lik
 * start det korteste. Delt cup-dag får da 1–9 før 10–18, og et helrunde-spill
 * ligger imellom fordi det verken er «først» eller «sist» den dagen.
 */
function byHoles(a: HoleRange, b: HoleRange): number {
  return a.from - b.from || a.to - b.to;
}

/**
 * Velger hvilket spill hver spiller skal få `game_started` for, når flere
 * spill flippet til aktiv i SAMME cron-sweep (#1450).
 *
 * Bakgrunn: splittet cup-dag (#1441) gir fire spill per flight — greensome
 * (front9, host), best ball (back9, host) og to avledede singles (back9) —
 * alle med identisk `scheduled_tee_off_at` (`resolveScheduledTeeOffAt`). Hver
 * spiller står i tre av dem. Sweepen varslet per spill den vant flippen på, så
 * antall varsler per spiller (2–3) avhang av rekkefølgen `due`-spørringen
 * tilfeldigvis returnerte radene i — den har ingen `ORDER BY`. Dette er den
 * rene logikken som gjør resultatet rekkefølge-uavhengig.
 *
 * To regler:
 *
 *  1. **Avledede spill droppes.** Et spill med `sourceGameId` satt varsler
 *     aldri — verten eier varselet, og en avledet singles har alltid et
 *     delsett av vertens tropp. (Regelen håndheves også i
 *     `notifyPlayersGameStarted`, som er dens ene hjem; her sparer vi i
 *     tillegg de unødvendige tropp-oppslagene.)
 *  2. **Maks ett varsel per (spiller, cup).** Spill i samme `tournamentId`
 *     konkurrerer om spilleren; det først sorterte vinner. Spill UTEN
 *     `tournamentId` dedupes aldri mot noe — to urelaterte spill som
 *     tilfeldigvis starter samme minutt skal fortsatt gi hvert sitt varsel.
 *
 * Sorteringen er (segment-rang, `id` stigende): greensome (front9) vinner over
 * best ball (back9), og `id` er en deterministisk tie-break slik at to spill
 * med samme segment aldri lar spørrings-rekkefølgen avgjøre.
 *
 * `games` muteres ikke. Spill som ender uten spillere utelates helt.
 */
export function pickStartNotificationTargets(
  games: StartedGameForNotify[],
): StartNotificationTarget[] {
  const ordered = games
    .filter((g) => g.sourceGameId == null)
    .slice()
    .sort((a, b) => {
      const bySegment = byHoles(a.holeRange, b.holeRange);
      if (bySegment !== 0) return bySegment;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

  const claimed = new Set<string>();
  const targets: StartNotificationTarget[] = [];

  for (const game of ordered) {
    const playerIds: string[] = [];
    for (const playerId of game.playerIds) {
      if (game.tournamentId == null) {
        playerIds.push(playerId);
        continue;
      }
      const key = `${game.tournamentId}:${playerId}`;
      if (claimed.has(key)) continue;
      claimed.add(key);
      playerIds.push(playerId);
    }
    if (playerIds.length > 0) {
      targets.push({
        game: { id: game.id, name: game.name, sourceGameId: game.sourceGameId },
        playerIds,
      });
    }
  }

  return targets;
}
