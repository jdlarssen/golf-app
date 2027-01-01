// native/app/src/components/create/webLinks.test.tsx
// Native #1891: veiviserens fire blindveier har fått en vei ut.
//
// **Én fil for fire komponenter, med vilje.** Dette er ikke fire uavhengige
// render-tester — det er ÉN strukturell kontrakt (`docs/test-discipline.md`,
// Type B-mønsteret: strukturelle kontrakter bor i én delt fil): står det
// «på nettsiden» i veiviseren, skal det stå en knapp under. Kartleggingen i
// #1891 fant ti slike setninger i appen; fire av dem er her, og en spredt
// assertion per steg-fil ville gjort det umulig å se om noen manglet.
//
// Testene rendrer steg-komponentene DIREKTE og ikke gjennom `CreateGame`.
// Tilstandene som utløser tekstene — tom formatkatalog, tomt kandidatsett, en
// bane uten aktive teer, et format appen ikke kan opprette — krever hver sin
// spesielle backend-respons, og å drive veiviseren dit ville testet
// veiviserens navigasjon om igjen (den er dekket i `CreateGame.test.tsx`).
//
// Selve knappen — underteksten, at trykket åpner riktig URL, den ærlige
// feilen uten env — er dekket i `components/WebLinkButton.test.tsx` og
// gjentas ikke her. Her spørres det bare: står den der?
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { render, screen } from '@testing-library/react-native';
import { CourseStep } from './CourseStep';
import { FormatStep } from './FormatStep';
import { EMPTY_TYPED_EMAIL } from '../../test/typedEmailStub';
import { EMPTY_TYPED_GUEST } from '../../test/typedGuestStub';
import { PlayersStep } from './PlayersStep';
import { SummaryStep } from './SummaryStep';

// Steg-filene drar med seg datalags-moduler for typene og de faste notene
// sine, og de kobler på Supabase-klienten ved import. Ingen av testene her
// leser noe fra basen.
jest.mock('../../supabase', () => require('../../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());

describe('veiviserens lenkeknapper (#1891)', () => {
  it('gir en vei videre når ingen formater er slått på', async () => {
    // Katalogen er tom, ikke feilet: appen kan ikke opprette noe som helst, og
    // uten knapp sto arrangøren i steg 1 uten neste trykk.
    await render(
      <FormatStep
        entries={[]}
        failed={false}
        selected={null}
        onSelect={jest.fn()}
        onRetry={jest.fn()}
        playerCount={4}
        onPlayerCount={jest.fn()}
        teamSize={1}
        setup={null}
      />,
    );

    expect(screen.getByTestId('create-format-empty')).toBeTruthy();
    expect(screen.getByTestId('create-format-empty-link')).toBeTruthy();
  });

  it('gir en vei videre når det ikke finnes medspillere å velge', async () => {
    // #3097: veien videre er i appen nå. «+ Gjest» og «E-post» står under
    // lista, og lenken til nettsidens veiviser er borte.
    await render(
      <PlayersStep
        candidates={[]}
        failed={false}
        meId="me"
        selfPending={false}
        mode="stableford"
        players={[]}
        teamLayout={null}
        teeAvailability={{ M: true, D: true, J: true }}
        onToggle={jest.fn()}
        self={null}
        teePerPlayer={false}
        lastPlayed={new Map()}
        onTee={jest.fn()}
        onRetry={jest.fn()}
        guests={[]}
        inviteEmails={[]}
        onAddGuest={jest.fn()}
        typedEmail={EMPTY_TYPED_EMAIL}
        typedGuest={EMPTY_TYPED_GUEST}
        onRemoveEmail={jest.fn()}
      />,
    );

    expect(screen.getByTestId('create-players-empty')).toBeTruthy();
    expect(screen.getByTestId('create-guest-card')).toBeTruthy();
    expect(screen.getByTestId('create-email-card')).toBeTruthy();
    expect(screen.queryByTestId('create-players-empty-link')).toBeNull();
  });

  it('gir en vei videre når banen mangler aktive teer — men bare til den som slipper inn', async () => {
    const props = {
      courses: [{ id: 'course-1', name: 'Testbanen', tees: [] }],
      failed: false,
      courseId: 'course-1',
      teeBoxId: null,
      teeOff: new Date('2026-09-02T12:00:00.000Z'),
      onCourse: jest.fn(),
      onTee: jest.fn(),
      onTeeOff: jest.fn(),
      onRetry: jest.fn(),
      onCreateCourse: jest.fn(),
    };

    const { rerender } = await render(<CourseStep {...props} isAdmin />);

    expect(screen.getByTestId('create-tee-none')).toBeTruthy();
    expect(screen.getByTestId('create-tee-none-link')).toBeTruthy();

    // Og INGEN knapp for alle andre (#1934): tee-editoren er admin-only
    // (`requireAdmin` sender resten hjem), så knappen var en blindvei. Noten
    // står igjen, med en beskjed om hva som faktisk må skje.
    await rerender(<CourseStep {...props} isAdmin={false} />);
    expect(screen.getByTestId('create-tee-none')).toBeTruthy();
    expect(screen.queryByTestId('create-tee-none-link')).toBeNull();
  });

  it('gir en vei videre når formatet ikke kan opprettes i appen — og bare da', async () => {
    const props = {
      name: 'Torsdagsrunden',
      onName: jest.fn(),
      publishText: 'Publiser — Stableford',
      checklist: [],
      settings: [],
      busy: false,
      canPublish: true,
      onPublish: jest.fn(),
    };

    const { rerender } = await render(
      <SummaryStep
        {...props}
        error="Dette formatet opprettes på nettsiden ennå."
        errorAction="web"
      />,
    );
    expect(screen.getByTestId('create-error-link')).toBeTruthy();

    // Og INGEN knapp for de andre feilene: «lagene er ikke jevne» løses her i
    // appen, og en knapp til nettsiden ville sendt arrangøren bort fra svaret.
    await rerender(
      <SummaryStep {...props} error="Lagene er ikke jevne." errorAction={null} />,
    );
    expect(screen.getByTestId('create-error')).toBeTruthy();
    expect(screen.queryByTestId('create-error-link')).toBeNull();

    // #1979 og #2441: profilknappen hører til merknaden om din egen profil, og
    // nettlenken til feilen. De er uavhengige: hver vises av sin egen grunn, og
    // den ene tar ikke plassen til den andre.
    await rerender(
      <SummaryStep
        {...props}
        selfPending
        error="Dette formatet opprettes på nettsiden ennå."
        errorAction="web"
        onEditProfile={jest.fn()}
      />,
    );
    expect(screen.getByTestId('create-warning-profile')).toBeTruthy();
    expect(screen.getByTestId('create-error-link')).toBeTruthy();

    // Uten merknaden står bare nettlenken.
    await rerender(
      <SummaryStep
        {...props}
        error="Dette formatet opprettes på nettsiden ennå."
        errorAction="web"
        onEditProfile={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('create-warning-profile')).toBeNull();
    expect(screen.getByTestId('create-error-link')).toBeTruthy();

    // Uten feilen står bare profilknappen.
    await rerender(
      <SummaryStep
        {...props}
        selfPending
        error={null}
        onEditProfile={jest.fn()}
      />,
    );
    expect(screen.getByTestId('create-warning-profile')).toBeTruthy();
    expect(screen.queryByTestId('create-error-link')).toBeNull();
  });
});
