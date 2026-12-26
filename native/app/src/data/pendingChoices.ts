// Wolf- og Bingo Bango Bongo-valg som er på vei til serveren nå. Valgene har
// ingen kø på telefonen: de sendes rett ut, og feiler sendingen, er valget ikke
// gjort. Mens svaret er på vei, vet vi det ikke ennå, og spørsmålet før
// levering skal ikke si at valget mangler (`readMissingChoices`).
const pending = new Map<string, Map<number, number>>();

/** Hullene i runden med et valg på vei. */
export function pendingChoiceHoles(gameId: string): ReadonlySet<number> {
  return new Set(pending.get(gameId)?.keys());
}

/** Kjør `save` og hold hullet som «på vei» til den har svart. */
export async function whileChoicePending<T>(
  { gameId, holeNumber }: { gameId: string; holeNumber: number },
  save: () => Promise<T>,
): Promise<T> {
  const holes = pending.get(gameId) ?? new Map<number, number>();
  pending.set(gameId, holes);
  holes.set(holeNumber, (holes.get(holeNumber) ?? 0) + 1);
  try {
    return await save();
  } finally {
    const left = holes.get(holeNumber)! - 1;
    if (left > 0) holes.set(holeNumber, left);
    else holes.delete(holeNumber);
  }
}
