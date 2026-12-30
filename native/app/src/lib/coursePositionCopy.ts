// native/app/src/lib/coursePositionCopy.ts
// #2464 del 3: ordene på kortet «Står du på <bane>?» i en runde.
//
// Eierens valg 30.12: A, én knapp før telefonens eget spørsmål, der spilleren
// kan si nei. Tittelen er fra 22.12 («Ja, bygg uendret»). Telefonens tekst står i
// app.json (`locationWhenInUsePermission`), og personvernteksten i
// messages/no.json (`legal.privacy.greenPinBody`).
export const COURSE_POSITION_TEXT = {
  title: (courseName: string) => `Står du på ${courseName}?`,
  body: 'Da kan Tørny vise riktig vær. Vi leser omtrentlig posisjon én gang og lagrer den på kontoen din.',
  proceed: 'Fortsett',
} as const;
