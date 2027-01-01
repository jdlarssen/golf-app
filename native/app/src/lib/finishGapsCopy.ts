// Det avslutt-skjermen sier om dem som mangler kort: hvor mange hull de har
// ført, og i en ligarunde hvem runden ikke teller for. Tallene kommer fra
// purreruta, ligaregelen fra `lib/games/finishGaps`, og setningene er nettsidens
// (`game.finishGaps`, låst i testen).
import { leagueFinishGap, type HoleCounts } from '../../../../lib/games/finishGaps';
import type { BundlePlayer } from '../data/gameBundle';
import { displayName, formatNameList } from './display';

export const HOLES_LEFT_NOTE =
  'Slagene kan ligge på en telefon uten nett. Be den som førte slagene, om å åpne Tørny med nett først.';

/** «13 av 18 hull ført» foran radens egen tekst. Uten tall står raden som før. */
export function withHoles(text: string, holes: HoleCounts | null, userId: string): string {
  const filled = holes?.byUser[userId];
  if (holes === null || filled === undefined) return text;
  return `${filled} av ${holes.total} hull ført · ${text}`;
}

/** Hvem ligarunden ikke teller for, eller null utenfor en liga og når alle kort teller. */
export function leagueFinishLines(
  players: readonly BundlePlayer[],
  game: { leagueRoundId: string | null; requirePeerApproval: boolean },
  /** De som har levert et kort som mangler hull, fra purrerutas svar. */
  shortIds: readonly string[] = [],
): string | null {
  if (game.leagueRoundId === null) return null;
  // Bare en simulatorliga krever at markøren godkjenner (#2661).
  const { notDelivered, shortCards, tooFew } = leagueFinishGap(
    players.map((p) => ({
      user_id: p.userId,
      name: displayName(p),
      submitted_at: p.submittedAt,
      approved_at: p.approvedAt,
      withdrawn_at: p.withdrawnAt,
    })),
    game.requirePeerApproval,
    shortIds,
  );
  const missing = formatNameList(notDelivered.map((p) => p.name));
  const short = formatNameList(shortCards.map((p) => p.name));
  const alone = formatNameList(tooFew.map((p) => p.name));
  const lines: string[] = [];
  if (missing) {
    const whom = notDelivered.length === 1 ? missing : 'dem';
    lines.push(`${missing} har ikke levert, så runden teller ikke for ${whom} i ligaen.`);
  }
  if (short) {
    lines.push(
      shortCards.length === 1
        ? `Kortet til ${short} mangler hull, så runden teller ikke for ${short} i ligaen. Skal den telle, må du åpne kortet igjen før du avslutter.`
        : `Kortene til ${short} mangler hull, så runden teller ikke for dem i ligaen. Skal den telle, må du åpne kortene igjen før du avslutter.`,
    );
  }
  if (alone) {
    lines.push(
      missing
        ? `Den teller heller ikke for ${alone}, for en ligarunde må ha minst to leverte kort.`
        : `Runden teller ikke for ${alone} i ligaen. En ligarunde må ha minst to leverte kort.`,
    );
  }
  return lines.length > 0 ? lines.join(' ') : null;
}
