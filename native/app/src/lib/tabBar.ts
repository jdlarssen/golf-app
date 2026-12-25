// native/app/src/lib/tabBar.ts
// #3101: bunnmenyen i appen. Fanene, hvilke som står på, hvor menyen står, og
// hvilken fane som er markert. Ren logikk; tegningen er `components/BottomNav.tsx`.
//
// Fanene og ordene er nettets (`components/ui/BottomNav.tsx`, `messages/no.json`
// → `nav`), i samme rekkefølge. Hver fane slås på i `ENABLED_TABS`, en liste i
// koden: en ny fane trenger skjermen sin, og den kommer uansett med et appbygg.
//
// Menyen ligger utenfor stakken, ikke som en fane-navigator. Rutene, `backTo`,
// varseltrykk og lenker er de samme som før; et fanetrykk bytter bare stakken.
import type { RootStackParamList } from '../navigation';
import { isAbove } from './backTo';

export type TabKey = 'home' | 'inbox' | 'clubhouse' | 'profile';

type RouteName = keyof RootStackParamList;

/** Ordene i menyen, tegn for tegn nettets `nav` (`tabBar.test.ts`). */
export const TAB_TEXT = {
  ariaLabel: 'Hovednavigasjon',
  home: 'Hjem',
  inbox: 'Innboks',
  clubhouse: 'Klubbhuset',
  profile: 'Profil',
} as const;

/** Fanene i nettets rekkefølge, med forsiden hver fane åpner. */
export const TABS: readonly { key: TabKey; route: RouteName }[] = [
  { key: 'home', route: 'Home' },
  { key: 'inbox', route: 'Inbox' },
  { key: 'clubhouse', route: 'Klubbhus' },
  { key: 'profile', route: 'Profile' },
];

export type EnabledTabs = Record<TabKey, boolean>;

/**
 * Hvilke faner som står på. Eierens svar 18.12: Hjem, Klubbhuset og Profil.
 * Innboks står av, og konvolutten på Hjem er døra dit som før.
 *
 * Menyen kommer sammen med Klubbhus-fanen (`visibleTabs`), så ingen ser en meny
 * med bare Hjem og Profil. Klubbhuset kom på med retting av baner (#3101 PR 2).
 */
export const ENABLED_TABS: EnabledTabs = {
  home: true,
  inbox: false,
  clubhouse: true,
  profile: true,
};

/**
 * Står menyen på skjermen? Som på nettet: ikke der du fører slag, og ikke i
 * veiviseren og skjemaene som åpnes fra den. Hver rute må stå her, så `tsc`
 * stopper en ny skjerm som ikke har tatt stilling.
 *
 * En skjerm i `BLOCKS_TAB_RESET` har heller ingen meny.
 */
export const SHOWS_TAB_BAR: Record<RouteName, boolean> = {
  Home: true,
  CreateGame: false,
  CreateCourse: false,
  // Nettets kvittering har ingen meny (`data-hides-bottom-nav` i `klar/page.tsx`).
  GameReady: false,
  GameHome: true,
  Hole: false,
  Scorecard: true,
  RoundCard: true,
  Leaderboard: true,
  HoleByHole: true,
  Approve: true,
  EndGame: false,
  PaymentStatus: true,
  Profile: true,
  EditProfile: true,
  DeleteAccount: true,
  AccountSettings: true,
  BlockedUsers: true,
  NotificationsAndTheme: true,
  Toppliste: true,
  Aeresliste: true,
  Friends: true,
  FriendPage: true,
  Inbox: true,
  Klubbhus: true,
  Courses: true,
  FriendLink: true,
  InvitationLink: true,
  RoundInvite: true,
  TeamPage: true,
  TeamRemoveConfirm: true,
  TeamTransferConfirm: true,
  TeamSlotPicker: true,
  Terminliste: true,
  RoundDiary: true,
  RoundStats: true,
  Kavalkade: true,
  League: true,
  LeagueJoin: true,
  LeagueLeave: true,
  LeagueSurvey: false,
  Cup: true,
  CupManage: true,
  CupScoringLinks: true,
  CupGroupCard: true,
  CupWithdraw: true,
  CupSwapPlayer: true,
  CupSideAwards: true,
  CupFinish: true,
  CupMatchBoard: true,
  CreateCup: false,
  CupGenerate: false,
  CupLineup: true,
  CupParticipants: true,
  CupRemovePlayer: true,
  CupDelete: true,
  CupDeleteSession: true,
  CupJoin: true,
  LeagueRoundStart: true,
  MarkerApprove: true,
  LeagueCard: true,
  Knockout: true,
  KnockoutDecide: true,
  KnockoutRound2: true,
  SyncLab: true,
};

/**
 * Skjermene som holder på tilbake med `usePreventRemove` (et steg i en flyt). Et
 * fanetrykk bytter stakken, og sperra ville stanset trykket og flyttet skjermen ett
 * steg tilbake i stedet. Ligger en av dem i stakken, står ingen meny, også når en
 * annen skjerm er åpnet over den (`tabBar.test.ts` låser lista mot kildekoden).
 */
export const BLOCKS_TAB_RESET: ReadonlySet<RouteName> = new Set<RouteName>([
  'CreateGame',
  'CreateCourse',
  'CreateCup',
  'CupGenerate',
  'EndGame',
  'LeagueSurvey',
]);

/**
 * Fanene i menyen, i rekkefølge. Tom når menyen står av: uten Klubbhuset, eller
 * med færre enn to faner, finnes ingen meny.
 */
export function visibleTabs(enabled: EnabledTabs): TabKey[] {
  const on = TABS.filter((tab) => tab.key === 'home' || enabled[tab.key]).map((tab) => tab.key);
  return enabled.clubhouse && on.length >= 2 ? on : [];
}

/**
 * Står menyen over denne stakken (tastaturet ikke regnet med)? Skjermen øverst
 * avgjør (`SHOWS_TAB_BAR`), og ingen skjerm i stakken kan sperre et fanetrykk
 * (`BLOCKS_TAB_RESET`): ligger veiviseren under «Rediger profil», ville trykket
 * truffet veiviserens sperre. Hullsiden under tavla sperrer ingenting, så tavla
 * åpnet fra hullet har menyen.
 */
export function showsTabBar(routeNames: readonly string[], enabled: EnabledTabs): boolean {
  const top = routeNames.at(-1);
  if (top === undefined || visibleTabs(enabled).length === 0) return false;
  if (routeNames.some((name) => BLOCKS_TAB_RESET.has(name as RouteName))) return false;
  return SHOWS_TAB_BAR[top as RouteName] ?? false;
}

function tabOf(key: TabKey): RouteName {
  return TABS.find((tab) => tab.key === key)!.route;
}

/**
 * Fanen som er markert. Skjermene under en fane i hierarkiet (`PARENT` i
 * `backTo.ts`) hører til den: «Rediger profil» markerer Profil. En fane som står
 * av, kan ikke være markert; da er det Hjem.
 */
export function activeTab(routeName: string, enabled: EnabledTabs): TabKey {
  const tabs = visibleTabs(enabled);
  for (const key of tabs) {
    if (key === 'home') continue;
    const root = tabOf(key);
    if (routeName === root || isAbove(root, routeName)) return key;
  }
  return 'home';
}

/** Er skjermen forsiden til en fane i menyen? Da har den ingen tilbakepil. */
export function isTabRoot(routeName: string, enabled: EnabledTabs): boolean {
  return visibleTabs(enabled).some((key) => key !== 'home' && tabOf(key) === routeName);
}

/** Stakken et trykk på fanen gir: Hjem alene, eller fanens forside over Hjem. */
export function tabRoutes(key: TabKey): RouteName[] {
  return key === 'home' ? ['Home'] : ['Home', tabOf(key)];
}
