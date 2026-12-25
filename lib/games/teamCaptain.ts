import type { CardMode } from '@/lib/scoring/modes/types';

/**
 * Velger lag-kaptein deterministisk: lexicographically minste userId.
 *
 * Stabil på tvers av sessions: gitt samme medlems-set returnerer alltid
 * samme kaptein, uavhengig av rekkefølge i input-arrayen.
 *
 * Brukt av:
 *  - Texas scramble-scoring: kapteinens userId eier scores-radene i DB.
 *  - Scorekort-flaten: non-captain-medlemmer må slå opp captain-userId
 *    for å hente lagets delte score.
 */
export function pickTeamCaptain(userIds: readonly string[]): string {
  if (userIds.length === 0) {
    throw new Error('pickTeamCaptain: empty team');
  }
  let captain = userIds[0];
  for (let i = 1; i < userIds.length; i++) {
    if (userIds[i] < captain) {
      captain = userIds[i];
    }
  }
  return captain;
}

/**
 * #2625: spillerne med hvert lags kaptein (`pickTeamCaptain`) først, resten i
 * sin rekkefølge. Best ball-tavlas regnestykke (`lib/leaderboard.ts`) tar
 * lagets par fra første medlem. En scramble-flate som sender laget gjennom
 * det (brutto-avsløringen), må derfor ha kapteinen først for å lese samme par
 * som motoren (kapteinens tee).
 */
export function withCaptainFirst<T extends { userId: string; teamNumber: number }>(
  players: readonly T[],
): T[] {
  const membersByTeam = new Map<number, string[]>();
  for (const p of players) {
    membersByTeam.set(p.teamNumber, [...(membersByTeam.get(p.teamNumber) ?? []), p.userId]);
  }
  const captains = new Set([...membersByTeam.values()].map((ids) => pickTeamCaptain(ids)));
  return [...players].sort((a, b) => Number(captains.has(b.userId)) - Number(captains.has(a.userId)));
}

/** Minste form et lag-medlem må ha for at vi kan peke ut rad-eieren. */
export type TeamMemberRow = {
  user_id: string;
  withdrawn_at: string | null;
};

/**
 * Hvem eier lagets delte scores-rader — kalt med rå `game_players`-rader
 * (#1538). Samme lex-min-regel som `pickTeamCaptain`, men tilpasset kallere
 * som holder hele rader og ikke kan garantere at lista er ikke-tom:
 *
 *  - withdrawn medlemmer filtreres bort (de fører ikke laget videre),
 *  - tomt/helt withdrawn lag gir `null` i stedet for å kaste, slik at flater
 *    som Hjem-kortet kan degradere til «egne rader» framfor å velte siden.
 *
 * Delegerer selve sammenligningen til `pickTeamCaptain` — regelen har ett
 * hjem, denne funksjonen er kun adapteren rundt den.
 *
 * NB: frafall tilbys ikke i de kollapsede modusene (`supportsWithdrawal`),
 * men kontosletting midt i runden trekker spilleren likevel (0174). Trekkes
 * kapteinen, peker lex-min på et NYTT medlem, mens hullene som alt er ført,
 * ligger igjen på det gamle. Skrivingen går hit (den trukne raden kan ikke
 * skrives til), og lesingen folder de gamle radene inn med `foldTeamRows`
 * (`lib/scoring/context/foldTeamRows.ts`, #2067).
 */
export function teamScoreOwnerId(
  teamMembers: readonly TeamMemberRow[],
): string | null {
  const active = teamMembers
    .filter((m) => m.withdrawn_at == null)
    .map((m) => m.user_id);
  return active.length > 0 ? pickTeamCaptain(active) : null;
}

/**
 * Lagmedlemmer som kan ha eid lagets rader før. En leseflate henter radene
 * deres i tillegg til eierens, og `foldTeamRows` legger dem på eieren.
 *
 *  - Den trukne: en kaptein som slettet kontoen midt i runden (#2067).
 *  - På et rundekort med lagball også den aktive makkeren (#3174). Der kan
 *    arrangøren angre et trekk etter start: kapteinen eier raden igjen, og
 *    hullene makkeren førte imens, ligger på makkeren.
 *
 * Bare `undoCupWithdrawalCore` angrer et trekk etter start når laget deler ball,
 * og bare på rundekortet. Har en aktiv makker i et vanlig spill slag på et delt
 * hull, er de fra et annet lag (arrangøren kan flytte spillere mellom lag), og de
 * teller ikke.
 *
 * `mode` er kortet radene ligger på: `cardModeOf`, og `rowModeOf` for et spill
 * som kan lese et annet.
 *
 * Sortert lex-SYNKENDE, siste eier først. Eierskapet går alltid til det
 * lex-minste aktive medlemmet, så når en eier trekkes, er neste eier
 * lex-større. Har to trukne ført samme hull, er det den lex-største som
 * førte sist, og verdien dens vinner.
 */
export function formerTeamRowOwnerIds(
  teamMembers: readonly TeamMemberRow[],
  mode: CardMode,
): string[] {
  const onRoundCard = typeof mode === 'object';
  const ownerId = teamScoreOwnerId(teamMembers);
  return latestOwnerFirst(
    teamMembers
      .filter((m) => (onRoundCard ? m.user_id !== ownerId : m.withdrawn_at != null))
      .map((m) => m.user_id),
  );
}

/**
 * Tidligere rad-eiere i den rekkefølgen verdiene deres gjelder: siste eier
 * først (lex-synkende, se `formerTeamRowOwnerIds`). Egen funksjon, så en
 * kaller som har fått id-ene gjennom props, ikke må stole på rekkefølgen.
 */
export function latestOwnerFirst(userIds: readonly string[]): string[] {
  return [...userIds].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}
