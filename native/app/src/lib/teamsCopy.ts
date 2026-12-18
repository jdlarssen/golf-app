// native/app/src/lib/teamsCopy.ts
// #3097 PR 5: ordene på spillersteget («Hvem skal spille?»), brettet nederst,
// lagskjermen og kategoritegnet med arket.
//
// Speilet ordrett fra nettets `messages/no.json`: `wizard.stepTitle.4`,
// `wizard.footer.*`, `wizard.sections.players.*` (kortene, brettet, telleren),
// `wizard.sections.teams.*` (lagskjermen) og `game.players.guestForm.tee*`
// (kategoriene). `teamsCopy.test.ts` krever tegn for tegn likhet, så en endring
// på nettet gjør CI rød til appen følger etter.
//
// App-egne er de to linjene i kategoriarket som nettet ikke har ennå: tallene for
// teen («CR 70,1 · Slope 125») og banehandicapet. Begge er gått gjennom
// humanizer-sjekken.
import { formatNameList } from './display';
import type { TeeGenderUi } from './wizardPayload';

export const PLAYERS_TEXT = {
  /** `wizard.stepTitle.4`. */
  title: 'Hvem skal spille?',
  kickerFriends: 'Vennene dine · sist spilt først',
  kickerClub: 'Medlemmene i klubben · sist spilt først',
  searchPlaceholder: 'Søk etter navn',
  hcp: (hcp: string) => `HCP ${hcp}`,
  showAll: (count: number) => `Vis alle ${count}`,
  pendingName: 'Invitert',
  waitingChip: 'Venter',
  noSearchResults: 'Ingen treff på søket.',
  counterSingular: (count: number) => `${count} spiller valgt`,
  counterPlural: (count: number) => `${count} spillere valgt`,
  counterMatchplay: (count: number) => `${count} av 2 spillere valgt`,
  trayCount: (selected: number, target: number) => `${selected} av ${target}`,
  trayMissing: (missing: number) => (missing === 1 ? 'én til' : `${missing} til`),
  trayOver: (over: number) => (over === 1 ? 'én mer enn planlagt' : `${over} flere enn planlagt`),
  trayMore: (count: number) => `+${count}`,
} as const;

/** `wizard.footer.*`: knappen i brettet og under lagskjermen. */
export const FOOTER_TEXT = {
  next: 'Neste',
  nextReady: 'Neste: Klar?',
  nextTeams: 'Neste: lagene',
  nextSides: 'Neste: sidene',
} as const;

/** `wizard.sections.teams.*`, ordrett. */
export const TEAMS_TEXT = {
  sidesHeading: 'Sider',
  sidesDescription:
    'Matchplay er 1v1. Tilordne én spiller til Side 1 og én til Side 2. Spillere uten side er ikke med i matchen.',
  sideTeamLabel: (team: number) => `Side ${team}`,
  teamsHeading: 'Lag',
  teamsDescTeamMatchplay: 'To sider à 2 spillere. Hver side må ha eksakt 2 spillere.',
  /** De sju «Inntil N lag à S»-linjene er like i ordlyden; bare tallene skiller. */
  teamsDesc: (maxTeams: number, size: number) =>
    `Inntil ${maxTeams} lag à ${size} spillere. Hvert lag må ha enten 0 eller ${size} spillere. Tomme lag publiseres ikke.`,
  drawRandomButton: 'Trekk tilfeldig',
  clearTeamsButton: 'Tøm lag',
  balanceButton: 'Jevne lag',
  teamHcpSum: 'Sum HCP',
  teamHcpAverage: 'Snitt HCP',
  balanceExplain: 'Den beste spiller med den svakeste, og så videre.',
  balanceExplainSides: 'Den beste og den svakeste spiller på samme side.',
  balanceSpreadSum: (spread: string) =>
    `Det skiller ${spread} i samlet handicap mellom sterkeste og svakeste lag.`,
  balanceSpreadAverage: (spread: string) =>
    `Det skiller ${spread} i snitthandicap mellom sterkeste og svakeste lag.`,
  balanceSpreadSides: (spread: string) => `Det skiller ${spread} i samlet handicap mellom sidene.`,
  balanceUncounted: (count: number) =>
    count === 1
      ? `${count} spiller er ikke regnet med fordi profilen ikke er fullført.`
      : `${count} spillere er ikke regnet med fordi profilen ikke er fullført.`,
  /** `selectedStrip*` uten `<b>`: det fete navnet står i en egen `Text`. */
  selectedLead: (name: string) => `${name} er valgt.`,
  selectedTeam: (name: string) => `Trykk på laget ${name} skal til.`,
  selectedSide: (name: string) => `Trykk på siden ${name} skal til.`,
  selectedSwap: (name: string) => `Trykk på spilleren ${name} skal bytte med.`,
  cancel: 'Avbryt',
  moveHere: 'Flytt hit',
  moveHereLabel: (name: string, team: number) => `Flytt ${name} til lag ${team}`,
  moveHereSideLabel: (name: string, team: number) => `Flytt ${name} til side ${team}`,
  swapLabel: (name: string, other: string) => `Bytt ${name} med ${other}`,
  unassignedHeading: 'Uten lag',
  unassignedSidesHeading: 'Uten side',
  teamLabel: (team: number) => `Lag ${team}`,
  flightsHeading: 'Flights',
  flightsDescription:
    'Standard: lag 1 + 2 = flight 1, lag 3 + 4 = flight 2. Endre per spiller om dere spiller i flere flighter.',
  startTimesHeading: 'Starttider',
  startTimesFirstOut: (time: string) => `Første ut ${time}`,
  startTimesAllOut: (time: string) => `Alle går ut ${time}`,
  startTimesFirst: 'Først',
  startTimesOffset: (minutes: number) => `+${minutes} min`,
  /** `startGroupTeams`: «Lag 3», «Lag 1 og 2». */
  startGroupTeams: (teams: readonly number[]) => `Lag ${formatNameList(teams.map(String))}`,
  teeIntervalHeading: 'Tid mellom flightene',
  teeIntervalChoice: (minutes: number) => `${minutes} min`,
  startTimesNote: 'Invitasjonen og spillets side sier når hver spiller går ut.',
  startTimesNoteFlight: (time: string, flight: number) =>
    `Invitasjonen og spillets side sier når hver spiller går ut, for eksempel «Du går ut ${time} i flight ${flight}».`,
  startTimesNoteTeam: (time: string, team: number) =>
    `Invitasjonen og spillets side sier når hver spiller går ut, for eksempel «Du går ut ${time} med lag ${team}».`,
  flightLabel: (flight: number) => `Flight ${flight}`,
  teamBadge: (team: number) => `Lag ${team}`,
  teePerPlayerHeading: 'Tee per spiller',
  teeGroupAriaLabel: (name: string) => `Tee for ${name}`,
  categoryNotRated: 'Tee-en mangler rating for denne kategorien',
} as const;

/** Kategoritegnet og arket (#3097 tillegg 3). Ordene fra `game.players.guestForm`. */
export const CATEGORY_TEXT = {
  sheetTitle: 'Tee-kategori',
  labels: { M: 'Herre', D: 'Dame', J: 'Junior' } satisfies Record<TeeGenderUi, string>,
  // App-egen: tallene for teen i kategorien.
  rating: (courseRating: number, slope: number) =>
    `CR ${courseRating.toFixed(1).replace('.', ',')} · Slope ${slope}`,
  // App-egen: hva banehandicapet blir fra den kategorien.
  courseHandicap: (value: number) => `Banehandicap blir ${value}`,
} as const;

/** Et handicap-tall med én desimal og komma, som nettets `formatNumber` på bokmål. */
export function oneDecimalNb(value: number): string {
  return value.toFixed(1).replace('.', ',');
}
