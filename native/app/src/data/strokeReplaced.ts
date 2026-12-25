// #3174: køen byttet ut et slag på telefonen med serverens. Skjermene leser de lokale
// radene selv og får ellers ikke vite det. Uten beskjeden viste scorekortet slag
// databasen hadde avvist, og «Lever» spurte ikke om hullene uten slag.
//
// En egen fil uten avhengigheter: både køen og lesehooken bruker den.
type Listener = () => void;

const listeners = new Map<string, Set<Listener>>();

/** Kall `listener` når køen har byttet ut et slag i spillet. Gir avmeldingen. */
export function onStrokeReplaced(gameId: string, listener: Listener): () => void {
  const forGame = listeners.get(gameId) ?? new Set<Listener>();
  listeners.set(gameId, forGame);
  forGame.add(listener);
  return () => {
    forGame.delete(listener);
  };
}

export function announceStrokeReplaced(gameId: string): void {
  for (const listener of [...(listeners.get(gameId) ?? [])]) listener();
}
