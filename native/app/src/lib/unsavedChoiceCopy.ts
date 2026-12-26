// native/app/src/lib/unsavedChoiceCopy.ts
// Varselet om et valg som ikke ble lagret, og hva valget heter i det. Webbens
// `holes.unsavedChoice`, tegn for tegn; `unsavedChoiceCopy.test.ts` låser det.
export const UNSAVED_CHOICE_TEXT = {
  closeLabel: 'Lukk varselet om hull {hole}',
  goToHole: 'Gå til hull {hole}',
  notSaved: 'Hull {hole}: {what} ble ikke lagret.',
  given: '{category} til {name}',
  wolf: 'Wolf-valget',
} as const;

export const unsavedChoiceLine = (hole: number, what: string) =>
  UNSAVED_CHOICE_TEXT.notSaved.replace('{hole}', String(hole)).replace('{what}', () => what);
export const goToHoleLabel = (hole: number) => UNSAVED_CHOICE_TEXT.goToHole.replace('{hole}', String(hole));
export const closeHoleLabel = (hole: number) => UNSAVED_CHOICE_TEXT.closeLabel.replace('{hole}', String(hole));

/** «Bingo til Nina», eller bare «Bingo» når valget var «Ingen». */
export const givenTo = (category: string, name: string | null) =>
  name === null
    ? category
    : UNSAVED_CHOICE_TEXT.given.replace('{category}', () => category).replace('{name}', () => name);
