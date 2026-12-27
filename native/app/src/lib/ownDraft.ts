// Et valg som er gjort på skjermen, men ikke lagret. Rett før lagringen leses det som
// gjelder, og er det endret av en annen imens, stopper lagringen én gang.

/**
 * `known` er det som kan stå lagret uten at en annen har endret noe: verdien da valget ble
 * gjort, og det du selv har sendt uten å få svar.
 */
export type Draft<T> = { value: T; known: T[] };

export const draftOf = <T>(was: Draft<T> | null | undefined, value: T, stored: T): Draft<T> => ({
  value,
  known: was?.known ?? [stored],
});

export const sentWithoutAnswer = <T>(was: Draft<T> | null | undefined): Draft<T> | null =>
  was ? { ...was, known: [...was.known, was.value] } : null;

/** Har en annen lagret noe annet enn det som står her? */
export const changedByOther = <T>(now: T, shown: T, draft: Draft<T> | null | undefined): boolean =>
  now !== shown && !(draft?.known ?? []).includes(now);
