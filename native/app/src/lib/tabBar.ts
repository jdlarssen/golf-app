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
 * Klubbhuset er av til retting av baner er med (#3101 PR 2). Menyen kommer
 * sammen med den fanen (`tabBarOn`), så ingen ser en meny med bare Hjem og Profil.
 */
export const ENABLED_TABS: EnabledTabs = {
  home: true,
  inbox: false,
  clubhouse: false,
  profile: true,
};

/**
 * Står menyen på skjermen? Som på nettet: ikke der du fører slag, og ikke i
 * veiviseren og skjemaene som åpnes fra den. Hver rute må stå her, så `tsc`
 * stopper en ny skjerm som ikke har tatt stilling.
 *
 * En skjerm som holder på tilbake med `usePreventRemove` (et steg i en flyt), har
 * heller ingen meny: et fanetrykk bytter stakken, og sperra ville stanset trykket
 * og flyttet skjermen ett steg tilbake i stedet (`tabBar.test.ts` låser lista).
 */
export const SHOWS_TAB_BAR: Record<RouteName, boolean> = {
  Home: true,
  CreateGame: false,
  CreateCourse: false,
  GameHome: true,
  Hole: false,
  Scorecard: true,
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
  Cup: true,
  CupManage: true,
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
  SyncLab: true,
};

/**
 * Fanene i menyen, i rekkefølge. Tom når menyen står av: uten Klubbhuset, eller
 * med færre enn to faner, finnes ingen meny.
 */
export function visibleTabs(enabled: EnabledTabs): TabKey[] {
  const on = TABS.filter((tab) => tab.key === 'home' || enabled[tab.key]).map((tab) => tab.key);
  return enabled.clubhouse && on.length >= 2 ? on : [];
}

/**
 * Står menyen over denne stakken (tastaturet ikke regnet med)? Bare når hver skjerm
 * i den har menyen: ligger veiviseren under «Rediger profil», ville et fanetrykk
 * truffet veiviserens sperre.
 */
export function showsTabBar(routeNames: readonly string[], enabled: EnabledTabs): boolean {
  if (routeNames.length === 0 || visibleTabs(enabled).length === 0) return false;
  return routeNames.every((name) => SHOWS_TAB_BAR[name as RouteName] ?? false);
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
