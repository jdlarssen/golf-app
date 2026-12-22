// native/app/src/lib/coursePositionCopy.ts
// #2464 del 3: ordene på kortet «Står du på <bane>?» i en runde.
//
// Eierens svar 22.12 på orkestratorens spørsmål «Skal byggeren bygge del 3 med
// disse tekstene uendret?»: «Ja, bygg uendret». Telefonens egen tekst står i
// app.json (`locationWhenInUsePermission`), og personvernteksten i
// messages/no.json (`legal.privacy.greenPinBody`).
export const COURSE_POSITION_TEXT = {
  title: (courseName: string) => `Står du på ${courseName}?`,
  body: 'Da kan Tørny vise riktig vær.',
  yes: 'Ja, bruk posisjonen',
  notNow: 'Ikke nå',
} as const;
