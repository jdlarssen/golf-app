// native/app/src/lib/accountCopy.ts
// Native #1876: tekstene konto-slettingen viser, og oversettelsen fra kode til
// setning.
//
// Fila het en gang «tekstene på konto-flatene». #1906 tok Konto-skjermen bort
// og erstattet den med profil-rommet, og de fire tekstene bare den brukte
// («Konto», «Innlogget som», «Logg ut», «Slett konto») fulgte med ut: rommets
// egne bor i `profileCopy.ts`, som i tillegg er paritetstestet mot webbens
// `/profile`. Det som er igjen her tilhører slette-skjermen alene.
//
// Samme arbeidsdeling som `rosterCopy.ts` og `endGameCopy.ts`: datalaget svarer
// med koder, skjermen viser tekst, og oversettelsen bor ett sted. Ingen
// `default`-gren i noen av switch-ene — legger noen til en kode i en av
// unionene, faller `tsc` på den manglende returverdien. Det er hele grunnen til
// at fila finnes.
//
// **To kart, ikke ett.** Den samme årsaken heter to forskjellige ting avhengig
// av NÅR brukeren møter den, og webben har derfor to sett tekster:
//
//   før innsending (GET sier «blokkert»)  → `adminBanner` / `blockedBanner`
//   etter innsending (POST svarer 403)    → `errors.admin_account` /
//                                           `errors.active_games`
//
// Banneret forklarer hvorfor knappen ikke finnes; feilmeldingen forklarer
// hvorfor et forsøk ble avvist. De er ulike setninger for `active_engagements`,
// og tilfeldigvis like for `admin_account` — men de er to nøkler på web og kan
// drifte fra hverandre når som helst. Derfor slås de ikke sammen her, og derfor
// har `describeDeleteBlock` og `describeDeleteFailure` hver sin switch.
//
// **Ordforrådet er webbens der webben har et.** Alt som også står på
// `/profile/slett-konto` er `messages/no.json → profile.deleteAccount` tegn for
// tegn. `accountCopy.test.ts` leser den fila og sammenligner: rettes en setning
// på web uten at appen følger etter, blir testen rød. Uten den porten ville en
// spiller fått to ulike forklaringer på samme regel, avhengig av flate.
// Unntaket er sperren for den som arrangerer noe (#3041): appen må si hva som
// avsluttes her og hva som avsluttes på nettsiden, og nettsiden trenger det ikke.
// Resten (nett, utløpt sesjon, manglende server-adresse) er app-egne koder uten
// fasit, skrevet i husets stemme.

import type { WebLinkTarget } from './webLink';

/**
 * Hvorfor kontoen ikke kan slettes, slik GET-en svarer.
 *
 * Speiler `DeleteBlockReason` i `lib/users/deleteAccount.ts` — den fila starter
 * med `import 'server-only'` og kan aldri nå appen, så vokabularet gjentas her.
 * Selve REGELEN gjentas ikke: appen spør serveren og viser svaret, den avgjør
 * ingenting selv (ett regel-hjem, AGENTS trap 4).
 */
export type DeleteBlockReason =
  | 'admin_account'
  | 'active_engagements'
  | 'sole_club_owner';

/**
 * Alt som kan gå galt i slette-flyten, både på status-sjekken og på selve
 * slettingen.
 *
 * De fire midterste er `error`-verdiene ruta svarer med (`app/api/account/
 * delete/route.ts`) og beholder derfor wire-stavemåten. De tre appegne bruker
 * app-konvensjonen med bindestrek. Blandingen er med vilje: en kode som kom fra
 * nettverket skal se ut som det den kom som, så ingen leter etter en oversettelse
 * som ikke finnes.
 *
 * Datalaget (`data/account.ts`) importerer denne — koden har ett hjem, og det
 * er her, sammen med setningen den betyr.
 */
export type AccountDeleteFailure =
  | 'offline'
  | 'no-web-base-url'
  | 'network'
  | 'unauthorized'
  | 'admin_account'
  | 'active_engagements'
  | 'sole_club_owner'
  | 'status_failed'
  | 'delete_failed';

/**
 * Banneret FØR innsending: hvorfor slette-knappen ikke står der.
 *
 * Webbens `page.tsx` viser banner + vei tilbake og ingen knapp i denne
 * tilstanden. Appen gjør det samme.
 */
export function describeDeleteBlock(reason: DeleteBlockReason): string {
  switch (reason) {
    // = profile.deleteAccount.adminBanner
    case 'admin_account':
      return 'Admin-kontoen kan ikke slettes herfra.';
    // Appens egen tekst (#3041), ikke `profile.deleteAccount.blockedBanner`:
    // i appen må den si hvor hver ting avsluttes. En runde som ikke har
    // startet, har bare «Start runden nå» her og avlyses på nettsiden.
    case 'active_engagements':
      return 'Du arrangerer noe som ikke er avsluttet ennå. Avslutt runder og cuper i appen, og ligaer på nettsiden. En runde som ikke har startet, kan du avlyse på nettsiden, eller starte og avslutte i appen. Etterpå kan du slette kontoen.';
    // = profile.deleteAccount.soleClubOwnerBanner (#1910)
    case 'sole_club_owner':
      return 'Du er eneste eier av en klubb som har andre medlemmer. Gjør et annet medlem til eier på klubbsiden. Etterpå kan du slette kontoen.';
  }
}

/**
 * Knappen til siden på nettsiden der du løser sperren (#2216), eller `null`.
 *
 * Banneret sier «gjør et annet medlem til eier på klubbsiden» og «avslutt
 * ligaer på nettsiden». Runder og cuper avslutter du i appen (`EndGame`, `CupFinish`),
 * men den har ingen klubbside og kan ikke avslutte en liga. En setning uten
 * knapp er en blindvei (#1891). `/klubber` er «Klubbene dine»;
 * `/admin` er Klubbhuset, som for en vanlig spiller samler det du arrangerer.
 *
 * Tar hele `AccountDeleteFailure`, ikke bare sperre-grunnene: samme knapp står
 * under feilmeldingen etter et avvist forsøk (POST 403). `admin_account` gjelder
 * bare eierens egen admin-konto og får ingen knapp, og heller ikke nett-, sesjons-
 * og serverfeil — der er det ingenting å gjøre på nettsiden.
 */
export function deleteBlockWebLink(reason: AccountDeleteFailure): WebLinkTarget | null {
  switch (reason) {
    case 'sole_club_owner':
      return { label: 'Åpne klubbene dine', path: '/klubber' };
    case 'active_engagements':
      return { label: 'Åpne Klubbhuset', path: '/admin' };
    case 'admin_account':
    case 'offline':
    case 'no-web-base-url':
    case 'network':
    case 'unauthorized':
    case 'status_failed':
    case 'delete_failed':
      return null;
  }
}

/**
 * Feilen ETTER et forsøk: hvorfor det ikke gikk gjennom.
 *
 * @param reason koden fra `data/account.ts`.
 */
export function describeDeleteFailure(reason: AccountDeleteFailure): string {
  switch (reason) {
    // Ikke den delte offline-linja fra rosterCopy: sletting har sin egen
    // setning. Sletting legges aldri i kø — den skjer på serveren, eller ikke i
    // det hele tatt.
    case 'offline':
      return 'Du er uten nett. Koble til, så kan du slette kontoen herfra.';
    // Env-varen bakes inn ved bundling. Mangler den, er det en feil i bygget,
    // ikke noe spilleren kan rette — men den skal si det høyt i stedet for å
    // la knappen gjøre ingenting (ærlig-feil-guardrailen).
    case 'no-web-base-url':
      return 'Appen mangler adressen til serveren, så du får ikke slettet kontoen herfra. Ta kontakt med administrator.';
    // Begge nett-tekstene MÅ si at sletting krever tilkobling. Eier-tapptesten
    // traff nettopp denne grenen (Wi-Fi av, mobildata på: enheten er «online»,
    // men når ikke serveren) og savnet kravet. «Prøv igjen» alene forteller ikke
    // hva som skal være annerledes neste gang.
    case 'network':
      return 'Du må være på nett for å slette kontoen. Sjekk tilkoblingen og prøv igjen.';
    // Tokenet kan bare ha gått ut. Derfor «prøv igjen» og ingen lokal wipe:
    // var kontoen faktisk slettet, stopper innloggingen av seg selv.
    case 'unauthorized':
      return 'Du er ikke logget inn lenger. Logg inn på nytt og prøv igjen.';
    // = profile.deleteAccount.errors.admin_account
    case 'admin_account':
      return 'Admin-kontoen kan ikke slettes herfra.';
    // = profile.deleteAccount.errors.active_games. Ruta sender helperens egen
    // kode (`active_engagements`); webbens copy-nøkkel heter noe annet. Kartet
    // står her, ikke i datalaget.
    case 'active_engagements':
      return 'Du arrangerer fortsatt noe som ikke er avsluttet. Avslutt det, så kan du slette kontoen.';
    // = profile.deleteAccount.errors.sole_club_owner (#1910)
    case 'sole_club_owner':
      return 'Du er fortsatt eneste eier av en klubb. Gjør et annet medlem til eier, så kan du slette kontoen.';
    case 'status_failed':
      return 'Fikk ikke sjekket om kontoen kan slettes. Prøv igjen.';
    // = profile.deleteAccount.errors.delete_failed
    case 'delete_failed':
      return 'Noe gikk galt ved sletting. Prøv igjen, eller skriv til personvern@tornygolf.no.';
  }
}

/**
 * Navnet i bekreft-setningen når vi ikke har noe bedre.
 *
 * Webbens kjede er `name?.trim() || email || 'kontoen din'` — literalen er del
 * av copy-kontrakten, ikke en tilfeldig fallback.
 */
export const DISPLAY_NAME_FALLBACK = 'kontoen din';

/** Spørsmålet når det ligger slag på telefonen som ikke er lagret i Tørny. Kalles aldri på 0. */
export function unsentLostWarning(count: number): string {
  return `${count} slag er ikke lagret i Tørny og blir borte hvis du sletter nå.`;
}

/** Tekstene slette-skjermen viser. Samlet her, ikke strødd i JSX-en. */
export const ACCOUNT_TEXT = {
  // Alt fra og med `deletedHeading` er webbens ordlyd.
  heading: 'Slett konto',
  // #1876 skrev «Tilbake» her og bokførte avviket: webben sier «Tilbake til
  // profil» fordi lenka går til `/profile`, og appen hadde ingen profil å gå
  // tilbake til. #1906 bygde rommet, `goBack()` lander i det, og avviket er
  // dermed borte — appen sier nå det samme som webben.
  backLabel: 'Tilbake til profil',
  // Under grunnen når vi ikke fikk spurt om kontoen kan slettes: spør på nytt.
  retry: 'Prøv igjen',
  deletedHeading: 'Dette vil bli slettet',
  deletedBullets: [
    'Brukerprofilen din (navn, kallenavn, handicap)',
    'E-postadressen din blir ledig igjen. Du kan ikke logge inn på denne kontoen igjen.',
    'Vennskap, klubbmedlemskap, varsler og åpne invitasjoner',
    'Plassen din i runder som ikke har startet, og i cuper og ligaer som ikke er ferdige. I en runde som pågår, blir du trukket automatisk, og resten av gruppa spiller videre.',
  ],
  keptHeading: 'Dette beholdes',
  keptBullet:
    'Resultatene fra fullførte runder, og slagene du har ført i en runde som pågår. De blir stående i turneringen, men med «Slettet bruker» i stedet for navnet ditt',
  // Webbens `confirmParagraph` er én streng med `<strong>{displayName}</strong>`
  // midt i, rendret med `t.rich`. React Native har ingen HTML, så setningen er
  // delt i to og navnet settes inn som en egen fet <Text> mellom dem:
  //   <Text>{confirmLead}<Text style={bold}>{navn}</Text>{confirmTrail}</Text>
  // Ordlyden er uendret; testen setter delene sammen igjen og sammenligner med
  // webbens streng tegn for tegn.
  confirmLead: 'Du er i ferd med å slette ',
  confirmTrail: ' permanent. Handlingen kan ikke angres.',
  deleteButton: 'Slett kontoen min for alltid',
  deletePending: 'Sletter …',
  // App-egne: spørsmålet over (`unsentLostWarning`).
  unsentTitle: 'Slag som ikke er lagret',
  unsentConfirm: 'Slett likevel',
  cancelButton: 'Avbryt',
} as const;
