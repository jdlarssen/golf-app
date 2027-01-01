import type { NotificationKind, NotificationPayload } from './types';
import { formatKr } from '@/lib/format/formatKr';
import { teeOffMessageParts } from '@/lib/i18n/format';
import type { AppLocale } from '@/i18n/routing';
import { RARE_MOMENT_ORDER } from '@/lib/stats/achievementMarks';
import {
  STRUCTURAL_BLOCK_REASONS,
  type StructuralBlockReason,
} from '@/lib/games/startBlockReasons';
import { SURVEY_MINUTES } from '@/lib/league/survey';

/**
 * Minimal translator shape shared by client `useTranslations('inbox')` and the
 * server-side `createTranslator(...namespace:'inbox')`. Typed loosely on the key
 * so dynamic keys (e.g. reason codes) and both translator implementations fit.
 */
export type NotificationTranslator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/**
 * Builds the title + one-line detail for a notification, per kind, from the
 * `inbox` catalog. Single source of truth used by both the inbox card (client)
 * and Web Push (server). Moved out of NotificationCard so push reuses it (#24).
 */
export function buildNotificationText(
  kind: NotificationKind,
  payload: NotificationPayload,
  t: NotificationTranslator,
  /**
   * The reader's locale, for the tee-off strings (#3099): a message cannot
   * format a time on the round's clock itself, so the day and clock are made
   * here with `teeOffMessageParts` and handed to the catalog as text.
   */
  locale: AppLocale = 'no',
): { title: string; detail: string } {
  switch (kind) {
    case 'invite': {
      const p = payload as NotificationPayload<'invite'>;
      return {
        title: t('kinds.invite.title', { invitedByName: p.invited_by_name }),
        // #2451: the player's own start time when the round has several.
        detail: p.tee_off_at
          ? t('kinds.invite.detailTeeOff', {
              gameName: p.game_name,
              teeOffTime: teeOffMessageParts(p.tee_off_at, locale, p.timezone).teeOffTime,
            })
          : t('kinds.invite.detail', { gameName: p.game_name }),
      };
    }
    case 'peer_approval_request': {
      const p = payload as NotificationPayload<'peer_approval_request'>;
      return {
        title: t('kinds.peerApprovalRequest.title'),
        detail: t('kinds.peerApprovalRequest.detail', {
          submitterName: p.submitter_name ?? t('somePlayerFallback'),
          gameName: p.game_name,
        }),
      };
    }
    case 'scorecard_submitted': {
      const p = payload as NotificationPayload<'scorecard_submitted'>;
      return {
        title: t('kinds.scorecardSubmitted.title'),
        detail: t('kinds.scorecardSubmitted.detail', {
          playerName: p.player_name ?? t('somePlayerFallback'),
          gameName: p.game_name,
        }),
      };
    }
    case 'scorecard_approved': {
      const p = payload as NotificationPayload<'scorecard_approved'>;
      return {
        title: t('kinds.scorecardApproved.title'),
        detail: t('kinds.scorecardApproved.detail', {
          // #1598: fallbacken må kjenne rollen. En navnløs arrangør som
          // godkjenner er ikke «En spiller» — da står det «Arrangøren».
          // Payloads uten `approver_role` (skrevet før #1598) beholder den
          // nøytrale spiller-teksten.
          approverName:
            p.approver_name ??
            (p.approver_role === 'organizer'
              ? t('organizerFallback')
              : t('somePlayerFallback')),
          gameName: p.game_name ?? t('someGameFallback'),
        }),
      };
    }
    case 'scorecard_rejected': {
      const p = payload as NotificationPayload<'scorecard_rejected'>;
      const rejecterName = p.rejecter_name ?? t('somePlayerFallback');
      const gameName = p.game_name ?? t('someGameFallback');
      // Utelatt reason = attestanten skrev ingenting; vis en lokalisert
      // tekst i stedet for DB-radens norske plassholder (#1358).
      const reason = p.reason ?? t('kinds.scorecardRejected.defaultReason');
      return {
        title: t('kinds.scorecardRejected.title'),
        // #2200: the one who delivered the card for someone else is told
        // whose card it is. The field is present (null when the name could
        // not be read) only on that copy, so a missing name still never reads
        // as the recipient's own card.
        detail: p.player_name !== undefined
          ? t('kinds.scorecardRejected.detailFor', {
              rejecterName,
              playerName: p.player_name ?? t('somePlayerFallback'),
              gameName,
              reason,
            })
          : t('kinds.scorecardRejected.detail', { rejecterName, gameName, reason }),
      };
    }
    case 'scorecard_reopened': {
      const p = payload as NotificationPayload<'scorecard_reopened'>;
      return {
        title: t('kinds.scorecardReopened.title'),
        detail: t('kinds.scorecardReopened.detail', {
          actorName: p.actor_name ?? t('organizerFallback'),
          gameName: p.game_name,
        }),
      };
    }
    case 'game_finished': {
      const p = payload as NotificationPayload<'game_finished'>;
      return {
        title: t('kinds.gameFinished.title'),
        // #2632: the start of the round report, when there is one. Push-only in
        // practice — the web inbox does not render `detail` for this kind.
        detail: p.report_start
          ? t('kinds.gameFinished.detailWithReport', {
              gameName: p.game_name,
              reportStart: p.report_start,
            })
          : t('kinds.gameFinished.detail', { gameName: p.game_name }),
      };
    }
    case 'game_reopened': {
      const p = payload as NotificationPayload<'game_reopened'>;
      return {
        title: t('kinds.gameReopened.title'),
        detail: t('kinds.gameReopened.detail', {
          actorName: p.actor_name ?? t('organizerFallback'),
          gameName: p.game_name,
        }),
      };
    }
    case 'product_update': {
      const p = payload as NotificationPayload<'product_update'>;
      // product_update title/body are DB content — render verbatim in both locales
      return {
        title: p.title,
        detail: p.body,
      };
    }
    case 'team_invite': {
      const p = payload as NotificationPayload<'team_invite'>;
      return {
        title: t('kinds.teamInvite.title', {
          invitedByName: p.invited_by_name ?? t('somePlayerFallback'),
          teamName: p.team_name ?? t('someTeamFallback'),
        }),
        detail: t('kinds.teamInvite.detail', { gameName: p.game_name }),
      };
    }
    case 'registration_request': {
      const p = payload as NotificationPayload<'registration_request'>;
      // Compose the display name at render time: plain name, optionally wrapped
      // as «Navn (kaptein for Lag)» when the request is a team captain's (#583).
      const name = p.requester_name ?? t('somePlayerFallback');
      const requesterName = p.team_name
        ? t('kinds.registrationRequest.captainOf', { name, teamName: p.team_name })
        : name;
      return {
        title: t('kinds.registrationRequest.title', { requesterName }),
        detail: t('kinds.registrationRequest.detail', { gameName: p.game_name }),
      };
    }
    case 'registration_approved': {
      const p = payload as NotificationPayload<'registration_approved'>;
      return {
        title: t('kinds.registrationApproved.title', { gameName: p.game_name }),
        // #2482: «Du fikk plass fra ventelista», not «Påmeldingen er godkjent».
        detail: p.fromWaitlist
          ? t('kinds.registrationApproved.detailFromWaitlist')
          : t('kinds.registrationApproved.detail'),
      };
    }
    case 'registration_rejected': {
      const p = payload as NotificationPayload<'registration_rejected'>;
      return {
        // #3192: off the team, but still in the round.
        title:
          p.reason_code === 'team_removed_still_in_round'
            ? t('kinds.registrationRejected.titleOffTeam')
            : t('kinds.registrationRejected.title', { gameName: p.game_name }),
        // reason = free-text DB content (admin rejection), rendered verbatim.
        // reason_code = app-generated reason, localised here; else generic fallback (#583).
        detail:
          p.reason ??
          (p.reason_code
            ? t(`kinds.registrationRejected.reasonCodes.${p.reason_code}`, { gameName: p.game_name })
            : t('kinds.registrationRejected.defaultReason')),
      };
    }
    case 'registration_expired': {
      const p = payload as NotificationPayload<'registration_expired'>;
      return {
        title: t('kinds.registrationExpired.title', { gameName: p.game_name }),
        detail: t('kinds.registrationExpired.detail'),
      };
    }
    case 'team_member_withdrew': {
      const p = payload as NotificationPayload<'team_member_withdrew'>;
      return {
        title: t(p.said_no ? 'kinds.teamMemberWithdrew.titleSaidNo' : 'kinds.teamMemberWithdrew.title', {
          withdrawnPlayerName: p.withdrawn_player_name ?? t('somePlayerFallback'),
        }),
        detail: t('kinds.teamMemberWithdrew.detail', {
          teamName: p.team_name ?? t('someTeamFallback'),
          gameName: p.game_name,
        }),
      };
    }
    case 'deliver_reminder': {
      const p = payload as NotificationPayload<'deliver_reminder'>;
      // #2814: en flightkamerat har ført kortet og er markøren for det.
      if (p.marker_name) {
        return {
          title: t('kinds.deliverReminder.titleHandedOver', { markerName: p.marker_name }),
          detail: t('kinds.deliverReminder.detailHandedOver', { gameName: p.game_name }),
        };
      }
      // #2200: kort mottakeren har ført for andre har sin egen tekst.
      if (p.others_count) {
        return {
          title: t('kinds.deliverReminder.titleKept'),
          detail: t('kinds.deliverReminder.detailKept', { gameName: p.game_name }),
        };
      }
      return {
        title: t('kinds.deliverReminder.title'),
        detail: t('kinds.deliverReminder.detail', { gameName: p.game_name }),
      };
    }
    case 'missing_score_reminder': {
      const p = payload as NotificationPayload<'missing_score_reminder'>;
      // #2268: the first skipped hole by number; `extra` counts the rest, so
      // the title reads the same without a locale-aware list.
      return {
        title: t('kinds.missingScoreReminder.title', {
          hole: p.holes[0],
          extra: p.holes.length - 1,
        }),
        detail: t('kinds.missingScoreReminder.detail', { gameName: p.game_name }),
      };
    }
    case 'all_scorecards_delivered': {
      const p = payload as NotificationPayload<'all_scorecards_delivered'>;
      return {
        title: t('kinds.allScorecardsDelivered.title'),
        detail: t('kinds.allScorecardsDelivered.detail', { gameName: p.game_name }),
      };
    }
    case 'game_stale_reminder': {
      const p = payload as NotificationPayload<'game_stale_reminder'>;
      return {
        title: t('kinds.gameStaleReminder.title', { gameName: p.game_name }),
        detail: t('kinds.gameStaleReminder.detail'),
      };
    }
    case 'organizer_evening_status': {
      const p = payload as NotificationPayload<'organizer_evening_status'>;
      return {
        title: t('kinds.organizerEveningStatus.title', { gameName: p.game_name }),
        detail: eveningStatusDetail(p, t),
      };
    }
    case 'player_evening_reminder': {
      const p = payload as NotificationPayload<'player_evening_reminder'>;
      return {
        title: t('kinds.playerEveningReminder.title', { gameName: p.game_name }),
        detail: playerReminderDetail(p, t, locale),
      };
    }
    // #2638: the deadline is formatted by the catalog (ICU date/time), in the
    // recipient's locale and Oslo time: both translators carry the zone.
    case 'league_round_open': {
      const p = payload as NotificationPayload<'league_round_open'>;
      const title = t('kinds.leagueRoundOpen.title', {
        roundLabel: p.round_label,
        leagueName: p.league_name,
      });
      // #2666: a simulator league names the course and tee (the payload carries
      // them only there); without either, the plain text stands.
      if (p.is_simulator && p.course_name && p.tee_name) {
        return {
          title,
          detail: t('kinds.leagueRoundOpenSim.detail', {
            courseName: p.course_name,
            teeName: p.tee_name,
            closesAt: Date.parse(p.closes_at),
          }),
        };
      }
      return {
        title,
        detail: t('kinds.leagueRoundOpen.detail', { closesAt: Date.parse(p.closes_at) }),
      };
    }
    case 'league_round_closing': {
      const p = payload as NotificationPayload<'league_round_closing'>;
      return {
        title: t('kinds.leagueRoundClosing.title', {
          roundLabel: p.round_label,
          leagueName: p.league_name,
          closesAt: Date.parse(p.closes_at),
        }),
        detail: t('kinds.leagueRoundClosing.detail'),
      };
    }
    case 'league_survey': {
      const p = payload as NotificationPayload<'league_survey'>;
      const closesAt = Date.parse(p.closes_at);
      return p.reminder
        ? {
            title: t('kinds.leagueSurveyReminder.title', { leagueName: p.league_name, closesAt }),
            detail: t('kinds.leagueSurveyReminder.detail', { minutes: SURVEY_MINUTES }),
          }
        : {
            title: t('kinds.leagueSurvey.title', { leagueName: p.league_name }),
            detail: t('kinds.leagueSurvey.detail', { closesAt, minutes: SURVEY_MINUTES }),
          };
    }
    case 'league_marker_request': {
      const p = payload as NotificationPayload<'league_marker_request'>;
      return {
        title: t('kinds.leagueMarkerRequest.title', {
          playerName: p.player_name ?? t('somePlayerFallback'),
        }),
        detail: t('kinds.leagueMarkerRequest.detail', { leagueName: p.league_name }),
      };
    }
    case 'cup_finished': {
      const p = payload as NotificationPayload<'cup_finished'>;
      return {
        title: t('kinds.cupFinished.title'),
        detail: t('kinds.cupFinished.detail', { tournamentName: p.tournament_name }),
      };
    }
    case 'cup_started': {
      const p = payload as NotificationPayload<'cup_started'>;
      return {
        title: t('kinds.cupStarted.title'),
        detail: t('kinds.cupStarted.detail', { tournamentName: p.tournament_name }),
      };
    }
    case 'cup_signup': {
      const p = payload as NotificationPayload<'cup_signup'>;
      const participantName = p.participant_name ?? t('somePlayerFallback');
      return {
        title:
          p.action === 'left'
            ? t('kinds.cupSignup.titleLeft', { participantName })
            : t('kinds.cupSignup.titleJoined', { participantName }),
        detail: t('kinds.cupSignup.detail', {
          tournamentName: p.tournament_name,
        }),
      };
    }
    case 'cup_lineup_revealed': {
      const p = payload as NotificationPayload<'cup_lineup_revealed'>;
      return {
        title: t('kinds.cupLineupRevealed.title'),
        detail: t('kinds.cupLineupRevealed.detail', {
          tournamentName: p.tournament_name,
          matchCount: p.match_count,
        }),
      };
    }
    case 'club_join_request': {
      const p = payload as NotificationPayload<'club_join_request'>;
      return {
        title: t('kinds.clubJoinRequest.title', {
          requesterName: p.requester_name ?? t('somePlayerFallback'),
        }),
        detail: t('kinds.clubJoinRequest.detail', { groupName: p.group_name }),
      };
    }
    case 'club_role_changed': {
      const p = payload as NotificationPayload<'club_role_changed'>;
      const detail =
        p.new_role === 'owner'
          ? t('kinds.clubRoleChanged.detailOwner', { groupName: p.group_name })
          : p.new_role === 'admin'
            ? t('kinds.clubRoleChanged.detailAdmin', { groupName: p.group_name })
            : t('kinds.clubRoleChanged.detailMember', { groupName: p.group_name });
      return {
        title: t('kinds.clubRoleChanged.title'),
        detail,
      };
    }
    case 'friend_request': {
      const p = payload as NotificationPayload<'friend_request'>;
      return {
        title: t('kinds.friendRequest.title', {
          actorName: p.actor_name ?? t('someoneFallback'),
        }),
        detail: t('kinds.friendRequest.detail'),
      };
    }
    case 'friend_accepted': {
      const p = payload as NotificationPayload<'friend_accepted'>;
      return {
        title: t('kinds.friendAccepted.title', {
          actorName: p.actor_name ?? t('someoneFallback'),
        }),
        detail: t('kinds.friendAccepted.detail'),
      };
    }
    case 'player_added': {
      const p = payload as NotificationPayload<'player_added'>;
      return {
        title: t('kinds.playerAdded.title', {
          addedByName: p.added_by_name,
          gameName: p.game_name,
        }),
        detail: t('kinds.playerAdded.detail'),
      };
    }
    case 'game_started': {
      const p = payload as NotificationPayload<'game_started'>;
      return {
        title: t('kinds.gameStarted.title'),
        detail: t('kinds.gameStarted.detail', { gameName: p.game_name }),
      };
    }
    // #2480: the new tee-off in the recipient's locale, on the round's clock
    // (#3099: `p.timezone`; a row from before has none and reads as Oslo).
    case 'game_moved': {
      const p = payload as NotificationPayload<'game_moved'>;
      const when = teeOffMessageParts(p.tee_off_at, locale, p.timezone);
      // #2451: a later flight hears its own time in the same varsel.
      if (p.own_tee_off_at) {
        const ownTeeOffTime = teeOffMessageParts(p.own_tee_off_at, locale, p.timezone).teeOffTime;
        return {
          title: t('kinds.gameMoved.title', { gameName: p.game_name }),
          detail: p.course_changed
            ? t('kinds.gameMoved.detailOwnCourseChanged', { ...when, ownTeeOffTime })
            : t('kinds.gameMoved.detailOwn', { ...when, ownTeeOffTime }),
        };
      }
      return {
        title: t('kinds.gameMoved.title', { gameName: p.game_name }),
        detail: p.course_changed
          ? t('kinds.gameMoved.detailCourseChanged', { ...when })
          : t('kinds.gameMoved.detail', { ...when }),
      };
    }
    // #2451: the player's own start time moved; formatted like game_moved.
    case 'tee_time_changed': {
      const p = payload as NotificationPayload<'tee_time_changed'>;
      return {
        title: t('kinds.teeTimeChanged.title'),
        detail: t('kinds.teeTimeChanged.detail', {
          gameName: p.game_name,
          teeOffTime: teeOffMessageParts(p.tee_off_at, locale, p.timezone).teeOffTime,
        }),
      };
    }
    case 'auto_start_blocked': {
      const p = payload as NotificationPayload<'auto_start_blocked'>;
      return {
        title: t('kinds.autoStartBlocked.title'),
        detail: t('kinds.autoStartBlocked.detail', {
          gameName: p.game_name,
          reason: blockReasonText(p.reason, t),
        }),
      };
    }
    case 'achievement_unlocked': {
      const p = payload as NotificationPayload<'achievement_unlocked'>;
      // Neutral umbrella title covers both brags (ace/eagle/turkey) and the
      // snowman «moment» without congratulating a blunder. Detail lists the
      // moments + game name; «×N» only when a moment happened more than once.
      const moments = p.moments
        .map((m) => {
          const label = t(`kinds.achievementUnlocked.moments.${MOMENT_KEY[m.kind]}`);
          return m.count > 1 ? `${label} ×${m.count}` : label;
        })
        .join(', ');
      return {
        title: t('kinds.achievementUnlocked.title'),
        detail: t('kinds.achievementUnlocked.detail', {
          moments,
          gameName: p.game_name,
        }),
      };
    }
    case 'friend_achievement': {
      // #2800: a missing name is «En spiller» to a league player, else «En venn».
      const p = payload as NotificationPayload<'friend_achievement'>;
      const playerName =
        p.player_name ?? (p.league_id ? t('somePlayerFallback') : t('someoneFallback'));
      return momentText(playerName, p.moments, p.course_name, t);
    }
    case 'rare_shot_shared': {
      // #2894: the friends' wording (the drawing, group 14), with the public
      // name «Marte L.» from the payload. A missing name is «En spiller».
      const p = payload as NotificationPayload<'rare_shot_shared'>;
      return momentText(p.player_name ?? t('somePlayerFallback'), p.moments, p.course_name, t);
    }
    case 'kavalkade_open': {
      // #3043: the year goes in as text, or ICU groups it («2 026»).
      const year = String((payload as NotificationPayload<'kavalkade_open'>).year);
      return {
        title: t('kinds.kavalkadeOpen.title'),
        detail: t('kinds.kavalkadeOpen.detail', { year }),
      };
    }
    case 'idea_built': {
      // «Vi bygde det du foreslo», med admins linje om hva som ble bygget
      // (#2568). Rader fra før #2568 har ingen linje og får den faste teksten.
      const p = payload as NotificationPayload<'idea_built'>;
      return {
        title: t('kinds.ideaBuilt.title'),
        detail: p.summary ?? t('kinds.ideaBuilt.detail'),
      };
    }
    case 'payment_reminder': {
      const p = payload as NotificationPayload<'payment_reminder'>;
      return {
        title: t('kinds.paymentReminder.title'),
        // #2749: the app shows the entry fee too, so every channel names it.
        detail: t('kinds.paymentReminder.detail', {
          gameName: p.game_name,
          amount: formatKr(p.entry_fee_kr),
        }),
      };
    }
    case 'game_cancelled': {
      const p = payload as NotificationPayload<'game_cancelled'>;
      const organizer = p.organizer_name ?? t('organizerFallback');
      return {
        title: t('kinds.gameCancelled.title', { gameName: p.game_name }),
        // The organiser's own words, verbatim, when they wrote any.
        detail: p.message
          ? t('kinds.gameCancelled.detailMessage', { organizer, message: p.message })
          : gameCancelledLine(p, organizer, t, locale),
      };
    }
    // #3104 B6: the admin reads what the player wants changed, line by line.
    case 'course_change_proposed': {
      const p = payload as NotificationPayload<'course_change_proposed'>;
      return {
        title: t('kinds.courseChangeProposed.title', {
          requesterName: p.requester_name ?? t('somePlayerFallback'),
          courseName: p.course_name,
        }),
        detail: courseChangeLines(p, t).join(' · '),
      };
    }
    case 'course_change_decided': {
      const p = payload as NotificationPayload<'course_change_decided'>;
      const approved = p.outcome === 'approved';
      return {
        title: t(
          approved ? 'kinds.courseChangeDecided.titleApproved' : 'kinds.courseChangeDecided.titleRejected',
          { courseName: p.course_name },
        ),
        detail: t(
          approved ? 'kinds.courseChangeDecided.detailApproved' : 'kinds.courseChangeDecided.detailRejected',
        ),
      };
    }
  }
}

/**
 * #3104 B6: what a course proposal changes, one string per line: each change,
 * then «+ N endringer til» when the payload holds only the first few, then the
 * finished rounds that get new points. The inbox card joins them; the
 * Sekretariat list shows them as lines. `t` is the `inbox` namespace. The
 * catalog formats the course rating (`{courseRating, number}`), so it reads
 * «71,4» in Norwegian.
 */
export function courseChangeLines(
  p: Pick<NotificationPayload<'course_change_proposed'>, 'changes' | 'more_changes' | 'finished_rounds'>,
  t: NotificationTranslator,
): string[] {
  const key = 'kinds.courseChangeProposed';
  const lines = p.changes.map((change) => {
    switch (change.kind) {
      case 'name':
        return t(`${key}.name`, { from: change.from, to: change.to });
      case 'holeCount':
        return t(change.nineHoles ? `${key}.nineHoles` : `${key}.eighteenHoles`);
      case 'teeAdded':
      case 'teeChanged':
        return [
          t(change.kind === 'teeAdded' ? `${key}.teeAdded` : `${key}.teeChanged`, { name: change.name }),
          ...change.ratings.map((r) =>
            t(`${key}.rating`, { gender: r.gender, slope: r.slope, courseRating: r.courseRating }),
          ),
        ].join(' · ');
      case 'teeRemoved':
        return t(`${key}.teeRemoved`, { name: change.name });
      case 'par':
        return t(`${key}.par`, { gender: change.gender, hole: change.hole, from: change.from, to: change.to });
      case 'index':
        return t(`${key}.index`, { hole: change.hole, from: change.from, to: change.to });
    }
  });
  if (p.more_changes > 0) lines.push(t(`${key}.more`, { count: p.more_changes }));
  if (p.finished_rounds > 0) lines.push(t(`${key}.finishedRounds`, { count: p.finished_rounds }));
  return lines;
}

/**
 * #2481: «Jørgen har avlyst runden lørdag 3. okt. kl. 09:00» — who cancelled
 * and when the round was, on the round's clock (#3099). The inbox row shows it above the greeting.
 */
export function gameCancelledLine(
  p: NotificationPayload<'game_cancelled'>,
  organizer: string,
  t: NotificationTranslator,
  locale: AppLocale = 'no',
): string {
  const teeOff = p.tee_off_at ? Date.parse(p.tee_off_at) : Number.NaN;
  return Number.isNaN(teeOff)
    ? t('kinds.gameCancelled.detailNoDate', { organizer })
    : t('kinds.gameCancelled.detail', {
        organizer,
        ...teeOffMessageParts(teeOff, locale, p.timezone),
      });
}

// Maps the payload's snake_case moment kind to its camelCase `inbox` catalog key.
const MOMENT_KEY: Record<'hole_in_one' | 'eagle' | 'turkey' | 'snowman', string> = {
  hole_in_one: 'holeInOne',
  eagle: 'eagle',
  turkey: 'turkey',
  snowman: 'snowman',
};

type FriendMomentKind = NotificationPayload<'friend_achievement'>['moments'][number]['kind'];

// Best first: the title names the first of these the round has. One home with the
// «Sjeldne slag» card on the Toppliste (`lib/stats/achievementMarks.ts`).
const FRIEND_MOMENT_ORDER: readonly FriendMomentKind[] = RARE_MOMENT_ORDER;

const FRIEND_TITLE_KEY: Record<FriendMomentKind, string> = {
  hole_in_one: 'titleHoleInOne',
  albatross: 'titleAlbatross',
  eagle: 'titleEagle',
};

/**
 * The brag about another player's round (#2800, #2894): the best moment names
 * the title (hole-in-one, then albatross, then eagle); the detail gives every
 * hole in order, and the course.
 */
function momentText(
  playerName: string,
  moments: ReadonlyArray<{ kind: FriendMomentKind; hole_number: number }>,
  courseName: string | null,
  t: NotificationTranslator,
): { title: string; detail: string } {
  const best = FRIEND_MOMENT_ORDER.find((kind) => moments.some((m) => m.kind === kind))!;
  const holes = holeList(
    moments.map((m) => m.hole_number),
    t('kinds.friendAchievement.and'),
  );
  const count = moments.length;
  return {
    title: t(`kinds.friendAchievement.${FRIEND_TITLE_KEY[best]}`, { playerName }),
    detail: courseName
      ? t('kinds.friendAchievement.detail', { holes, count, courseName })
      : t('kinds.friendAchievement.detailNoCourse', { holes, count }),
  };
}

/** «4», «4 og 12», «4, 12 og 15». */
function holeList(holes: number[], and: string): string {
  if (holes.length === 1) return String(holes[0]);
  return `${holes.slice(0, -1).join(', ')} ${and} ${holes.at(-1)}`;
}

/**
 * Translates the block reason from startScheduledGame to something the creator
 * can act on. Generic fallback for unknown/future reasons — the payload schema
 * is intentionally loosely typed (see types.ts).
 */
export function blockReasonText(reason: string, t: NotificationTranslator): string {
  // Every structural reason has a named line; the set's home is
  // `lib/games/startBlockReasons.ts` (#2204), never the guards themselves.
  if (STRUCTURAL_BLOCK_REASONS.has(reason)) {
    return t(`blockReasons.${reason as StructuralBlockReason}`);
  }
  return t('blockReasons.default');
}

/**
 * #2483: «7 av 8 har bekreftet. Kari har ikke svart.», «… Kari, Ola, Per og 2
 * til har ikke svart.», or «Alle 8 har bekreftet.». The names are joined by
 * the catalog, so each language has its own «og»; with no name at all (only
 * nameless players missing) the count stands alone.
 */
function eveningStatusDetail(
  p: NotificationPayload<'organizer_evening_status'>,
  t: NotificationTranslator,
): string {
  const key = 'kinds.organizerEveningStatus';
  const people = p.unanswered_names.length + p.unanswered_more;
  if (people === 0) return t(`${key}.detailAll`, { total: p.total });
  if (p.unanswered_names.length === 0) {
    return t(`${key}.detailCountOnly`, { confirmed: p.confirmed, total: p.total });
  }
  const names = nameList(p.unanswered_names, p.unanswered_more, key, t);
  return t(`${key}.detail`, { confirmed: p.confirmed, total: p.total, names, people });
}

/**
 * «Kari», «Kari og Ola», «Kari, Ola og Per», «Kari, Ola, Per og 2 til», with
 * the catalog's own «og» under `key` (`list2`–`list4`, `more`). At least one
 * name: the caller handles a list of none.
 */
function nameList(
  shown: readonly string[],
  more: number,
  key: string,
  t: NotificationTranslator,
): string {
  const parts = [...shown];
  if (more > 0) parts.push(t(`${key}.more`, { count: more }));
  const [a, b, c, d] = parts;
  return parts.length === 1
    ? a
    : parts.length === 2
      ? t(`${key}.list2`, { a, b })
      : parts.length === 3
        ? t(`${key}.list3`, { a, b, c })
        : t(`${key}.list4`, { a, b, c, d });
}

/**
 * #2450: «09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Marte,
 * Jonas og Anders.» The time is the player's own, on the round's clock. A
 * round that goes out as one group has no flight («09:00 på Byneset North, Gul
 * tee.»); a flight without anyone else drops «med …»; a missing tee drops the
 * tee. Mates without a name are counted («Marte og 1 til»), and a flight of
 * only nameless mates says the flight alone.
 */
function playerReminderDetail(
  p: NotificationPayload<'player_evening_reminder'>,
  t: NotificationTranslator,
  locale: AppLocale,
): string {
  const key = 'kinds.playerEveningReminder';
  const time = teeOffMessageParts(p.tee_off_at, locale, p.timezone).teeOffTime;
  const lead = p.course_name
    ? t(`${key}.lead`, { time, courseName: p.course_name })
    : t(`${key}.leadNoCourse`, { time });
  if (p.flight_number == null) {
    return p.tee_name
      ? t(`${key}.detailTee`, { lead, teeName: p.tee_name })
      : t(`${key}.detailPlain`, { lead });
  }
  const n = p.flight_number;
  const tee = p.tee_name ? 'Tee' : '';
  if (p.flight_mates.length === 0) {
    return t(`${key}.detailFlight${tee}Alone`, { lead, n, teeName: p.tee_name ?? '' });
  }
  const names = nameList(p.flight_mates, p.flight_mates_more, key, t);
  return t(`${key}.detailFlight${tee}`, { lead, n, names, teeName: p.tee_name ?? '' });
}
