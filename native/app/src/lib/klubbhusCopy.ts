// native/app/src/lib/klubbhusCopy.ts
// #3101: tekstene i appens Klubbhus. «Klubbhuset» og «Baner» er nettets ord
// (`nav.clubhouse`, Verktøy-raden i `PlayerKlubbhus.tsx`); «Ingen baner heter det»
// er veiviserens. Menyen (to grupper, fire rader) er eierens valg 19.12 («B, lista»);
// resten er tegningen `3101-klubbhus.html`.

export const KLUBBHUS_TEXT = {
  heading: 'Klubbhuset',
  backLabel: 'Tilbake til Klubbhuset',
  /** Overskriftene over de to gruppene i menyen. */
  groupGames: 'Spill',
  groupClub: 'Klubben',
  /** Radene: etikett og understrek. Topplista og Æreslista låner ordene fra sidene sine. */
  tournaments: 'Turneringer',
  tournamentsSub: 'Meld deg på åpne runder',
  courses: 'Baner',
  coursesSub: 'Finn eller legg til en bane',
  topplisteSub: 'Seire, birdies og runder i sesongen',
  searchLabel: 'Søk etter bane',
  searchPlaceholder: 'Søk etter bane eller klubb',
  ownHeading: 'Lagt inn av deg',
  ownEmpty: 'Du har ikke lagt inn noen baner ennå.',
  noMatch: 'Ingen baner heter det',
  loadFailed: 'Fikk ikke tak i banene. Sjekk nettet og prøv igjen.',
  retry: 'Prøv igjen',
  addCourse: 'Legg til en bane',
} as const;

/** «1 tee», «2 tee-er» (tegningen). */
export function teeCountText(count: number): string {
  return count === 1 ? '1 tee' : `${count} tee-er`;
}

/** «18 hull · par 72 · 1 tee». */
export function courseMeta(course: { holeCount: number; par: number; teeCount: number }): string {
  return `${course.holeCount} hull · par ${course.par} · ${teeCountText(course.teeCount)}`;
}
