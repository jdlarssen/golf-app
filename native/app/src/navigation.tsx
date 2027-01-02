// Native N3 (#1825): navigasjonen for spillerflatene.
//
// react-navigation native-stack, ikke expo-router: expo-router krever bytte av
// entry-point og filbasert app/-skanning oppå det uvanlige watchFolders-
// oppsettet appen deler `lib/` gjennom. Seks skjermer trenger ikke den magien.
// Dype lenker går ikke gjennom react-navigations linking-config. Lenkene fra Tørny
// (#2627, #2748) åpner hver sin skjerm: `App.tsx` lytter, `data/pendingAppLink.ts`
// holder lenka, og navigatoren åpner skjermen (`openPendingAppLink`). Varsler åpner
// skjermer via `listenForPushTaps`.
//
// Param-lista er hele kontrakten mellom skjermene: en skjerm kan ikke åpnes
// uten id-ene den trenger, og `tsc` sier fra hvis noen navigerer feil.
import type { CupSessionFormat } from '../../../lib/cup/cupTemplates';
import type { TerminFilter } from '../../../lib/games/terminliste';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  createNavigationContainerRef,
  type Theme as NavigationTheme,
} from '@react-navigation/native';
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from '@react-navigation/native-stack';
import Constants from 'expo-constants';
import { useCallback, useEffect, useRef } from 'react';
import { TabBarFrame } from './components/BottomNav';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RemountOnTextScale } from './components/RemountOnTextScale';
import type { EmailInviteProblems } from './data/createGame';
import { errorBoundaryVariantFor } from './lib/errorBoundaryCopy';
import { INBOX_TEXT } from './lib/inboxCopy';
import { clearDataExportFiles } from './data/dataExport';
import { listenForPushTokenChanges, settlePushOwner, syncPushToken } from './data/pushDevice';
import {
  appLinkStep,
  pendingAppLink,
  subscribePendingAppLink,
  takePendingAppLink,
} from './data/pendingAppLink';
import { listenForPushTaps } from './data/pushTaps';
import { openAppLink } from './lib/openAppLink';
import { openPushTarget } from './lib/openPushTarget';
import type { PushTarget } from './lib/pushRoute';
import { END_GAME_TEXT } from './lib/endGameCopy';
import { INVITATION_LINK_TEXT } from './lib/invitationLinkCopy';
import { ROUND_INVITE_TEXT } from './lib/roundInviteCopy';
import { TEAM_PAGE_TEXT } from './lib/teamPageCopy';
import { TERMIN_TEXT } from './lib/terminlisteCopy';
import { HOLES_TEXT } from './lib/holesCopy';
import { COURSE_CHANGE_TEXT, COURSE_TEXT } from './lib/courseCopy';
import { CUP_APP_TEXT } from './lib/cupCopy';
import { DELETE_TEXT } from './lib/cupDeleteCopy';
import { LINEUP_TEXT } from './lib/cupLineupCopy';
import { JOIN_TEXT, PLAYERS_TEXT, REMOVE_TEXT, SETUP_APP_TEXT } from './lib/cupSetupCopy';
import { ROUND_TEXT } from './lib/roundSetupCopy';
import { cardTitle, LINKS_TEXT } from './lib/cupLinksCopy';
import { FINISH_TEXT, MANAGE_APP_TEXT, SIDE_AWARD_TEXT, SWAP_TEXT, WITHDRAW_TEXT, type CupManageNotice } from './lib/cupManageCopy';
import { KNOCKOUT_TEXT } from './lib/knockoutCopy';
import { LEAGUE_CARD_TEXT, LEAGUE_JOIN_TEXT, LEAGUE_TEXT } from './lib/leagueCopy';
import { APP_NAME_FALLBACK } from './lib/loginCopy';
import { FRIEND_LINK_TEXT, FRIENDS_TEXT, friendPageTopBar, friendsTopBar } from './lib/friendsCopy';
import { HISTORY_TEXT } from './lib/historyCopy';
import { KAVALKADE_TEXT } from './lib/kavalkadeCopy';
import { PROFILE_TEXT } from './lib/profileCopy';
import { SCORECARD_TEXT } from './lib/scorecardHeader';
import { SURVEY_TEXT } from './lib/surveyCopy';
import { TICKET_TEXT } from './lib/ticketCopy';
import { AccountSettings } from './screens/AccountSettings';
import { BlockedUsers } from './screens/BlockedUsers';
import { MODERATION_TEXT } from './lib/moderationCopy';
import { Approve } from './screens/Approve';
import { CreateCourse } from './screens/CreateCourse';
import { CreateGame, wizardTopOptions } from './screens/CreateGame';
import { DeleteAccount } from './screens/DeleteAccount';
import { EditProfile } from './screens/EditProfile';
import { EndGame } from './screens/EndGame';
import { PaymentStatus } from './screens/PaymentStatus';
import { BETALING_TEXT } from './lib/paymentCopy';
import { FriendLink } from './screens/FriendLink';
import { Friends } from './screens/Friends';
import { FriendPage, type FriendPageRelation } from './screens/FriendPage';
import { Inbox } from './screens/Inbox';
import { Klubbhus } from './screens/Klubbhus';
import { Courses } from './screens/Courses';
import { KLUBBHUS_TEXT } from './lib/klubbhusCopy';
import { ENABLED_TABS, isTabRoot } from './lib/tabBar';
import { GameHome } from './screens/GameHome';
import { GameReady } from './screens/GameReady';
import { Hole } from './screens/Hole';
import { HoleByHole } from './screens/HoleByHole';
import { Home } from './screens/Home';
import { InvitationLink } from './screens/InvitationLink';
import { Leaderboard, resultsTopOptions } from './screens/Leaderboard';
import { Cup } from './screens/Cup';
import { CupManage } from './screens/CupManage';
import { CreateCup } from './screens/CreateCup';
import { CupFinish } from './screens/CupFinish';
import { CupJoin } from './screens/CupJoin';
import { CupMatchBoard } from './screens/CupMatchBoard';
import { CupGenerate } from './screens/CupGenerate';
import { CupLineup } from './screens/CupLineup';
import { CupParticipants } from './screens/CupParticipants';
import { CupDelete } from './screens/CupDelete';
import { CupDeleteSession } from './screens/CupDeleteSession';
import { CupRemovePlayer } from './screens/CupRemovePlayer';
import { CupSideAwards } from './screens/CupSideAwards';
import { CupSwapPlayer } from './screens/CupSwapPlayer';
import { CupGroupCard } from './screens/CupGroupCard';
import { CupScoringLinks } from './screens/CupScoringLinks';
import { CupWithdraw } from './screens/CupWithdraw';
import { League } from './screens/League';
import { LeagueJoin } from './screens/LeagueJoin';
import { LeagueLeave } from './screens/LeagueLeave';
import { LeagueSurvey } from './screens/LeagueSurvey';
import { MarkerApprove } from './screens/MarkerApprove';
import { Knockout } from './screens/Knockout';
import { KnockoutDecide } from './screens/KnockoutDecide';
import { KnockoutRound2 } from './screens/KnockoutRound2';
import { LeagueCard } from './screens/LeagueCard';
import { LeagueRoundStart } from './screens/LeagueRoundStart';
import { NotificationsAndTheme } from './screens/NotificationsAndTheme';
import { Profile } from './screens/Profile';
import { RoundDiary } from './screens/RoundDiary';
import { RoundInvite } from './screens/RoundInvite';
import { TeamPage } from './screens/TeamPage';
import { TeamRemoveConfirm, TeamTransferConfirm } from './screens/TeamConfirm';
import { TeamSlotPicker } from './screens/TeamSlotPicker';
import { Terminliste } from './screens/Terminliste';
import { RoundStats } from './screens/RoundStats';
import { Kavalkade } from './screens/Kavalkade';
import { Toppliste } from './screens/Toppliste';
import { Aeresliste } from './screens/Aeresliste';
import { TOPPLISTE_TEXT, aereslisteKicker } from './lib/topplisteCopy';
import { RoundCard } from './screens/RoundCard';
import { Scorecard } from './screens/Scorecard';
import { useSession } from './session';
import { SyncLab } from './SyncLab';
import { kickerHeader } from './components/KickerHeader';
import { FONTS, useTheme, type Theme } from './theme';
import { MARKER_TEXT } from './lib/markerCopy';

export type RootStackParamList = {
  /** #2752: `deletedCup` er kvitteringen etter at et utkast er slettet. */
  Home: { deletedCup?: string } | undefined;
  /**
   * `createdCourseId` (#2757): banen «Ny bane» kom tilbake med, lagret eller
   * «Bruk denne». Veiviseren velger den og nullstiller parameteren med det samme.
   */
  CreateGame: { createdCourseId?: string } | undefined;
  /**
   * «Ny bane» (#2757), fra banesteget. `name` er det du søkte på.
   * `returnTo: 'Courses'` (#3101): åpnet fra «Legg til en bane» på banesiden,
   * så en lagret bane fører tilbake dit og ikke til veiviseren.
   * `courseId` (#3101 PR 2): «Rett banen» for en bane på banesiden, samme skjema
   * fylt ut med banen. Svaret fører tilbake til banesiden.
   */
  CreateCourse: { name?: string; returnTo?: 'Courses'; courseId?: string };
  GameHome: { gameId: string };
  /**
   * Kvitteringen etter «Publiser» (#3097 PR 6), nettets `/games/[id]/klar`.
   * Den tar veiviserens plass, og «Gå til spillet» legger spillet oppå.
   * `emailInvites` (#3199): invitasjonene som ikke gikk ut. Adressene finnes bare
   * her, så de blir borte når kvitteringen lukkes.
   */
  GameReady: { gameId: string; emailInvites?: EmailInviteProblems };
  /**
   * `gameName` og `topLine` (#2228): toppen hullsiden setter selv når bundelen
   * er lest. De sendes også med når siden åpnes, så toppen står også når
   * skjermens feilgrense har avmontert siden. Uten dem (fra et varsel) står
   * midten tom.
   */
  Hole: {
    gameId: string;
    holeNumber: number;
    gameName?: string;
    topLine?: string;
    /** #3174: arrangøren fører for en gruppe hen ikke spiller i. Siste hull fører til gruppas scorekort. */
    scribe?: { cupId: string; cupName: string; group: string | null };
  };
  Scorecard: { gameId: string };
  /**
   * #3113: kortene etter runden, fra «Scorekort» på rundesiden og raden på
   * tavla. `userId` er spilleren raden åpnet; uten den er ditt eget kort valgt.
   */
  RoundCard: { gameId: string; userId?: string };
  Leaderboard: { gameId: string };
  /** «Hull for hull» (#2255) — flisa på spillets side når runden er avsluttet. */
  /**
   * `gameName` står i toppen som kicker, som på webben (#2255 PR 3b). Den
   * følger med fra spillets side, så toppen er riktig fra første bilde uten
   * at skjermen må sette den selv.
   */
  HoleByHole: { gameId: string; gameName?: string };
  Approve: { gameId: string };
  /** Arrangørens avslutt-flate (N6c, #1856) — kåring + status-flipp. */
  EndGame: { gameId: string };
  /** #2749: arrangørens «Hvem har betalt?», fra «Se betalingsstatus». */
  PaymentStatus: { gameId: string };
  /**
   * Profil-rommet (#1906) — hvem du er, utlogging og veien til sletting.
   *
   * `saved` er kvitteringen `EditProfile` sender tilbake etter en lagring:
   * rommet viser banneret og henter raden på nytt. Rommet nullstiller den med
   * det samme (`setParams`), ellers ville banneret stått igjen neste gang
   * spilleren kom tilbake hit fra en annen skjerm.
   */
  Profile: { saved?: boolean } | undefined;
  /** Skjemaet bak «Rediger profil» (#1906) — de fem feltene, lagret via ruta. */
  /**
   * `returnTo` sier hvor Lagre skal legge deg av (#1979).
   *
   * Uten den navigerer skjermen alltid til `Profile`. Åpner du skjemaet fra
   * veiviserens siste steg (knappen står under merknaden om at din egen
   * profil mangler navn eller handicap, #2441), ville du havnet i profil-rommet med
   * veiviseren begravd i stacken. `'CreateGame'` gir `goBack()` i stedet, og
   * veiviseren står montert under med alt du har valgt.
   */
  EditProfile: { returnTo?: 'CreateGame' } | undefined;
  /**
   * Bekreftelse på konto-sletting (#1876) — egen skjerm, husregelen. Åpnes fra
   * «Personvern og konto» (#2256), og `goBack()` lander der.
   */
  DeleteAccount: undefined;
  /** «Personvern og konto» (#2256): e-post, personvernerklæring, «Slett konto». */
  AccountSettings: undefined;
  /** «Blokkerte» (#3019): de du har blokkert, med «Opphev». Åpnes fra «Personvern og konto». */
  BlockedUsers: undefined;
  /** «Varsler og tema» (#2256): temavalget; varslene kommer i PR 4. */
  NotificationsAndTheme: undefined;
  /**
   * «Toppliste» (#2259): sesongens topp 10 for hele Tørny, fra Klubbhuset (#3101).
   * `selfInitials` er dine initialer til «Du er på …»-kortet når du står
   * utenfor topp 10, fra Klubbhuset som åpner skjermen.
   */
  Toppliste: { selfInitials?: string } | undefined;
  /**
   * «Æreslista» (#2894 PR 2): hole-in-one og albatross i Tørny, alle år. `from` sier hvor
   * den ble åpnet fra, og toppen nevner det: «Toppliste» (lenka i «Sjeldne slag»), «Hjem»
   * (banneret), «Klubbhuset» (raden i menyen, #3101), eller bare pila fra et varsel
   * (`/aeresliste`, PR 3).
   */
  Aeresliste: { from?: 'toppliste' | 'home' | 'klubbhus' | 'notification' } | undefined;
  /**
   * «Venner» (#2256): vennene dine, via `/api/friends`. `selfInitials` er
   * dine initialer til heltekortet, fra profilen som åpner skjermen.
   * `from: 'friendLink'` (#2627): åpnet fra «Bli venn med …», så toppen har
   * bare pila («Tilbake»), uten «PROFIL» (`friendsTopBar`). Det samme fra et
   * varsel, `from: 'notification'` (#2759).
   */
  Friends: { selfInitials?: string; from?: 'friendLink' | 'notification' } | undefined;
  /**
   * Vennesiden (#2381), fra Venner eller et navn i ligatabellen. Navnet og
   * handicapet er det lista du trykket i viste, så toppen står uten nett.
   * `hcp` er ligaens handicap, eller vennens fra Venner; `null` for en som
   * ikke er venn åpnet fra Venner. `relation` er lista personen sto i (Venner
   * vet det, ligaen ikke). `selfInitials` er sirkelen «Du» i «Mot hverandre».
   */
  FriendPage: {
    userId: string;
    name: string;
    hcp: number | null;
    from: 'friends' | 'league';
    relation?: FriendPageRelation;
    selfInitials?: string | null;
  };
  /** Innboksen (#2759), fra knappen på Hjem. */
  Inbox: undefined;
  /**
   * Klubbhuset (#3101): fanen i bunnmenyen, en meny over rommene (`KLUBBHUS_SECTIONS`).
   */
  Klubbhus: undefined;
  /**
   * «Baner» (#3101): banesiden bak raden i Klubbhuset. `notice` er kvitteringen fra
   * «Rett banen» (PR 2), med navnet på banen. Siden viser den og nullstiller den
   * når du går videre, som `deletedCup` på Hjem.
   */
  Courses: { notice?: 'course_saved' | 'course_proposed'; courseName?: string } | undefined;
  /**
   * «Bli venn med …» (#2627): venne-lenka eller QR-koden på bag-taggen åpnet
   * appen. `code` er venne-koden fra lenka (`lib/appLinkUrl.ts`).
   */
  FriendLink: { code: string };
  /**
   * Invitasjonsmailen åpnet appen (#2748). `token` er fra lenka
   * (`lib/appLinkUrl.ts`). Skjermen åpner invitasjonen og går videre til spillet.
   */
  InvitationLink: { token: string };
  /** Den delte påmeldingslenka (#2748). `src` er lenkas `?src=`, som følger med påmeldingen. */
  /**
   * `toSignup` er satt når du trykket «Til påmeldingen» (#3192): et nytt tall per trykk,
   * og skjermen viser påmeldingen, ikke beskjeden om et svar du ga før.
   */
  RoundInvite: { shortId: string; src: string | null; toSignup?: number };
  /** #2840 del 3: lagsiden, fra påmeldingen, runden og lagvarslene (`/signup/<kode>/team`). */
  TeamPage: { shortId: string };
  /**
   * #2840: bekreftelsen før kapteinen tar en medspiller ut av laget. Destruktive flyter
   * får egen skjerm. `pending`: medspilleren har ikke svart, så invitasjonen faller bort.
   */
  TeamRemoveConfirm: {
    shortId: string;
    requestId: string;
    name: string | null;
    teamName: string | null;
    pending: boolean;
  };
  /** #2840: bekreftelsen før kapteinen gir rollen videre. */
  TeamTransferConfirm: { shortId: string; requestId: string; name: string | null; teamName: string | null };
  /**
   * #2840: «Velg en venn» og «Bytt med en venn». `replaceRequestId` er raden som byttes
   * ut (en som takket nei). `teamUserIds` er de som står på laget, og
   * `unavailableFriendIds` vennene som ikke kan velges, så lista kan gråe dem ut.
   * `inRoundFriendIds` er de av dem som har plass i runden (#3192).
   */
  TeamSlotPicker: {
    shortId: string;
    teamName: string;
    open: number;
    replaceRequestId: string | null;
    teamUserIds: string[];
    unavailableFriendIds: string[];
    inRoundFriendIds?: string[];
  };
  /**
   * Terminlista (#2838): «Finn turneringer», åpne runder sortert på dag. `filter`
   * åpner den rett på en brikke (klubbturneringene, #2753, åpner «klubb»).
   */
  Terminliste: { filter?: TerminFilter } | undefined;
  /**
   * Rundedagboka (#2265). `from: 'home'` når «Alle runder →» på Hjem åpnet
   * den: da heter pila bare «Tilbake», ellers «Tilbake til profil».
   */
  RoundDiary: { from?: 'home' } | undefined;
  /** Statistikken bak Rundedagboka («Se all statistikk», #2265). */
  RoundStats: undefined;
  /** Kavalkaden (#2265 PR 2): golfåret ditt som kortstokk, fra webben. */
  Kavalkade: undefined;
  /**
   * Ligasiden (#2638 Del 2): tabellen, rundene og innstillingene, fra
   * `GET /api/liga/[id]`. Åpnes fra «Ligaene dine» på Hjem.
   *
   * `joined` (#2748) er kvitteringen `LeagueJoin` sender med etter «Bli med»:
   * siden viser «Du er med i ligaen.» og nullstiller den med det samme, som
   * `saved` på Profil.
   */
  League: { leagueId: string; joined?: boolean };
  /**
   * «Bli med i liga» (#2748): ligalenka åpnet appen. `code` er koden fra lenka
   * (`lib/appLinkUrl.ts`).
   */
  LeagueJoin: { code: string };
  /** «Meld deg av ligaen» (#2839): egen bekreftelsesskjerm, aldri en dialog. */
  LeagueLeave: { leagueId: string };
  /**
   * Spørreskjemaet til ligaens deltakere (#3044), fra kortet på ligasiden og fra
   * varselet. `selfOpened`: det åpnet seg selv fra Hjem, og har «Ikke nå».
   */
  LeagueSurvey: { leagueId: string; selfOpened?: boolean };
  /** #2752: cup-rommet, kampene under spill og resultatene når cupen er ferdig. */
  /** `notice`: kvitteringen når kampene er laget, eller cupen er startet eller avsluttet. */
  Cup: {
    cupId: string;
    notice?: 'cup_finished' | 'cup_started' | 'matches_generated' | 'links_off' | 'matches_changed' | 'round_changed';
  };
  /** #2752: arrangørens rom. `notice` er kvitteringen etter et trekk eller bytte. */
  CupManage: { cupId: string; notice?: CupManageNotice };
  /** #3174: føringslenkene, én per gruppe. */
  CupScoringLinks: { cupId: string; cupName: string; draft: boolean };
  /** #3174: scorekortet til én gruppe, med slagene fra lenken merket. */
  CupGroupCard: { cupId: string; cupName: string; gameId: string; group: string | null };
  /** #2752: trekk og angring. Uten `userId`: spilleren trekker seg selv. */
  CupWithdraw: { cupId: string; userId?: string };
  /** #2752: bytte av spiller i en kamp. */
  CupSwapPlayer: { cupId: string; gameId: string };
  /** #2752: registrering av sidepoeng, også etter at cupen er avsluttet. */
  CupSideAwards: { cupId: string };
  /** #2752: avslutte kamper og hele cupen. */
  CupFinish: { cupId: string };
  /** #2752: tavla til en ferdig kamp du ikke spilte, lest gjennom serveren. */
  CupMatchBoard: { cupId: string; gameId: string; label: string; names: string };
  /**
   * #2752: veiviseren for en ny cup. Med `cupId` fortsetter den et utkast fra
   * cup-rommet, og hopper over steget med navn og lag. `notice` er kvitteringen
   * etter at en spiller er fjernet. `only: 'awards'` (#3174) er bare sidepoengene,
   * åpnet fra oppsettet av runden, og fører tilbake dit.
   */
  CreateCup: { cupId?: string; notice?: 'participant_removed'; only?: 'awards' } | undefined;
  /** #2752: lagene, forslaget og kampene. #3174: oppsettet av en runde bygget av matcher. */
  CupGenerate: { cupId: string };
  /** #2752: kapteinuttaket, for arrangøren og kapteinene. */
  CupLineup: { cupId: string };
  /** #2752: spillerlista, med lenka å dele. `cup_signup` åpner den. */
  /** Navnet står i toppen. Skjermen setter det selv når lista er hentet (et varsel har det ikke). */
  CupParticipants: { cupId: string; cupName?: string; notice?: 'participant_removed' };
  /** #2752: bekreftelsen før en spiller fjernes. `returnTo` er skjermen du kom fra. */
  CupRemovePlayer: {
    cupId: string;
    userId: string;
    name: string;
    cupName: string;
    captain: boolean;
    /** Bare en admin finner en fjernet gjest blant dem som kan legges til. Gjesten har derfor sin egen setning. */
    guest: boolean;
    returnTo: 'CreateCup' | 'CupParticipants';
  };
  /** #2752: bekreftelsen før et utkast slettes. */
  CupDelete: { cupId: string };
  /** #2752: bekreftelsen før en økt i uttaket slettes. `delivered` er antall lag som har levert. */
  CupDeleteSession: { cupId: string; sessionId: string; format: CupSessionFormat; slotCount: number; delivered: 0 | 1 | 2 };
  /** #2752: cup-lenka `/cup/bli-med/<kode>`. */
  CupJoin: { shortId: string };
  /**
   * «Start runden» i en ligarunde (#2638 Del 2). Etter start erstattes den av
   * spillet (`replace('GameHome')`), så «tilbake» fra spillet går til ligaen.
   */
  LeagueRoundStart: { leagueId: string; roundId: string };
  /**
   * #2661: markørens skjerm for ett kort i en simulatorliga, fra
   * `GET /api/liga/[id]/godkjenn/[gameId]/[userId]`. Åpnes fra ligasiden og
   * fra varselet `league_marker_request`.
   */
  MarkerApprove: { leagueId: string; gameId: string; userId: string };
  /**
   * #2815: kortet bak et resultat i sesongtabellen, fra
   * `GET /api/liga/[id]/kort/[gameId]/[userId]`. Åpnes fra tabellen på ligasiden.
   */
  LeagueCard: { leagueId: string; gameId: string; userId: string };
  /** #3199: hele sluttspillet for åtte eller seksten, fra raden på Hjem og fra siden til en ball. */
  Knockout: {
    knockoutId: string;
    /** Ballene i den nye runden der alle er gjester. Siden sier det én gang. */
    guestOnlyBalls?: number[];
  };
  /** #3199: arrangøren sier hvem som går videre i en match som mangler slag. `fromBoard`: åpnet fra tavla, og går tilbake dit. */
  KnockoutDecide: { knockoutId: string; gameId: string; matchId: string; fromBoard?: true };
  /** #3199: arrangøren setter opp runde 2 når runde 1 er ferdig. */
  KnockoutRound2: { knockoutId: string };
  SyncLab: undefined;
};

/** Props for én skjerm — `ScreenProps<'Hole'>` gir typede `route.params`. */
export type ScreenProps<T extends keyof RootStackParamList> =
  NativeStackScreenProps<RootStackParamList, T>;

const Stack = createNativeStackNavigator<RootStackParamList>();

/**
 * Sync-laben fra N2 beholdes som dev-verktøy. Den tar `userId` + `onBack` og
 * vet ingenting om navigasjon; wrapperen holder den slik — testene og
 * testID-ene fra N2 gjelder fortsatt uendret.
 */
function SyncLabScreen({ navigation }: ScreenProps<'SyncLab'>) {
  const { userId } = useSession();
  return <SyncLab userId={userId} onBack={() => navigation.goBack()} />;
}

/**
 * Vår palett → react-navigations container-tema.
 *
 * Containeren tegner flatene stacken IKKE eier — bakgrunnen bak en overgang og
 * under et gjennomsiktig header. Uten den ville en mørk app blinket lyst mellom
 * to skjermer. Bibliotekets egen default brukes som base slik at `fonts` og
 * andre felter vi ikke har en mening om blir stående.
 */
function navigationThemeFor(theme: Theme): NavigationTheme {
  const base = theme.scheme === 'dark' ? DarkTheme : DefaultTheme;
  return {
    ...base,
    dark: theme.scheme === 'dark',
    colors: {
      ...base.colors,
      primary: theme.colors.primary,
      background: theme.colors.bg,
      card: theme.colors.bg,
      text: theme.colors.text,
      border: theme.colors.border,
      notification: theme.colors.accent,
    },
  };
}

/**
 * Ref til navigatoren, så et trykk på et varsel kan åpne en skjerm utenfra
 * skjermtreet (#2256 PR 4).
 */
const navigationRef = createNavigationContainerRef<RootStackParamList>();

/**
 * Skjermen for lenka som venter (#2627, #2748). Avgjørelsen er `appLinkStep`:
 * vent til navigatoren er klar, og åpne ikke skjermen en gang til når den alt
 * står øverst med samme kode.
 */
function openPendingAppLink() {
  const ready = navigationRef.isReady();
  const step = appLinkStep(ready, ready ? navigationRef.getCurrentRoute() : undefined, pendingAppLink());
  if (step === 'wait') return;
  const link = takePendingAppLink();
  if (step === 'push' && link) openAppLink(navigationRef, link);
}

export function RootNavigator() {
  const theme = useTheme();
  const { colors } = theme;
  // Et trykk som startet appen kan komme før navigatoren er klar; da venter
  // skjermen her til `onReady`.
  const pendingPush = useRef<PushTarget | null>(null);
  useEffect(
    () =>
      listenForPushTaps((target) => {
        if (navigationRef.isReady()) openPushTarget(navigationRef, target);
        else pendingPush.current = target;
      }),
    [],
  );
  // Ny innlogging: varsler for en annen konto på telefonen ryddes (#2256 PR 4), og
  // står varsler på for denne kontoen, er raden oppdatert med tokenet (#2758).
  useEffect(() => {
    void settlePushOwner().then(syncPushToken);
    // En eksportfil fra forrige økt (Android leser den etter at delingsarket er
    // lukket, så den slettes ikke der og da; se `dataExport.ts`).
    clearDataExportFiles();
    return listenForPushTokenChanges();
  }, []);
  // #2627, #2748: en lenke som kommer mens appen er åpen. En som kom før
  // innloggingen (eller før navigatoren var klar), tas i `onReady`.
  useEffect(() => subscribePendingAppLink(openPendingAppLink), []);
  const onReady = useCallback(() => {
    const target = pendingPush.current;
    pendingPush.current = null;
    if (target) openPushTarget(navigationRef, target);
    openPendingAppLink();
  }, []);
  // #2228: hver skjerm har sin egen feilgrense (`screenLayout`), så headerens
  // tilbakeknapp virker når en skjerm kaster. Varianten følger skjermen. Den
  // ytre fanger det som kaster utenfor skjermene, og har ingen tilbakeknapp.
  const navigator = (
    <NavigationContainer ref={navigationRef} onReady={onReady} theme={navigationThemeFor(theme)}>
      {/* #3101: bunnmenyen står under stakken, når fanene og skjermen sier det. */}
      <TabBarFrame navigationRef={navigationRef}>
        <Stack.Navigator
          screenLayout={({ children, route }) => (
            <ErrorBoundary variant={errorBoundaryVariantFor(route.name)}>
              <RemountOnTextScale screen={route.name}>{children}</RemountOnTextScale>
            </ErrorBoundary>
          )}
          screenOptions={{
            headerStyle: { backgroundColor: colors.bg },
            headerTintColor: colors.text,
            // Familienavn, ikke `fontWeight`: expo-font registrerer ett snitt per
            // familie, så en vekt oppå Inter Regular velger ikke snittet. Halvfet
            // som resten av appen, ikke fet (#2725).
            headerTitleStyle: { color: colors.text, fontFamily: FONTS.sansSemiBold },
            headerBackButtonDisplayMode: 'minimal',
            contentStyle: { backgroundColor: colors.bg },
          }}
        >
          <Stack.Screen
            name="Home"
            component={Home}
            options={{
              // #2385: Hjem har ingen navigasjonslinje (designlerretet). Datoen
              // står øverst, og «Profil» er en lenke på datolinja i `Home.tsx`.
              headerShown: false,
              // Navnet leses fra den oppløste configen, ikke hardkodes (#1975):
              // butikk-varianten setter `name` til «Tørny», og en hardkodet
              // «Tørny Dev» ville fulgt med inn i App Store. Tittelen synes ikke
              // på Hjem, men iOS viser den i tilbake-menyen på skjermene over.
              title: Constants.expoConfig?.name ?? APP_NAME_FALLBACK,
            }}
          />
          <Stack.Screen
            name="CreateGame"
            component={CreateGame}
            // #3097: toppen med stripen fra første tegning; skjermen bytter
            // kickeren per steg.
            options={wizardTopOptions(0)}
          />
          <Stack.Screen
            name="CreateCourse"
            component={CreateCourse}
            // «Rett banen» (#3101 PR 2): «Bane» fra første bilde; skjermen setter
            // ordet for måten når banen er lest.
            options={({ route }) => ({ title: route.params.courseId ? COURSE_CHANGE_TEXT.kicker : COURSE_TEXT.topTitle })}
          />
          <Stack.Screen
            name="GameReady"
            component={GameReady}
            // Nettets kvittering har ingen tittel. Pila (og sveipet) går til Hjem.
            options={{ title: '' }}
          />
          <Stack.Screen
            name="GameHome"
            component={GameHome}
            // Startbilletten (#2255, designlerretet): «Startbillett» som liten
            // etikett (12 pt, setningsstor bokstav) og ingen skillelinje. Del-knappen til høyre
            // setter skjermen selv, for bare den vet om live-følging er på.
            options={kickerHeader(TICKET_TEXT.topTitle, TICKET_TEXT.topTitle)}
          />
          <Stack.Screen
            name="Hole"
            component={Hole}
            // Designet (#2385): ingen «Hull N»-tittel. Hullsiden setter selv
            // spillnavnet i toppen og Sollys og pokalen til høyre. Fra
            // parametrene står spillnavnet og «format · bane» også når siden
            // har kastet (#2228); pokalen er bevisst ikke med der.
            options={({ route }) =>
              kickerHeader(route.params.gameName ?? '', `Hull ${route.params.holeNumber}`, {
                subtitle: route.params.topLine || undefined,
                tone: 'gold',
              })
            }
          />
          <Stack.Screen
            name="Scorecard"
            component={Scorecard}
            // Designet (#2385): «MITT SCOREKORT» i toppen, og spillnavnet stort
            // i innholdet. Lagformatene setter sitt eget ord fra skjermen.
            // «Mitt scorekort» er 81,6 bredt, og toppen har 216 på den smaleste telefonen (#3199).
            options={kickerHeader(SCORECARD_TEXT.kicker, SCORECARD_TEXT.screenTitle, { textCap: 2.6 })}
          />
          {/* #3113: kortene etter runden. Skjermen setter spillnavnet i toppen selv. */}
          <Stack.Screen
            name="RoundCard"
            component={RoundCard}
            options={kickerHeader(SCORECARD_TEXT.screenTitle, SCORECARD_TEXT.screenTitle)}
          />
          <Stack.Screen
            name="Leaderboard"
            component={Leaderboard}
            options={resultsTopOptions}
          />
          <Stack.Screen
            name="HoleByHole"
            component={HoleByHole}
            options={({ route }) =>
              kickerHeader(route.params.gameName ?? HOLES_TEXT.heading, HOLES_TEXT.heading)
            }
          />
          <Stack.Screen
            name="Approve"
            component={Approve}
            options={kickerHeader('', 'Godkjenn')}
          />
          <Stack.Screen
            name="PaymentStatus"
            component={PaymentStatus}
            options={kickerHeader('', BETALING_TEXT.heading, { backLabel: END_GAME_TEXT.backToGame })}
          />
          <Stack.Screen
            name="EndGame"
            component={EndGame}
            options={kickerHeader('', END_GAME_TEXT.heading, { backLabel: END_GAME_TEXT.backToGame })}
          />
          <Stack.Screen
            name="Profile"
            component={Profile}
            // Eierens svar (#2256, Profil v2): den felles topp-raden med bare
            // tilbake-pila. Er Profil en fane i bunnmenyen (#3101), har raden
            // ingen pil. «Profil» og «Rediger» står som raden under, i innholdet
            // (`Profile.tsx`), som i designet.
            options={() => kickerHeader('', PROFILE_TEXT.heading, { noBack: isTabRoot('Profile', ENABLED_TABS) })}
          />
          <Stack.Screen
            name="EditProfile"
            component={EditProfile}
            options={{ title: PROFILE_TEXT.editHeading }}
          />
          <Stack.Screen
            name="DeleteAccount"
            component={DeleteAccount}
            options={{ title: 'Slett konto' }}
          />
          {/* #2332: som «Varsler»: «Profil» i toppen, og «Dine data» stort i
              innholdet (designet «Data-forslag»). */}
          <Stack.Screen
            name="AccountSettings"
            component={AccountSettings}
            options={kickerHeader(PROFILE_TEXT.heading, PROFILE_TEXT.menuAccount, {
              backLabel: PROFILE_TEXT.backToProfile,
            })}
          />
          {/* #3019 (tegning 12): «Personvern og konto» i toppen, «Blokkerte» stort i innholdet. */}
          <Stack.Screen
            name="BlockedUsers"
            component={BlockedUsers}
            options={kickerHeader(MODERATION_TEXT.blockedBack, MODERATION_TEXT.blockedTitle)}
          />
          {/* Rommene under profilen (#2256, designet): «PROFIL» i toppen, og
              sidens navn stort i innholdet. */}
          <Stack.Screen
            name="NotificationsAndTheme"
            component={NotificationsAndTheme}
            options={kickerHeader(PROFILE_TEXT.heading, PROFILE_TEXT.notificationsHeading, {
              backLabel: PROFILE_TEXT.backToProfile,
            })}
          />
          {/* #2259: «Profil» i toppen som Varsler, og «Toppliste» stort i innholdet (designet «Toppliste B»). */}
          <Stack.Screen
            name="Toppliste"
            component={Toppliste}
            options={kickerHeader(TOPPLISTE_TEXT.kicker, TOPPLISTE_TEXT.heading, {
              backLabel: TOPPLISTE_TEXT.backLabel,
            })}
          />
          {/* #2894 PR 2: toppen sier hvor lista ble åpnet fra, og «Æreslista» står stort i innholdet. */}
          <Stack.Screen
            name="Aeresliste"
            component={Aeresliste}
            options={({ route }) => kickerHeader(aereslisteKicker(route.params?.from), TOPPLISTE_TEXT.aeresHeading)}
          />
          {/* Eierens svar (#2256): tilbakepil, men ingen når Innboks er en fane (#3101).
              Tittelen står i innholdet. */}
          <Stack.Screen
            name="Inbox"
            component={Inbox}
            options={() => kickerHeader('', INBOX_TEXT.heading, { noBack: isTabRoot('Inbox', ENABLED_TABS) })}
          />
          {/* #3101: Klubbhuset er en fane, som Hjem: ingen topp-rad og ingen pil.
              Tittelen står øverst i innholdet. */}
          <Stack.Screen
            name="Klubbhus"
            component={Klubbhus}
            options={{ headerShown: false, gestureEnabled: false, title: KLUBBHUS_TEXT.heading }}
          />
          {/* #3101: banesiden bak raden «Baner». Pila fører til Klubbhuset, og titlen står i innholdet. */}
          <Stack.Screen
            name="Courses"
            component={Courses}
            options={kickerHeader(KLUBBHUS_TEXT.heading, KLUBBHUS_TEXT.courses, {
              backLabel: KLUBBHUS_TEXT.backLabel,
            })}
          />
          <Stack.Screen
            name="Friends"
            component={Friends}
            options={({ route }) => {
              // #2627: fra «Bli venn med …» nevner ikke toppen Profil.
              const top = friendsTopBar(route.params?.from);
              return kickerHeader(top.kicker, FRIENDS_TEXT.heading, { backLabel: top.backLabel });
            }}
          />
          {/* Vennesiden (#2381): «Venner» eller «Liga» i toppen, og pila tilbake dit. */}
          <Stack.Screen
            name="FriendPage"
            component={FriendPage}
            options={({ route }) => {
              const top = friendPageTopBar(route.params.from);
              return kickerHeader(top.kicker, route.params.name || FRIENDS_TEXT.someoneFallback, {
                backLabel: top.backLabel,
              });
            }}
          />
          {/* «Bli venn med …» (#2627): «LEGG TIL VENN» i toppen, som nettsiden,
              og eierens navn stort i innholdet. */}
          <Stack.Screen
            name="FriendLink"
            component={FriendLink}
            options={kickerHeader(FRIEND_LINK_TEXT.kicker, FRIEND_LINK_TEXT.kicker)}
          />
          {/* Invitasjonen (#2748): vises bare når den ikke gir et spill å åpne. */}
          <Stack.Screen
            name="InvitationLink"
            component={InvitationLink}
            options={kickerHeader(INVITATION_LINK_TEXT.kicker, INVITATION_LINK_TEXT.kicker)}
          />
          {/* Den delte påmeldingslenka (#2748): «Meld meg på» eller «Be om å bli med». */}
          <Stack.Screen
            name="RoundInvite"
            component={RoundInvite}
            options={kickerHeader(ROUND_INVITE_TEXT.kicker, ROUND_INVITE_TEXT.kicker)}
          />
          {/* #2840 del 3: lagsiden, bekreftelsene og «Velg en venn». */}
          <Stack.Screen
            name="TeamPage"
            component={TeamPage}
            options={kickerHeader(TEAM_PAGE_TEXT.heading, TEAM_PAGE_TEXT.heading)}
          />
          <Stack.Screen
            name="TeamRemoveConfirm"
            component={TeamRemoveConfirm}
            options={kickerHeader(TEAM_PAGE_TEXT.remove, TEAM_PAGE_TEXT.remove)}
          />
          <Stack.Screen
            name="TeamTransferConfirm"
            component={TeamTransferConfirm}
            options={kickerHeader(TEAM_PAGE_TEXT.transfer, TEAM_PAGE_TEXT.transfer)}
          />
          <Stack.Screen
            name="TeamSlotPicker"
            component={TeamSlotPicker}
            options={kickerHeader(TEAM_PAGE_TEXT.pickFriend, TEAM_PAGE_TEXT.pickFriend)}
          />
          {/* Terminlista (#2838): «Finn turneringer», åpne runder du kan bli med på. */}
          <Stack.Screen
            name="Terminliste"
            component={Terminliste}
            options={kickerHeader(TERMIN_TEXT.kicker, TERMIN_TEXT.kicker)}
          />
          {/* Rundedagboka (#2265, designlerretet): «HISTORIKK» i toppen og
              «Rundedagboka» stort i innholdet. Pila sier hvor den fører. */}
          <Stack.Screen
            name="RoundDiary"
            component={RoundDiary}
            options={({ route }) =>
              kickerHeader(HISTORY_TEXT.kicker, HISTORY_TEXT.kicker, {
                backLabel: route.params?.from === 'home' ? undefined : PROFILE_TEXT.backToProfile,
              })
            }
          />
          <Stack.Screen
            name="RoundStats"
            component={RoundStats}
            options={kickerHeader(HISTORY_TEXT.kicker, HISTORY_TEXT.statsTitle)}
          />
          {/* Kavalkaden (#2265 PR 2): «KAVALKADEN» i toppen, som webbens side. */}
          <Stack.Screen
            name="Kavalkade"
            component={Kavalkade}
            options={kickerHeader(KAVALKADE_TEXT.kicker, KAVALKADE_TEXT.kicker)}
          />
          {/* Ligaen (#2638 Del 2, tegningene 2–6): «LIGA» og «START RUNDE» i
              toppen, som nettsiden. */}
          <Stack.Screen
            name="League"
            component={League}
            options={kickerHeader(LEAGUE_TEXT.kicker, LEAGUE_TEXT.kicker)}
          />
          {/* «Bli med i liga» (#2748): samme ord i toppen som nettsiden, og
              liganavnet stort i innholdet. */}
          <Stack.Screen
            name="LeagueJoin"
            component={LeagueJoin}
            options={kickerHeader(LEAGUE_JOIN_TEXT.kicker, LEAGUE_JOIN_TEXT.kicker)}
          />
          <Stack.Screen
            name="LeagueLeave"
            component={LeagueLeave}
            options={kickerHeader(LEAGUE_TEXT.kicker, LEAGUE_TEXT.kicker)}
          />
          {/* Spørreskjemaet (#3044): liganavnet i toppen mens du svarer, ellers «Liga». */}
          <Stack.Screen
            name="LeagueSurvey"
            component={LeagueSurvey}
            options={kickerHeader(LEAGUE_TEXT.kicker, SURVEY_TEXT.title)}
          />
          {/* Cup-rommet (#2752): «Cup» i toppen, som nettsiden. */}
          <Stack.Screen
            name="Cup"
            component={Cup}
            options={kickerHeader(CUP_APP_TEXT.kicker, CUP_APP_TEXT.kicker)}
          />
          <Stack.Screen
            name="CupManage"
            component={CupManage}
            options={kickerHeader(MANAGE_APP_TEXT.kicker, MANAGE_APP_TEXT.kicker)}
          />
          <Stack.Screen
            name="CupScoringLinks"
            component={CupScoringLinks}
            options={({ route }) => kickerHeader(route.params.cupName, LINKS_TEXT.title)}
          />
          <Stack.Screen
            name="CupGroupCard"
            component={CupGroupCard}
            options={({ route }) => kickerHeader(route.params.cupName, cardTitle(route.params.group))}
          />
          <Stack.Screen
            name="CupWithdraw"
            component={CupWithdraw}
            options={kickerHeader(WITHDRAW_TEXT.kicker, WITHDRAW_TEXT.kicker)}
          />
          <Stack.Screen
            name="CupSwapPlayer"
            component={CupSwapPlayer}
            options={kickerHeader(SWAP_TEXT.heading, SWAP_TEXT.heading)}
          />
          <Stack.Screen
            name="CupSideAwards"
            component={CupSideAwards}
            options={kickerHeader(SIDE_AWARD_TEXT.heading, SIDE_AWARD_TEXT.heading)}
          />
          <Stack.Screen
            name="CupFinish"
            component={CupFinish}
            options={kickerHeader(FINISH_TEXT.button, FINISH_TEXT.button)}
          />
          <Stack.Screen
            name="CupMatchBoard"
            component={CupMatchBoard}
            options={({ route }) => kickerHeader(route.params.label, route.params.label)}
          />
          <Stack.Screen
            name="CupGenerate"
            component={CupGenerate}
            options={kickerHeader(ROUND_TEXT.door, ROUND_TEXT.door)}
          />
          <Stack.Screen
            name="CupLineup"
            component={CupLineup}
            options={kickerHeader(LINEUP_TEXT.pageTitle, LINEUP_TEXT.pageTitle)}
          />
          <Stack.Screen
            name="CreateCup"
            component={CreateCup}
            options={({ route }) => {
              const title = route.params?.cupId ? SETUP_APP_TEXT.setup : SETUP_APP_TEXT.newCup;
              return kickerHeader(title, title);
            }}
          />
          <Stack.Screen
            name="CupParticipants"
            component={CupParticipants}
            options={({ route }) => kickerHeader(route.params.cupName ?? PLAYERS_TEXT.pageTitle, PLAYERS_TEXT.pageTitle)}
          />
          <Stack.Screen
            name="CupRemovePlayer"
            component={CupRemovePlayer}
            options={kickerHeader(REMOVE_TEXT.kicker, REMOVE_TEXT.kicker)}
          />
          <Stack.Screen
            name="CupDelete"
            component={CupDelete}
            options={kickerHeader(DELETE_TEXT.kicker, DELETE_TEXT.kicker)}
          />
          <Stack.Screen
            name="CupDeleteSession"
            component={CupDeleteSession}
            options={kickerHeader(DELETE_TEXT.kicker, DELETE_TEXT.kicker)}
          />
          <Stack.Screen
            name="CupJoin"
            component={CupJoin}
            options={kickerHeader(JOIN_TEXT.kicker, JOIN_TEXT.kicker)}
          />
          {/* #2661: markørens kort. Skjermen setter liganavnet i toppen selv. */}
          <Stack.Screen
            name="MarkerApprove"
            component={MarkerApprove}
            options={kickerHeader(LEAGUE_TEXT.kicker, MARKER_TEXT.screenTitle)}
          />
          {/* #2815: kortet bak et resultat i tabellen. Skjermen setter liganavnet i toppen selv. */}
          <Stack.Screen
            name="LeagueCard"
            component={LeagueCard}
            options={kickerHeader(LEAGUE_TEXT.kicker, LEAGUE_CARD_TEXT.screenTitle)}
          />
          {/* #3199: sidene for ett sluttspill. De to under setter navnet i toppen selv. */}
          <Stack.Screen
            name="Knockout"
            component={Knockout}
            options={kickerHeader(KNOCKOUT_TEXT.kicker, KNOCKOUT_TEXT.kicker)}
          />
          <Stack.Screen
            name="KnockoutRound2"
            component={KnockoutRound2}
            options={kickerHeader(KNOCKOUT_TEXT.kicker, KNOCKOUT_TEXT.setUpRound2)}
          />
          <Stack.Screen
            name="KnockoutDecide"
            component={KnockoutDecide}
            options={kickerHeader(KNOCKOUT_TEXT.kicker, KNOCKOUT_TEXT.decide)}
          />
          <Stack.Screen
            name="LeagueRoundStart"
            component={LeagueRoundStart}
            options={kickerHeader(LEAGUE_TEXT.startKicker, LEAGUE_TEXT.startKicker)}
          />
          <Stack.Screen
            name="SyncLab"
            component={SyncLabScreen}
            options={{ title: 'Sync-lab' }}
          />
        </Stack.Navigator>
      </TabBarFrame>
    </NavigationContainer>
  );
  return <ErrorBoundary variant="noBack">{navigator}</ErrorBoundary>;
}

