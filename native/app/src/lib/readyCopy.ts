// native/app/src/lib/readyCopy.ts
// #3097 PR 2: ordene på «Klar?», siste steg i «Nytt spill».
//
// Speilet ordrett fra nettets `messages/no.json` → `wizard.ready.*`,
// `wizard.stepTitles.5`, `wizard.stepSubText.step5` og de feltene arkene
// låner fra `wizard.sections.*`. `readyCopy.test.ts` krever tegn for tegn
// likhet, så en endring på nettet gjør CI rød til appen følger etter.
//
// Datoene lages med telefonens egne gettere, ikke `Intl`: Hermes mangler
// ICU-tidssonene (samme valg som `formatTeeOff` i `display.ts`).
import { signupDeadlinePassed } from '../../../../lib/games/gamePayload';
import type { PlayersSummary } from '../../../../lib/wizard/readyChecklistRules';
import type { ReadySettingsRow } from '../../../../lib/wizard/readySettingsRules';

export const READY_TEXT = {
  title: 'Klar?',
  subtitle: 'Slik ser invitasjonen ut for gjengen.',
  gameNameLabel: 'Navn på runden',
  gameNamePlaceholder: 'Gi spillet et navn',
  nameHint: 'Trykk på navnet for å endre det',
  cardKicker: 'Invitasjon',
  courseLabel: 'Bane',
  formatLabel: 'Format',
  teeOffLabel: 'Tee-off',
  playersLabel: 'Spillere',
  teeOffNow: 'Nå, når du publiserer',
  edit: 'Endre',
  statusOk: 'I orden:',
  statusWarn: 'Merk:',
  statusBlock: 'Ikke klar:',
  publishButton: 'Publiser og del invitasjonen',
  publishPending: 'Publiserer …',
  teamSize2: '2-mannslag',
  teamSize3: '3-mannslag',
  teamSize4: '4-mannslag',
  source: {
    invite: 'Privat',
    approval: 'Du godkjenner påmeldinger',
    open: 'Åpen påmelding',
  },
  missingPrefix: (items: string) => `Mangler: ${items}`,
  /** `wizard.sections.basics.teeOffPastError`: Tee-off-raden og linja under knappen. */
  teeOffPast: 'Tee-off kan ikke være i fortiden. Velg et tidspunkt fra nå av.',
  pendingProfiles: (count: number) => (count === 1 ? '1 venter på profil' : `${count} venter på profil`),
  /** `wizard.ready.checklist.playersWarn`: færre valgt enn «Dere er N» på steg 2 (#3097). */
  playersWarn: (selected: number, expected: number) =>
    `${selected} av ${expected}. Du kan legge til flere senere.`,
} as const;

export const SETTINGS_TEXT = {
  kicker: 'Innstillinger',
  rows: {
    handicap: 'Handicap',
    fee: 'Startkontingent',
    duringRound: 'Under runden',
    sideAndPrizes: 'Sideturnering og premier',
  },
  done: 'Ferdig',
  close: 'Lukk',
  handicapNet: (pct: number) => `Netto, ${pct} %`,
  handicapGross: 'Brutto',
  handicapTeamAverage: (pct: number) => `${pct} % av lagets snitt`,
  handicapTeamNgf: 'Standard',
  feeNone: 'Ingen',
  feeAmount: (kr: number) => `${kr} kr`,
  visibilityLive: 'Vis alt',
  visibilityReveal: 'Avslør på slutten',
  peerApproval: 'Godkjenning fra flighten',
  sideOff: 'Av',
  sideOn: 'På',
  prizes: (count: number) => (count === 1 ? '1 premie' : `${count} premier`),
} as const;

/**
 * Ordene på «Klar?» som tegningen `Nyttspill-5-klar` har og nettets
 * `messages/no.json` ikke har: etikettene og knappen. Publiser-knappen sier
 * hva som publiseres («Publiser — 4 spillere · Best ball · Byneset North»).
 */
export const SUMMARY_TEXT = {
  nameKicker: 'Spillnavn',
  teeLabel: 'Tee',
  advanced: 'Vis avanserte innstillinger',
  advancedOpen: 'Skjul avanserte innstillinger',
} as const;

/** Teksten på Publiser-knappen: antall spillere, format og bane, de som finnes. */
export function publishLabel({
  playerCount,
  format,
  course,
}: {
  playerCount: number;
  format: string;
  course: string | null;
}): string {
  const parts = [
    playerCount > 0 ? `${playerCount} ${playerCount === 1 ? 'spiller' : 'spillere'}` : null,
    format,
    course,
  ].filter((part): part is string => part !== null && part !== '');
  return `Publiser — ${parts.join(' · ')}`;
}

/** Feltene i arkene «Under runden» og «Sideturnering og premier». */
export const SHEET_FIELDS = {
  peerApprovalTitle: 'Krev godkjenning fra flighten',
  peerApprovalDesc: 'En annen i flighten må godkjenne scorekortet etter at det er levert.',
  visibilityLegend: 'Synlighet under runden',
  visibilityLiveTitle: 'Vis alt under runden',
  visibilityLiveDesc: 'Netto-tall synlige fra hull 1 (standard)',
  visibilityRevealTitle: 'Avslør på slutten',
  visibilityRevealDesc: 'Brutto under runden, netto avsløres når spillet avsluttes',
  sideTournamentLegend: 'Sideturnering',
  sideTournamentTitle: 'Legg til sideturnering',
  sideTournamentDesc: 'Poeng for lengste drive og nærmest pinnen.',
  sideLdLegend: 'Lengste drive: antall hull',
  sideCtpLegend: 'Nærmest pinnen: antall hull',
  sideNeedsContest: 'Velg minst én av dem. Ellers blir det ingen sideturnering.',
} as const;

export const SEATS_TEXT = {
  kicker: 'Plasser og frist',
  seatsTitle: 'Antall plasser',
  seatsNone: 'Ingen grense',
  seatsFormatMax: (max: number) => `Formatet tar høyst ${max} spillere`,
  seatsFlights: (flights: number) => (flights === 1 ? '1 flight à 4' : `${flights} flights à 4`),
  seatsLess: 'Én plass mindre',
  seatsMore: 'Én plass til',
  deadlineTitle: 'Påmeldingsfrist',
  deadlineNone: 'Ingen frist',
  deadlineAfterTeeOff: 'må være før tee-off',
  deadlinePassed: 'må være fram i tid',
  deadlineLabel: 'Dato og klokkeslett',
  deadlineHint: 'Etter fristen kan ingen nye melde seg på.',
  deadlineRemove: 'Fjern fristen',
  waitlistTitle: 'Venteliste når det er fullt',
  waitlistHint: 'Trekker noen seg, får den første på lista plassen',
} as const;

/**
 * Why the deadline can not be published, in the order the web's
 * `SeatsAndDeadlineCard` has; null when there is nothing wrong with it.
 */
export function deadlineProblemText(
  deadline: string | null,
  teeOffAt: string | null,
  now: Date = new Date(),
): string | null {
  if (deadline === null) return null;
  if (teeOffAt !== null && new Date(deadline) > new Date(teeOffAt)) return SEATS_TEXT.deadlineAfterTeeOff;
  return signupDeadlinePassed(deadline, now) ? SEATS_TEXT.deadlinePassed : null;
}

/** Verdien på en INNSTILLINGER-rad, som nettets `valueText` i `ReadySettings`. */
export function settingsValueText(row: ReadySettingsRow): string {
  if (row.key === 'handicap') {
    const v = row.value;
    if (v.kind === 'gross') return SETTINGS_TEXT.handicapGross;
    if (v.kind === 'teamAverage') return SETTINGS_TEXT.handicapTeamAverage(v.pct);
    if (v.kind === 'teamStandard') return SETTINGS_TEXT.handicapTeamNgf;
    return SETTINGS_TEXT.handicapNet(v.pct);
  }
  if (row.key === 'fee') {
    return row.value.kind === 'none' ? SETTINGS_TEXT.feeNone : SETTINGS_TEXT.feeAmount(row.value.kr);
  }
  if (row.key === 'duringRound') {
    return [
      row.value.visibility === 'live' ? SETTINGS_TEXT.visibilityLive : SETTINGS_TEXT.visibilityReveal,
      row.value.peerApproval ? SETTINGS_TEXT.peerApproval : null,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  return [
    row.value.sideEnabled ? SETTINGS_TEXT.sideOn : SETTINGS_TEXT.sideOff,
    row.value.prizeCount > 0 ? SETTINGS_TEXT.prizes(row.value.prizeCount) : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

const WEEKDAYS = ['søndag', 'mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des'];
const pad = (n: number) => String(n).padStart(2, '0');

/** Ukedag, dato og klokkeslett for kortet og sjekklista, i telefonens lokaltid. */
export function invitationWhen(iso: string | null): { weekday: string; date: string; time: string } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return {
    weekday: WEEKDAYS[d.getDay()]!,
    date: `${d.getDate()}. ${MONTHS[d.getMonth()]}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «Lørdag 3. okt · 09:00» på kortet (`wizard.ready.card.when`). */
export function cardWhenText(when: { weekday: string; date: string; time: string }): string {
  return `${capitalize(when.weekday)} ${when.date} · ${when.time}`;
}

/** «lørdag 3. okt kl. 09:00» i sjekklista (`wizard.ready.checklist.teeOff`). */
export function checklistTeeOffText(when: { weekday: string; date: string; time: string }): string {
  return `${when.weekday} ${when.date} kl. ${when.time}`;
}

/** «Gul tee» (`wizard.ready.card.tee`). */
export const teeName = (name: string) => `${name} tee`;

/** Spillere-radens verdi, nettets `wizard.ready.players*`/`teams*`-nøkler. */
export function playersSummaryText(
  summary: PlayersSummary,
): string {
  switch (summary.key) {
    case 'playersSolo':
      return `${summary.values.count} spiller`;
    case 'playersPlural':
      return `${summary.values.count} spillere`;
    case 'playersUnassigned':
      return `${summary.values.count === 1 ? '1 spiller' : `${summary.values.count} spillere`} (ikke fordelt)`;
    case 'players1v1':
      return '1 v 1';
    case 'playersUnassignedMatchplay':
      return 'Ikke fordelt';
    case 'teamsBestBall':
    case 'teamsParStableford':
      return `${summary.values.teams} lag à 2 spillere`;
    case 'teamsScramble':
      return `${summary.values.teams} lag à ${summary.values.size} spillere`;
    case 'teamsScrambleUneven': {
      const v = summary.values;
      return `${v.full === 1 ? 'ett lag' : `${v.full} lag`} à ${v.size} og ${v.short === 1 ? 'ett' : String(v.short)} à ${v.shortSize} spillere`;
    }
  }
}
