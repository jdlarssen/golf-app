import 'server-only';
import { getNewGameFormData } from '@/lib/games/newGameFormData';
import { getFormatsForIntent } from '@/lib/formats/getFormatsForIntent';
import { getFormatGuideEntries } from '@/lib/formats/buildFormatGuide';
import { myEarlierGuestsOrNull } from '@/lib/games/myGuests';
import { readFriendIds } from '@/lib/friends/getFriendIds';
import { getClubMemberPlayerOptions } from '@/lib/clubs/getClubMemberPlayerOptions';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { orderPickerPlayers, pickerStatsIds } from '@/lib/wizard/pickerOrder';
import { getPickerOrderStats } from '@/lib/wizard/pickerOrderStats';
import { getCreateGamePlayerRoster } from '@/lib/games/getCreateGamePlayerRoster';
import { readClubAdminAnywhere } from '@/lib/clubs/isClubAdminAnywhere';
import { teeOffNowLocal } from '@/lib/games/teeOffQuickPicks';
import { getRecentCourses } from '@/lib/wizard/recentCourses';
import type { RecentCourse } from '@/lib/wizard/recentCourseCards';

/**
 * «Hvor og når?» (#2448): Oslo's «now» for the tee-off quick picks, made on
 * the server so the client draws the same days (defaultTeeOff.ts), and the
 * courses you used last, read against that day. Every surface that mounts the
 * wizard or «Rediger spill» loads them here.
 */
export async function getCourseAndTimeData(
  userId: string | null | undefined,
): Promise<{ teeOffNow: string; recentCourses: RecentCourse[] }> {
  const teeOffNow = teeOffNowLocal(new Date());
  const recentCourses = userId ? await getRecentCourses(userId, teeOffNow.slice(0, 10)) : [];
  return { teeOffNow, recentCourses };
}

/**
 * Alt `GameWizard` trenger for å mountes, hentet på serveren.
 *
 * Delt av begge veiviser-flatene (#1385): opprett-ruta
 * (`/admin/games/[id]/../new`) og gjenoppta-utkast-grenen på admin sin
 * rediger-rute. Samlet her fremfor kopiert, så en ny prop veiviseren trenger
 * ikke kan lande på én flate og mangle på den andre.
 *
 * Alle kildene er server-only mot samme cookie-scopede klient, og
 * format-katalogene ligger bak `unstable_cache` (24t), så oppslaget er billig.
 * A failed read throws and the page shows the error screen: the wizard must not
 * open on a list that is short because we could not read it
 * (`getCreateGamePlayerRoster`). The guests from before are the one exception: they
 * are a shortcut over the guest form, so a failed read is `null`, and the form says so.
 */
export async function getWizardMountData() {
  const userId = await getProxyVerifiedUserId();

  // Forhåndshent format-katalogen for alle tre ikke-cup-intents så
  // klient-veiviseren kan switche intent uten ekstra fetch.
  const [kompisFormats, klubbFormats, soloFormats, formatGuide] =
    await Promise.all([
      getFormatsForIntent('kompis'),
      getFormatsForIntent('klubb'),
      getFormatsForIntent('solo'),
      getFormatGuideEntries(),
    ]);

  const [{ courses, players, clubs }, friendPlayerIds, clubMembers, courseAndTime, earlierGuests] =
    await Promise.all([
      getNewGameFormData(),
      // #464: vennene til brukeren — picker-kilde for kompis/cup. Bare
      // godkjente vennskap (0252).
      userId ? readFriendIds(userId) : Promise.resolve([]),
      // #464: klubbmedlemmer — picker-kilde for klubb-intent. Admin-rosteren
      // (hele basen) inneholder allerede medlemmene, så vi trenger bare id-mappet.
      userId
        ? getClubMemberPlayerOptions(userId)
        : Promise.resolve({ memberIdsByClub: {}, options: [] }),
      getCourseAndTimeData(userId),
      userId ? myEarlierGuestsOrNull(userId) : Promise.resolve([]),
    ]);

  // #2321: the picker's order — you first, then the people you last played
  // with. Only friends and club members are looked up: the admin roster is the
  // whole user base, the same bounded id set `/opprett-spill` sends. Best-effort,
  // an empty map leaves name order.
  const stats = userId
    ? await getPickerOrderStats(
        userId,
        pickerStatsIds({
          friendPlayerIds,
          clubMemberIdsByClub: clubMembers.memberIdsByClub,
          selfId: userId,
        }),
      )
    : new Map();

  return {
    userId,
    courses,
    players: orderPickerPlayers(players, stats, userId ?? ''),
    clubs,
    formatsByIntent: {
      kompis: kompisFormats,
      klubb: klubbFormats,
      solo: soloFormats,
    },
    formatGuide,
    friendPlayerIds,
    earlierGuests,
    clubMemberIdsByClub: clubMembers.memberIdsByClub,
    ...courseAndTime,
  };
}

/**
 * The same for an organiser who is not admin: `/opprett-spill`, and resuming a
 * draft on `/games/[id]/rediger` (#2269). The picker is co-players ∪ friends ∪
 * club members without e-mail (`getCreateGamePlayerRoster`, #464/#2018), and
 * `isClubAdmin` decides whether the «Klubb-turnering» tile shows (#525). One
 * home, so the two organiser surfaces cannot drift apart.
 */
export async function getOrganiserWizardMountData(userId: string) {
  // F2 (#272): pre-fetch format-katalog parallelt med courses/players.
  const [kompisFormats, klubbFormats, soloFormats, formatGuide] = await Promise.all([
    getFormatsForIntent('kompis'),
    getFormatsForIntent('klubb'),
    getFormatsForIntent('solo'),
    getFormatGuideEntries(),
  ]);
  const [{ courses, players, clubs, friendPlayerIds, clubMemberIdsByClub }, isClubAdmin, courseAndTime, earlierGuests] =
    await Promise.all([
      // #464/#2018: medspillere ∪ venner ∪ klubbmedlemmer, samme cachede liste som
      // PlayerShortageBanner på /opprett-spill teller — så banneret og velgeren
      // aldri er uenige.
      getCreateGamePlayerRoster(userId),
      readClubAdminAnywhere(userId),
      getCourseAndTimeData(userId),
      myEarlierGuestsOrNull(userId),
    ]);
  return {
    userId,
    courses,
    players,
    clubs,
    friendPlayerIds,
    earlierGuests,
    clubMemberIdsByClub,
    isClubAdmin,
    formatsByIntent: {
      kompis: kompisFormats,
      klubb: klubbFormats,
      solo: soloFormats,
    },
    formatGuide,
    ...courseAndTime,
  };
}
