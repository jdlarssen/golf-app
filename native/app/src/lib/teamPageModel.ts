// native/app/src/lib/teamPageModel.ts
// #2840 del 3: lagsiden i appen, som regler uten tekst. Ren og I/O-fri (Type A).
//
// Tegningen v3.1, «3. Lagsiden», er fasiten:
//  - Oppstillingen: kapteinen først med merket, så medspillerne, så de ledige
//    plassene stiplet. Den som venter på svar eller har takket nei, står blek.
//  - En ledig plass er en plass ingen rad holder. En som har takket nei, holder ingen
//    plass hos serveren (`addTeamMemberCore`), men har sin egen rad med «Bytt med en
//    venn». Ledige plasser er derfor `teamSize − 1 − medspillere`. En arrangøren har
//    avslått (`turnedDown`, #3192), har ikke «Bytt med en venn» og teller ikke.
//  - «2 av 3 har svart ja»: de som er med på laget nå (kapteinen og de som ikke har
//    takket nei), og av dem de som har sagt ja. Kapteinen har meldt på laget og teller
//    som et ja. En som har sagt ja, men ikke er med i runden (`notInRound`, #3192), er ikke
//    et ja, og raden holder plassen til kapteinen fjerner den. Etter start teller den ikke.
//  - «•••» står for den som har sagt ja eller ikke har svart. «Send på nytt» bare for
//    den som ikke har svart, «Gi kapteinsrollen» bare for den som har sagt ja, har
//    plass i runden og ikke er gjest (0228), og «Fjern fra laget» for begge. En spiller
//    arrangøren har satt på laget (`seatOnly`), har ingen meny (#3192).
//  - Er kapteinens forespørsel lukket, er laget ikke påmeldt: ingen ledige plasser og
//    ingenting å endre (`isClosedTeam`, #3192).
import type { AppTeamPageMember, AppTeamPageTeam, AppTeamSignupInvited } from '../../../../lib/games/appRoundInviteView';
import {
  answeredYes as answeredYesOf,
  freeSlotCount as freeSlotsOf,
  hasSeatForSwap,
  hasWithdrawnTeam,
  isOffTheTeam,
  isTeamClosed,
  isTeamOut,
  memberState,
  menuActions,
  onTeamUserIds,
  orderedMembers,
  ownAnswer,
  teamNote as teamNoteOf,
  type TeamNote,
} from '../../../../lib/games/teamPageModel';

// Reglene bor i `lib/games/teamPageModel.ts`, som nettets lagside også leser (#2840 del 5).
// Her er bare appens innpakning med hele laget som inndata.
export { hasWithdrawnTeam, isTeamOut, memberState, menuActions, onTeamUserIds, orderedMembers, ownAnswer };
export type { MemberState, MenuAction, OwnAnswer } from '../../../../lib/games/teamPageModel';

/** Kapteinens forespørsel er lukket, så laget kan ikke endres. Om laget er påmeldt, sier `isTeamOut`. */
export function isClosedTeam(team: Pick<AppTeamPageTeam, 'captain'>): boolean {
  return isTeamClosed(team.captain);
}

/** Plassene ingen rad holder. 0 uten lagstørrelse, når laget eller kapteinen ikke er påmeldt, og når runden har startet. */
export function freeSlotCount(team: Pick<AppTeamPageTeam, 'game' | 'captain' | 'members'>): number {
  if (isClosedTeam(team) || isCaptainOut(team) || team.game.started) return 0;
  return freeSlotsOf(team.game.teamSize, team.members.filter((m) => !m.turnedDown && !m.onOtherTeam).length);
}

/** #3192: spilleren har plass i runden, også når hen ikke har svart kapteinen. */
export function hasOwnSeat(team: Pick<AppTeamPageTeam, 'myRowId' | 'members'>): boolean {
  return team.members.some((m) => m.requestId === team.myRowId && m.hasSeat === true);
}

/**
 * #3192: invitasjonen en spiller med plass på laget kan svare på her, som på nettets
 * lagside. Påmeldingen har ikke noe svar å gi den som alt er i runden. `null` når svaret
 * er gitt, plassen er på et annet lag eller ingen kan svare lenger.
 */
export function seatedInvite(team: AppTeamPageTeam): AppTeamSignupInvited | null {
  const open = !team.game.signupsClosed && !team.game.started;
  if (team.kind !== 'member' || !open || ownAnswer(team) !== 'waiting' || !hasOwnSeat(team)) return null;
  const { captain, members } = team;
  return {
    kind: 'invited',
    requestId: team.myRowId,
    captainName: captain?.displayName ?? null,
    teamName: team.teamName,
    joinEffect: team.game.joinEffect,
    members: [
      ...(captain ? [{ name: captain.displayName, isCaptain: true, isYou: false, status: captain.status }] : []),
      ...members.map((m) => ({ name: m.displayName, isCaptain: false, isYou: m.requestId === team.myRowId, status: m.status })),
    ],
  };
}

/** #3192: arrangøren har tatt kapteinen ut av runden. Kapteinsrollen kan fortsatt gis bort. */
export function isCaptainOut(team: Pick<AppTeamPageTeam, 'captain'>): boolean {
  return team.captain?.notInRound === true;
}

/** Kan kapteinen bytte ut denne raden med en venn? Bare for den som selv takket nei, og når laget har plass. */
export function canSwapMember(
  team: Pick<AppTeamPageTeam, 'kind' | 'game' | 'captain' | 'members'>,
  member: Pick<AppTeamPageMember, 'status' | 'turnedDown'>,
): boolean {
  return (
    canEditTeam(team) &&
    !isCaptainOut(team) &&
    memberState(member.status) === 'declined' &&
    !member.turnedDown &&
    hasSeatForSwap(team.game.teamSize, team.members)
  );
}

/** «2 av 3 har svart ja»: av dem som er med på laget nå, hvor mange som har sagt ja. */
export function answeredYes(team: Pick<AppTeamPageTeam, 'game' | 'captain' | 'members'>): { yes: number; of: number } {
  return answeredYesOf(team.captain, team.members, team.game.started);
}

/** #3192: hvilken setning boksen nederst har, eller `null`. */
export function teamNote(team: AppTeamPageTeam): TeamNote | null {
  const { started, signupsClosed, inCup } = team.game;
  return teamNoteOf({ ...team, started, signupsClosed, inCup: inCup === true });
}

export type LineupEntry =
  | {
      kind: 'person';
      key: string;
      userId: string;
      name: string | null;
      isYou: boolean;
      captain: boolean;
      faded: boolean;
      /** Takket nei eller ikke med på laget i runden: blek i oppstillingen, og ikke med blant skivene på runden. */
      declined: boolean;
    }
  | { kind: 'free'; key: string };

/**
 * Oppstillingen: kapteinen, medspillerne (du blant dem når du ikke er kapteinen) og de
 * ledige plassene. `faded` er den som venter på svar, har takket nei eller har trukket laget.
 */
export function teamLineup(team: AppTeamPageTeam): LineupEntry[] {
  const entries: LineupEntry[] = [];
  if (team.captain) {
    entries.push({
      kind: 'person',
      key: team.captain.requestId,
      userId: team.captain.userId,
      name: team.captain.displayName,
      isYou: team.kind === 'captain' || team.captain.requestId === team.myRowId,
      captain: !hasWithdrawnTeam(team.captain),
      faded: hasWithdrawnTeam(team.captain) || isCaptainOut(team),
      declined: isTeamOut(team.captain),
    });
  }
  for (const member of orderedMembers(team.members)) {
    // En arrangøren har avslått, holder ingen plass (#3192). Din egen rad står alltid.
    if (member.turnedDown && member.requestId !== team.myRowId) continue;
    entries.push({
      kind: 'person',
      key: member.requestId,
      userId: member.userId,
      name: member.displayName,
      isYou: member.requestId === team.myRowId,
      captain: false,
      faded: member.status !== 'approved' || isOffTheTeam(member),
      declined: memberState(member.status) === 'declined' || isOffTheTeam(member),
    });
  }
  for (let i = 0; i < freeSlotCount(team); i++) entries.push({ kind: 'free', key: `free-${i}` });
  return entries;
}

/**
 * Kan kapteinen endre laget nå? Ikke når påmeldingen er stengt, fristen er ute
 * eller runden har startet (`signupsClosed` dekker alle tre fra serveren), og ikke
 * når kapteinens egen forespørsel er lukket (#3192).
 */
export function canEditTeam(team: Pick<AppTeamPageTeam, 'kind' | 'game' | 'captain'>): boolean {
  return team.kind === 'captain' && !team.game.signupsClosed && !isClosedTeam(team);
}
