import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { GameWizard } from './GameWizard';
import { BasicsSection } from './sections/BasicsSection';
import { useGameFormState } from './useGameFormState';
import type { CourseOption, PlayerOption } from './GameForm';
import type { CreateGameResult } from './actions';
import type { EarlierGuest } from '@/lib/games/earlierGuests';
import type { FormatForIntent } from '@/lib/formats/getFormatsForIntent';
import type { ClubOption } from '@/lib/games/newGameFormData';
import { ResumeDraftCard } from '@/app/[locale]/ResumeDraftCard';
import {
  listWizardDrafts,
  saveWizardDraft,
  wizardDraftContext,
  wizardDraftStorageKey,
  type WizardDraft,
} from './wizardStatePersistence';
import { chooseCourse, chooseTee, setTeeOff } from '@/tests/courseAndTimeDriver';
import { MIXED_ROUND_SETUP } from '@/lib/games/__fixtures__/mixedRound';

const createGuestForWizard = vi.hoisted(() => vi.fn());
vi.mock('@/app/[locale]/games/guestPlayerActions', () => ({ createGuestForWizard }));

// #1380: veiviseren speiler nå utfyllingen til sessionStorage. Nullstill
// mellom testene så et utkast fra én test ikke gjenopprettes i den neste.
beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});

// #928: tee-off 7 days out so the past-tee-off guard never rejects these
// fixtures. Computed relative to now so it can't go stale like a hard-coded date.
const FUTURE_TEE_OFF = (() => {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  // #3048: a minute of exactly 00 once collided with the fixed quick-pick times
  // and hid the «Velg tid» field. #3097 PR 4 took the quick picks out; the
  // non-zero minute stays as a harmless guard.
  const minutes = d.getMinutes() === 0 ? 1 : d.getMinutes();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(minutes)}`;
})();

// Tester GameWizard-orchestratoren etter F2-redesign (#272): 5-stegs
// navigasjons-flyt med intent-først, per-steg-validering, auto-name basert
// på bane/tee-off, og bekreftelse på at FormData som sendes til
// server-actions matcher dagens GameForm-payload.
//
// next/navigation er auto-stubbet globalt i vitest.setup.ts. Wizard-en
// faller derfor tilbake til default-step=1 uavhengig av URL —
// tilstrekkelig for behaviour-testene her.

const COURSES: CourseOption[] = [
  {
    id: 'course-1',
    name: 'Stiklestad GK',
    tee_boxes: [
      {
        id: 'tee-1',
        name: 'Gul',
        has_mens: true,
        has_ladies: true,
        has_juniors: false,
      },
    ],
  },
];

function makePlayer(id: string, name: string, hcp: number = 18): PlayerOption {
  return {
    id,
    name,
    nickname: null,
    hcp_index: hcp,
    email: `${id}@example.com`,
    pending: false,
    gender: null,
    level: 'normal',
  };
}

const EIGHT_PLAYERS: PlayerOption[] = Array.from({ length: 8 }, (_, i) =>
  makePlayer(`u${i}`, `Spiller ${i + 1}`),
);

// Mini-katalog matchende migrasjon 0047 — kun nødvendige slugs for test-flyt.
// Navn + beskrivelse rendres fra modes.* / formatGuide.content.* (i18n Fase D,
// #592); vitest-stubben resolver dem mot no.json.
function formatRow(
  slug: string,
  is_primary: boolean,
  sort_order: number,
): FormatForIntent {
  return {
    slug,
    icon_key: slug,
    is_primary,
    sort_order,
  };
}

const FORMATS_BY_INTENT = {
  kompis: [
    formatRow('stableford', true, 10),
    formatRow('best_ball', true, 20),
    formatRow('texas_scramble', false, 30),
    formatRow('singles_matchplay', false, 40),
  ],
  klubb: [
    formatRow('stableford', true, 10),
    formatRow('best_ball', true, 20),
    formatRow('texas_scramble', true, 30),
    formatRow('solo_strokeplay', true, 40),
  ],
  solo: [
    formatRow('stableford', true, 10),
    formatRow('solo_strokeplay', true, 20),
  ],
};

// #1379: opprett-actionene returnerer nå et resultat i stedet for å redirecte
// ved feil. `{ error: '' }` er «alt gikk bra»-formen.
const NO_OP = async (): Promise<CreateGameResult> => ({ error: '' });

function renderWizard({
  courses = COURSES,
  players = EIGHT_PLAYERS,
  // #464: picker-kilden er venne-filtrert for kompis/cup. Default-test-spillerne
  // er arrangørens venner så de er valgbare i steg 4, slik de ville vært i bruk.
  friendPlayerIds = players.map((p) => p.id),
  createDraftAction = NO_OP,
  createAndPublishAction = NO_OP,
  initialValues,
  clubs,
  clubMemberIdsByClub,
  isAdmin,
  stepOneLead,
  currentUserId,
  teeOffNow,
  initialIntent,
  earlierGuests,
  draftId,
}: {
  earlierGuests?: EarlierGuest[];
  initialIntent?: Parameters<typeof GameWizard>[0]['initialIntent'];
  currentUserId?: string;
  /** #2448/#2463: Oslo's «now» from the server. Left out → no quick-pick days. */
  teeOffNow?: string;
  courses?: CourseOption[];
  players?: PlayerOption[];
  friendPlayerIds?: string[];
  createDraftAction?: (fd: FormData) => Promise<CreateGameResult>;
  createAndPublishAction?: (fd: FormData) => Promise<CreateGameResult>;
  initialValues?: Parameters<typeof GameWizard>[0]['initialValues'];
  clubs?: ClubOption[];
  clubMemberIdsByClub?: Record<string, string[]>;
  isAdmin?: boolean;
  stepOneLead?: Parameters<typeof GameWizard>[0]['stepOneLead'];
  draftId?: string;
} = {}) {
  return render(
    <GameWizard
      courses={courses}
      players={players}
      earlierGuests={earlierGuests}
      mode={{
        kind: 'create',
        createDraftAction,
        createAndPublishAction,
      }}
      initialValues={initialValues}
      formatsByIntent={FORMATS_BY_INTENT}
      friendPlayerIds={friendPlayerIds}
      clubs={clubs}
      clubMemberIdsByClub={clubMemberIdsByClub}
      isAdmin={isAdmin}
      currentUserId={currentUserId}
      backHref="/"
      stepOneLead={stepOneLead}
      teeOffNow={teeOffNow}
      initialIntent={initialIntent}
      draftId={draftId}
    />,
  );
}

function clickNext() {
  // Step 4 → 5 reads «Neste: Klar?» (#2447); the other steps say «Neste».
  fireEvent.click(screen.getByRole('button', { name: /^neste(: klar\?)?$/i }));
}

// «Steg N av 5» splittes av React i tre child-nodes. Sjekk via textContent.
function expectStep(n: 1 | 2 | 3 | 4 | 5) {
  const spans = Array.from(document.querySelectorAll('span'));
  const found = spans.find((el) => el.textContent === `Steg ${n} av 5`);
  expect(found, `Forventet «Steg ${n} av 5» i DOM`).toBeTruthy();
}

// Helper: klikk Kompis-intent. #1794: flisen ER steg-overgangen — steg 1 har
// ikke annet innhold, så klikket sender arrangøren rett til steg 2. Ingen
// «Neste» her lenger.
function pickKompisIntent() {
  fireEvent.click(screen.getByRole('button', { name: /kompis-runde/i }));
}

// #2260: med 4 spillere (standard) er stableford det anbefalte formatet i
// test-katalogen, så radioen er kortets «Velg stableford» — og «Valgt:
// Stableford» når den er valgt.
const STABLEFORD_CARD = /^(velg stableford|valgt: stableford)$/i;

// Helper: pluck stableford-format i step 2 (Kompis-katalog har stableford
// som primary).
function pickStablefordFormat() {
  openFormatList();
  fireEvent.click(screen.getByRole('radio', { name: STABLEFORD_CARD }));
}

// #2454: a chosen format folds the list to one line. A test that starts with a
// format already chosen (initialValues, restored draft) presses «Bytt» before
// it picks one.
function openFormatList() {
  const change = screen.queryByRole('button', { name: /^bytt spillform/i });
  if (change) fireEvent.click(change);
}

function pickBestBallFormat() {
  fireEvent.click(screen.getByRole('radio', { name: /^best ball$/i }));
}

describe('GameWizard — happy-path solo stableford', () => {
  it('går gjennom alle 5 steg og når Publiser-knappen', () => {
    renderWizard({ players: EIGHT_PLAYERS.slice(0, 2) });

    // Steg 1 (Arrangement): klikk Kompis.
    expectStep(1);
    pickKompisIntent();

    // Steg 2 (Format): velg stableford.
    expectStep(2);
    pickStablefordFormat();
    clickNext();

    // Steg 3 (Bane og tidspunkt): velg bane + tee + tee-off.
    expectStep(3);
    expect(screen.getByRole('button', { name: /^neste$/i })).toBeDisabled();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();

    // Steg 4 (Spillere). #1065: tomt roster er en gyldig fremover-passering,
    // så «Neste: Klar?» er aktivert allerede før noen spillere er valgt.
    expectStep(4);
    expect(screen.getByRole('button', { name: /^neste: klar\?$/i })).not.toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    expect(screen.getByRole('button', { name: /^neste: klar\?$/i })).not.toBeDisabled();
    clickNext();

    // Steg 5 (Klar): publiser-knappen skal være enabled.
    expectStep(5);
    // #1171: med roster ≥ 1 + bane valgt bærer knappen nå en verdi-oppsummering
    // («Publiser — 1 spiller · …»), så vi matcher på det stabile «publiser»-
    // fragmentet i stedet for den nøytrale full-labelen.
    const publishBtn = screen.getByRole('button', {
      name: /publiser/i,
    });
    expect(publishBtn).not.toBeDisabled();
  });

  // #1379: en serverfeil ved publisering skal IKKE kaste arrangøren ut av
  // veiviseren. Før fiksen redirectet actionen til `?error=…`, veiviseren ble
  // montert på nytt og bane/format/spillere var borte. Testen spør kun om det
  // ene: overlever valgene feilen, og ser arrangøren den?
  it('serverfeil ved publisering beholder steg 5 og valgene, og viser banner', async () => {
    const failingPublish = vi.fn(
      async (): Promise<CreateGameResult> => ({ error: 'db_game' }),
    );
    renderWizard({
      players: EIGHT_PLAYERS.slice(0, 2),
      createAndPublishAction: failingPublish,
    });

    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    clickNext();
    expectStep(5);

    // #1400: «Skjul til slutt» er controlled state + manuell dispatch, så
    // react-doms form-reset ved feilet publisering kan ikke hoppe den tilbake
    // til «Live» — verken i state eller i DOM.
    openSetting(/under runden/i);
    const reveal = document.querySelector<HTMLInputElement>(
      'input[type="radio"][value="reveal"]',
    )!;
    fireEvent.click(reveal);
    expect(reveal.checked).toBe(true);
    closeSheet();

    fireEvent.click(screen.getByRole('button', { name: /publiser/i }));

    expect(await screen.findByTestId('wizard-submit-error')).toBeInTheDocument();
    expect(failingPublish).toHaveBeenCalled();
    // Fortsatt på steg 5, med banen fra steg 3 i sjekklista.
    expectStep(5);
    expect(screen.getByTestId('ready-row-course')).toHaveTextContent('Stiklestad GK');
    // Det skjulte feltet som faktisk sendes følger valget, og raden sier det.
    expect(
      document.querySelector<HTMLInputElement>('input[name="score_visibility"]')!
        .value,
    ).toBe('reveal');
    expect(screen.getByTestId('ready-setting-duringRound')).toHaveTextContent(
      'Avslør på slutten',
    );
    // Og arket viser det samme når det åpnes igjen.
    openSetting(/under runden/i);
    expect(
      document.querySelector<HTMLInputElement>(
        'input[type="radio"][value="reveal"]',
      )!.checked,
    ).toBe(true);
  });

  it('på steg 1 er «Tilbake» en lenke ut av veiviseren (backHref)', () => {
    renderWizard();
    expect(screen.getByRole('link', { name: /^tilbake$/i })).toHaveAttribute('href', '/');
  });

  it('«Tilbake» fra steg 2 går tilbake til steg 1 og bevarer intent-valg', () => {
    renderWizard({ players: EIGHT_PLAYERS.slice(0, 2) });
    pickKompisIntent();
    expectStep(2);
    fireEvent.click(screen.getByRole('button', { name: /^tilbake$/i }));
    expectStep(1);
    // Kompis-tile skal fortsatt være valgt.
    expect(
      screen.getByRole('button', { name: /kompis-runde/i }).getAttribute('aria-current'),
    ).toBe('true');
  });
});

describe('GameWizard — #464 picker-kilde (kun venner)', () => {
  function goToPlayersStep() {
    pickKompisIntent(); // steg 1 → 2
    pickStablefordFormat();
    clickNext(); // steg 2 → 3
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext(); // steg 3 → 4
    expectStep(4);
  }

  it('kompis steg 4: venner er valgbare, fremmede er ikke', () => {
    const friend = makePlayer('f1', 'Venn Person');
    const stranger = makePlayer('s1', 'Fremmed Person');
    // Begge i rosteren, men kun vennen i friendPlayerIds — den fremmede skal
    // ikke dukke opp som valgbar checkbox (#464 headline-oppførsel).
    renderWizard({ players: [friend, stranger], friendPlayerIds: ['f1'] });

    goToPlayersStep();

    expect(
      screen.getByRole('checkbox', { name: /venn person/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', { name: /fremmed person/i }),
    ).toBeNull();
  });

  it('kompis steg 4 uten venner: viser «Legg til venner»-lenke', () => {
    const stranger = makePlayer('s1', 'Fremmed Person');
    renderWizard({ players: [stranger], friendPlayerIds: [] });

    goToPlayersStep();

    expect(
      screen.queryByRole('checkbox', { name: /fremmed person/i }),
    ).toBeNull();
    expect(
      screen.getByRole('link', { name: /legg til venner/i }),
    ).toBeInTheDocument();
  });
});

describe('GameWizard — best-ball inline team/flight på steg 4', () => {
  it('viser lag-grid + flights inline når 8 spillere er valgt', () => {
    renderWizard();

    pickKompisIntent(); // → steg 2
    pickBestBallFormat();
    clickNext(); // → steg 3

    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext(); // → steg 4

    // Velg alle 8 spillere.
    for (const player of EIGHT_PLAYERS) {
      fireEvent.click(
        screen.getByRole('checkbox', { name: new RegExp(player.name!, 'i') }),
      );
    }

    // #2321: lag og flights står på steg 4s andre skjerm.
    fireEvent.click(screen.getByRole('button', { name: /^neste: lagene$/i }));

    expect(
      screen.getByRole('heading', { name: /^lag$/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /trekk tilfeldig/i }));

    expect(
      screen.getByRole('heading', { name: /^flights$/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^neste$/i })).not.toBeDisabled();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// #373: Kompis-intent teller-filter — én render/interaksjons-test
// ─────────────────────────────────────────────────────────────────────────

const FORMATS_BY_INTENT_WITH_NINES = {
  ...FORMATS_BY_INTENT,
  kompis: [
    formatRow('stableford', true, 10),
    formatRow('best_ball', true, 20),
    formatRow('nines', false, 71),
  ],
};

function renderWizardWithNines() {
  return render(
    <GameWizard
      courses={COURSES}
      players={EIGHT_PLAYERS}
      mode={{ kind: 'create', createDraftAction: NO_OP, createAndPublishAction: NO_OP }}
      formatsByIntent={FORMATS_BY_INTENT_WITH_NINES}
      backHref="/"
    />,
  );
}

describe('GameWizard — #373 Kompis teller-filter', () => {
  it('count=3 skjuler best_ball og viser nines i steg 2', () => {
    renderWizardWithNines();

    // Steg 1: velg Kompis
    fireEvent.click(screen.getByRole('button', { name: /kompis-runde/i }));

    // Steg 2: default er 4 spillere → best_ball passer (partall 2–8),
    // nines (nøyaktig 3) er filtrert bort fra start
    expect(screen.getByRole('radio', { name: /^best ball$/i })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /^nines \/ split sixes$/i })).not.toBeInTheDocument();

    // Trykk «Én spiller til» to ganger: → 6 (default 4 + 2)
    // Trykk «Én spiller færre» tre ganger: → 3
    fireEvent.click(screen.getByRole('button', { name: /én spiller til/i }));
    fireEvent.click(screen.getByRole('button', { name: /én spiller til/i }));
    fireEvent.click(screen.getByRole('button', { name: /én spiller færre/i }));
    fireEvent.click(screen.getByRole('button', { name: /én spiller færre/i }));
    fireEvent.click(screen.getByRole('button', { name: /én spiller færre/i }));

    // count=3: best_ball passer ikke (trenger partall ≥2), nines passer (nøyaktig 3)
    expect(screen.queryByRole('radio', { name: /^best ball$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^nines \/ split sixes$/i })).toBeInTheDocument();
  });

  // #2454: a chosen format is one line; a count it no longer fits opens the
  // list again with nothing chosen, and «Neste» goes away as before.
  it('formatet folder seg til én linje, og et antall det ikke passer åpner lista igjen', () => {
    renderWizardWithNines();
    fireEvent.click(screen.getByRole('button', { name: /kompis-runde/i }));
    fireEvent.click(screen.getByRole('button', { name: /én spiller færre/i }));

    fireEvent.click(screen.getByRole('radio', { name: /nines \/ split sixes/i }));
    expect(screen.queryByRole('radiogroup', { name: /velg spillform/i })).toBeNull();
    expect(within(screen.getByTestId('format-chosen')).getByText(/nines/i)).toBeInTheDocument();
    expect(screen.getByTestId('wizard-next')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /én spiller til/i }));
    expect(screen.queryByTestId('format-chosen')).toBeNull();
    expect(screen.getByRole('radiogroup', { name: /velg spillform/i })).toBeInTheDocument();
    expect(screen.queryByTestId('wizard-next')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /^best ball$|velg best ball/i }));
    expect(screen.getByTestId('format-chosen')).toBeInTheDocument();
  });
});

// #1065: Påmelding (registrering + startkontingent + allowance) flyttet fra
// steg 2 til steg 5 (ReadyStep). #2447: «Hvordan får dere spillere?» står
// øverst på steg 4. #2457: «Hva melder man på?» står under den på steg 4 (bare
// lagformater), og kontingent og handicap bor i arkene under INNSTILLINGER på
// steg 5.
function goToStep4() {
  pickKompisIntent(); // steg 1 → 2
  pickBestBallFormat();
  clickNext(); // steg 2 → 3
  chooseCourse('course-1');
  chooseTee('tee-1');
  setTeeOff(FUTURE_TEE_OFF);
  clickNext(); // steg 3 → 4
  expectStep(4);
}

function goToReadyStep() {
  goToStep4();
  clickNext(); // steg 4 → 5 (tomt roster er nå en gyldig fremover-passering, #1065)
  expectStep(5);
}

// #2457: INNSTILLINGER på steg 5 er rader; «Endre» åpner et ark med bare
// radens felt, og «Ferdig» lukker det.
function openSetting(name: RegExp) {
  fireEvent.click(within(screen.getByTestId('ready-settings')).getByRole('button', { name }));
}

function closeSheet() {
  fireEvent.click(screen.getByRole('button', { name: 'Ferdig' }));
}

describe('GameWizard — steg 2 rendrer ikke lenger Påmelding/allowance (#1065)', () => {
  it('steg 2 har ingen Påmelding-radioer eller allowance-felt etter format er valgt', () => {
    renderWizard();
    pickKompisIntent();
    pickBestBallFormat();

    expect(
      screen.queryByRole('radio', { name: /bare de jeg inviterer/i }),
    ).toBeNull();
    expect(screen.queryByRole('radio', { name: /^individuelt$/i })).toBeNull();
    expect(screen.queryByText(/startkontingent/i)).toBeNull();
  });

  it('steg 2 har ingen HCP-allowance-felt for stableford', () => {
    renderWizard();
    pickKompisIntent();
    pickStablefordFormat();

    expect(screen.queryByText(/hcp-andel/i)).toBeNull();
  });
});

describe('GameWizard — Påmelding-felter på steg 5 (#199, flyttet av #1065)', () => {
  it('steg 5 spør ikke på nytt om påmelding (#2447)', () => {
    renderWizard();
    goToReadyStep();

    expect(screen.queryByRole('radio', { name: /jeg velger dem nå/i })).toBeNull();
    expect(screen.queryByRole('radio', { name: /åpen påmelding/i })).toBeNull();
    expect(screen.queryByText(/hvem kan melde seg på/i)).toBeNull();
  });

  it('«Hva melder man på?» (individuelt/lag) står på steg 4 og ikke på steg 5 (#2457)', () => {
    renderWizard();
    goToStep4();

    expect(screen.getByRole('radio', { name: /^individuelt$/i })).toBeChecked();
    clickNext();
    expectStep(5);
    expect(screen.queryByRole('radio', { name: /^individuelt$/i })).toBeNull();
    expect(screen.queryByText(/hva melder man på/i)).toBeNull();
  });

  it('et format uten lag har ikke «Hva melder man på?», og sender solo', () => {
    const { container } = renderWizard();
    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    expectStep(4);

    expect(screen.queryByRole('radio', { name: /^individuelt$/i })).toBeNull();
    expect(screen.queryByRole('radio', { name: /^lag$/i })).toBeNull();
    // #1792: «begge»-radioen er fjernet fra UI-et.
    expect(screen.queryByRole('radio', { name: /^begge$/i })).toBeNull();
    const fd = new FormData(container.querySelector('form')!);
    expect(fd.get('registration_type')).toBe('solo');
  });

  it('lar "lag" velges på steg 4 når modus er best_ball, og sender det', () => {
    const { container } = renderWizard();
    goToStep4();

    const teamRadio = screen.getByRole('radio', { name: /^lag$/i });
    expect(teamRadio).not.toBeDisabled();
    fireEvent.click(teamRadio);
    expect(teamRadio).toBeChecked();
    const fd = new FormData(container.querySelector('form')!);
    expect(fd.get('registration_type')).toBe('team');
  });

  it('inkluderer registration_mode + registration_type i FormData', () => {
    const { container } = renderWizard();
    goToReadyStep();

    let fd = new FormData(container.querySelector('form')!);
    expect(fd.get('registration_mode')).toBe('invite_only');
    expect(fd.get('registration_type')).toBe('solo');

    // The mode is picked on step 4 and rides along to the step 5 form.
    fireEvent.click(within(screen.getByTestId('ready-row-players')).getByRole('button'));
    fireEvent.click(screen.getByRole('radio', { name: /åpen påmelding/i }));
    clickNext();
    fd = new FormData(container.querySelector('form')!);
    expect(fd.get('registration_mode')).toBe('open');
  });
});

describe('GameWizard — #2447 steg 4 spør om påmelding før lista', () => {
  it('tittelen er «Hvordan får dere spillere?», med tre valgkort der «Jeg velger dem nå» er valgt', () => {
    renderWizard();
    goToStep4();

    expect(
      screen.getByRole('heading', { name: /^hvordan får dere spillere\?$/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^hvem skal spille\?$/i })).toBeNull();
    const group = screen.getByRole('radiogroup', { name: /hvordan får dere spillere\?/i });
    expect(within(group).getAllByRole('radio')).toHaveLength(3);
    expect(within(group).getByRole('radio', { name: /jeg velger dem nå/i })).toBeChecked();
    expect(
      within(group).getByRole('radio', { name: /de ber om plass, jeg godkjenner/i }),
    ).not.toBeChecked();
    expect(within(group).getByRole('radio', { name: /åpen påmelding/i })).not.toBeChecked();
    // Valgkortene står over lista.
    expect(
      group.compareDocumentPosition(screen.getByRole('checkbox', { name: /spiller 1/i })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Det gamle hintet er borte; valget sier det samme.
    expect(screen.queryByText(/du bestemmer på neste steg/i)).toBeNull();
  });

  it('tom liste: «Neste: Klar?» er aktiv og går til steg 5', () => {
    renderWizard();
    goToStep4();

    expect(screen.getByRole('button', { name: /^neste: klar\?$/i })).toBeEnabled();
  });

  it.each([
    ['åpen påmelding', /åpen påmelding/i, 'open'],
    ['de ber om plass, jeg godkjenner', /de ber om plass, jeg godkjenner/i, 'manual_approval'],
  ])(
    'best ball + deg selv + «%s»: «Neste: Klar?» er aktiv, og Publiser er aktiv på steg 5',
    (_label, radio, mode) => {
      const { container } = renderWizard();
      goToStep4();

      // Én spiller er ugyldig for best ball med «Jeg velger dem nå».
      fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
      expect(screen.getByRole('button', { name: /^neste: lagene$/i })).toBeDisabled();

      fireEvent.click(screen.getByRole('radio', { name: radio }));
      expect(screen.queryByRole('button', { name: /^neste: lagene$/i })).toBeNull();
      expect(screen.getByRole('button', { name: /^neste: klar\?$/i })).toBeEnabled();
      clickNext();

      expectStep(5);
      expect(screen.getByRole('button', { name: /publiser og del/i })).toBeEnabled();
      const fd = new FormData(container.querySelector('form')!);
      expect(fd.get('registration_mode')).toBe(mode);
    },
  );

  it('med påmelding og tre venner krysset av står de og deg selv i payloaden', () => {
    const { container } = renderWizard();
    goToStep4();

    fireEvent.click(screen.getByRole('radio', { name: /åpen påmelding/i }));
    for (const n of [1, 2, 3, 4]) {
      fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(`spiller ${n}`, 'i') }));
    }
    // Best ball med spillere fordeler lagene først (den skjermen er uendret).
    fireEvent.click(screen.getByRole('button', { name: /^neste: lagene$/i }));
    fireEvent.click(screen.getByRole('button', { name: /trekk tilfeldig/i }));
    clickNext();
    expectStep(5);

    const fd = new FormData(container.querySelector('form')!);
    const ids = [0, 1, 2, 3].map((i) => fd.get(`player_${i}_id`)).sort();
    expect(ids).toEqual(['u0', 'u1', 'u2', 'u3']);
    expect(fd.get('player_4_id')).toBeNull();
    expect(fd.get('registration_mode')).toBe('open');
  });

  it('«Slipp venner direkte inn» vises bare under «De ber om plass, jeg godkjenner» når det er valgt', () => {
    const { container } = renderWizard();
    goToStep4();
    const skip = /slipp venner direkte inn/i;

    expect(screen.queryByRole('checkbox', { name: skip })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /åpen påmelding/i }));
    expect(screen.queryByRole('checkbox', { name: skip })).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /de ber om plass, jeg godkjenner/i }));
    const box = screen.getByRole('checkbox', { name: skip });
    expect(new FormData(container.querySelector('form')!).get('let_friends_skip_gate')).toBe('');
    fireEvent.click(box);
    expect(new FormData(container.querySelector('form')!).get('let_friends_skip_gate')).toBe('1');
  });

  it('Spillere-raden på steg 5 sier hva som er valgt, og «Endre» går til steg 4', () => {
    renderWizard();
    goToStep4();
    fireEvent.click(screen.getByRole('radio', { name: /åpen påmelding/i }));
    clickNext();
    expectStep(5);

    // Tom liste: bare valget, ikke «0 spillere».
    const row = screen.getByTestId('ready-row-players');
    expect(row).toHaveTextContent('Åpen påmelding');
    expect(row).not.toHaveTextContent(/0 spillere/);

    fireEvent.click(within(row).getByRole('button'));
    expectStep(4);
    expect(screen.getByRole('radio', { name: /åpen påmelding/i })).toBeChecked();
  });
});

describe('GameWizard — #1065 steg-4-gate', () => {

  it('steg 4 «Neste» blokkeres av en PÅBEGYNT men ugyldig seleksjon (guardrail beholdt)', () => {
    renderWizard();
    pickKompisIntent();
    pickBestBallFormat();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    expectStep(4);

    // Best ball krever partall fordelt 2 per lag — velg ÉN spiller (ugyldig
    // for modusen). #2321: lag-skjermen har ikke innhold med én, så «Neste:
    // lagene» er av.
    fireEvent.click(
      screen.getByRole('checkbox', { name: /spiller 1/i }),
    );
    expect(screen.getByRole('button', { name: /^neste: lagene$/i })).toBeDisabled();

    // Med tre valgt åpner den lag-skjermen, og der blokkerer oddetallet «Neste».
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 3/i }));
    expect(screen.getByRole('button', { name: /^neste: lagene$/i })).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /^neste: lagene$/i }));
    expect(screen.getByRole('heading', { name: /^lag$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^neste$/i })).toBeDisabled();
  });

  it('publiserer med invite_only (default) og tomt roster: canPublish er false, med lenke tilbake til steg 4', () => {
    renderWizard();
    goToReadyStep();

    const publishBtn = screen.getByRole('button', {
      name: /publiser og del/i,
    });
    expect(publishBtn).toBeDisabled();
    // #2282: veien tilbake er Spillere-radens «Endre» i sjekklista.
    const playersRow = screen.getByTestId('ready-row-players');
    expect(playersRow).toHaveAttribute('data-status', 'block');
    expect(within(playersRow).getByRole('button')).toBeInTheDocument();
  });

  it('«Endre» på Spillere navigerer faktisk tilbake til steg 4', () => {
    renderWizard();
    goToReadyStep();

    fireEvent.click(within(screen.getByTestId('ready-row-players')).getByRole('button'));
    expectStep(4);
  });

  it('publish-håndhevingen er uendret: åpen påmelding valgt på steg 4 gjør canPublish true selv med tomt roster', () => {
    renderWizard();
    goToStep4();
    fireEvent.click(screen.getByRole('radio', { name: /åpen påmelding/i }));
    clickNext();
    expectStep(5);

    const publishBtn = screen.getByRole('button', {
      name: /publiser og del/i,
    });
    expect(publishBtn).not.toBeDisabled();
  });
});

describe('GameWizard — FormData-skjema speiler GameForm (K10)', () => {
  it('publiserer med samme FormData-keys som GameForm ville sendt', async () => {
    const publishSpy = vi.fn(async (): Promise<CreateGameResult> => ({ error: '' }));
    const { container } = renderWizard({
      players: EIGHT_PLAYERS.slice(0, 2),
      createAndPublishAction: publishSpy,
    });

    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    clickNext();

    const form = container.querySelector('form');
    expect(form).not.toBeNull();
    const fd = new FormData(form!);

    expect(fd.get('game_mode')).toBe('stableford');
    expect(fd.get('team_size')).toBe('1');
    expect(fd.get('stableford_team_size')).toBe('1');
    expect(fd.get('course_id')).toBe('course-1');
    expect(fd.get('tee_box_id')).toBe('tee-1');
    expect(fd.get('scheduled_tee_off_at')).toBe(FUTURE_TEE_OFF);
    expect(fd.get('player_0_id')).toBe('u0');
    expect(fd.get('player_0_team')).toBe('');
    expect(fd.get('player_0_flight')).toBe('');
    // Auto-name derives "{course} {day}. {nb-month}" from the tee-off date;
    // compute it from FUTURE_TEE_OFF so it tracks the dynamic fixture.
    const teeDate = new Date(FUTURE_TEE_OFF);
    const nbMonths = ['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'];
    expect(fd.get('name')).toBe(`Stiklestad GK ${teeDate.getDate()}. ${nbMonths[teeDate.getMonth()]}`);
  });

  it('best-ball: FormData inkluderer 8 player_${i}_*-rader + game_mode=best_ball', () => {
    const { container } = renderWizard();

    pickKompisIntent();
    pickBestBallFormat();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    for (const player of EIGHT_PLAYERS) {
      fireEvent.click(
        screen.getByRole('checkbox', { name: new RegExp(player.name!, 'i') }),
      );
    }
    // #2321: «Trekk tilfeldig» står på lag-skjermen.
    fireEvent.click(screen.getByRole('button', { name: /^neste: lagene$/i }));
    fireEvent.click(screen.getByRole('button', { name: /trekk tilfeldig/i }));
    clickNext();

    const form = container.querySelector('form');
    const fd = new FormData(form!);
    expect(fd.get('game_mode')).toBe('best_ball');
    expect(fd.get('team_size')).toBe('2');
    for (let i = 0; i < 8; i++) {
      expect(fd.get(`player_${i}_id`)).toBeTruthy();
      expect(fd.get(`player_${i}_team`)).not.toBe('');
      expect(fd.get(`player_${i}_flight`)).not.toBe('');
    }
    expect(fd.get('player_8_id')).toBeNull();
  });

  // #2209: on a course with two tees the organiser must pick one in the
  // dropdown, and that pick used to wipe the profile defaults — every lady and
  // junior was sent as 'M'. Read on step 5, where TeamsAssignmentSection is
  // unmounted, so exactly one field per player reaches the server.
  it('#2209: tee-valget i nedtrekkslista beholder dame og junior fra profilen', () => {
    const twoTeeCourses: CourseOption[] = [
      {
        id: 'course-1',
        name: 'Stiklestad GK',
        tee_boxes: [
          { id: 'tee-1', name: 'Gul', has_mens: true, has_ladies: true, has_juniors: true },
          { id: 'tee-2', name: 'Hvit', has_mens: true, has_ladies: false, has_juniors: false },
        ],
      },
    ];
    const lady: PlayerOption = { ...makePlayer('p-dame', 'Dame Spiller'), gender: 'ladies' };
    const junior: PlayerOption = { ...makePlayer('p-junior', 'Junior Spiller'), level: 'junior' };
    const { container } = renderWizard({
      courses: twoTeeCourses,
      players: [lady, junior],
    });

    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(screen.getByRole('checkbox', { name: /dame spiller/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /junior spiller/i }));
    clickNext();
    expectStep(5);

    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('player_p-dame_gender')).toEqual(['D']);
    expect(fd.getAll('player_p-junior_gender')).toEqual(['J']);
  });
});

describe('GameWizard — «Shotgun-start» overlever til steg 5 (#2258)', () => {
  it.each([
    [true, 'shotgun'],
    [false, 'first_tee'],
  ] as const)('ticked on step 3: %s → FormData start_type %s on step 5', (tick, expected) => {
    const { container } = renderWizard({
      players: EIGHT_PLAYERS.slice(0, 2),
      initialValues: { game_mode: 'stableford', course_id: 'course-1', tee_box_id: 'tee-1' },
    });

    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    setTeeOff(FUTURE_TEE_OFF);
    if (tick) fireEvent.click(screen.getByRole('checkbox', { name: 'Shotgun-start' }));
    clickNext();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    clickNext();
    expectStep(5);

    // Step 3 (and its checkbox) is unmounted here; only the mirror is left.
    expect(screen.queryByRole('checkbox', { name: 'Shotgun-start' })).toBeNull();
    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('start_type')).toEqual([expected]);
  });
});

describe('GameWizard — tee-off «Nå» (#2463)', () => {
  afterEach(() => vi.useRealTimers());

  it('«Nå» opens step 3, skips «Hvordan får dere spillere?» and reaches «Klar?» with no time', () => {
    // #3199: the page was drawn the evening before; «Nå» is chosen past midnight.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-04T23:30:00.000Z'));
    const { container } = renderWizard({
      players: EIGHT_PLAYERS.slice(0, 2),
      teeOffNow: '2026-11-04T22:30',
    });
    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    fireEvent.click(screen.getByRole('radio', { name: /^nå$/i }));
    expect(screen.getByText('Dere står på banen')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^neste$/i })).toBeEnabled();
    clickNext();

    expectStep(4);
    expect(screen.getByRole('heading', { name: /^hvem skal spille\?$/i })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: /hvordan får dere spillere\?/i })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    clickNext();

    expectStep(5);
    expect(screen.getByTestId('ready-row-teeOff')).toHaveTextContent('Nå, når du publiserer');
    // The checklist row and the invitation card.
    expect(screen.getAllByText('Nå, når du publiserer')).toHaveLength(2);
    expect(screen.getByRole('button', { name: /publiser og del/i })).toBeEnabled();
    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('tee_off_now')).toEqual(['1']);
    expect(fd.getAll('scheduled_tee_off_at')).toEqual(['']);
    expect(fd.get('registration_mode')).toBe('invite_only');
    // The auto-name takes the date of the moment «Nå» is chosen, as «I dag» does.
    expect(fd.get('name')).toBe('Stiklestad GK 5. november');
  });

  it('a club tournament has no «Nå»', () => {
    renderWizard({
      isAdmin: true,
      clubs: [{ id: 'club-1', name: 'Byneset Golfklubb', role: 'member' }],
      clubMemberIdsByClub: { 'club-1': ['u0', 'u1'] },
    });
    fireEvent.click(screen.getByRole('button', { name: /klubb-turnering/i }));
    // The klubb list has no player count, so Stableford is a plain row.
    fireEvent.click(screen.getByRole('radio', { name: /^stableford$/i }));
    clickNext();
    expectStep(3);
    expect(screen.queryByRole('radio', { name: /^nå$/i })).toBeNull();
  });
});

describe('GameWizard — #1011 sideturnering overlever lukket ark', () => {
  it('FormData har side_tournament_enabled + riktige counts uten at et ark er åpnet', () => {
    const { container } = renderWizard({
      players: EIGHT_PLAYERS.slice(0, 2),
      initialValues: {
        game_mode: 'stableford',
        course_id: 'course-1',
        tee_box_id: 'tee-1',
        side_tournament_enabled: true,
        side_ld_count: 2,
        side_ctp_count: 1,
      },
    });

    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    clickNext();
    expectStep(5);

    // Intet ark er åpnet på steg 5 — AdvancedSettingsSection (og dermed
    // LD/CTP-radioene) er derfor ikke montert i det hele tatt, men raden sier
    // at sideturneringen er på.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('switch', { name: /sideturnering/i })).toBeNull();
    expect(screen.getByTestId('ready-setting-sideAndPrizes')).toHaveTextContent('På');

    const form = container.querySelector('form');
    const fd = new FormData(form!);

    expect(fd.get('side_tournament_enabled')).toBe('true');
    expect(fd.get('side_ld_count')).toBe('2');
    expect(fd.get('side_ctp_count')).toBe('1');
  });

  it('åpent ark gir IKKE duplikat-entries (LD/CTP-feltene emitter ikke name i controlled mode)', () => {
    const { container } = renderWizard({
      players: EIGHT_PLAYERS.slice(0, 2),
      initialValues: {
        game_mode: 'stableford',
        course_id: 'course-1',
        tee_box_id: 'tee-1',
        side_tournament_enabled: true,
        side_ld_count: 2,
        side_ctp_count: 1,
      },
    });

    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    clickNext();
    expectStep(5);

    // Åpne arket så AdvancedSettingsSection faktisk er montert
    // samtidig med FormDataInputs-speilingen.
    openSetting(/sideturnering og premier/i);
    expect(
      screen.getByRole('switch', { name: /sideturnering/i }),
    ).toBeChecked();

    const form = container.querySelector('form');
    const fd = new FormData(form!);

    // Nøyaktig ÉN kilde per felt — hidden-speilingen i FormDataInputs.
    expect(fd.getAll('side_tournament_enabled')).toEqual(['true']);
    expect(fd.getAll('side_ld_count')).toEqual(['2']);
    expect(fd.getAll('side_ctp_count')).toEqual(['1']);
  });
});

// #2283: hullet per LD-/CTP-plass velges i «Sideturnering og premier»-arket,
// og speiles i FormData som side_ld_hole_N / side_ctp_hole_N akkurat som
// antallene (#1011).
describe('GameWizard — #2283 hull for sideturneringen', () => {
  const SIDE_VALUES = {
    game_mode: 'stableford' as const,
    course_id: 'course-1',
    tee_box_id: 'tee-1',
    side_tournament_enabled: true,
  };

  /** Steg 1 → 5 med en spiller; arket er lukket. */
  function renderAtStep5(initialValues: Parameters<typeof renderWizard>[0] extends infer P ? (P extends { initialValues?: infer I } ? I : never) : never) {
    const view = renderWizard({ players: EIGHT_PLAYERS.slice(0, 2), initialValues });
    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    clickNext();
    expectStep(5);
    return view;
  }

  const formData = (container: HTMLElement) => new FormData(container.querySelector('form')!);
  const chooseHole = (label: string, hole: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value: hole } });

  it('FormData har hullet per plass uten at et ark er åpnet, og ingenting for en plass antallet har droppet', () => {
    const { container } = renderAtStep5({
      ...SIDE_VALUES,
      side_ld_count: 2,
      side_ld_holes: [9, 4],
      side_ctp_count: 1,
      // Plass 2 står i lagret state, men antallet er 1: den skal ikke sendes.
      side_ctp_holes: [7, 12],
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    const fd = formData(container);
    expect(fd.get('side_ld_hole_1')).toBe('9');
    expect(fd.get('side_ld_hole_2')).toBe('4');
    expect(fd.get('side_ctp_hole_1')).toBe('7');
    expect(fd.has('side_ctp_hole_2')).toBe(false);
  });

  it('en plass uten hull sendes som tomt felt (Velg hull senere)', () => {
    const { container } = renderAtStep5({ ...SIDE_VALUES, side_ld_count: 2, side_ld_holes: [null, 5], side_ctp_count: 0 });

    const fd = formData(container);
    expect(fd.getAll('side_ld_hole_1')).toEqual(['']);
    expect(fd.getAll('side_ld_hole_2')).toEqual(['5']);
    expect(fd.has('side_ctp_hole_1')).toBe(false);
  });

  it('sideturnering av: ingen hullfelt, selv med hull i state', () => {
    const { container } = renderAtStep5({
      ...SIDE_VALUES,
      side_tournament_enabled: false,
      side_ld_count: 1,
      side_ld_holes: [9],
    });

    const fd = formData(container);
    expect(fd.has('side_ld_hole_1')).toBe(false);
    expect(fd.has('side_ld_count')).toBe(false);
  });

  it('arket viser én velger per plass, med tegningens etiketter og forklaringen etter den siste', () => {
    renderAtStep5({ ...SIDE_VALUES, side_ld_count: 1, side_ld_holes: [9], side_ctp_count: 2, side_ctp_holes: [7, null] });
    openSetting(/sideturnering og premier/i);

    const ld = screen.getByLabelText('Hull for lengste drive') as HTMLSelectElement;
    expect(ld.id).toBe('side-ld-hole-1');
    expect(ld.value).toBe('9');
    // «Velg hull senere» + hull 1–18.
    expect(Array.from(ld.options).map((o) => o.text)).toEqual([
      'Velg hull senere',
      ...Array.from({ length: 18 }, (_, i) => `Hull ${i + 1}`),
    ]);
    expect((screen.getByLabelText('Hull for nærmest pinnen 1') as HTMLSelectElement).value).toBe('7');
    expect((screen.getByLabelText('Hull for nærmest pinnen 2') as HTMLSelectElement).value).toBe('');
    // Én forklaring, og den står etter den siste velgeren.
    const note = screen.getByText(
      'Velger du hull, melder flighten inn på hullet. Uten hull kårer du vinneren når runden er ferdig.',
    );
    const last = screen.getByLabelText('Hull for nærmest pinnen 2');
    expect(last.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('ingen velgere og ingen forklaring når begge antallene er 0 (eller sideturneringen er av)', () => {
    renderAtStep5({ ...SIDE_VALUES, side_ld_count: 0, side_ctp_count: 0 });
    openSetting(/sideturnering og premier/i);

    expect(screen.queryByLabelText(/^hull for /i)).toBeNull();
    expect(screen.queryByText(/velger du hull/i)).toBeNull();

    // Av: raden med antall er borte, og dermed velgerne også.
    fireEvent.click(screen.getByRole('switch', { name: /sideturnering/i }));
    expect(screen.queryByText(/lengste drive: antall hull/i)).toBeNull();
    expect(screen.queryByLabelText(/^hull for /i)).toBeNull();
  });

  it('å velge hull i arket kommer med i FormData, uten duplikater (velgerne har ikke name)', () => {
    const { container } = renderAtStep5({ ...SIDE_VALUES, side_ld_count: 1, side_ctp_count: 0 });
    openSetting(/sideturnering og premier/i);

    chooseHole('Hull for lengste drive', '12');

    const fd = formData(container);
    expect(fd.getAll('side_ld_hole_1')).toEqual(['12']);
    // Arket lukkes og velgeren avmonteres: valget står likevel.
    closeSheet();
    expect(formData(container).getAll('side_ld_hole_1')).toEqual(['12']);
  });

  it('å senke antallet dropper plassens hull fra FormData; å heve det igjen gir hullet tilbake', () => {
    const { container } = renderAtStep5({
      ...SIDE_VALUES,
      side_ld_count: 2,
      side_ld_holes: [9, 4],
      side_ctp_count: 0,
    });
    openSetting(/sideturnering og premier/i);
    expect(screen.getByLabelText('Hull for lengste drive 2')).toBeInTheDocument();

    const [ldGroup] = screen.getAllByRole('radiogroup');
    fireEvent.click(within(ldGroup).getByRole('radio', { name: '1' }));

    expect(screen.queryByLabelText('Hull for lengste drive 2')).toBeNull();
    // Med én plass heter velgeren uten nummer.
    expect(screen.getByLabelText('Hull for lengste drive')).toHaveValue('9');
    let fd = formData(container);
    expect(fd.getAll('side_ld_count')).toEqual(['1']);
    expect(fd.getAll('side_ld_hole_1')).toEqual(['9']);
    expect(fd.has('side_ld_hole_2')).toBe(false);

    fireEvent.click(within(ldGroup).getByRole('radio', { name: '2' }));
    fd = formData(container);
    expect(fd.getAll('side_ld_hole_2')).toEqual(['4']);
  });

  it('samme hull på to plasser i én kategori: hullet flyttes, den andre plassen blir tom', () => {
    const { container } = renderAtStep5({
      ...SIDE_VALUES,
      side_ctp_count: 2,
      side_ctp_holes: [7, 12],
      side_ld_count: 0,
    });
    openSetting(/sideturnering og premier/i);

    chooseHole('Hull for nærmest pinnen 2', '7');

    expect(screen.getByLabelText('Hull for nærmest pinnen 1')).toHaveValue('');
    expect(screen.getByLabelText('Hull for nærmest pinnen 2')).toHaveValue('7');
    const fd = formData(container);
    expect(fd.getAll('side_ctp_hole_1')).toEqual(['']);
    expect(fd.getAll('side_ctp_hole_2')).toEqual(['7']);
  });

  it('samme hull i de to kategoriene er greit (kategoriene har hver sin liste)', () => {
    const { container } = renderAtStep5({
      ...SIDE_VALUES,
      side_ld_count: 1,
      side_ld_holes: [9],
      side_ctp_count: 1,
    });
    openSetting(/sideturnering og premier/i);

    chooseHole('Hull for nærmest pinnen', '9');

    const fd = formData(container);
    expect(fd.getAll('side_ld_hole_1')).toEqual(['9']);
    expect(fd.getAll('side_ctp_hole_1')).toEqual(['9']);
  });

  it('«Velg hull senere» tømmer plassen', () => {
    const { container } = renderAtStep5({ ...SIDE_VALUES, side_ld_count: 1, side_ld_holes: [9], side_ctp_count: 0 });
    openSetting(/sideturnering og premier/i);

    chooseHole('Hull for lengste drive', '');

    expect(formData(container).getAll('side_ld_hole_1')).toEqual(['']);
  });
});

describe('GameWizard — #1065 allowance + kontingent overlever flytting til steg 5 og lukket ark', () => {
  it('hcp_allowance_pct + entry_fee_kr + payment_link speiles i FormData uansett om et ark er åpent, uten duplikater', () => {
    const { container } = renderWizard({ players: EIGHT_PLAYERS.slice(0, 2) });

    pickKompisIntent();
    pickStablefordFormat(); // → hcp_allowance_pct-feltet vises (stableford-familien)
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    clickNext();
    expectStep(5);

    // Intet ark åpent: default-verdier (100 % allowance, ingen kontingent)
    // skal likevel være i FormData — samme garanti #1011 ga sideturnering.
    let form = container.querySelector('form');
    let fd = new FormData(form!);
    expect(fd.get('hcp_allowance_pct')).toBe('100');
    expect(fd.get('entry_fee_kr')).toBe('');
    expect(fd.get('payment_link')).toBe('');

    // Åpne kontingent-arket og sett en kontingent — feltene er nå faktisk
    // montert (RegistrationSection sin betalings-fieldset).
    openSetting(/startkontingent/i);
    fireEvent.change(screen.getByLabelText(/beløp per spiller/i), {
      target: { value: '150' },
    });
    fireEvent.change(screen.getByLabelText(/vipps-nummer/i), {
      target: { value: '12345' },
    });

    form = container.querySelector('form');
    fd = new FormData(form!);
    // Nøyaktig ÉN verdi per felt — RegistrationSection sine controlled inputs
    // unngår duplikat-entries; FormDataInputs er eneste kilde.
    expect(fd.getAll('hcp_allowance_pct')).toEqual(['100']);
    expect(fd.getAll('entry_fee_kr')).toEqual(['150']);
    expect(fd.getAll('payment_link')).toEqual(['12345']);

    // Og når arket er lukket (feltene avmontert) er verdiene fortsatt med.
    closeSheet();
    expect(screen.queryByLabelText(/beløp per spiller/i)).toBeNull();
    fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('entry_fee_kr')).toEqual(['150']);
    expect(fd.getAll('payment_link')).toEqual(['12345']);
    expect(screen.getByTestId('ready-setting-fee')).toHaveTextContent('150 kr');
  });
});

describe('GameWizard — Cup-intent flow', () => {
  it('rendrer CupSetup (cup-navn + lag-navn) på steg 2 med intent=cup', () => {
    renderWizard();
    // #1794: også cup-grenens steg 1 går videre på flis-klikket.
    fireEvent.click(screen.getByRole('button', { name: /^cup$/i }));

    // Wizard-en er nå i cup-creation-flyt: bare 2 steg vises, og CupSetup
    // sin form er på skjermen.
    expect(screen.getByLabelText(/cupnavn/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/lag 1/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/lag 2/i)).toBeInTheDocument();
    // #1472: format-multiselecten er fjernet fra opprettelsen (format velges i
    // Oppsett-rommet etterpå) — ingen `cup_format_*`-checkboxer her lenger.
    expect(
      document.querySelector('input[id^="cup_format_"]'),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /opprett cup/i })).toBeInTheDocument();
  });
});

// #2446: the route's «Som sist» card stands above the tiles on step 1 only,
// in both branches: going back to step 1 after «Cup» renders the cup branch.
describe('GameWizard — #2446 stepOneLead', () => {
  const LEAD = <section data-testid="step-one-lead">Som sist</section>;

  function expectLeadBeforeTiles() {
    const lead = screen.getByTestId('step-one-lead');
    const firstTile = screen.getByRole('button', { name: /kompis-runde/i });
    expect(
      lead.compareDocumentPosition(firstTile) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }

  it('renders above the tiles on step 1 and is gone on step 2', () => {
    renderWizard({ stepOneLead: LEAD });
    expectLeadBeforeTiles();

    pickKompisIntent();
    expectStep(2);
    expect(screen.queryByTestId('step-one-lead')).not.toBeInTheDocument();
  });

  it('stands on step 1 of the cup branch too', () => {
    renderWizard({ stepOneLead: LEAD });
    fireEvent.click(screen.getByRole('button', { name: /^cup$/i }));
    expect(screen.queryByTestId('step-one-lead')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^tilbake$/i }));
    // The cup branch counts two steps.
    expect(screen.getByText('Steg 1 av 2')).toBeInTheDocument();
    expectLeadBeforeTiles();
  });
});

// #1380: utfyllingen skal overleve reload / PWA-eviction. Selve browser-back-
// oppførselen krever ekte history (staging-klikket er porten der); det som er
// unit-testbart er gjenopprettingen fra sessionStorage og opprydningen når
// spillet publiseres eller lagres som utkast.
// #2459: utkastet er per bruker, så veiviseren må få en bruker-id for å lagre.
const USER_ID = 'user-1';

describe('GameWizard — #1380 utkast overlever reload', () => {
  // usePathname er stubbet til '/' i vitest.setup.ts.
  const DRAFT_KEY = wizardDraftStorageKey(USER_ID, '/');
  const DRAFT_CONTEXT = wizardDraftContext({});

  function seedDraft(overrides: Partial<WizardDraft['values']> = {}) {
    const draft: WizardDraft = {
      intent: 'kompis',
      expectedPlayerCount: 4,
      nameTouched: true,
      values: {
        name: 'Lørdagsrunden',
        game_mode: 'stableford',
        team_size: 1,
        course_id: 'course-1',
        tee_box_id: 'tee-1',
        scheduled_tee_off_at: FUTURE_TEE_OFF,
        players: [{ user_id: 'u0', team_number: null, flight_number: null }],
        ...overrides,
      },
    };
    saveWizardDraft(DRAFT_KEY, draft, DRAFT_CONTEXT);
  }

  it('gjenoppretter arrangement, format, bane og spillere fra localStorage', () => {
    seedDraft();
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });

    // Steg 1: arrangement-valget er tilbake.
    expectStep(1);
    expect(
      screen.getByRole('button', { name: /kompis-runde/i }).getAttribute('aria-current'),
    ).toBe('true');

    // Steg 2: formatet er tilbake (og «Neste» er dermed åpen).
    clickNext();
    expectStep(2);
    // #2454: the chosen format is the folded line; «Bytt» shows it checked.
    expect(within(screen.getByTestId('format-chosen')).getByText('Stableford')).toBeInTheDocument();
    openFormatList();
    expect(
      screen.getByRole('radio', { name: STABLEFORD_CARD }).getAttribute('aria-checked'),
    ).toBe('true');

    // Steg 3: bane, tee og tee-off er tilbake.
    clickNext();
    expectStep(3);
    const card = screen.getByTestId('recent-course-card');
    expect([card.dataset.courseId, card.getAttribute('aria-pressed')]).toEqual(['course-1', 'true']);
    const tee = screen.getByTestId('tee-button');
    expect([tee.dataset.teeId, tee.getAttribute('aria-pressed')]).toEqual(['tee-1', 'true']);
    expect(screen.getByLabelText(/^velg dag$/i)).toHaveValue(FUTURE_TEE_OFF.slice(0, 10));
    expect(screen.getByLabelText(/^velg tid$/i)).toHaveValue(FUTURE_TEE_OFF.slice(11));

    // Steg 4: spilleren arrangøren hadde krysset av er fortsatt valgt — den
    // ligger i payloaden (og er derfor ute av den valgbare lista, som viser
    // ikke-valgte).
    clickNext();
    expectStep(4);
    expect(document.querySelector('input[name="player_0_id"]')).toHaveValue('u0');
    // #2321: a selected card stays in the grid, checked.
    expect(screen.getByRole('checkbox', { name: /spiller 1/i })).toBeChecked();
  });

  // #2570: shamble's percentage sits under «Tellemåte» on step 2. Step 5
  // shows no general «Handicap-andel» card for it, and the form posts the
  // value exactly once (GameWizard's central hidden input): 80 with Netto,
  // 100 with Brutto.
  it.each<['net' | 'gross', string]>([
    ['net', '80'],
    ['gross', '100'],
  ])('shamble %s: ingen generell andel på steg 5, sender %s én gang', (scoring, posted) => {
    seedDraft({
      game_mode: 'shamble',
      team_size: 4,
      shamble_scoring: scoring,
      hcp_allowance_pct: '80',
      players: [0, 1, 2, 3].map((i) => ({
        user_id: `u${i}`,
        team_number: 1,
        flight_number: 1,
      })),
    });
    const { container } = renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 4) });

    for (let i = 0; i < 6 && !screen.queryByRole('button', { name: /lagre som utkast/i }); i++) {
      // Step 4 says «Neste: lagene» for a team format, then the teams screen.
      fireEvent.click(screen.getByRole('button', { name: /^neste/i }));
    }
    expectStep(5);

    // Shamble har prosenten på steg 2, så INNSTILLINGER har ingen Handicap-rad.
    expect(screen.queryByTestId('ready-setting-handicap')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Handicap-andel (%)')).not.toBeInTheDocument();
    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('hcp_allowance_pct')).toEqual([posted]);
  });

  it('starter blankt når utkastet ble skrevet i en annen mount-kontekst', () => {
    seedDraft();
    // Cup-lenke: samme sti, men formatet er låst av ruta. Et utkast fra et
    // vanlig besøk skal ikke kunne overstyre det.
    renderWizard({
      players: EIGHT_PLAYERS.slice(0, 2),
      initialValues: {
        tournament_id: 'cup-1',
        game_mode: 'fourball_matchplay',
        lock_game_mode: true,
      },
    });

    expectStep(1);
    expect(
      screen.getByRole('button', { name: /kompis-runde/i }).getAttribute('aria-current'),
    ).toBeNull();
  });

  it('skriver utkastet når arrangøren fyller ut noe', async () => {
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });

    pickKompisIntent();
    pickStablefordFormat();

    await waitFor(() =>
      expect(window.localStorage.getItem(DRAFT_KEY)).not.toBeNull(),
    );
  });

  it('sletter utkastet når spillet lagres som utkast', async () => {
    seedDraft();
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });

    clickNext(); // → steg 2
    clickNext(); // → steg 3
    clickNext(); // → steg 4
    clickNext(); // → steg 5
    expectStep(5);

    fireEvent.click(screen.getByRole('button', { name: /lagre som utkast/i }));

    await waitFor(() =>
      expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull(),
    );
  });
});

describe('GameWizard: a round started from «Revansje» or «Bruk samme oppsett»', () => {
  const ID = '33333333-3333-4333-8333-333333333333';
  const OLD = wizardDraftStorageKey(USER_ID, '/');
  const OWN = wizardDraftStorageKey(USER_ID, '/', ID);
  const ROUND = {
    name: 'Revansjen', game_mode: 'stableford', team_size: 1, course_id: 'course-1', tee_box_id: 'tee-1', scheduled_tee_off_at: FUTURE_TEE_OFF,
    players: [{ user_id: 'u0', team_number: null, flight_number: null }],
  } as NonNullable<Parameters<typeof GameWizard>[0]['initialValues']>;
  /** Half-finished from before: the same kind and format, so the same context, with another name and no tee. */
  const seedOld = () => {
    saveWizardDraft(
      OLD,
      { intent: 'kompis', expectedPlayerCount: 4, nameTouched: true, values: { ...ROUND, name: 'Gammelt utkast', tee_box_id: '' } as WizardDraft['values'] },
      wizardDraftContext({ initialIntent: 'kompis', initialValues: ROUND }), Date.now() - 1000,
      { href: '/opprett-spill?step=3', summary: { step: 3, formatLabel: 'Stableford', courseName: null, selectedCount: 1, expectedCount: 4, title: 'Gammelt utkast', sourceScreen: false } },
    );
    return window.localStorage.getItem(OLD);
  };
  const open = () =>
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2), initialIntent: 'kompis', initialValues: ROUND, draftId: ID });
  const field = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;
  const toTheEnd = () => { for (let i = 0; i < 4; i++) clickNext(); expectStep(5); };
  const titles = () => listWizardDrafts(USER_ID).map((d) => d.resume.summary.title);

  it('starts from the round, and the draft from before lies as it was', async () => {
    const before = seedOld();
    open();
    toTheEnd();
    expect([field('name'), field('tee_box_id')]).toEqual(['Revansjen', 'tee-1']);
    fireEvent(window, new Event('pagehide'));
    expect(window.localStorage.getItem(OLD)).toBe(before);
    expect(window.localStorage.getItem(OWN)).not.toBeNull();
    expect(titles()).toEqual(['Revansjen', 'Gammelt utkast']);
  });

  it('opened and left again: no draft', async () => {
    const { unmount } = open();
    await new Promise((r) => setTimeout(r, 600));
    fireEvent(window, new Event('pagehide'));
    unmount();
    expect(listWizardDrafts(USER_ID)).toEqual([]);
    expect(window.localStorage.getItem(OWN)).toBeNull();
  });

  it('saved: only its own draft is gone, and the one from before is on Home', async () => {
    const before = seedOld();
    open();
    toTheEnd();
    fireEvent(window, new Event('pagehide'));
    fireEvent.click(screen.getByRole('button', { name: /lagre som utkast/i }));
    await waitFor(() => expect(window.localStorage.getItem(OWN)).toBeNull());
    expect(window.localStorage.getItem(OLD)).toBe(before);
    expect(titles()).toEqual(['Gammelt utkast']);
  });
});

// #2283: the holes ride in the saved draft like the counts, so a reload (or the
// phone throwing the PWA out of memory) does not drop them.
describe('GameWizard — #2283 hullene overlever utkastet', () => {
  const key = () => wizardDraftStorageKey(USER_ID, '/');

  function seed(values: Partial<WizardDraft['values']>) {
    saveWizardDraft(
      key(),
      {
        intent: 'kompis',
        expectedPlayerCount: 4,
        nameTouched: true,
        values: {
          name: 'Lørdagsrunden',
          game_mode: 'stableford',
          team_size: 1,
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          players: [{ user_id: 'u0', team_number: null, flight_number: null }],
          side_tournament_enabled: true,
          ...values,
        },
      },
      wizardDraftContext({}),
    );
  }

  function toStep5() {
    for (let i = 0; i < 4; i++) clickNext();
    expectStep(5);
  }

  it('et valgt hull skrives til utkastet, og en ny montering gir det tilbake', () => {
    seed({ side_ld_count: 1, side_ctp_count: 2 });
    const first = renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    toStep5();
    openSetting(/sideturnering og premier/i);
    fireEvent.change(screen.getByLabelText('Hull for lengste drive'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('Hull for nærmest pinnen 2'), { target: { value: '5' } });
    // `pagehide` er det siden fyrer på vei ut; den tvinger utkastet ut uten ventetid.
    fireEvent(window, new Event('pagehide'));
    first.unmount();

    const stored = JSON.parse(window.localStorage.getItem(key())!).draft as WizardDraft;
    expect(stored.values.side_ld_holes).toEqual([12]);
    expect(stored.values.side_ctp_holes).toEqual([null, 5]);

    const { container } = renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    toStep5();
    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('side_ld_hole_1')).toEqual(['12']);
    expect(fd.getAll('side_ctp_hole_1')).toEqual(['']);
    expect(fd.getAll('side_ctp_hole_2')).toEqual(['5']);
  });

  it('#3198: «Siste ni» i utkastet står på «Klar?» og går med i skjemaet', () => {
    seed({
      game_mode: 'singles_matchplay',
      hole_rule: { kind: 'choice', choice: 'back9' },
      side_tournament_enabled: false,
      players: [
        { user_id: 'u0', team_number: 1, flight_number: 1 },
        { user_id: 'u1', team_number: 2, flight_number: 1 },
      ],
    });
    const { container } = renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    for (let i = 0; i < 3; i++) clickNext();
    // A match has its own screen for the sides before «Klar?».
    fireEvent.click(screen.getByRole('button', { name: 'Neste: sidene' }));
    clickNext();
    expectStep(5);
    expect(screen.getByTestId('ready-row-course')).toHaveTextContent('Siste ni');
    const posted = (name: string) => new FormData(container.querySelector('form')!).getAll(name);
    expect(posted('hole_choice')).toEqual(['back9']);

    // The side tournament: switched on it has a contest, and without one the row
    // says «Av», as the save does, and the sheet says why.
    const row = () => screen.getByTestId('ready-setting-sideAndPrizes').textContent;
    openSetting(/sideturnering og premier/i);
    fireEvent.click(screen.getByRole('switch', { name: /legg til sideturnering/i }));
    expect(posted('side_ld_count')).toEqual(['1']);
    expect(row()).toMatch(/På/);
    expect(screen.queryByTestId('side-needs-contest')).toBeNull();
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: /lengste drive/i })).getByRole('radio', { name: '0' }),
    );
    expect(screen.getByTestId('side-needs-contest')).toBeInTheDocument();
    expect(row()).toMatch(/Av/);
  });

  it('et utkast fra før hullene fantes gir plasser uten hull', () => {
    seed({ side_ld_count: 1, side_ctp_count: 0 });
    const { container } = renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    toStep5();

    expect(new FormData(container.querySelector('form')!).getAll('side_ld_hole_1')).toEqual(['']);
  });

  it('et ugyldig hull i lagret utkast (samme hull to ganger, utenfor 1–18) tas ikke imot', () => {
    seed({ side_ld_count: 2, side_ld_holes: [9, 9], side_ctp_count: 1, side_ctp_holes: [40] });
    const { container } = renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    toStep5();

    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('side_ld_hole_1')).toEqual(['9']);
    expect(fd.getAll('side_ld_hole_2')).toEqual(['']);
    expect(fd.getAll('side_ctp_hole_1')).toEqual(['']);
  });
});

// #1999: eieren opprettet fire runder som alle endte med forslags-navnet
// «Byneset North 6. september». Regelen «navnet er skrevet av et menneske»
// hadde to hjem — verdien i hooken, flagget i GameWizard — og bare ETT
// kallsted meldte fra. Testene under holder regelen på plass fra begge
// retninger: et skrevet navn overlever bane- og tee-off-bytte (B1/B2/B8),
// forslaget følger fortsatt bane og tee-off når ingen har rørt navnet (B3),
// og navnefeltet i BasicsSection markerer navnet som rørt selv om ingen
// husket å koble opp et flagg (B4).
describe('GameWizard — #1999 et skrevet spillnavn overlever', () => {
  const OTHER_COURSE: CourseOption = {
    id: 'course-2',
    name: 'Byneset GK',
    tee_boxes: [
      {
        id: 'tee-2',
        name: 'Hvit',
        has_mens: true,
        has_ladies: true,
        has_juniors: false,
      },
    ],
  };

  const LATER_TEE_OFF = (() => {
    const d = new Date(Date.now() + 9 * 24 * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  })();

  function clickPrev() {
    fireEvent.click(screen.getByRole('button', { name: /^tilbake$/i }));
  }

  /** Steg 1 → 5 med bane, tee og tee-off fylt ut på steg 3. */
  function walkToReadyStep(courseId = 'course-1', teeId = 'tee-1') {
    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    chooseCourse(courseId);
    chooseTee(teeId);
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    clickNext();
    expectStep(5);
  }

  /** Navnefeltet på steg 5. Labelen er sr-only, id-en er `name`. */
  function nameField() {
    return screen.getByLabelText(/^navn på runden$/i);
  }

  it('B1: navnet står når tee-off endres etterpå', () => {
    renderWizard({ players: EIGHT_PLAYERS.slice(0, 2) });
    walkToReadyStep();

    fireEvent.change(nameField(), { target: { value: 'Torsdagsgolf' } });
    expect(nameField()).toHaveValue('Torsdagsgolf');

    clickPrev(); // → steg 4
    clickPrev(); // → steg 3
    expectStep(3);
    setTeeOff(LATER_TEE_OFF);

    clickNext();
    clickNext();
    expectStep(5);
    expect(nameField()).toHaveValue('Torsdagsgolf');
  });

  it('B2: navnet står når banen byttes etterpå', () => {
    renderWizard({
      players: EIGHT_PLAYERS.slice(0, 2),
      courses: [...COURSES, OTHER_COURSE],
    });
    walkToReadyStep();

    fireEvent.change(nameField(), { target: { value: 'Torsdagsgolf' } });

    clickPrev();
    clickPrev();
    expectStep(3);
    chooseCourse('course-2');

    clickNext();
    clickNext();
    expectStep(5);
    expect(nameField()).toHaveValue('Torsdagsgolf');
  });

  it('B3 (negativ kontroll): forslaget følger bane og tee-off når navnet er urørt', () => {
    renderWizard({
      players: EIGHT_PLAYERS.slice(0, 2),
      courses: [...COURSES, OTHER_COURSE],
    });
    walkToReadyStep();

    // Ingen har rørt navnet: forslaget er bane + dato.
    const nbMonths = ['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'];
    const suggestionFor = (course: string, iso: string) => {
      const d = new Date(iso);
      return `${course} ${d.getDate()}. ${nbMonths[d.getMonth()]}`;
    };
    expect(nameField()).toHaveValue(
      suggestionFor('Stiklestad GK', FUTURE_TEE_OFF),
    );

    // Bytt bane → forslaget skal følge etter (fiksen må ikke fryse det).
    clickPrev();
    clickPrev();
    chooseCourse('course-2');
    clickNext();
    clickNext();
    expect(nameField()).toHaveValue(
      suggestionFor('Byneset GK', FUTURE_TEE_OFF),
    );

    // Bytt tee-off → forslaget skal fortsatt følge etter.
    clickPrev();
    clickPrev();
    setTeeOff(LATER_TEE_OFF);
    clickNext();
    clickNext();
    expect(nameField()).toHaveValue(
      suggestionFor('Byneset GK', LATER_TEE_OFF),
    );
  });

  it('B8: navnet står i et synlig felt på steg 5 uten at noe er trykket på', () => {
    renderWizard({ players: EIGHT_PLAYERS.slice(0, 2) });
    walkToReadyStep();

    // Ingen knapp å trykke på først: feltet ER der, med forslaget i seg.
    const field = nameField();
    // #2282: a one-row textarea (a long name wraps instead of being clipped),
    // still a plain editable field, never text that turns into one on a tap.
    expect(screen.getByRole('textbox', { name: /^navn på runden$/i })).toBe(field);
    expect(field.tagName).toBe('TEXTAREA');
    expect(field).toHaveValue(`Stiklestad GK ${new Date(FUTURE_TEE_OFF).getDate()}. ${['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'][new Date(FUTURE_TEE_OFF).getMonth()]}`);

    fireEvent.change(field, { target: { value: 'Klubbkvelden' } });
    clickPrev();
    clickPrev();
    setTeeOff(LATER_TEE_OFF);
    clickNext();
    clickNext();
    expect(nameField()).toHaveValue('Klubbkvelden');
  });
});

// #1999 del B: skrivingen til sessionStorage er debouncet 400 ms og ble aldri
// flushet. En reload eller en PWA-dvale innenfor det vinduet gjenopprettet
// utkastet fra FØR siste tastetrykk — og for spillnavnet forsvant både navnet
// og `nameTouched`-flagget som skulle beskyttet det, så auto-navnet overtok
// igjen. Dette er den eneste mekanismen i koden som faktisk gir symptomet
// eieren så 6. september.
describe('GameWizard — #1999 utkastet flushes før siden kan forsvinne', () => {
  const DRAFT_KEY = wizardDraftStorageKey(USER_ID, '/');

  function readDraft(): WizardDraft | null {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw).draft as WizardDraft;
  }

  /** Steg 1 → 5 med bane, tee og tee-off fylt ut. */
  function walkToReadyStep() {
    fireEvent.click(screen.getByRole('button', { name: /kompis-runde/i }));
    fireEvent.click(screen.getByRole('radio', { name: STABLEFORD_CARD }));
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    clickNext();
    expectStep(5);
  }

  it('B5: navnet overlever en remount rett etter tastetrykket', () => {
    const first = renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    walkToReadyStep();

    // Skriv navnet og last siden på nytt UMIDDELBART — uten å la de 400 ms
    // gå. `pagehide` er det siden faktisk fyrer på vei ut.
    fireEvent.change(screen.getByLabelText(/^navn på runden$/i), {
      target: { value: 'Torsdagsgolf' },
    });
    fireEvent(window, new Event('pagehide'));
    first.unmount();

    const draft = readDraft();
    expect(draft?.values.name).toBe('Torsdagsgolf');
    expect(draft?.nameTouched).toBe(true);

    // Gjenopptaket bærer navnet, og auto-navnet overtar ikke.
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    clickNext();
    clickNext();
    clickNext();
    clickNext();
    expectStep(5);
    expect(screen.getByLabelText(/^navn på runden$/i)).toHaveValue('Torsdagsgolf');
  });

  it('B6: pagehide innenfor debounce-vinduet skriver gjeldende navn', () => {
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    walkToReadyStep();

    fireEvent.change(screen.getByLabelText(/^navn på runden$/i), {
      target: { value: 'Klubbkvelden' },
    });
    fireEvent(window, new Event('pagehide'));

    expect(readDraft()?.values.name).toBe('Klubbkvelden');
  });

  it('B6b: visibilitychange til hidden flusher på samme måte', () => {
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    walkToReadyStep();

    fireEvent.change(screen.getByLabelText(/^navn på runden$/i), {
      target: { value: 'Onsdagsrunden' },
    });
    const spy = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    spy.mockRestore();

    expect(readDraft()?.values.name).toBe('Onsdagsrunden');
  });

  it('B7: pagehide etter en innsending skriver IKKE utkastet tilbake', async () => {
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    walkToReadyStep();

    fireEvent.change(screen.getByLabelText(/^navn på runden$/i), {
      target: { value: 'Torsdagsgolf' },
    });
    fireEvent.click(screen.getByRole('button', { name: /lagre som utkast/i }));

    await waitFor(() =>
      expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull(),
    );

    // Redirecten etter en publisering ER en pagehide. Den må ikke kunne
    // gjenopplive utkastet vi nettopp ryddet bort.
    fireEvent(window, new Event('pagehide'));
    expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  // Audit 20.11 (p11): the draft was cleared when the form was sent. A save
  // the server refused, followed by a reload, lost everything.
  it('B7c: en lagring som feiler, beholder utkastet, også etter en remount', async () => {
    const first = renderWizard({
      currentUserId: USER_ID,
      players: EIGHT_PLAYERS.slice(0, 2),
      createDraftAction: async () => ({ error: 'db_game' }),
    });
    walkToReadyStep();

    fireEvent.change(screen.getByLabelText(/^navn på runden$/i), {
      target: { value: 'Fredagsrunden' },
    });
    fireEvent.click(screen.getByRole('button', { name: /lagre som utkast/i }));

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(readDraft()?.values.name).toBe('Fredagsrunden');

    // The reload: the page goes away and comes back.
    fireEvent(window, new Event('pagehide'));
    first.unmount();
    expect(readDraft()?.values.name).toBe('Fredagsrunden');
  });

  it('B7d: utkastet blir liggende når veiviseren forlates midt i en lagring', async () => {
    // No positive success signal yet (no result, no redirect): the draft stays.
    // The promise is settled at the end: React 19 ties later transitions to a
    // pending async action, so one left hanging would stall every later test.
    let settle: (r: CreateGameResult) => void = () => {};
    const first = renderWizard({
      currentUserId: USER_ID,
      players: EIGHT_PLAYERS.slice(0, 2),
      createDraftAction: () => new Promise<CreateGameResult>((resolve) => (settle = resolve)),
    });
    walkToReadyStep();
    fireEvent.change(screen.getByLabelText(/^navn på runden$/i), {
      target: { value: 'Søndagsrunden' },
    });
    fireEvent.click(screen.getByRole('button', { name: /lagre som utkast/i }));

    first.unmount();
    expect(readDraft()?.values.name).toBe('Søndagsrunden');
    await act(async () => settle({ error: 'db_game' }));
  });

  // Audit 20.11 (p11): «Gjenta hver uke» was not in the draft, so «Fortsett»
  // came back with it off.
  it('B7e: «Gjenta hver uke» overlever en remount', () => {
    const first = renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    walkToReadyStep();
    const toggle = () => screen.getByRole('switch', { name: /gjenta hver uke/i });
    fireEvent.click(toggle());
    expect(toggle()).toBeChecked();
    fireEvent(window, new Event('pagehide'));
    first.unmount();

    expect(readDraft()?.values.repeat_weekly).toBe(true);

    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    clickNext();
    clickNext();
    clickNext();
    clickNext();
    expectStep(5);
    expect(toggle()).toBeChecked();
  });

  it('B7b: et stegbytte flusher, så ingenting ligger igjen i debounce-vinduet', () => {
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    walkToReadyStep();

    fireEvent.change(screen.getByLabelText(/^navn på runden$/i), {
      target: { value: 'Lørdagsrunden' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^tilbake$/i }));

    expect(readDraft()?.values.name).toBe('Lørdagsrunden');
  });
});

// #1999 B4: navnefeltet i BasicsSection er skjult i veiviseren i dag
// (`showName={false}`), men GameForm rendrer det, og det er ÉN prop-verdi som
// står mellom oss og at feil-forklaringen i issue-teksten blir helt ekte.
// Feltet kaller bare `setName` og vet ingenting om noe flagg. Denne testen
// låser at det holder: `setName` markerer navnet som rørt av seg selv.
describe('BasicsSection — #1999 navnefeltet markerer navnet som rørt', () => {
  function Harness({ onState }: { onState: (touched: boolean) => void }) {
    const state = useGameFormState({
      players: EIGHT_PLAYERS.slice(0, 2),
      courses: COURSES,
    });
    onState(state.nameTouched);
    return <BasicsSection state={state} courses={COURSES} recentCourses={[]} teeOffNow="" showName />;
  }

  it('B4: å skrive i navnefeltet setter nameTouched', () => {
    let touched = false;
    render(<Harness onState={(t) => { touched = t; }} />);

    expect(touched).toBe(false);

    fireEvent.change(screen.getByLabelText(/^spillnavn$/i), {
      target: { value: 'Fredagsrunden' },
    });

    expect(touched).toBe(true);
  });
});

// #2282: steg 5 er «Klar?» med invitasjonskortet og sjekklista.
describe('GameWizard — #2282 «Klar?»-steget', () => {
  // jsdom sender ikke skjemaet ved Enter, så en sjekk på at publiser ikke
  // kalles ville vært grønn også uten vakten. Spørsmålet er om tastetrykket
  // avbrytes (fireEvent gir `false` når preventDefault ble kalt).
  it.each([
    ['navnefeltet', () => screen.getByLabelText(/^navn på runden$/i)],
    ['beløpsfeltet i et ark', () => {
      openSetting(/startkontingent/i);
      return screen.getByLabelText(/beløp per spiller/i);
    }],
  ])('Enter i %s avbrytes, så det publiserer ikke', (_label, field) => {
    renderWizard({ players: EIGHT_PLAYERS.slice(0, 2) });
    goToReadyStep();
    expect(fireEvent.keyDown(field(), { key: 'Enter' })).toBe(false);
  });

  it('Enter på en knapp i sjekklista avbrytes ikke', () => {
    renderWizard();
    goToReadyStep();
    const button = within(screen.getByTestId('ready-row-players')).getByRole('button');
    expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true);
  });

  it('ugyldig handicapandel gir rød Format-rad, og «Endre» åpner Handicap-arket med fokus i feltet', async () => {
    renderWizard({
      players: EIGHT_PLAYERS.slice(0, 2),
      initialValues: { game_mode: 'stableford', hcp_allowance_pct: '150' },
    });
    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    clickNext();
    expectStep(5);

    const formatRow = screen.getByTestId('ready-row-format');
    expect(formatRow).toHaveAttribute('data-status', 'block');
    expect(screen.queryByLabelText('Handicap-andel (%)')).toBeNull();

    fireEvent.click(within(formatRow).getByRole('button'));

    const field = await screen.findByLabelText('Handicap-andel (%)');
    expect(field).toHaveAttribute('id', 'hcp_allowance_pct__input');
    await waitFor(() => expect(field).toHaveFocus());
  });
});

// #2457: INNSTILLINGER på steg 5 er korte rader med verdien som er satt, og
// «Endre» åpner et ark med bare radens felt. Et lukket ark er ikke montert, så
// verdiene må leve i FormDataInputs (#1011) og overleve en feilet publisering
// (#1400).
describe('GameWizard — #2457 innstillinger som rader og ark', () => {
  function goToStablefordReady(publish?: (fd: FormData) => Promise<CreateGameResult>, draft?: (fd: FormData) => Promise<CreateGameResult>) {
    const utils = renderWizard({
      players: EIGHT_PLAYERS.slice(0, 2),
      createAndPublishAction: publish,
      createDraftAction: draft,
    });
    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    clickNext();
    expectStep(5);
    return utils;
  }

  function rowValue(key: string): string {
    return screen.getByTestId(`ready-setting-${key}`).textContent ?? '';
  }

  it('viser fire rader med verdien som er satt, og «Vis avanserte innstillinger» er borte', () => {
    goToStablefordReady();

    expect(screen.queryByText(/vis avanserte innstillinger/i)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rowValue('handicap')).toContain('Netto, 100 %');
    expect(rowValue('fee')).toContain('Ingen');
    expect(rowValue('duringRound')).toContain('Vis alt');
    expect(rowValue('sideAndPrizes')).toContain('Av');
    // Sjekklista står over INNSTILLINGER.
    expect(
      screen
        .getByTestId('ready-row-players')
        .compareDocumentPosition(screen.getByTestId('ready-settings')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('Format-raden nevner ikke prosenten; den står bare i Handicap-raden', () => {
    goToStablefordReady();
    expect(screen.getByTestId('ready-row-format')).not.toHaveTextContent('%');
    expect(screen.getByTestId('ready-row-format')).not.toHaveTextContent(/brutto/i);
  });

  it('hvert ark åpnes med «Endre» og viser bare radens felt', () => {
    goToStablefordReady();

    openSetting(/^handicap/i);
    expect(screen.getByRole('dialog', { name: 'Handicap' })).toBeInTheDocument();
    expect(screen.getByLabelText('Handicap-andel (%)')).toBeInTheDocument();
    expect(screen.queryByLabelText(/beløp per spiller/i)).toBeNull();
    closeSheet();

    openSetting(/startkontingent/i);
    expect(screen.getByRole('dialog', { name: 'Startkontingent' })).toBeInTheDocument();
    expect(screen.getByLabelText(/beløp per spiller/i)).toBeInTheDocument();
    expect(screen.queryByLabelText('Handicap-andel (%)')).toBeNull();
    closeSheet();

    openSetting(/under runden/i);
    expect(screen.getByRole('dialog', { name: 'Under runden' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /krev godkjenning/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /vis alt under runden/i })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /sideturnering/i })).toBeNull();
    closeSheet();

    openSetting(/sideturnering og premier/i);
    expect(screen.getByRole('dialog', { name: 'Sideturnering og premier' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /sideturnering/i })).toBeInTheDocument();
    // The switch's text is the artboard's, with «nærmest pinnen» like the rest
    // of the app (eier 31.10), and says nothing of when results show.
    expect(screen.getByText('Poeng for lengste drive og nærmest pinnen.')).toBeInTheDocument();
    expect(screen.queryByText(/vises etter at spillet er avsluttet/i)).toBeNull();
    expect(screen.queryByRole('switch', { name: /krev godkjenning/i })).toBeNull();
  });

  it.each([
    ['Ferdig', () => fireEvent.click(screen.getByRole('button', { name: 'Ferdig' }))],
    ['✕', () => fireEvent.click(screen.getByRole('button', { name: 'Lukk' }))],
    ['Esc', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['bakgrunnen', () => fireEvent.click(screen.getByTestId('bottom-sheet-backdrop'))],
  ])('%s lukker arket, og verdien står i raden', (_label, close) => {
    goToStablefordReady();
    openSetting(/startkontingent/i);
    fireEvent.change(screen.getByLabelText(/beløp per spiller/i), { target: { value: '200' } });

    close();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rowValue('fee')).toContain('200 kr');
  });

  it('verdier satt i arkene og lukket er med ved publisering', async () => {
    const publish = vi.fn(async (_fd: FormData): Promise<CreateGameResult> => ({ error: '' }));
    goToStablefordReady(publish);

    openSetting(/^handicap/i);
    fireEvent.change(screen.getByLabelText('Handicap-andel (%)'), { target: { value: '85' } });
    closeSheet();
    openSetting(/startkontingent/i);
    fireEvent.change(screen.getByLabelText(/beløp per spiller/i), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText(/vipps-nummer/i), { target: { value: '12345' } });
    closeSheet();
    openSetting(/under runden/i);
    fireEvent.click(screen.getByRole('radio', { name: /avslør på slutten/i }));
    fireEvent.click(screen.getByRole('switch', { name: /krev godkjenning/i }));
    closeSheet();
    openSetting(/sideturnering og premier/i);
    fireEvent.click(screen.getByRole('switch', { name: /sideturnering/i }));
    closeSheet();

    expect(rowValue('handicap')).toContain('Netto, 85 %');
    expect(rowValue('duringRound')).toContain('Avslør på slutten · Godkjenning fra flighten');
    expect(rowValue('sideAndPrizes')).toContain('På');

    fireEvent.click(screen.getByRole('button', { name: /publiser/i }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    const fd = publish.mock.calls[0][0];
    expect(fd.getAll('hcp_allowance_pct')).toEqual(['85']);
    expect(fd.getAll('entry_fee_kr')).toEqual(['200']);
    expect(fd.getAll('payment_link')).toEqual(['12345']);
    expect(fd.getAll('score_visibility')).toEqual(['reveal']);
    expect(fd.getAll('require_peer_approval')).toEqual(['on']);
    expect(fd.getAll('side_tournament_enabled')).toEqual(['true']);
  });

  it('en premie satt i arket og lukket er med ved publisering, og raden sier det', async () => {
    const publish = vi.fn(async (_fd: FormData): Promise<CreateGameResult> => ({ error: '' }));
    goToStablefordReady(publish);

    openSetting(/sideturnering og premier/i);
    fireEvent.click(screen.getByRole('switch', { name: /sideturnering/i }));
    // Premiebordet er lukket til du åpner det (#2457).
    expect(screen.queryByLabelText(/premie for 1\. plass/i)).toBeNull();
    fireEvent.click(screen.getByTestId('prizes-toggle'));
    fireEvent.change(screen.getByLabelText(/premie for 1\. plass/i), {
      target: { value: 'Middag for to' },
    });
    closeSheet();
    expect(screen.queryByLabelText(/premie for 1\. plass/i)).toBeNull();
    expect(rowValue('sideAndPrizes')).toContain('På · 1 premie');
    // Åpnes arket igjen, starter premiebordet åpent fordi det finnes en premie.
    openSetting(/sideturnering og premier/i);
    expect(screen.getByTestId('prizes-toggle')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText(/premie for 1\. plass/i)).toHaveValue('Middag for to');
    closeSheet();

    fireEvent.click(screen.getByRole('button', { name: /publiser/i }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    const sent = Array.from(publish.mock.calls[0][0].entries()).filter(([, v]) => v === 'Middag for to');
    expect(sent).toHaveLength(1);
    expect(sent[0][0]).toMatch(/prize/);
  });

  it('verdier satt i arkene og lukket er med ved «Lagre som utkast»', async () => {
    const draft = vi.fn(async (_fd: FormData): Promise<CreateGameResult> => ({ error: '' }));
    goToStablefordReady(undefined, draft);

    openSetting(/startkontingent/i);
    fireEvent.change(screen.getByLabelText(/beløp per spiller/i), { target: { value: '200' } });
    closeSheet();
    openSetting(/under runden/i);
    fireEvent.click(screen.getByRole('radio', { name: /avslør på slutten/i }));
    closeSheet();

    fireEvent.click(screen.getByRole('button', { name: /lagre som utkast/i }));
    await waitFor(() => expect(draft).toHaveBeenCalledTimes(1));
    const fd = draft.mock.calls[0][0];
    expect(fd.getAll('entry_fee_kr')).toEqual(['200']);
    expect(fd.getAll('score_visibility')).toEqual(['reveal']);
  });

  it('verdiene overlever en mislykket publisering', async () => {
    const failing = vi.fn(async (_fd: FormData): Promise<CreateGameResult> => ({ error: 'db_game' }));
    const { container } = goToStablefordReady(failing);

    openSetting(/startkontingent/i);
    fireEvent.change(screen.getByLabelText(/beløp per spiller/i), { target: { value: '200' } });
    closeSheet();
    openSetting(/under runden/i);
    fireEvent.click(screen.getByRole('switch', { name: /krev godkjenning/i }));
    closeSheet();

    fireEvent.click(screen.getByRole('button', { name: /publiser/i }));
    expect(await screen.findByTestId('wizard-submit-error')).toBeInTheDocument();

    expect(rowValue('fee')).toContain('200 kr');
    expect(rowValue('duringRound')).toContain('Godkjenning fra flighten');
    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('entry_fee_kr')).toEqual(['200']);
    expect(fd.getAll('require_peer_approval')).toEqual(['on']);
  });

  it('Enter i et felt i et ark publiserer ikke', () => {
    goToStablefordReady();
    openSetting(/startkontingent/i);
    expect(fireEvent.keyDown(screen.getByLabelText(/beløp per spiller/i), { key: 'Enter' })).toBe(false);
  });

  it('fokus går tilbake til «Endre»-raden når arket lukkes', () => {
    goToStablefordReady();
    const row = within(screen.getByTestId('ready-settings')).getByRole('button', {
      name: /startkontingent/i,
    });
    act(() => row.focus());
    fireEvent.click(row);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);

    closeSheet();

    expect(row).toHaveFocus();
  });
});

describe('GameWizard — klubb-turnering velger klubben først (#2439)', () => {
  const BYNESET: ClubOption = { id: 'club-1', name: 'Byneset Golfklubb', role: 'member' };
  const TRONDHEIM: ClubOption = { id: 'club-2', name: 'Trondheim GK', role: 'owner' };
  const MEMBERS = {
    'club-1': ['u0', 'u1', 'u2'],
    'club-2': ['u0', 'u3'],
  };

  // The klubb list has no player count, so Stableford is a plain row (named
  // «Stableford»), not the big recommended card the kompis tests click.
  const STABLEFORD_ROW = /^stableford$/i;

  function pickKlubbIntent() {
    fireEvent.click(screen.getByRole('button', { name: /klubb-turnering/i }));
  }

  function hiddenGroupId(): string | null {
    return (document.querySelector('input[type="hidden"][name="group_id"]') as HTMLInputElement | null)
      ?.value ?? null;
  }

  it('én klubb: kortet står valgt fra start, over formatlista, og «Neste» slipper gjennom', () => {
    renderWizard({ isAdmin: true, clubs: [BYNESET], clubMemberIdsByClub: MEMBERS });

    pickKlubbIntent();
    expectStep(2);

    const clubGroup = screen.getByRole('group', { name: /hvilken klubb\?/i });
    const card = within(clubGroup).getByRole('radio', { name: /byneset golfklubb/i });
    expect(card).toBeChecked();
    expect(within(clubGroup).getByText('3 medlemmer')).toBeInTheDocument();
    expect(screen.queryByText(/ingen klubb/i)).not.toBeInTheDocument();
    expect(hiddenGroupId()).toBe('club-1');

    // Klubbdelen står over formatlista.
    const formatCard = screen.getByRole('radio', { name: STABLEFORD_ROW });
    expect(
      clubGroup.compareDocumentPosition(formatCard) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: STABLEFORD_ROW }));
    expect(screen.getByRole('button', { name: /^neste$/i })).toBeEnabled();
    clickNext();
    expectStep(3);
  });

  it('to klubber: ingen er valgt, og «Neste» venter på et klubbkort', () => {
    renderWizard({
      isAdmin: true,
      clubs: [BYNESET, TRONDHEIM],
      clubMemberIdsByClub: MEMBERS,
    });

    pickKlubbIntent();
    const clubGroup = screen.getByRole('group', { name: /hvilken klubb\?/i });
    const radios = within(clubGroup).getAllByRole('radio');
    expect(radios).toHaveLength(2);
    radios.forEach((r) => expect(r).not.toBeChecked());
    // Rollen din står foran antallet der du styrer klubben.
    expect(within(clubGroup).getByText('Eier · 2 medlemmer')).toBeInTheDocument();
    expect(hiddenGroupId()).toBe('');

    fireEvent.click(screen.getByRole('radio', { name: STABLEFORD_ROW }));
    expect(screen.getByRole('button', { name: /^neste$/i })).toBeDisabled();
    expect(screen.getByText('Velg klubben først')).toBeInTheDocument();

    fireEvent.click(within(clubGroup).getByRole('radio', { name: /trondheim gk/i }));
    expect(hiddenGroupId()).toBe('club-2');
    expect(screen.getByRole('button', { name: /^neste$/i })).toBeEnabled();
    expect(screen.queryByText('Velg klubben først')).not.toBeInTheDocument();
  });

  it('uten gyldig klubb vises ikke «Klubb-turnering» på steg 1, heller ikke for admin', () => {
    renderWizard({ isAdmin: true, clubs: [] });

    expectStep(1);
    expect(
      screen.queryByRole('button', { name: /klubb-turnering/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /kompis-runde/i })).toBeInTheDocument();
  });

  it('kompis-runden har ingen klubbdel på steg 2', () => {
    renderWizard({ isAdmin: true, clubs: [BYNESET], clubMemberIdsByClub: MEMBERS });

    pickKompisIntent();
    expectStep(2);
    expect(screen.queryByRole('group', { name: /hvilken klubb\?/i })).not.toBeInTheDocument();
    expect(hiddenGroupId()).toBe('');
  });
});

describe('GameWizard — klubb-turnering uten spillere (#2433)', () => {
  const BYNESET: ClubOption = { id: 'club-1', name: 'Byneset Golfklubb', role: 'member' };
  const MEMBERS = { 'club-1': ['u0', 'u1', 'u2'] };
  const CLUB_HINT = /du kan også la lista stå tom\. medlemmene i klubben kan melde seg på selv\./i;
  const OLD_HINT = /du bestemmer på neste steg/i;

  /** Klubb-turnering in the one club, `format` picked, course/tee/tee-off set, on step 4. */
  function goToClubStep4(format: RegExp) {
    renderWizard({ isAdmin: true, clubs: [BYNESET], clubMemberIdsByClub: MEMBERS });
    fireEvent.click(screen.getByRole('button', { name: /klubb-turnering/i }));
    fireEvent.click(screen.getByRole('radio', { name: format }));
    clickNext(); // → steg 3
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext(); // → steg 4
    expectStep(4);
  }

  it('tom liste: klubb-hintet står, og «Neste» er aktiv', () => {
    goToClubStep4(/^stableford$/i);

    expect(screen.getByText(CLUB_HINT)).toBeInTheDocument();
    expect(screen.queryByText(OLD_HINT)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^neste: klar\?$/i })).toBeEnabled();
  });

  it('ingen valgkort, og tittelen er fortsatt «Hvem skal spille?» (#2447)', () => {
    goToClubStep4(/^stableford$/i);

    expect(screen.getByRole('heading', { name: /^hvem skal spille\?$/i })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: /hvordan får dere spillere/i })).toBeNull();
    expect(screen.queryByRole('radio', { name: /jeg velger dem nå/i })).toBeNull();
  });

  it('Texas med én spiller: «Neste» på lag-skjermen er aktiv', () => {
    goToClubStep4(/^texas scramble$/i);

    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('button', { name: /^neste: lagene$/i }));
    expect(screen.getByRole('button', { name: /^neste$/i })).toBeEnabled();
  });

  it('best ball med én spiller: foten sier «Neste: Klar?», og den er aktiv', () => {
    goToClubStep4(/^best ball$/i);

    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    expect(screen.queryByRole('button', { name: /^neste: lagene$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^neste: klar\?$/i })).toBeEnabled();
  });

  it('påmeldingstype «Lag» og tom liste: ingen hint over velgeren', () => {
    goToClubStep4(/^texas scramble$/i);
    // #2457: «Hva melder man på?» står på steg 4.
    fireEvent.click(screen.getByRole('radio', { name: /^lag$/i }));

    expect(screen.queryByText(CLUB_HINT)).not.toBeInTheDocument();
    expect(screen.queryByText(OLD_HINT)).not.toBeInTheDocument();
  });
});

// #2459: utkastet lagres av seg selv i localStorage, per bruker, og bærer
// lenken «Fortsett» åpner. Merket «Lagret som utkast» står bare når siste
// skriving gikk.
describe('GameWizard — #2459 autolagring', () => {
  const KEY = wizardDraftStorageKey(USER_ID, '/');

  function readEnvelope() {
    const raw = window.localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  }

  function flush() {
    fireEvent(window, new Event('pagehide'));
  }

  it('viser ikke merket når veiviseren bare åpnes, og skriver ingenting', async () => {
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    await new Promise((r) => setTimeout(r, 600));

    expect(screen.queryByTestId('wizard-draft-saved')).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it('viser «Lagret som utkast» etter første endring', async () => {
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    pickKompisIntent();

    expect(await screen.findByTestId('wizard-draft-saved')).toHaveTextContent(
      'Lagret som utkast',
    );
  });

  it('viser ikke merket når lagringen feiler (privat modus, full kvote)', async () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    try {
      renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
      pickKompisIntent();
      flush();
      await new Promise((r) => setTimeout(r, 600));

      expect(screen.queryByTestId('wizard-draft-saved')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it('skriver ingenting uten bruker-id, og viser ikke merket', async () => {
    renderWizard({ players: EIGHT_PLAYERS.slice(0, 2) });
    pickKompisIntent();
    flush();
    await new Promise((r) => setTimeout(r, 600));

    expect(window.localStorage.length).toBe(0);
    expect(screen.queryByTestId('wizard-draft-saved')).toBeNull();
  });

  it('kaller ingen server-action når utkastet lagres', async () => {
    const createDraftAction = vi.fn(NO_OP);
    const createAndPublishAction = vi.fn(NO_OP);
    renderWizard({
      currentUserId: USER_ID,
      players: EIGHT_PLAYERS.slice(0, 2),
      createDraftAction,
      createAndPublishAction,
    });
    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    chooseCourse('course-1');
    flush();
    await screen.findByTestId('wizard-draft-saved');

    expect(readEnvelope()).not.toBeNull();
    expect(createDraftAction).not.toHaveBeenCalled();
    expect(createAndPublishAction).not.toHaveBeenCalled();
  });

  it('lagrer lenken og oppsummeringen «Fortsett» og Hjem-kortet trenger', () => {
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    chooseCourse('course-1');
    flush();

    const { resume } = readEnvelope();
    expect(resume.summary).toMatchObject({
      step: 3,
      courseName: 'Stiklestad GK',
      title: null,
    });
    expect(resume.summary.formatLabel).toEqual(expect.any(String));
    expect(resume.href).toBe('/?step=3');
  });

  it('merker at steg 4 åpner på «Hvordan får dere spillere?» (#2447), men ikke på lag-skjermen eller andre steg', () => {
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    pickKompisIntent();
    pickStablefordFormat();
    clickNext();
    chooseCourse('course-1');
    flush();
    expect(readEnvelope().resume.summary.sourceScreen).toBe(false);

    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    flush();
    const summary = readEnvelope().resume.summary;
    expect(summary.step).toBe(4);
    expect(summary.sourceScreen).toBe(true);
  });

  it('et stegbytte alene gir en ny skriving med det nye steget', () => {
    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    pickKompisIntent();
    pickStablefordFormat();
    flush();
    expect(readEnvelope().resume.summary.step).toBe(2);

    clickNext();
    flush();
    expect(readEnvelope().resume.summary.step).toBe(3);
  });

  it('cup-grenen skriver aldri et utkast og viser ikke merket', async () => {
    renderWizard({ currentUserId: USER_ID });
    fireEvent.click(screen.getByRole('button', { name: /^cup$/i }));
    flush();
    await new Promise((r) => setTimeout(r, 600));

    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(screen.queryByTestId('wizard-draft-saved')).toBeNull();
  });

  it('bruker B får ikke bruker A sitt utkast, selv uten utlogging', () => {
    saveWizardDraft(
      wizardDraftStorageKey('user-a', '/'),
      {
        intent: 'kompis',
        expectedPlayerCount: 4,
        nameTouched: false,
        values: { game_mode: 'stableford', course_id: 'course-1' },
      },
      wizardDraftContext({}),
    );
    renderWizard({ currentUserId: 'user-b', players: EIGHT_PLAYERS.slice(0, 2) });

    expectStep(1);
  });
});

// #2459 kriterium 7, fra ende til ende: å trykke på en arrangementstype sender
// veiviseren rett til steg 2, så utkastet lagres på steg 2 uten format. Det skal
// ikke bli et «Fortsett der du slapp»-kort på Hjem før et format er valgt.
describe('GameWizard → Hjem-kortet — #2459 steg 1 alene gir ikke kort', () => {
  it('bare arrangementstype: ingen kort. Med format: kort.', async () => {
    const { unmount } = renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    pickKompisIntent();
    fireEvent(window, new Event('pagehide'));

    const only = listWizardDrafts(USER_ID);
    expect(only).toHaveLength(1);
    expect(only[0].resume.summary).toMatchObject({ step: 2, formatLabel: null });
    unmount();

    const { unmount: unmountCard } = render(<ResumeDraftCard userId={USER_ID} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('resume-draft-card')).toBeNull();
    unmountCard();

    renderWizard({ currentUserId: USER_ID, players: EIGHT_PLAYERS.slice(0, 2) });
    // The router stub keeps no step in the address, so the new mount opens on step 1.
    pickKompisIntent();
    pickStablefordFormat();
    fireEvent(window, new Event('pagehide'));
    render(<ResumeDraftCard userId={USER_ID} />);
    expect(await screen.findByTestId('resume-draft-card')).toBeInTheDocument();
  });
});

// #3199: an address that was typed, but not added, went away without a word
// when the organiser moved on. Same rule as the app's (`settleTypedInviteEmail`).
describe('GameWizard: an address left in the e-mail field (#3199)', () => {
  const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'E-post' });
  const emailCard = () => screen.getByRole('button', { name: 'E-post' });
  const guestCard = () => screen.getByRole('button', { name: 'Gjest' });
  const type = (value: string) => fireEvent.change(field(), { target: { value } });
  const removeButton = (email: string) =>
    screen.queryByRole('button', { name: `Fjern ${email} fra invitasjonene` });
  const INVALID = 'Det ser ikke ut som en e-postadresse. Rett den, eller tøm feltet.';

  function openStep4() {
    renderWizard();
    goToStep4();
    fireEvent.click(emailCard());
  }

  it('a valid one is added, and «Klar?» says an invitation goes out', () => {
    renderWizard({
      initialValues: {
        game_mode: 'stableford',
        players: ['u0', 'u1'].map((user_id) => ({ user_id, team_number: null, flight_number: null })),
      },
    });
    pickKompisIntent();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(emailCard());
    type(' Kari@example.test ');
    clickNext();
    expectStep(5);
    expect(new FormData(document.querySelector('form')!).getAll('invite_email')).toEqual(['kari@example.test']);
    expect(screen.getByTestId('ready-row-players')).toHaveTextContent('1 får invitasjon på e-post når du publiserer');
  });

  it('an invalid one stops the step with the reason at the field', () => {
    openStep4();
    type('kari');
    clickNext();
    expectStep(4);
    expect(field()).toHaveAccessibleDescription(INVALID);
    expect(document.activeElement).toBe(field());

    type('kari@example.test');
    expect(screen.queryByText(INVALID)).toBeNull();
    clickNext();
    expectStep(5);
  });

  it('an emptied field stops nothing', () => {
    openStep4();
    type('kari');
    clickNext();
    type('');
    clickNext();
    expectStep(5);
    expect(screen.getByTestId('ready-row-players')).not.toHaveTextContent('e-post');
  });

  it('«+ Gjest» takes the field’s place under the same rule', () => {
    openStep4();
    type('kari');
    fireEvent.click(guestCard());
    expect(field()).toHaveAccessibleDescription(INVALID);
    expect(guestCard()).toHaveAttribute('aria-expanded', 'false');

    type('kari@example.test');
    fireEvent.click(guestCard());
    expect(guestCard()).toHaveAttribute('aria-expanded', 'true');
    expect(removeButton('kari@example.test')).toBeInTheDocument();
  });

  it('closing the field yourself throws away what stood there', () => {
    openStep4();
    type('kari');
    fireEvent.click(emailCard());
    clickNext();
    expectStep(5);
  });

  it('a step back keeps what was typed', () => {
    openStep4();
    type('kari');
    fireEvent.click(screen.getByRole('button', { name: /tilbake/i }));
    expectStep(3);
    clickNext();
    expect(field()).toHaveValue('kari');
  });

  it('no room left: the step stops and says so', () => {
    renderWizard({ initialValues: { game_mode: 'singles_matchplay' } });
    pickKompisIntent();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(emailCard());
    for (const email of ['kari@example.test', 'nina@example.test']) {
      type(email);
      fireEvent.click(screen.getByRole('button', { name: 'Legg til' }));
    }
    type('ola@example.test');
    clickNext();
    expectStep(4);
    expect(field()).toHaveAccessibleDescription('Det er ikke plass til flere. Tøm feltet for å gå videre.');
  });

  it('«Klar?» counts only the addresses there is room for', () => {
    renderWizard({
      initialValues: {
        game_mode: 'wolf',
        players: ['u0', 'u1', 'u2'].map((user_id) => ({ user_id, team_number: null, flight_number: null })),
      },
    });
    pickKompisIntent();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(emailCard());
    for (const email of ['kari@example.test', 'nina@example.test']) {
      type(email);
      fireEvent.click(screen.getByRole('button', { name: 'Legg til' }));
    }
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 4/i }));
    clickNext();
    expect(screen.getByTestId('ready-row-players')).toHaveTextContent('1 får invitasjon på e-post når du publiserer');
  });

  it('a cup match has no such field, and the step goes on as before', () => {
    renderWizard({
      initialIntent: 'kompis',
      initialValues: {
        tournament_id: 'cup-1',
        game_mode: 'singles_matchplay',
        lock_game_mode: true,
        players: [
          { user_id: 'u0', team_number: 1, flight_number: null },
          { user_id: 'u1', team_number: 2, flight_number: null },
        ],
      },
    });
    clickNext();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    expectStep(4);
    expect(screen.queryByRole('button', { name: 'E-post' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Neste: sidene' }));
    clickNext();
    expectStep(5);
    expect(screen.getByTestId('ready-row-players')).not.toHaveTextContent('e-post');
  });
});

// #3174: the rule is `guestOnlyGroups`, tested there. Here the row on step 5 is locked to it.
describe('GameWizard: a flight or a team with only guests', () => {
  const PLAYERS = EIGHT_PLAYERS.slice(0, 6).map((p, i) => ({ ...p, isGuest: i >= 4 }));

  it('best ball: the players row is amber and says which flight, and the round can be published', () => {
    renderWizard({
      players: PLAYERS,
      initialValues: {
        game_mode: 'best_ball',
        players: PLAYERS.map((p, i) => {
          const team = Math.floor(i / 2) + 1;
          return { user_id: p.id, team_number: team, flight_number: Math.ceil(team / 2) };
        }),
      },
    });
    pickKompisIntent();
    clickNext();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(FUTURE_TEE_OFF);
    clickNext();
    fireEvent.click(screen.getByRole('button', { name: /^neste: lagene$/i }));
    clickNext();
    expectStep(5);

    const row = screen.getByTestId('ready-row-players');
    expect(row).toHaveAttribute('data-status', 'warn');
    expect(row).toHaveTextContent('Flight 2 har bare gjester. Ingen kan føre slag for dem. Flytt noen med konto dit.');
    expect(screen.getByRole('button', { name: /publiser og del/i })).toBeEnabled();
  });
});

describe('GameWizard: «+ Gjest» (#3174)', () => {
  const ANNA: EarlierGuest = { id: 'anna', name: 'Anna', hcpIndex: 24.6, tee: 'D' };
  const BO: EarlierGuest = { id: 'bo', name: 'Bo', hcpIndex: -2, tee: 'M' };
  const STOP = 'Trykk «Legg til gjest» først, eller tøm feltene.';
  const guestCard = () => screen.getByRole('button', { name: 'Gjest' });
  const emailCard = () => screen.getByRole('button', { name: 'E-post' });
  const nameField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Navn' });
  const hcpField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Handicap' });
  const type = (field: HTMLInputElement, value: string) => fireEvent.change(field, { target: { value } });
  const pill = (name: string) => screen.queryByRole('button', { name });
  const ANNA_PILL = 'Anna, handicap 24,6';
  const BO_PILL = 'Bo, handicap +2,0';

  beforeEach(() => {
    createGuestForWizard.mockReset();
    createGuestForWizard.mockImplementation(async (fd: FormData) => ({
      ok: true,
      player: { ...makePlayer(String(fd.get('guest_id') || 'new-guest'), String(fd.get('guest_name'))), isGuest: true },
      tee: fd.get('guest_tee'),
    }));
  });

  function openGuestForm(props: Parameters<typeof renderWizard>[0] = {}) {
    renderWizard(props);
    goToStep4();
    fireEvent.click(guestCard());
  }
  const add = async () => {
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Legg til gjest' })));
  };

  it('a guest from before fills the fields, is used again, and the form waits for the next', async () => {
    openGuestForm({ earlierGuests: [ANNA, BO] });
    fireEvent.click(pill(ANNA_PILL)!);
    expect(nameField()).toHaveValue('Anna');
    expect(hcpField()).toHaveValue('24,6');
    expect(screen.getByRole('radio', { name: 'Dame' })).toHaveAttribute('aria-checked', 'true');
    expect(pill(ANNA_PILL)).toHaveAttribute('aria-pressed', 'true');

    await add();
    const sent = createGuestForWizard.mock.calls[0]![0] as FormData;
    expect(Object.fromEntries(sent)).toEqual({ guest_id: 'anna', guest_name: 'Anna', guest_hcp: '24,6', guest_tee: 'D' });
    expect(nameField()).toHaveValue('');
    expect(pill(ANNA_PILL)).toBeNull();
    expect(document.activeElement).toBe(pill(BO_PILL));

    fireEvent.click(pill(BO_PILL)!);
    expect(hcpField()).toHaveValue('+2,0');
    await add();
    expect(guestCard()).toHaveAttribute('aria-expanded', 'false');
  });

  it('a second guest with the same name: the form asks for a last name, and adds the guest anyway', async () => {
    openGuestForm();
    type(nameField(), 'Ola');
    type(hcpField(), '12');
    const HINT = 'Det er alt en Ola her. Legg til etternavn, så ser dere forskjell.';
    expect(screen.queryByText(HINT)).toBeNull();
    await add();
    fireEvent.click(guestCard());
    type(nameField(), 'Ola');
    type(hcpField(), '20');
    expect(screen.getByText(HINT)).toBeInTheDocument();
    await add();
    expect(createGuestForWizard).toHaveBeenCalledTimes(2);
  });

  it('a changed handicap is a new guest', async () => {
    openGuestForm({ earlierGuests: [ANNA] });
    fireEvent.click(pill(ANNA_PILL)!);
    type(hcpField(), '23,1');
    expect(pill(ANNA_PILL)).toHaveAttribute('aria-pressed', 'false');
    await add();
    expect((createGuestForWizard.mock.calls[0]![0] as FormData).has('guest_id')).toBe(false);
  });

  // The tee has no junior rating.
  it('a changed handicap keeps the guest\'s own category', async () => {
    const JO: EarlierGuest = { id: 'jo', name: 'Jo', hcpIndex: 30, tee: 'J' };
    openGuestForm({ earlierGuests: [JO] });
    const JO_PILL = 'Jo, handicap 30,0';
    fireEvent.click(pill(JO_PILL)!);
    type(hcpField(), '28');
    expect(screen.getByRole('radio', { name: 'Herre' })).toHaveAttribute('aria-checked', 'true');
    await add();
    expect((createGuestForWizard.mock.calls[0]![0] as FormData).get('guest_tee')).toBe('J');
  });

  it('a guest who is typed and not added stops «Neste» with the reason at the field', async () => {
    openGuestForm();
    expect(screen.queryByText('Gjester fra før')).toBeNull();
    type(nameField(), 'Anna');
    clickNext();
    expectStep(4);
    expect(hcpField()).toHaveAccessibleDescription(STOP);
    expect(document.activeElement).toBe(hcpField());

    type(nameField(), '');
    expect(screen.queryByText(STOP)).toBeNull();
    clickNext();
    expectStep(5);
  });

  it('«E-post» stops the same way, and opens once the guest is added', async () => {
    openGuestForm();
    type(hcpField(), '12');
    fireEvent.click(emailCard());
    expect(nameField()).toHaveAccessibleDescription(STOP);
    expect(emailCard()).toHaveAttribute('aria-expanded', 'false');

    type(nameField(), 'Anna');
    await add();
    expect(screen.queryByText(STOP)).toBeNull();
    fireEvent.click(emailCard());
    expect(emailCard()).toHaveAttribute('aria-expanded', 'true');
  });

  it('closing the form yourself throws away what stood there, a step back keeps it', () => {
    openGuestForm();
    type(nameField(), 'Anna');
    fireEvent.click(screen.getByRole('button', { name: /tilbake/i }));
    expectStep(3);
    clickNext();
    expect(nameField()).toHaveValue('Anna');
    fireEvent.click(guestCard());
    clickNext();
    expectStep(5);
  });

  it('the answer is on its way: a step back and forward does not wake the button, and «Neste» waits', async () => {
    let answer: (v: unknown) => void = () => {};
    createGuestForWizard.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    openGuestForm();
    type(nameField(), 'Anna');
    type(hcpField(), '12');
    await add();
    const adding = () => screen.getByRole('button', { name: 'Legger til …' });
    expect(adding()).toBeDisabled();
    expect(screen.getByTestId('wizard-next')).toBeDisabled();
    fireEvent.click(emailCard());
    expect(emailCard()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(STOP)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /tilbake/i }));
    expectStep(3);
    clickNext();
    expect(adding()).toBeDisabled();

    await act(async () =>
      answer({ ok: true, player: { ...makePlayer('new-guest', 'Anna'), isGuest: true }, tee: 'M' }),
    );
    expect(createGuestForWizard).toHaveBeenCalledTimes(1);
    expect(nameField()).toHaveValue('');
    expect(screen.getByRole('checkbox', { name: /^Anna/ })).toBeChecked();
    expect(screen.queryByText(STOP)).toBeNull();
  });

  it('a refusal that comes while you are a step back stands by the form', async () => {
    let answer: (v: unknown) => void = () => {};
    createGuestForWizard.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    openGuestForm();
    type(nameField(), 'Anna');
    type(hcpField(), '12');
    await add();
    fireEvent.click(screen.getByRole('button', { name: /tilbake/i }));
    await act(async () => answer({ ok: false, error: 'guest_auth_create_failed' }));
    clickNext();
    expect(screen.getByRole('alert')).toHaveTextContent('Klarte ikke å opprette gjesten. Prøv igjen.');
    expect(nameField()).toHaveValue('Anna');
  });
});

describe('GameWizard — Byttelag (#3209)', () => {
  it('sender oppsettet uendret videre, som i en revansje', () => {
    const { container } = renderWizard({
      initialValues: { game_mode: 'mixed_round', mixed_round_setup: JSON.stringify(MIXED_ROUND_SETUP) },
    });
    const sent = new FormData(container.querySelector('form')!).get('mixed_round_setup');
    expect(JSON.parse(String(sent))).toEqual(MIXED_ROUND_SETUP);
  });
});
