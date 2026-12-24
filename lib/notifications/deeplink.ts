import type { NotificationKind, NotificationPayload } from './types';

/**
 * Strukturell delmengde av en notifikasjons-rad — deeplink-en avhenger kun av
 * kind + payload, så helperen tar ikke hele `NotificationRow` (unngår at
 * `lib/` peker tilbake på `components/`).
 */
export type DeeplinkInput = {
  kind: NotificationKind;
  payload: NotificationPayload;
};

/**
 * Per-kind mål-rute for et innboks-varsel, ELLER `null` når varselet ikke har
 * noe meningsfullt sted å ta brukeren.
 *
 * `null` returneres for varsler som tidligere falt tilbake til `/innboks`
 * (seg selv): `registration_rejected` og `product_update` uten lenke. Et
 * `router.push('/innboks')` mens du allerede står på innboksen ga null synlig
 * endring og fikk varselet til å føles ødelagt (#613). Caller skal kun navigere
 * når denne returnerer en non-null sti — mark-as-read skjer uansett.
 *
 * `product_update` returnerer ALLTID `null`: en lansering kan ha lang brødtekst,
 * og helkort-navigering kasta deg ut til lenken før du fikk lest ferdig. Lenken
 * nås nå via en dedikert CTA-knapp i kortet (samme mønster som hjem-banneret),
 * slik at selve kort-tappen bare markerer som lest.
 */
export function notificationDestination(n: DeeplinkInput): string | null {
  if (n.kind === 'product_update') {
    return null;
  }
  switch (n.kind) {
    case 'invite':
    case 'scorecard_approved':
    // #1358: spill-hjem er der rejection_reason-banneret står, med begrunnelsen
    // og «Rediger hullene og lever på nytt». /submit ble forkastet — spilleren
    // må rette hull FØR levering, og banneret finnes ikke der.
    case 'scorecard_rejected':
    // #1363: spill-hjem er der spilleren retter hullene og finner Lever-veien
    // igjen. Samme landing som scorecard_rejected av samme grunn — /submit
    // hopper over rettingen som er hele poenget med en gjenåpning.
    case 'scorecard_reopened':
    // #1363: gjenåpnet spill = resultatlista er borte og runden er aktiv
    // igjen; spill-hjem er der den nye statusen faktisk vises.
    case 'game_reopened':
    // #2480: spill-hjem viser den nye tee-tiden.
    case 'game_moved':
    // #2451: spill-hjem viser spillerens egen starttid.
    case 'tee_time_changed':
    // #2450: spill-hjem viser tid, bane, tee og flighten for runden i morgen.
    case 'player_evening_reminder':
    case 'registration_approved': {
      const p = n.payload as NotificationPayload<'invite'>;
      return `/games/${p.game_id}`;
    }
    case 'peer_approval_request': {
      const p = n.payload as NotificationPayload<'peer_approval_request'>;
      return `/games/${p.game_id}/approve`;
    }
    case 'scorecard_submitted': {
      // #2203: the organiser gets this, not every admin. /admin/games/[id] is
      // admin-only and sent a plain organiser to `/`. The game page sends a
      // non-playing organiser to the organiser view and a non-playing admin
      // on to the desk (`nonPlayerGameDoor`, #2202), so everyone lands.
      const p = n.payload as NotificationPayload<'scorecard_submitted'>;
      return `/games/${p.game_id}`;
    }
    case 'all_scorecards_delivered':
    case 'game_stale_reminder': {
      // #2203: straight to «Avslutt spillet», gated on admin or creator
      // (`requireAdminOrCreator`), so the organiser can always open it.
      const p = n.payload as NotificationPayload<'all_scorecards_delivered'>;
      return `/games/${p.game_id}/avslutt`;
    }
    case 'organizer_evening_status': {
      // #2483: «Klar for i morgen?», gated on admin or creator
      // (`requireAdminOrCreator`). Under /admin, not /games: the app sends
      // /games/… to its game screen, and this page lives on the web.
      const p = n.payload as NotificationPayload<'organizer_evening_status'>;
      return `/admin/games/${p.game_id}/i-morgen`;
    }
    case 'league_round_open':
    case 'league_round_closing': {
      // #2638: the league page, where «Start runden» is (the app opens League).
      // #2666: in a simulator league the round's own start page, where the
      // Trackman checklist is. Both messages go there: the reminder reaches
      // the same player. An older row without the flag keeps the league page.
      const p = n.payload as NotificationPayload<'league_round_open'>;
      return p.is_simulator
        ? `/liga/${p.league_id}/runde/${p.round_id}/spill`
        : `/liga/${p.league_id}`;
    }
    case 'league_marker_request': {
      // #2661: the marker's own page for the card (the app opens MarkerApprove).
      const p = n.payload as NotificationPayload<'league_marker_request'>;
      return `/liga/${p.league_id}/godkjenn/${p.game_id}/${p.player_id}`;
    }
    case 'game_finished': {
      const p = n.payload as NotificationPayload<'game_finished'>;
      return `/games/${p.game_id}/leaderboard`;
    }
    case 'team_invite': {
      const p = n.payload as NotificationPayload<'team_invite'>;
      return `/signup/${p.game_short_id}/team`;
    }
    case 'registration_request': {
      const p = n.payload as NotificationPayload<'registration_request'>;
      return `/admin/games/${p.game_id}/signups`;
    }
    case 'registration_rejected':
      // Avslaget har ingen egen side; søkeren leser bare beskjeden i kortet.
      return null;
    case 'registration_expired':
      // Søkeren står ikke i game_players (aldri godkjent), så /games/[id]
      // ville bare gitt en 404 (samme roster-gate som player_added/game_started
      // bruker). Samme mønster som registration_rejected: ingen egen side.
      return null;
    case 'team_member_withdrew': {
      const p = n.payload as NotificationPayload<'team_member_withdrew'>;
      return `/signup/${p.game_short_id}/team`;
    }
    case 'deliver_reminder': {
      const p = n.payload as NotificationPayload<'deliver_reminder'>;
      return `/games/${p.game_id}/submit`;
    }
    case 'missing_score_reminder': {
      // #2268: straight to the first hole without a score.
      const p = n.payload as NotificationPayload<'missing_score_reminder'>;
      return `/games/${p.game_id}/holes/${p.holes[0]}`;
    }
    case 'cup_finished': {
      // #1499: resultatet bor på resultatsiden (#1468) — cup-siden viser
      // kampene uten fasit, så «resultatet er klart»-varselet må lande der
      // fasiten faktisk er.
      const p = n.payload as NotificationPayload<'cup_finished'>;
      return `/cup/${p.tournament_id}/resultater`;
    }
    case 'cup_started': {
      const p = n.payload as NotificationPayload<'cup_started'>;
      return `/cup/${p.tournament_id}`;
    }
    case 'cup_signup': {
      // #1490: skaperen skal rett inn i Spillere-rommet der lista faktisk
      // står — det er der hun ser den nye deltakeren og kan fjerne igjen.
      // Klubb-cup holder seg i klubb-chromen, personlig cup går til admin-
      // rommet (som cupens skaper har tilgang til, jf.
      // `requireAdminOrTournamentCreator`).
      const p = n.payload as NotificationPayload<'cup_signup'>;
      return p.group_id
        ? `/klubber/${p.group_id}/cup/${p.tournament_id}/spillere`
        : `/admin/cup/${p.tournament_id}/spillere`;
    }
    case 'cup_lineup_revealed': {
      // #1884: rett til cup-siden, der avdekkings-kortet og de ferske
      // kampene står. Samme mål som cup_started — seremonien bor på cupen.
      const p = n.payload as NotificationPayload<'cup_lineup_revealed'>;
      return `/cup/${p.tournament_id}`;
    }
    case 'club_join_request': {
      // #2326: the requests stand on the club's back room, not its front page.
      const p = n.payload as NotificationPayload<'club_join_request'>;
      return `/klubber/${p.group_id}/administrer`;
    }
    case 'club_role_changed': {
      const p = n.payload as NotificationPayload<'club_role_changed'>;
      return `/klubber/${p.group_id}`;
    }
    case 'friend_request':
    case 'friend_accepted':
      return '/profile/venner';
    case 'player_added': {
      const p = n.payload as NotificationPayload<'player_added'>;
      return `/games/${p.game_id}`;
    }
    case 'game_started': {
      const p = n.payload as NotificationPayload<'game_started'>;
      return `/games/${p.game_id}`;
    }
    case 'auto_start_blocked': {
      // Oppretteren lander på spill-siden der #544-venter-banneret og
      // roster-status viser hva som mangler.
      const p = n.payload as NotificationPayload<'auto_start_blocked'>;
      return `/games/${p.game_id}`;
    }
    case 'league_survey':
      // #3044: straight into the questionnaire. A browser opens the web page.
      return `/liga/${(n.payload as NotificationPayload<'league_survey'>).league_id}/sporreskjema`;
    case 'kavalkade_open':
      // #3043: rett inn i Kavalkaden for året, på nett og i appen.
      return `/kavalkade/${(n.payload as NotificationPayload<'kavalkade_open'>).year}`;
    case 'achievement_unlocked':
      // Lander på Statistikk-fanen i historikk der badge-veggen bor (#947).
      return '/profile/historikk';
    case 'idea_built':
      // Lenka admin valgte da idéen ble markert som bygd (#2568). Uten lenke
      // (og for rader fra før #2568) har beskjeden ingen egen side.
      return (n.payload as NotificationPayload<'idea_built'>).link ?? null;
    case 'payment_reminder': {
      // Spill-hjem der PaymentInfo viser beløp + betalingsmåte (#1049).
      // `remindUnpaidPlayers` er ikke status-gatet — purringen kan sendes
      // uansett spillstatus. #1068: spill-hjem viser PaymentInfo i alle
      // statuser (full boks i scheduled/draft/finished, en kompakt
      // ubetalt-kun linje i active), så deeplinken lander alltid på noe
      // meningsfullt.
      const p = n.payload as NotificationPayload<'payment_reminder'>;
      return `/games/${p.game_id}`;
    }
    case 'game_cancelled':
      // #2481: the game is deleted, so there is no page to open. The card
      // carries the whole message; the push falls back to `/` (`sendPush`).
      return null;
    case 'friend_achievement': {
      // #2800: the recipient was not in the game and cannot open it (RLS,
      // #1542). A league player's notice opens the league, a friend's Venner.
      const p = n.payload as NotificationPayload<'friend_achievement'>;
      return p.league_id ? `/liga/${p.league_id}` : '/profile/venner';
    }
    case 'course_change_proposed':
      // #3104 B6: the course's edit page, where the proposal waits under the
      // form (admin-only, like the card).
      return `/admin/courses/${(n.payload as NotificationPayload<'course_change_proposed'>).course_id}/edit`;
    case 'course_change_decided':
      // #3104 B6: a round on the course, with the course chosen, so a new tee
      // is right there. Not /baner/<slug>: that page shows only the courses
      // an admin typed in, and most proposals are on players' courses.
      return `/opprett-spill?bane=${(n.payload as NotificationPayload<'course_change_decided'>).course_id}`;
    case 'rare_shot_shared':
      // #2894: Æreslista lives only in the app (`appOnlyDestination`), and the
      // recipient cannot open the game (RLS, #1542). On the web the card
      // carries the whole message, like `game_cancelled`.
      return null;
  }
}

/**
 * #2894: a screen only the app has, for a notice the web has no page for
 * (`notificationDestination` gives `null`). The app's inbox (`inboxWire.ts`)
 * and the push to a phone (APNs, FCM) use it; the web inbox and Web Push do
 * not. The app maps the path to its screen (`native/app/src/lib/pushRoute.ts`).
 */
export function appOnlyDestination(n: DeeplinkInput): string | null {
  return n.kind === 'rare_shot_shared' ? '/aeresliste' : null;
}
