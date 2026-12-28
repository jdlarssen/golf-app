// #3199 (løsning A): fra en match på tavla til den samme matchen hull for hull. Arket og
// regelen for hva som kan åpnes, er de samme som i lista (`lib/knockout/matchSheet.ts`).
// Slagene er de telefonen har, så arket følger nye slag og virker uten nett.
import { useMemo, useState } from 'react';
import type { MiniCupMatchId } from '../../../../lib/games/miniCup';
import { boardSheets, type BoardBall, type MatchSheet } from '../../../../lib/knockout/matchSheet';
import { miniCupT } from './miniCupCopy';

/** Det et trykk på matchen gjør, eller ingenting når den ikke kan åpnes ennå. */
export type OpenerOf = (matchId: MiniCupMatchId) => (() => void) | undefined;

export function useBoardSheet({
  gameId,
  status,
  result,
  knockout,
  canManage,
  nameOf,
  focused,
}: Omit<BoardBall, 'result' | 'status'> & {
  status: BoardBall['status'] | null;
  /** `null`: tavla viser ingen matcher. */
  result: BoardBall['result'] | null;
  nameOf: (userId: string) => string;
  /** Arket ligger over alle skjermer, så det lukkes når en annen åpnes. */
  focused: boolean;
}): { sheet: MatchSheet | null; openerOf: OpenerOf; close: () => void } {
  // Hvilken match arket viser, ikke en kopi av den.
  const [opened, setOpened] = useState<MiniCupMatchId | null>(null);
  const sheets = useMemo(
    () =>
      result && status
        ? boardSheets({ gameId, status, result, knockout, canManage }, { t: miniCupT, nameOf })
        : {},
    [gameId, status, result, knockout, canManage, nameOf],
  );
  const sheet = (focused && opened && sheets[opened]) || null;
  // Arket skal ikke komme tilbake av seg selv.
  if (opened && !sheet) setOpened(null);
  return {
    sheet,
    openerOf: (matchId) => (sheets[matchId] ? () => setOpened(matchId) : undefined),
    close: () => setOpened(null),
  };
}
