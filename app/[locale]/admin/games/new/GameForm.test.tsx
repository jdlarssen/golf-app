import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { GameForm, type CourseOption, type PlayerOption } from './GameForm';
import { parsePrizesFromFormData } from '@/lib/games/gamePayload';
import { buildEditFormInitialValues, type EditGameRow } from '@/lib/games/editGameInitialValues';
import { setTeeOff } from '@/tests/courseAndTimeDriver';

// Pre-refactor regresjons-net for GameForm. Disse testene fanger dagens
// players-first-flow + best-ball-grid-default slik at vi vet om
// senere refaktorering (epic #41 fase 4) brekker eksisterende oppførsel.

// #928: tee-off 7 days out so the past-tee-off guard never rejects these
// fixtures. Computed relative to now so it can't go stale like a hard-coded date.
const FUTURE_TEE_OFF = (() => {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
})();

const COURSES: CourseOption[] = [
  {
    id: 'course-1',
    name: 'Stiklestad GK',
    tee_boxes: [
      { id: 'tee-1', name: 'Gul', has_mens: true, has_ladies: true, has_juniors: false },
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

// #1379: create-actionene returnerer et resultat i stedet for å redirecte
// ved feil. `{ error: '' }` er «alt gikk bra»-formen.
const NO_OP = async () => ({ error: '' }) as const;

// #2456: team and side cards are filled by tapping. A player's tile is a
// button named after the player; «Flytt <navn> til lag N» is the dashed target.
function tapPlayer(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}
function placeOnTeam(name: string, team: number) {
  tapPlayer(name);
  fireEvent.click(screen.getByRole('button', { name: `Flytt ${name} til lag ${team}` }));
}
function placeOnSide(name: string, side: number) {
  tapPlayer(name);
  fireEvent.click(screen.getByRole('button', { name: `Flytt ${name} til side ${side}` }));
}

describe('GameForm — baseline (pre-fase-4)', () => {
  it('rendrer spillere-seksjonen med spiller-checkbox-liste når availablePlayers har spillere', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    // #909: seksjonen ligger nå i et Disclosure-panel; tittelen «Spillere» er
    // panel-tittel (span), ikke lenger en heading. Bekreft at panelet rendres.
    expect(screen.getByText('Spillere')).toBeInTheDocument();

    // Alle 8 spillere skal vises som checkbox-rader (i et lukket panel beholder
    // jsdom innholdet spørrbart).
    for (const player of EIGHT_PLAYERS) {
      expect(
        screen.getByRole('checkbox', { name: new RegExp(player.name!, 'i') }),
      ).toBeInTheDocument();
    }
  });

  it('viser tomt-tilstand når ingen spillere er registrert', () => {
    render(
      <GameForm
        courses={COURSES}
        players={[]}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    expect(screen.getByText(/ingen registrerte spillere/i)).toBeInTheDocument();
  });

  it('viser lag-tilordnings-grid (4 lag) når 8 spillere er valgt i best-ball-modus (default)', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    // Velg alle 8 spillere. Etter fase 4 fordeles de ikke automatisk
    // lengre, men selve lag-tilordnings-seksjons-headingen vises når
    // eightSelected blir true og modus = best-ball-netto (default).
    for (const player of EIGHT_PLAYERS) {
      fireEvent.click(
        screen.getByRole('checkbox', { name: new RegExp(player.name!, 'i') }),
      );
    }

    expect(
      screen.getByRole('heading', { name: /lag/i }),
    ).toBeInTheDocument();
  });

  it('viser «Publiser»-knapp som er disabled inntil hele flyten er gyldig', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    const publishBtn = screen.getByRole('button', { name: /publiser/i });
    expect(publishBtn).toBeDisabled();
  });

  it('caller togglePlayer-callback når en spiller velges (smoke-test for state-binding)', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    const checkbox = screen.getByRole('checkbox', { name: /spiller 1/i });
    fireEvent.click(checkbox);

    // Etter klikket skal valgte-spillere-listen rendres med chip-en for u0.
    const chipsList = screen.getByRole('list', { name: /valgte spillere/i });
    expect(within(chipsList).getByText(/spiller 1/i)).toBeInTheDocument();
  });
});

describe('GameForm — mode/lagstørrelse-velgere (fase 4)', () => {
  it('default mode = best_ball: best-ball-tile er checked, lagstørrelsen står som en linje', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    const bbnTile = screen.getByRole('radio', { name: /best ball/i });
    expect(bbnTile.getAttribute('aria-checked')).toBe('true');
    // #2453: best ball har én lagstørrelse — en linje, ikke et kort å velge.
    expect(screen.getByTestId('team-size-line')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /^par$/i })).not.toBeInTheDocument();
    expect(
      container.querySelector<HTMLInputElement>('input[type="hidden"][name="team_size"]')?.value,
    ).toBe('2');
  });

  it('bytte til stableford: solo auto-velges og lag-grid skjules', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    // Velg alle 8 spillere FØRST — for best-ball renderes lag-heading.
    for (const player of EIGHT_PLAYERS) {
      fireEvent.click(
        screen.getByRole('checkbox', { name: new RegExp(player.name!, 'i') }),
      );
    }
    expect(screen.getByRole('heading', { name: /lag/i })).toBeInTheDocument();

    // Bytt til stableford → Solo skal være auto-valgt, lag-heading skal forsvinne.
    fireEvent.click(screen.getByRole('radio', { name: /stableford/i }));

    const soloTile = screen.getByRole('radio', { name: /solo/i });
    expect(soloTile.getAttribute('aria-checked')).toBe('true');
    expect(
      screen.queryByRole('heading', { name: /lag/i }),
    ).not.toBeInTheDocument();
  });

  // #2942: Brutto → Netto lands on the default of the format on screen, also
  // after a format switch in the form (the field remounts with the format).
  it('brutto ved lasting, bytte til best ball, så Netto → 85 (formatets standard)', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        initialValues={{ game_mode: 'stableford', hcp_allowance_pct: '0' }}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );
    fireEvent.click(screen.getByRole('radio', { name: /best ball/i }));
    fireEvent.click(screen.getByRole('radio', { name: 'Netto' }));
    const input = screen.getByLabelText('Handicap-andel (%)') as HTMLInputElement;
    expect(input.value).toBe('85');
  });

  it('stableford-modus: kan publisere med 1+ spiller uten lag-tildeling', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    fireEvent.click(screen.getByRole('radio', { name: /stableford/i }));
    fireEvent.click(
      screen.getByRole('checkbox', { name: /spiller 1/i }),
    );

    // Spillere er den ene gjenstående blokkeren — bane/tee/tee-off
    // mangler fortsatt. Bekrefter at mangel-listen IKKE lengre nevner
    // «X spillere» for stableford (kun "minst én spiller" ved tom liste).
    fireEvent.click(
      screen.getByRole('checkbox', { name: /spiller 2/i }),
    );
    const helperText = document.getElementById('publish-missing');
    if (helperText) {
      expect(helperText.textContent).not.toMatch(/spiller/i);
      expect(helperText.textContent).not.toMatch(/lagfordeling/i);
    }
  });

  it('hidden inputs sender game_mode og team_size i FormData', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    const modeInput = container.querySelector(
      'input[type="hidden"][name="game_mode"]',
    ) as HTMLInputElement | null;
    const sizeInput = container.querySelector(
      'input[type="hidden"][name="team_size"]',
    ) as HTMLInputElement | null;
    expect(modeInput?.value).toBe('best_ball');
    expect(sizeInput?.value).toBe('2');

    fireEvent.click(screen.getByRole('radio', { name: /stableford/i }));
    expect(
      (container.querySelector(
        'input[type="hidden"][name="game_mode"]',
      ) as HTMLInputElement).value,
    ).toBe('stableford');
    expect(
      (container.querySelector(
        'input[type="hidden"][name="team_size"]',
      ) as HTMLInputElement).value,
    ).toBe('1');
  });

  it('lock_game_mode viser read-only format-kort i stedet for ModeSelector-griden (#909)', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          game_mode: 'best_ball',
          lock_game_mode: true,
        }}
      />,
    );

    // Den fulle 13-korts ModeSelector-griden + TeamSizeSelector vises ikke når
    // modusen er låst — erstattet av et kompakt read-only kort.
    expect(
      screen.queryByRole('radio', { name: /best ball/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('team-size-line')).not.toBeInTheDocument();

    // Kortet viser format-navnet + låst-notisen.
    expect(screen.getByText('Best ball')).toBeInTheDocument();
    expect(
      screen.getByText(/kan ikke endres etter spillstart/i),
    ).toBeInTheDocument();

    // Form-data uendret: game_mode/team_size sendes fortsatt via hidden inputs.
    expect(
      (container.querySelector(
        'input[type="hidden"][name="game_mode"]',
      ) as HTMLInputElement).value,
    ).toBe('best_ball');
    expect(
      container.querySelector('input[type="hidden"][name="team_size"]'),
    ).not.toBeNull();
  });
});

describe('GameForm — par-stableford (epic #43 fase 2)', () => {
  /**
   * Helper: setter mode=stableford, deretter teamSize=2 i den rekkefølgen.
   * `handleModeChange` resetter teamSize til default-for-mode (stableford →
   * solo=1), så vi MÅ klikke Par-tile etter mode-byttet for å lande på
   * par-stableford.
   */
  function selectParStableford() {
    fireEvent.click(screen.getByRole('radio', { name: /stableford/i }));
    // Stableford-familiens team_size-2-tile er merket «4BBB» (#282), ikke «Par».
    fireEvent.click(screen.getByRole('radio', { name: /4bbb/i }));
  }

  it('hidden input stableford_team_size = 2 når mode=stableford + par', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    // Default: best_ball → ingen stableford_team_size-input.
    expect(
      container.querySelector(
        'input[type="hidden"][name="stableford_team_size"]',
      ),
    ).toBeNull();

    // Bytt til stableford (solo) → stableford_team_size=1.
    fireEvent.click(screen.getByRole('radio', { name: /stableford/i }));
    expect(
      (container.querySelector(
        'input[type="hidden"][name="stableford_team_size"]',
      ) as HTMLInputElement).value,
    ).toBe('1');

    // Klikk 4BBB → stableford_team_size=2.
    fireEvent.click(screen.getByRole('radio', { name: /4bbb/i }));
    expect(
      (container.querySelector(
        'input[type="hidden"][name="stableford_team_size"]',
      ) as HTMLInputElement).value,
    ).toBe('2');
    // team_size hidden input speiler også 2.
    expect(
      (container.querySelector(
        'input[type="hidden"][name="team_size"]',
      ) as HTMLInputElement).value,
    ).toBe('2');
  });

  it('par-stableford: lag-grid vises når ≥2 spillere er valgt', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectParStableford();

    // Med 0 spillere skal lag-headingen ikke vises ennå.
    expect(
      screen.queryByRole('heading', { name: /^lag$/i }),
    ).not.toBeInTheDocument();

    // Velg 2 spillere → lag-grid skal vises.
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    expect(
      screen.getByRole('heading', { name: /^lag$/i }),
    ).toBeInTheDocument();
    // Helper-tekst om par-à-2 + tomme lag skal være synlig.
    expect(screen.getByText(/inntil 20 lag à 2 spillere/i)).toBeInTheDocument();
  });

  it('par-stableford: «Trekk tilfeldig»-knappen vises (#2012)', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectParStableford();
    // Fyll inn 8 spillere så grid + knapper kan rendres.
    for (const player of EIGHT_PLAYERS) {
      fireEvent.click(
        screen.getByRole('checkbox', { name: new RegExp(player.name!, 'i') }),
      );
    }

    expect(
      screen.getByRole('button', { name: /trekk tilfeldig/i }),
    ).toBeInTheDocument();
  });

  it('par-stableford: 4 spillere på 2 lag à 2 → canPublish true når øvrige felt er satt', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 4)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          name: 'Par Cup',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          hcp_allowance_pct: '100',
        }}
      />,
    );

    selectParStableford();

    // Velg alle 4 spillere.
    for (let i = 0; i < 4; i++) {
      fireEvent.click(
        screen.getByRole('checkbox', { name: new RegExp(`spiller ${i + 1}`, 'i') }),
      );
    }

    // Lag-grid skal nå være synlig. Rutenettet viser lag nok til de valgte
    // spillerne (#2148): 4 spillere à 2 → lag 1 og 2.
    expect(screen.getByTestId('team-card-1')).toBeInTheDocument();
    expect(screen.getByTestId('team-card-2')).toBeInTheDocument();
    expect(screen.queryByTestId('team-card-3')).not.toBeInTheDocument();

    // Tildel spiller 1 og 2 til lag 1, spiller 3 og 4 til lag 2.
    placeOnTeam('Spiller 1', 1);
    placeOnTeam('Spiller 2', 1);
    placeOnTeam('Spiller 3', 2);
    placeOnTeam('Spiller 4', 2);

    // Publiser-knappen skal være enabled.
    const publishBtn = screen.getByRole('button', { name: /^publiser$/i });
    expect(publishBtn).not.toBeDisabled();
  });

  it('par-stableford: 3 spillere (odd count) → canPublish false', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 4)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          name: 'Par Cup',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          hcp_allowance_pct: '100',
        }}
      />,
    );

    selectParStableford();

    // Velg 3 spillere — odd count, kan ikke fordeles 2-2.
    for (let i = 0; i < 3; i++) {
      fireEvent.click(
        screen.getByRole('checkbox', { name: new RegExp(`spiller ${i + 1}`, 'i') }),
      );
    }

    const publishBtn = screen.getByRole('button', { name: /^publiser$/i });
    expect(publishBtn).toBeDisabled();

    // Mangel-listen skal nevne «partall» som hindringen.
    const helperText = document.getElementById('publish-missing');
    expect(helperText?.textContent).toMatch(/partall/i);
  });

  it('par-stableford: 4 spillere på samme lag (3 ekstra slots tomme) → canPublish false', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 4)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          name: 'Par Cup',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          hcp_allowance_pct: '100',
        }}
      />,
    );

    selectParStableford();
    for (let i = 0; i < 4; i++) {
      fireEvent.click(
        screen.getByRole('checkbox', { name: new RegExp(`spiller ${i + 1}`, 'i') }),
      );
    }

    // Forsøk å sette alle 4 spillere på lag 1 — assignPlayerToSlot bytter
    // dem mellom slots og over til andre lag, så vi simulerer 4-på-lag-1
    // ved å sette slot 0 og 1 på lag 1, og 0 og 1 på lag 2 til samme
    // spillere ... men assignPlayerToSlot flytter en spiller mellom lag.
    // I praksis er det ikke trivielt å lande i en «4 spillere på lag 1»-
    // state via UI-en — slot-occupant-cap-en gjør ulikevekt mer naturlig.
    //
    // Vi tester i stedet ulikevektsscenarioet: 2 spillere på lag 1 + 1
    // spiller på lag 2 + 1 ufordelt → ujevn fordeling skal blokkere publish.
    placeOnTeam('Spiller 1', 1);
    placeOnTeam('Spiller 2', 1);
    placeOnTeam('Spiller 3', 2);
    // Spiller 4 er valgt men ikke tildelt — ujevn fordeling.

    const publishBtn = screen.getByRole('button', { name: /^publiser$/i });
    expect(publishBtn).toBeDisabled();
    // Mangel-listen skal nevne lag-fordeling.
    const helperText = document.getElementById('publish-missing');
    expect(helperText?.textContent).toMatch(/lagfordeling/i);
  });

  it('par-stableford: flight-seksjonen (lag-1+2 = flight-1) vises ikke', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectParStableford();

    for (let i = 0; i < 4; i++) {
      fireEvent.click(
        screen.getByRole('checkbox', { name: new RegExp(`spiller ${i + 1}`, 'i') }),
      );
    }
    placeOnTeam('Spiller 1', 1);
    placeOnTeam('Spiller 2', 1);
    placeOnTeam('Spiller 3', 2);
    placeOnTeam('Spiller 4', 2);

    // Ingen flight-heading skal være tilstede (par-stableford auto-mapper
    // flight = team).
    expect(
      screen.queryByRole('heading', { name: /^flights$/i }),
    ).not.toBeInTheDocument();
  });
});

describe('GameForm — patsome (#633)', () => {
  // Regresjonsvakt: Patsome er lag à 2 (som par-stableford), men lag-tildelings-
  // grid-en ble aldri wiret inn i TeamsAssignmentSection (#286 bygde scoring/
  // hull/leaderboard, men ikke veiviser-tildelingen). Uten grid var formatet
  // umulig å opprette. Én Type C render-test som beviser at grid-en rendrer.
  it('patsome: lag-grid vises når ≥2 spillere er valgt', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{ game_mode: 'patsome' }}
      />,
    );

    // Med 0 spillere skal lag-headingen ikke vises ennå.
    expect(
      screen.queryByRole('heading', { name: /^lag$/i }),
    ).not.toBeInTheDocument();

    // Velg 2 spillere → lag-grid skal vises (lag à 2-mønsteret).
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    expect(
      screen.getByRole('heading', { name: /^lag$/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/inntil 20 lag à 2 spillere/i)).toBeInTheDocument();
  });
});

describe('GameForm — lag-matchplay (#634)', () => {
  // Regresjonsvakt: lag-matchplay (fourball/foursomes/greensome/chapman/
  // gruesome) er 2v2 — to «Side»-kort à 2 slots. Grid-en gjenbruker
  // lag-slot-maskineriet (samme path som Texas), men de fem formatene var
  // tidligere en dead-end uten side-grid. Én Type C render-test (fourball
  // representativt) beviser at side-grid-en rendrer, pluss en sjekk på at
  // Chapman fortsatt får sin allowance-toggle.
  it('fourball-matchplay: side-grid med to «Side»-kort à 2 slots vises når ≥2 spillere er valgt', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{ game_mode: 'fourball_matchplay' }}
      />,
    );

    // Velg 2 spillere → side-grid skal vises (2v2-mønsteret).
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    // Beskrivelsen for lag-matchplay (to sider à 2).
    expect(screen.getByText(/to sider à 2 spillere/i)).toBeInTheDocument();

    // Eksakt to «Side N»-kort (lag 3/4 skjult for 2v2).
    expect(screen.getByPlaceholderText('Side 1')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Side 2')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Side 3')).not.toBeInTheDocument();

    // Ingen nedtrekkslister i side-delen (#2456): spillerne uten side står
    // samlet, og trykk på en spiller gir «Flytt hit» på hver side.
    expect(screen.getByText('Uten side')).toBeInTheDocument();
    tapPlayer('Spiller 1');
    expect(
      screen.getByRole('button', { name: 'Flytt Spiller 1 til side 1' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Flytt Spiller 1 til side 2' }),
    ).toBeInTheDocument();
  });

  it('chapman-matchplay: allowance-toggle (chapman_allowance_pct) rendres', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{ game_mode: 'chapman_matchplay' }}
      />,
    );

    // AllowanceField for chapman skriver til chapman_allowance_pct via en
    // skjult input — bevis at feltet er montert (var manglende i veiviseren
    // før #634, så Chapman var uopprettelig).
    expect(
      container.querySelector('input[name="chapman_allowance_pct"]'),
    ).not.toBeNull();
  });
});

describe('GameForm — matchplay singles (epic #45 fase 2)', () => {
  /**
   * Helper: bytter til matchplay-modus via tile-klikk. Defensiv: ingen
   * teamSize-tile å klikke etterpå siden TeamSizeSelector skjules for
   * matchplay.
   */
  function selectMatchplay() {
    fireEvent.click(screen.getByRole('radio', { name: /matchplay/i }));
  }

  it('matchplay: TeamSizeSelector skjules helt', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    // Default mode = best_ball → TeamSizeSelector synlig, som linja for én
    // lagstørrelse (#2453).
    expect(screen.getByTestId('team-size-line')).toBeInTheDocument();

    selectMatchplay();

    // Etter matchplay-valg skal TeamSizeSelector være borte.
    expect(screen.queryByTestId('team-size-line')).not.toBeInTheDocument();
  });

  it('matchplay: hidden inputs sender game_mode=singles_matchplay og team_size=1', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectMatchplay();

    expect(
      (container.querySelector(
        'input[type="hidden"][name="game_mode"]',
      ) as HTMLInputElement).value,
    ).toBe('singles_matchplay');
    expect(
      (container.querySelector(
        'input[type="hidden"][name="team_size"]',
      ) as HTMLInputElement).value,
    ).toBe('1');
    // stableford_team_size må IKKE være med i payloaden for matchplay
    // (den hører bare til stableford-modus).
    expect(
      container.querySelector(
        'input[type="hidden"][name="stableford_team_size"]',
      ),
    ).toBeNull();
  });

  it('matchplay: side-tilordnings-UI vises når ≥1 spiller er valgt', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectMatchplay();

    // Med 0 spillere skal Sider-headingen ikke vises ennå.
    expect(
      screen.queryByRole('heading', { name: /^sider$/i }),
    ).not.toBeInTheDocument();

    // Velg én spiller → Sider-heading skal vises.
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    expect(
      screen.getByRole('heading', { name: /^sider$/i }),
    ).toBeInTheDocument();
    // Helper-tekst om 1v1 + tomme sider.
    expect(screen.getByText(/matchplay er 1v1/i)).toBeInTheDocument();
  });

  it('matchplay: lag-grid (4. Lag) og flight-seksjon vises ALDRI', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectMatchplay();

    // Velg flere spillere (selv om matchplay capper på 2 — vi prøver
    // 3-klikk-flowen som via cap-en vil bli ignorert for de overskytende).
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    // 4. Lag-heading (par-stableford/best-ball) skal ikke vises.
    expect(
      screen.queryByRole('heading', { name: /^lag$/i }),
    ).not.toBeInTheDocument();
    // 5. Flights-heading skal heller ikke vises.
    expect(
      screen.queryByRole('heading', { name: /^flights$/i }),
    ).not.toBeInTheDocument();
  });

  it('matchplay: «Trekk tilfeldig»-knappen skjules', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectMatchplay();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    expect(
      screen.queryByRole('button', { name: /trekk tilfeldig/i }),
    ).not.toBeInTheDocument();
  });

  it('matchplay: spiller-velgeren capper på 2 (3. spiller blir disabled)', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectMatchplay();

    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    // Tredje spiller skal være disabled (cap-på-2-mekanikken).
    const spiller3 = screen.getByRole('checkbox', { name: /spiller 3/i });
    expect(spiller3).toBeDisabled();
  });

  it('matchplay: counter viser «X av 2 spillere valgt»', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectMatchplay();
    // Med 0 valgte: «0 av 2 spillere valgt».
    expect(screen.getByText(/0 av 2 spillere valgt/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    // #2321: the count also stands in the SIDER kicker once a side shows.
    expect(screen.getAllByText(/1 av 2 spillere valgt/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));
    expect(screen.getAllByText(/2 av 2 spillere valgt/i).length).toBeGreaterThan(0);
  });

  it('matchplay: 2 spillere fordelt på Side 1 og Side 2 → canPublish=true', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          name: 'Match Cup',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          hcp_allowance_pct: '100',
        }}
      />,
    );

    selectMatchplay();

    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    // To side-kort skal være tilgjengelige.
    expect(screen.getByTestId('team-card-1')).toBeInTheDocument();
    expect(screen.getByTestId('team-card-2')).toBeInTheDocument();

    placeOnSide('Spiller 1', 1);
    placeOnSide('Spiller 2', 2);

    const publishBtn = screen.getByRole('button', { name: /^publiser$/i });
    expect(publishBtn).not.toBeDisabled();
  });

  it('matchplay: 1 spiller → canPublish=false + missingForPublish nevner «1 spiller til»', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          name: 'Match Cup',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          hcp_allowance_pct: '100',
        }}
      />,
    );

    selectMatchplay();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));

    const publishBtn = screen.getByRole('button', { name: /^publiser$/i });
    expect(publishBtn).toBeDisabled();

    const helperText = document.getElementById('publish-missing');
    expect(helperText?.textContent).toMatch(/1 spiller til/i);
  });

  it('matchplay: 2 spillere begge på Side 1 → canPublish=false + missingForPublish nevner «hver side»', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          name: 'Match Cup',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          hcp_allowance_pct: '100',
        }}
      />,
    );

    selectMatchplay();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    // Sett begge på Side 1 — assignPlayerToSide vil fjerne den første
    // når den andre velges siden hver side bare kan ha én okkupant.
    // Vi simulerer dette med trykk: først Spiller 1 på side 1, så velges
    // Spiller 2 og trykkes på Spiller 1 → Spiller 1 mister side-tilordning.
    placeOnSide('Spiller 1', 1);
    tapPlayer('Spiller 2');
    fireEvent.click(screen.getByRole('button', { name: 'Bytt Spiller 2 med Spiller 1' }));

    // Nå: u1 på side 1, u0 ufordelt, side 2 tom. Begge spillerne mangler
    // én-spiller-per-side-tilstand.
    const publishBtn = screen.getByRole('button', { name: /^publiser$/i });
    expect(publishBtn).toBeDisabled();

    const helperText = document.getElementById('publish-missing');
    // Med 2 spillere men ikke 1+1 på sidene melder vi "én spiller på hver side".
    expect(helperText?.textContent).toMatch(/én spiller på hver side/i);
  });

  it('matchplay: trykk på en spiller og så på spilleren på den andre siden bytter dem', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectMatchplay();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    // Initial: Spiller 1 til side 1, Spiller 2 til side 2.
    placeOnSide('Spiller 1', 1);
    placeOnSide('Spiller 2', 2);
    const side1 = () => within(screen.getByTestId('team-card-1'));
    const side2 = () => within(screen.getByTestId('team-card-2'));
    expect(side1().getByRole('button', { name: 'Spiller 1' })).toBeInTheDocument();
    expect(side2().getByRole('button', { name: 'Spiller 2' })).toBeInTheDocument();

    // Velg Spiller 2, trykk på Spiller 1 → swap: Spiller 2 på side 1.
    tapPlayer('Spiller 2');
    fireEvent.click(screen.getByRole('button', { name: 'Bytt Spiller 2 med Spiller 1' }));
    expect(side1().getByRole('button', { name: 'Spiller 2' })).toBeInTheDocument();
    expect(side2().getByRole('button', { name: 'Spiller 1' })).toBeInTheDocument();
  });

  it('matchplay: hidden inputs har player_0_team=1 og player_1_team=2 etter side-tilordning', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectMatchplay();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    placeOnSide('Spiller 1', 1);
    // #2210: with only side 1 set, u1 rides along as a player without a side
    // instead of being dropped from the payload.
    const unassigned = () =>
      [
        ...container.querySelectorAll<HTMLInputElement>(
          'input[name="unassigned_player_id"]',
        ),
      ].map((el) => el.value);
    expect(unassigned()).toEqual(['u1']);
    placeOnSide('Spiller 2', 2);
    expect(unassigned()).toEqual([]);

    // Payloaden skal ha player_0 (side 1) + player_1 (side 2) i den
    // rekkefølgen — orderedPayload itererer side 1 → side 2.
    const player0Id = container.querySelector(
      'input[type="hidden"][name="player_0_id"]',
    ) as HTMLInputElement | null;
    const player0Team = container.querySelector(
      'input[type="hidden"][name="player_0_team"]',
    ) as HTMLInputElement | null;
    const player0Flight = container.querySelector(
      'input[type="hidden"][name="player_0_flight"]',
    ) as HTMLInputElement | null;
    const player1Id = container.querySelector(
      'input[type="hidden"][name="player_1_id"]',
    ) as HTMLInputElement | null;
    const player1Team = container.querySelector(
      'input[type="hidden"][name="player_1_team"]',
    ) as HTMLInputElement | null;
    const player1Flight = container.querySelector(
      'input[type="hidden"][name="player_1_flight"]',
    ) as HTMLInputElement | null;

    expect(player0Id?.value).toBe('u0');
    expect(player0Team?.value).toBe('1');
    expect(player0Flight?.value).toBe('1');
    expect(player1Id?.value).toBe('u1');
    expect(player1Team?.value).toBe('2');
    expect(player1Flight?.value).toBe('2');
    // #2210: the create flow has no roster to diff against.
    expect(
      container.querySelector('input[name="roster_loaded_ids"]'),
    ).toBeNull();
  });

  it('matchplay: per-spiller-tee-seksjonen vises slik at admin kan sette M/D/J', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectMatchplay();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    // Per-spiller-tee-seksjons-heading med matchplay-nummerering (5).
    expect(
      screen.getByRole('heading', { name: /^tee per spiller$/i }),
    ).toBeInTheDocument();
  });
});

describe('GameForm — solo strokeplay (epic #46 fase 2)', () => {
  /**
   * Helper: bytter til solo strokeplay via tile-klikk. Speilar
   * `selectMatchplay`-mønstret men trenger ingen ekstra teamSize-tile-klikk
   * siden defaultTeamSizeForMode('solo_strokeplay') = 1 og Solo er
   * den eneste aktive lagstørrelsen for modusen.
   */
  function selectSoloStrokeplay() {
    fireEvent.click(screen.getByRole('radio', { name: /slagspill/i }));
  }

  it('slagspill: lagstørrelsen står som en linje (ingen Solo/Par/4-mann-fliser)', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectSoloStrokeplay();

    // TeamSizeSelector skal være synlig (i motsetning til matchplay som
    // skjuler den helt). Slagspill har bare Solo, så den står som en linje
    // uten noe valg (#2453).
    expect(screen.getByTestId('team-size-line')).toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: /velg lagstørrelse/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /^solo$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /^par$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /4-mann/i })).not.toBeInTheDocument();
  });

  it('slagspill: hidden inputs sender game_mode=solo_strokeplay og team_size=1, ingen stableford_team_size', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectSoloStrokeplay();

    expect(
      (container.querySelector(
        'input[type="hidden"][name="game_mode"]',
      ) as HTMLInputElement).value,
    ).toBe('solo_strokeplay');
    expect(
      (container.querySelector(
        'input[type="hidden"][name="team_size"]',
      ) as HTMLInputElement).value,
    ).toBe('1');
    // stableford_team_size må IKKE være med — det hører kun til stableford-modus.
    expect(
      container.querySelector(
        'input[type="hidden"][name="stableford_team_size"]',
      ),
    ).toBeNull();
  });

  it('slagspill: flat spiller-liste — lag-grid (4. Lag) og flight-seksjon vises ALDRI', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectSoloStrokeplay();

    // Velg flere spillere — ingen lag-/flight-seksjon skal dukke opp uansett.
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 3/i }));

    expect(
      screen.queryByRole('heading', { name: /^lag$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /^flights$/i }),
    ).not.toBeInTheDocument();
  });

  it('slagspill: 1 spiller → canPublish=true når øvrige felter er satt', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          name: 'Klubbmesterskap',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          hcp_allowance_pct: '100',
        }}
      />,
    );

    selectSoloStrokeplay();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));

    const publishBtn = screen.getByRole('button', { name: /^publiser$/i });
    expect(publishBtn).not.toBeDisabled();
  });

  it('slagspill: 0 spillere → canPublish=false + missingForPublish nevner «minst én spiller»', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          name: 'Klubbmesterskap',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          hcp_allowance_pct: '100',
        }}
      />,
    );

    selectSoloStrokeplay();

    const publishBtn = screen.getByRole('button', { name: /^publiser$/i });
    expect(publishBtn).toBeDisabled();

    const helperText = document.getElementById('publish-missing');
    expect(helperText?.textContent).toMatch(/minst én spiller/i);
  });

  it('slagspill: per-spiller-tee-seksjonen vises (Tee per spiller) for HCP-allokering', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectSoloStrokeplay();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    // Solo-modus bruker nummerering 4 (ingen 4. Lag-seksjon foran).
    expect(
      screen.getByRole('heading', { name: /^tee per spiller$/i }),
    ).toBeInTheDocument();
  });

  it('slagspill: ingen øvre spiller-cap — alle 8 spillere kan velges (i motsetning til matchplay som capper på 2)', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectSoloStrokeplay();
    for (const player of EIGHT_PLAYERS) {
      const checkbox = screen.getByRole('checkbox', {
        name: new RegExp(player.name!, 'i'),
      });
      // Ingen checkbox skal være disabled (solo-modus har ingen cap).
      expect(checkbox).not.toBeDisabled();
      fireEvent.click(checkbox);
    }

    // Counter skal vise «8 spillere valgt» (#2321: also in the first kicker of the Inndeling panel).
    expect(screen.getAllByText(/8 spillere valgt/i).length).toBeGreaterThan(0);
  });

  it('slagspill: hidden inputs har player_${i}_id satt + player_${i}_team/flight tomme strenger', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    selectSoloStrokeplay();
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));

    const player0Id = container.querySelector(
      'input[type="hidden"][name="player_0_id"]',
    ) as HTMLInputElement | null;
    const player0Team = container.querySelector(
      'input[type="hidden"][name="player_0_team"]',
    ) as HTMLInputElement | null;
    const player0Flight = container.querySelector(
      'input[type="hidden"][name="player_0_flight"]',
    ) as HTMLInputElement | null;
    const player1Id = container.querySelector(
      'input[type="hidden"][name="player_1_id"]',
    ) as HTMLInputElement | null;

    expect(player0Id?.value).toBe('u0');
    expect(player0Team?.value).toBe('');
    expect(player0Flight?.value).toBe('');
    expect(player1Id?.value).toBe('u1');
  });
});

describe('GameForm — setup-step-seksjoner (fix #322)', () => {
  it('wolf: WolfSetup vises med gross-radio checked når initialValues.wolf_scoring=gross', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          game_mode: 'wolf',
          wolf_scoring: 'gross',
        }}
      />,
    );

    // WolfSetup-seksjon skal vises.
    expect(screen.getByText(/wolf-oppsett/i)).toBeInTheDocument();

    // Gross-radio skal være checked (reflekterer pre-fylt initialValues).
    const grossRadio = container.querySelector(
      'input[type="radio"][name="wolf_scoring"][value="gross"]',
    ) as HTMLInputElement | null;
    expect(grossRadio).not.toBeNull();
    expect(grossRadio?.checked).toBe(true);

    // Net-radio skal ikke være checked.
    const netRadio = container.querySelector(
      'input[type="radio"][name="wolf_scoring"][value="net"]',
    ) as HTMLInputElement | null;
    expect(netRadio?.checked).toBe(false);
  });

  it('wolf: WolfSetup vises ikke når game_mode er best_ball', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{ game_mode: 'best_ball' }}
      />,
    );

    expect(screen.queryByText(/wolf-oppsett/i)).not.toBeInTheDocument();
  });

  it('round_robin: AllowanceField vises med pre-fylt allowance fra initialValues (#337)', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{ game_mode: 'round_robin', round_robin_allowance_pct: 50 }}
      />,
    );

    // Round Robin-scoring-seksjonen skal vises.
    expect(screen.getByText(/scoring for round robin/i)).toBeInTheDocument();

    // Hidden input skal bære pre-fylt verdi (50), ikke WHS-default (85).
    const hidden = container.querySelector(
      'input[name="round_robin_allowance_pct"]',
    ) as HTMLInputElement | null;
    expect(hidden).not.toBeNull();
    expect(hidden?.value).toBe('50');
  });

  it('round_robin: AllowanceField vises ikke når game_mode er best_ball', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{ game_mode: 'best_ball' }}
      />,
    );

    expect(screen.queryByText(/scoring for round robin/i)).not.toBeInTheDocument();
  });

  it('shamble: ShambleSetup vises med champagne-variant checked når initialValues.shamble_variant=champagne', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          game_mode: 'shamble',
          shamble_variant: 'champagne',
          shamble_count: 3,
          shamble_scoring: 'net',
          team_size: 4,
        }}
      />,
    );

    // ShambleSetup-seksjon skal vises.
    expect(screen.getByText(/shamble-oppsett/i)).toBeInTheDocument();

    // Champagne-radio skal være checked.
    const champagneRadio = container.querySelector(
      'input[type="radio"][name="shamble_variant"][value="champagne"]',
    ) as HTMLInputElement | null;
    expect(champagneRadio).not.toBeNull();
    expect(champagneRadio?.checked).toBe(true);

    // #2453: ShambleSetup har lagvelgeren sin, så «Velg lagstørrelse» vises
    // ikke ved siden av, verken som valg eller som linje.
    expect(screen.queryByTestId('team-size-line')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: /velg lagstørrelse/i }),
    ).not.toBeInTheDocument();
  });

  it('nassau: NassauSetup vises med net-radio checked (default)', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{ game_mode: 'nassau', nassau_scoring: 'net' }}
      />,
    );

    const netRadio = container.querySelector(
      'input[type="radio"][name="nassau_scoring"][value="net"]',
    ) as HTMLInputElement | null;
    expect(netRadio).not.toBeNull();
    expect(netRadio?.checked).toBe(true);
  });
});

describe('GameForm — kollapsbare paneler (#909)', () => {
  it('rendrer seksjonene som Disclosure-paneler', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    // Panel-titlene rendres (Grunnoppsett åpent som default, resten kollapset).
    for (const title of [
      'Grunnoppsett',
      'Spillere',
      'Spillform',
      'Påmelding',
      'Innstillinger',
    ]) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
  });

  it('form-data-invariant: kollapsede paneler beholder skjema-feltene i DOM', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    // Selv om Spillform/Påmelding/Innstillinger er kollapset som default, må
    // feltene deres ligge i DOM så de sendes uendret ved submit (lukket
    // <details> beholder innholdet). Et utvalg sentrale felt-navn:
    for (const name of [
      'game_mode',
      'team_size',
      'registration_mode',
      'registration_type',
      'score_visibility',
      'side_tournament_enabled',
      'require_peer_approval',
    ]) {
      expect(container.querySelector(`[name="${name}"]`)).not.toBeNull();
    }
  });

  it('Inndeling-panelet vises kun når lag-/tee-tilordning har innhold', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
      />,
    );

    // best_ball uten valgte spillere → ingen lag-/tee-innhold → intet panel.
    expect(screen.queryByText('Inndeling')).not.toBeInTheDocument();

    // Velg 2 spillere → lag-grid har innhold → «Inndeling»-panelet dukker opp.
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /spiller 2/i }));
    expect(screen.getByText('Inndeling')).toBeInTheDocument();
  });
});

describe('GameForm — #1011 sideturnering serialiseres inline', () => {
  // GameForm har INGEN FormDataInputs-speiling (den er wizard-only) — edit-
  // flytene og full-form-escape-hatchen er avhengige av at AdvancedSettings-
  // Section selv emitter side_*-feltene. Regresjon: name-attributtene ble
  // droppet ubetinget i første #1011-runde og wipet sideturnering ved lagring.
  it('FormData fra GameForm har alle side_*-felter når initialValues har sideturnering', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{
          kind: 'create',
          createDraftAction: NO_OP,
          createAndPublishAction: NO_OP,
        }}
        initialValues={{
          game_mode: 'stableford',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          side_tournament_enabled: true,
          side_ld_count: 2,
          side_ctp_count: 1,
        }}
      />,
    );

    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('side_tournament_enabled')).toEqual(['true']);
    expect(fd.getAll('side_ld_count')).toEqual(['2']);
    expect(fd.getAll('side_ctp_count')).toEqual(['1']);
  });
});

describe('GameForm — #2283 hull for sideturneringen serialiseres inline', () => {
  // GameForm has no FormDataInputs mirror, so the selects carry the `name`s.
  function renderForm(initialValues: Parameters<typeof GameForm>[0]['initialValues']) {
    return render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{ kind: 'create', createDraftAction: NO_OP, createAndPublishAction: NO_OP }}
        initialValues={{
          game_mode: 'stableford',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          side_tournament_enabled: true,
          ...initialValues,
        }}
      />,
    );
  }

  it('FormData har side_*_hole_N for hver plass, tomt for en plass uten hull', () => {
    const { container } = renderForm({
      side_ld_count: 2,
      side_ld_holes: [9, 4],
      side_ctp_count: 2,
      side_ctp_holes: [null, 7],
    });

    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('side_ld_hole_1')).toEqual(['9']);
    expect(fd.getAll('side_ld_hole_2')).toEqual(['4']);
    expect(fd.getAll('side_ctp_hole_1')).toEqual(['']);
    expect(fd.getAll('side_ctp_hole_2')).toEqual(['7']);
  });

  it('en plass antallet ikke har, sender ingenting', () => {
    const { container } = renderForm({
      side_ld_count: 1,
      side_ld_holes: [9, 4],
      side_ctp_count: 0,
      side_ctp_holes: [7],
    });

    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('side_ld_hole_1')).toEqual(['9']);
    expect(fd.has('side_ld_hole_2')).toBe(false);
    expect(fd.has('side_ctp_hole_1')).toBe(false);
  });

  it('et valgt hull kommer med, og samme hull på den andre plassen flytter det', () => {
    const { container } = renderForm({ side_ld_count: 2, side_ld_holes: [9, null], side_ctp_count: 0 });

    fireEvent.change(screen.getByLabelText('Hull for lengste drive 2'), { target: { value: '9' } });

    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('side_ld_hole_1')).toEqual(['']);
    expect(fd.getAll('side_ld_hole_2')).toEqual(['9']);
  });

  it('en velger er låst når sideturneringen er låst', () => {
    const { container } = renderForm({
      side_ld_count: 1,
      side_ld_holes: [9],
      side_ctp_count: 0,
      lock_side_tournament: true,
    });

    expect(screen.getByLabelText('Hull for lengste drive')).toBeDisabled();
    // Like låst som antall-pillene: et deaktivert felt sendes ikke.
    expect(new FormData(container.querySelector('form')!).has('side_ld_hole_1')).toBe(false);
  });
});

describe('GameForm — startkontingenten sendes med (#2282)', () => {
  // Beløpet og Vipps-feltet har ikke `name` (veiviseren speiler dem i
  // FormDataInputs). GameForm hadde ingen speiling, så «Lagre endringer» på et
  // planlagt spill skrev 0 kr og tom lenke over det arrangøren hadde satt.
  it('FormData har entry_fee_kr og payment_link fra initialValues, én gang hver', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{ kind: 'create', createDraftAction: NO_OP, createAndPublishAction: NO_OP }}
        initialValues={{
          game_mode: 'stableford',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          entry_fee_kr: 200,
          payment_link: '12345',
        }}
      />,
    );
    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('entry_fee_kr')).toEqual(['200']);
    expect(fd.getAll('payment_link')).toEqual(['12345']);
  });
});

describe('GameForm — «Shotgun-start» (#2258)', () => {
  // The checkbox has no name; the always-mounted `start_type` mirror is the
  // one field the save reads, so an edit keeps a shotgun round a shotgun round.
  it.each([
    ['shotgun', true],
    [undefined, false],
  ] as const)('initial start_type %j → checkbox %s and FormData start_type', (startType, checked) => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{ kind: 'create', createDraftAction: NO_OP, createAndPublishAction: NO_OP }}
        initialValues={{ game_mode: 'stableford', course_id: 'course-1', tee_box_id: 'tee-1', start_type: startType }}
      />,
    );
    const box = screen.getByRole('checkbox', { name: 'Shotgun-start' });
    expect((box as HTMLInputElement).checked).toBe(checked);
    expect(box).toHaveAccessibleDescription('Alle flightene starter samtidig, hver fra sitt eget hull.');
    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('start_type')).toEqual([startType ?? 'first_tee']);
    fireEvent.click(box);
    expect(new FormData(container.querySelector('form')!).getAll('start_type')).toEqual([
      checked ? 'first_tee' : 'shotgun',
    ]);
  });
});

describe('GameForm — #1379 mangel-tekst på edit-scheduled', () => {
  // Regresjon: `canPublish` deaktiverer også «Lagre endringer», men «Mangler:
  // …»-teksten lå inne i publiser/utkast-grenen. Et scheduled spill med en
  // mangel ga da en død knapp uten ett eneste hint om hvorfor. #2441: en
  // spiller uten fullført profil stopper ikke lenger knappen, så mangelen her
  // er en tom tee.
  const NO_OP_UPDATE = async () => {};

  // #3174: a cup match can be made without a start time. Its name is saved
  // here as it stands; a stored time can still not be cleared.
  it.each([
    ['', false],
    [FUTURE_TEE_OFF, true],
  ])('a scheduled round stored with tee-off «%s»: with the field empty the save is off: %s', (stored, off) => {
    render(
      <GameForm
        courses={COURSES}
        players={[makePlayer('u-first', 'Første Spiller')]}
        initialValues={{
          name: 'Torsdagsrunden',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: stored,
          game_mode: 'stableford',
          team_size: 1,
          players: [{ user_id: 'u-first', team_number: null, flight_number: null }],
        }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: NO_OP_UPDATE }}
      />,
    );
    if (stored) fireEvent.change(screen.getByTestId('tee-off-time'), { target: { value: '' } });
    expect((screen.getByRole('button', { name: /lagre endringer/i }) as HTMLButtonElement).disabled).toBe(off);
  });

  it('lenker den deaktiverte lagre-knappen til mangel-teksten', () => {
    const firstPlayer = makePlayer('u-first', 'Første Spiller');

    const { container, rerender } = render(
      <GameForm
        courses={COURSES}
        players={[firstPlayer]}
        initialValues={{
          name: 'Torsdagsrunden',
          course_id: 'course-1',
          tee_box_id: '',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          game_mode: 'stableford',
          team_size: 1,
          players: [
            { user_id: 'u-first', team_number: null, flight_number: null },
          ],
        }}
        mode={{
          kind: 'edit-scheduled',
          gameId: 'game-1',
          updateAction: NO_OP_UPDATE,
        }}
      />,
    );

    const saveBtn = screen.getByRole('button', { name: /lagre endringer/i });
    expect(saveBtn).toBeDisabled();
    expect(saveBtn).toHaveAttribute('aria-describedby', 'publish-missing');
    expect(document.getElementById('publish-missing')).toBeInTheDocument();
    // #2210: the save learns who the form was opened with.
    expect(
      (
        container.querySelector(
          'input[name="roster_loaded_ids"]',
        ) as HTMLInputElement | null
      )?.value,
    ).toBe('u-first');

    // A save that bounces back (?error=…) re-renders the same form with the
    // server's newer roster while the form keeps the selection it mounted
    // with. The ids stay the ones the form was opened with, or the next save
    // would delete the late sign-up.
    const latePlayer = makePlayer('u-late', 'Sen Påmelding');
    rerender(
      <GameForm
        courses={COURSES}
        players={[firstPlayer, latePlayer]}
        initialValues={{
          name: 'Torsdagsrunden',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          game_mode: 'stableford',
          team_size: 1,
          players: [
            { user_id: 'u-first', team_number: null, flight_number: null },
            { user_id: 'u-late', team_number: null, flight_number: null },
          ],
        }}
        mode={{
          kind: 'edit-scheduled',
          gameId: 'game-1',
          updateAction: NO_OP_UPDATE,
        }}
      />,
    );
    expect(
      (
        container.querySelector(
          'input[name="roster_loaded_ids"]',
        ) as HTMLInputElement | null
      )?.value,
    ).toBe('u-first');
  });
});

describe('GameForm — #2209 tee-kategorien sendes for alle valgte spillere', () => {
  // Before #2437, Skins (like Wolf, Nassau, BBB, Nines, Round Robin and Acey
  // Deucey) rendered no M/D/J toggle, so the only field carrying the category —
  // the hidden input inside the toggle — was never mounted and the edit sent
  // none. Every selected player now gets exactly one field from an
  // always-mounted block.
  const NO_OP_UPDATE = async () => {};

  it('#2209: Skins i redigering sender lagret kategori for hver spiller', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        initialValues={{
          name: 'Skins-runden',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          game_mode: 'skins',
          team_size: 1,
          players: [
            { user_id: 'u0', team_number: null, flight_number: null },
            { user_id: 'u1', team_number: null, flight_number: null },
          ],
          player_genders: { u1: 'D' },
        }}
        mode={{
          kind: 'edit-scheduled',
          gameId: 'game-1',
          updateAction: NO_OP_UPDATE,
        }}
      />,
    );

    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('player_u1_gender')).toEqual(['D']);
    expect(fd.getAll('player_u0_gender')).toEqual(['M']);
  });

  it('teen byttes i en publisert runde: dame, junior og gjest sendes med sin egen kategori', () => {
    const men = { has_mens: true, has_ladies: false, has_juniors: false };
    const all = { has_mens: true, has_ladies: true, has_juniors: true };
    const people = EIGHT_PLAYERS.slice(0, 4).map((p, i) => ({
      ...p,
      ...[{ gender: 'ladies' }, { level: 'junior' }, { gender: 'ladies', isGuest: true }, { gender: 'mens' }][i],
    })) as PlayerOption[];
    const { container } = render(
      <GameForm
        courses={[{ ...COURSES[0]!, tee_boxes: [{ id: 'tee-57', name: '57', ...men }, { id: 'tee-gul', name: 'Gul', ...all }] }]}
        players={people}
        initialValues={{
          name: 'Skins-runden',
          course_id: 'course-1',
          tee_box_id: 'tee-57',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          game_mode: 'skins',
          team_size: 1,
          players: people.map((p) => ({ user_id: p.id, team_number: null, flight_number: null })),
          player_genders: Object.fromEntries(people.map((p) => [p.id, 'M' as const])),
        }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: NO_OP_UPDATE }}
      />,
    );
    const sent = () => {
      const fd = new FormData(container.querySelector('form')!);
      return people.map((p) => fd.get(`player_${p.id}_gender`));
    };
    const tee = (id: string) => fireEvent.click(container.querySelector(`[data-tee-id="${id}"]`)!);
    expect(sent()).toEqual(['M', 'M', 'M', 'M']);
    tee('tee-gul');
    expect(sent()).toEqual(['D', 'J', 'D', 'M']);
    tee('tee-57');
    expect(sent()).toEqual(['M', 'M', 'M', 'M']);
  });

  it('#3105: sender spillerens egen tee, og tomt for rundens tee', () => {
    const twoTees: CourseOption[] = [
      {
        ...COURSES[0]!,
        tee_boxes: [
          ...COURSES[0]!.tee_boxes,
          { id: 'tee-2', name: 'Rød', has_mens: true, has_ladies: true, has_juniors: false },
        ],
      },
    ];
    const { container } = render(
      <GameForm
        courses={twoTees}
        players={EIGHT_PLAYERS.slice(0, 2)}
        initialValues={{
          name: 'Skins-runden',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          game_mode: 'skins',
          team_size: 1,
          players: [
            { user_id: 'u0', team_number: null, flight_number: null },
            { user_id: 'u1', team_number: null, flight_number: null },
          ],
          player_tee_boxes: { u1: 'tee-2' },
        }}
        mode={{
          kind: 'edit-scheduled',
          gameId: 'game-1',
          updateAction: NO_OP_UPDATE,
        }}
      />,
    );

    const fd = new FormData(container.querySelector('form')!);
    expect(fd.getAll('player_u1_tee_box')).toEqual(['tee-2']);
    expect(fd.getAll('player_u0_tee_box')).toEqual(['']);
  });
});

describe('GameForm — «Rediger spill» på en klubb-turnering (#2433)', () => {
  // Built the way both edit pages build it (buildEditFormInitialValues). A club
  // tournament saves with an empty roster, since the members sign up
  // themselves; an older club game on «Åpen» keeps its mode choice and saves
  // exactly as before.
  const NO_OP_UPDATE = async () => {};
  const TEE_OFF_ISO = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  function editRow(overrides: Partial<EditGameRow>): EditGameRow {
    return {
      id: 'game-1',
      name: 'Klubbmesterskap',
      courses: null,
      status: 'scheduled',
      course_id: 'course-1',
      tee_box_id: 'tee-1',
      scheduled_tee_off_at: TEE_OFF_ISO,
      hcp_allowance_pct: 100,
      require_peer_approval: false,
      score_visibility: 'live',
      side_tournament_enabled: false,
      side_ld_count: 0,
      side_ctp_count: 0,
      side_disabled_categories: [],
      game_mode: 'stableford',
      mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' },
      registration_mode: 'invite_only',
      registration_type: 'solo',
      let_friends_skip_gate: false,
      group_id: 'club-1',
      tournament_id: null,
      ...overrides,
    };
  }

  function renderEdit(row: EditGameRow, players: PlayerOption[], playerRows: Parameters<typeof buildEditFormInitialValues>[1]) {
    return render(
      <GameForm
        courses={COURSES}
        players={players}
        initialValues={buildEditFormInitialValues(row, playerRows)}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: NO_OP_UPDATE }}
      />,
    );
  }

  it('klubb, invite_only, individuelt, tom liste: «Lagre endringer» er aktiv, og modusvalget er skjult', () => {
    const { container } = renderEdit(editRow({}), [], []);

    expect(screen.getByTestId('save-changes')).toBeEnabled();
    expect(container.querySelector('input[name=registration_mode_input]')).toBeNull();
  });

  it('(vakt) eldre klubbspill med «Åpen» og «Lag» lagres som før: modusvalget står, og lagret modus sendes', () => {
    const row = editRow({
      game_mode: 'texas_scramble',
      mode_config: { kind: 'texas_scramble', team_size: 4, teams_count: 1, team_handicap_pct: 10 },
      registration_mode: 'open',
      registration_type: 'team',
    });
    const { container } = renderEdit(row, EIGHT_PLAYERS.slice(0, 2), [
      { user_id: 'u0', team_number: 1, flight_number: 1, tee_gender: 'mens' },
      { user_id: 'u1', team_number: 1, flight_number: 1, tee_gender: 'mens' },
    ]);

    expect(screen.getByTestId('save-changes')).toBeEnabled();
    expect(container.querySelector('input[name=registration_mode_input]')).not.toBeNull();
    expect(
      (container.querySelector('input[type=hidden][name=registration_mode]') as HTMLInputElement).value,
    ).toBe('open');
  });

  // #2447: «Rediger spill» reads the same `mode*` keys as step 4, with its own
  // look (a selection circle, no visibility pill).
  it('«Rediger spill» viser de tre nye titlene og undertekstene', () => {
    const row = editRow({
      game_mode: 'texas_scramble',
      mode_config: { kind: 'texas_scramble', team_size: 4, teams_count: 1, team_handicap_pct: 10 },
      registration_mode: 'open',
      registration_type: 'team',
    });
    renderEdit(row, EIGHT_PLAYERS.slice(0, 2), [
      { user_id: 'u0', team_number: 1, flight_number: 1, tee_gender: 'mens' },
      { user_id: 'u1', team_number: 1, flight_number: 1, tee_gender: 'mens' },
    ]);

    expect(screen.getByRole('radio', { name: /jeg velger dem nå/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /de ber om plass, jeg godkjenner/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /åpen påmelding/i })).toBeChecked();
    // The visibility pill is gone: «Privat» stands once, in the subtitle.
    expect(screen.queryByText(/^(privat|oppdagbar)$/i)).toBeNull();
    expect(screen.getByText('Bare de du velger, er med. Privat.')).toBeInTheDocument();
    expect(screen.getByText('Spillet vises i Finn turneringer.')).toBeInTheDocument();
    expect(
      screen.getByText('Alle med lenken kan melde seg på. Spillet vises i Finn turneringer.'),
    ).toBeInTheDocument();
  });
  // #2566: the edit form shows the team handicap in the organiser's unit, %
  // of the team average, through the same field as the wizard (Type C, with
  // numbers on purpose: this is the only test proving GameForm renders
  // TeamHandicapField). The stored value stays % of the sum.
  it('Texas 3-mannslag: lag-handicapet vises som snitt-prosent, lagres som sum-prosent (#2566)', () => {
    const row = editRow({
      group_id: null,
      game_mode: 'texas_scramble',
      mode_config: { kind: 'texas_scramble', team_size: 3, teams_count: 2, team_handicap_pct: 26.67 },
    });
    const players = EIGHT_PLAYERS.slice(0, 6);
    const { container } = renderEdit(
      row,
      players,
      players.map((p, i) => ({
        user_id: p.id,
        team_number: i < 3 ? 1 : 2,
        flight_number: i < 3 ? 1 : 2,
        tee_gender: 'mens' as const,
      })),
    );

    const hidden = () =>
      container.querySelectorAll<HTMLInputElement>('input[type=hidden][name=texas_team_handicap_pct]');
    const input = container.querySelector<HTMLInputElement>('#texas_team_handicap_pct__input');
    expect(input).not.toBeNull();

    // (i) 26.67 % of the sum on a 3-player team is 80 % of the average.
    expect(input!.value).toBe('80');
    // (ii) Opening the form does not change the stored value; one field sends it.
    expect(hidden()).toHaveLength(1);
    expect(hidden()[0].value).toBe('26.67');
    // (iii) A whole number on a step-1 field: the browser no longer blocks the save.
    expect(input!.step).toBe('1');
    expect(Number.isInteger(Number(input!.value))).toBe(true);
    expect(input!.validity.stepMismatch).toBe(false);

    // (iv) 90 % of the average is stored as 30 % of the sum.
    fireEvent.change(input!, { target: { value: '90' } });
    expect(hidden()).toHaveLength(1);
    expect(hidden()[0].value).toBe('30');
  });

  function renderTexasEdit(modeConfig: EditGameRow['mode_config'], teamSize: number) {
    const players = EIGHT_PLAYERS.slice(0, 2 * teamSize);
    return renderEdit(
      editRow({ group_id: null, game_mode: 'texas_scramble', mode_config: modeConfig }),
      players,
      players.map((p, i) => ({
        user_id: p.id,
        team_number: i < teamSize ? 1 : 2,
        flight_number: i < teamSize ? 1 : 2,
        tee_gender: 'mens' as const,
      })),
    );
  }

  it('lagret rad over taket (80 av summen på 3-mannslag): feltet viser 240, lagring er sperret (#2566)', () => {
    const { container } = renderTexasEdit(
      { kind: 'texas_scramble', team_size: 3, teams_count: 2, team_handicap_pct: 80 },
      3,
    );
    expect(container.querySelector<HTMLInputElement>('#texas_team_handicap_pct__input')!.value).toBe('240');
    expect(
      container.querySelector<HTMLInputElement>('input[type=hidden][name=texas_team_handicap_pct]')!.value,
    ).toBe('80');
    expect(screen.getByTestId('save-changes')).toBeDisabled();
  });

  it('lagret rad uten lag-handicap (4-mannslag): feltet får standarden, ikke «Brutto» (#2566)', () => {
    // Old data without team_handicap_pct: the form seeds the default for the
    // team size (10 % of the sum = 40 % of the average) and shows it in
    // «Egen prosent», instead of a «Brutto» field that sends NaN and blocks
    // the save. The row has no rule either (#3002), so the form posts none.
    const { container } = renderTexasEdit(
      { kind: 'texas_scramble', team_size: 4 } as unknown as EditGameRow['mode_config'],
      4,
    );
    expect(
      container.querySelector<HTMLInputElement>('input[name=texas_team_handicap_rule__choice]:checked')!.value,
    ).toBe('pct');
    expect(
      container.querySelector<HTMLInputElement>('input[type=hidden][name=texas_team_handicap_rule]')!.value,
    ).toBe('');
    expect(container.querySelector<HTMLInputElement>('#texas_team_handicap_pct__input')!.value).toBe('40');
    expect(
      container.querySelector<HTMLInputElement>('input[type=hidden][name=texas_team_handicap_pct]')!.value,
    ).toBe('10');
    expect(screen.getByTestId('save-changes')).toBeEnabled();
  });
});

// #2570: the guest stop is a publish rule. Saving a round that is already
// scheduled is never blocked by it; publishing a draft with only guests and
// «bare inviterte» still is.
describe('GameForm — bare gjester (#2570)', () => {
  const guest = { ...makePlayer('g-1', 'Gjest En'), isGuest: true };
  const initialValues = {
    name: 'Gjesterunden',
    course_id: 'course-1',
    tee_box_id: 'tee-1',
    scheduled_tee_off_at: FUTURE_TEE_OFF,
    game_mode: 'stableford' as const,
    team_size: 1 as const,
    players: [{ user_id: 'g-1', team_number: null, flight_number: null }],
  };

  it('edit-scheduled med bare gjester og bare inviterte: «Lagre endringer» er aktiv', () => {
    render(
      <GameForm
        courses={COURSES}
        players={[guest]}
        initialValues={initialValues}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
      />,
    );
    expect(screen.getByRole('button', { name: /lagre endringer/i })).toBeEnabled();
    expect(document.getElementById('publish-missing')).not.toBeInTheDocument();
  });

  it('edit-draft med bare gjester: publiseringen er fortsatt stengt', () => {
    render(
      <GameForm
        courses={COURSES}
        players={[guest]}
        initialValues={initialValues}
        mode={{
          kind: 'edit-draft',
          gameId: 'game-1',
          saveDraftAction: async () => {},
          publishAction: async () => {},
        }}
      />,
    );
    expect(screen.getByRole('button', { name: /^publiser/i })).toBeDisabled();
  });
});

describe('GameForm — one part of «Rediger spill» (#2322)', () => {
  it('view="bane" shows the course alone and still posts every other field', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        initialValues={{
          name: 'Lørdagsrunden',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          game_mode: 'stableford',
          team_size: 1,
          lock_game_mode: true,
          players: [{ user_id: 'u0', team_number: null, flight_number: 1 }],
        }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        view="bane"
        editNav={{
          baseHref: '/games/game-1/rediger',
          deleteHref: '/games/game-1/slett',
          startlistHref: '/admin/games/game-1/startlista',
          playersHref: '/games/game-1/spillere',
          startBlock: null,
          playersLocked: false,
          flightCount: 1,
          title: 'Lørdagsrunden',
          statusLabel: 'Planlagt',
        }}
      />,
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Bane' })).toBeInTheDocument();
    expect(screen.getByTestId('course-search')).toBeVisible();
    expect(screen.getByTestId('tee-buttons')).toBeVisible();
    expect(container.querySelector('#name')).not.toBeVisible();
    expect(screen.getByRole('radiogroup', { name: 'Dato', hidden: true })).not.toBeVisible();
    // The other panels are mounted but hidden, never Disclosures.
    expect(container.querySelector('details')).toBeNull();

    const form = container.querySelector('form') as HTMLFormElement;
    const data = new FormData(form);
    expect(data.get('name')).toBe('Lørdagsrunden');
    expect(data.get('game_mode')).toBe('stableford');
    expect(data.get('player_0_id')).toBe('u0');
    expect(data.get('scheduled_tee_off_at')).toBe(FUTURE_TEE_OFF);
    expect(data.get('edit_section')).toBe('bane');

    expect(screen.getByRole('button', { name: /lagre endringer/i })).toBeInTheDocument();
    expect(screen.getByTestId('edit-section-cancel')).toHaveAttribute(
      'href',
      expect.stringContaining('/games/game-1/rediger'),
    );
  });
});

describe('GameForm — a round that cup matches read (#3174)', () => {
  // The players part is not on the page then, so what it lacks can not be put right here.
  it.each([
    [true, 'saves without judging the players'],
    [false, 'an ordinary game still waits for its players'],
  ])('playersLocked=%s: %s', (playersLocked) => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        initialValues={{
          name: 'Bakre ni',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          game_mode: 'best_ball',
          lock_game_mode: true,
          players: [
            { user_id: 'u0', team_number: 1, flight_number: 1 },
            { user_id: 'u1', team_number: 1, flight_number: 1 },
            { user_id: 'u2', team_number: 2, flight_number: 1 },
          ],
        }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        view="navn-og-tid"
        editNav={{
          baseHref: '/games/game-1/rediger',
          deleteHref: '/games/game-1/slett',
          startlistHref: '/admin/games/game-1/startlista',
          playersHref: '/games/game-1/spillere',
          startBlock: null,
          playersLocked,
          flightCount: 1,
          title: 'Bakre ni',
          statusLabel: 'Planlagt',
        }}
      />,
    );
    const save = screen.getByRole('button', { name: /lagre endringer/i });
    if (playersLocked) expect(save).toBeEnabled();
    else expect(save).toBeDisabled();
    expect(document.getElementById('publish-missing') === null).toBe(playersLocked);
  });

  // The cup stores a lady as Dame also where the tee has no ladies' numbers. Sent as
  // Herre, the save would change a category the organiser did not touch.
  it.each([
    [true, null, null],
    [false, 'M', ''],
  ])('playersLocked=%s: the form sends the category %s and the own tee %s', (playersLocked, gender, teeBox) => {
    const { container } = render(
      <GameForm
        courses={[{ id: 'course-1', name: 'Losby', tee_boxes: [{ id: 'tee-1', name: '57', has_mens: true, has_ladies: false, has_juniors: false }] }]}
        players={EIGHT_PLAYERS.map((p) => (p.id === 'u0' ? { ...p, gender: 'ladies' as const } : p))}
        initialValues={{
          name: 'Bakre ni',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          game_mode: 'best_ball',
          lock_game_mode: true,
          players: [{ user_id: 'u0', team_number: 1, flight_number: 1 }],
          player_genders: { u0: 'D' },
        }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        view="navn-og-tid"
        editNav={{
          baseHref: '/games/game-1/rediger',
          deleteHref: '/games/game-1/slett',
          startlistHref: '/admin/games/game-1/startlista',
          playersHref: '/games/game-1/spillere',
          startBlock: null,
          playersLocked,
          flightCount: 1,
          title: 'Bakre ni',
          statusLabel: 'Planlagt',
        }}
      />,
    );
    const data = new FormData(container.querySelector('form')!);
    expect(data.get('player_0_id')).toBe('u0');
    expect(data.get('player_u0_gender')).toBe(gender);
    expect(data.get('player_u0_tee_box')).toBe(teeBox);
  });
});

describe('GameForm — a passed tee-off in another part (#2322)', () => {
  it('«Bane» says why the save is grey and links to «Navn og tid»', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        initialValues={{
          name: 'Lørdagsrunden',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: '2020-01-01T09:00',
          game_mode: 'stableford',
          team_size: 1,
          lock_game_mode: true,
          players: [{ user_id: 'u0', team_number: null, flight_number: 1 }],
        }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        view="bane"
        editNav={{
          baseHref: '/games/game-1/rediger',
          deleteHref: '/games/game-1/slett',
          startlistHref: '/admin/games/game-1/startlista',
          playersHref: '/games/game-1/spillere',
          startBlock: null,
          playersLocked: false,
          flightCount: 1,
          title: 'Lørdagsrunden',
          statusLabel: 'Planlagt',
        }}
      />,
    );
    const save = screen.getByRole('button', { name: /lagre endringer/i });
    expect(save).toBeDisabled();
    expect(save.getAttribute('aria-describedby')).toContain('tee-off-past-hint');
    const hint = document.getElementById('tee-off-past-hint') as HTMLElement;
    expect(hint).toBeVisible();
    expect(hint).toHaveTextContent(/fortiden/);
    expect(within(hint).getByRole('link', { name: 'Endre navn og tid' })).toHaveAttribute(
      'href',
      expect.stringContaining('/games/game-1/rediger?del=navn-og-tid'),
    );
  });
});

describe('GameForm — «Si fra til gjengen» when the tee-off moves (#2480)', () => {
  // A scheduled round asks only when its tee-off field differs from the
  // stored one; the answer travels in the always-mounted notify_moved mirror.
  it('shows the switch, on, once the tee-off changes, and the mirror follows it', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={[makePlayer('u-first', 'Første Spiller')]}
        initialValues={{
          name: 'Lørdagsrunden',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: FUTURE_TEE_OFF,
          game_mode: 'stableford',
          team_size: 1,
          players: [{ user_id: 'u-first', team_number: null, flight_number: null }],
        }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        view="navn-og-tid"
      />,
    );
    const mirror = () =>
      (container.querySelector('input[type="hidden"][name="notify_moved"]') as HTMLInputElement).value;

    expect([screen.queryByTestId('notify-moved'), mirror()]).toEqual([null, '0']);

    const moved = FUTURE_TEE_OFF.replace(/T(\d\d)/, (_m, h: string) => `T${String((Number(h) + 1) % 24).padStart(2, '0')}`);
    setTeeOff(moved);

    const toggle = within(screen.getByTestId('notify-moved')).getByRole('switch', { name: 'Si fra til gjengen' });
    expect([(toggle as HTMLInputElement).checked, mirror()]).toEqual([true, '1']);
    expect(screen.getByText('Alle på lista får et varsel med den nye tiden.')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(mirror()).toBe('0');
  });

  it('a scheduled game given its first tee-off asks nothing: there was no old time to tell about', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={[makePlayer('u-first', 'Første Spiller')]}
        initialValues={{
          name: 'Cupkamp',
          course_id: 'course-1',
          tee_box_id: 'tee-1',
          scheduled_tee_off_at: '',
          game_mode: 'stableford',
          team_size: 1,
          players: [{ user_id: 'u-first', team_number: null, flight_number: null }],
        }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        view="navn-og-tid"
      />,
    );
    setTeeOff(FUTURE_TEE_OFF);

    expect(screen.queryByTestId('notify-moved')).toBeNull();
    expect((container.querySelector('input[type="hidden"][name="notify_moved"]') as HTMLInputElement).value).toBe('0');
  });
});

describe('GameForm — «Bane» and «Navn og tid» keep what the game has (#2448)', () => {
  const TWO_COURSES: CourseOption[] = [
    ...COURSES,
    {
      id: 'course-2',
      name: 'Byneset North',
      tee_boxes: [
        { id: 'tee-2a', name: 'Gul', color: 'yellow', has_mens: true, has_ladies: true, has_juniors: false },
        { id: 'tee-2b', name: 'Rød', color: 'red', has_mens: false, has_ladies: true, has_juniors: true },
      ],
    },
  ];
  const RECENT = [{ courseId: 'course-1', seasonRounds: 2, lastPlayedDay: '2026-10-24' }];

  function renderEdit(view: 'bane' | 'navn-og-tid', values: { course_id: string; tee_box_id: string; scheduled_tee_off_at: string }) {
    return render(
      <GameForm
        courses={TWO_COURSES}
        players={[makePlayer('u0', 'Første Spiller')]}
        recentCourses={RECENT}
        teeOffNow="2026-11-04T08:30"
        initialValues={{
          name: 'Onsdagsrunden',
          game_mode: 'stableford',
          team_size: 1,
          players: [{ user_id: 'u0', team_number: null, flight_number: null }],
          ...values,
        }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        view={view}
      />,
    );
  }

  it('a course outside your recent ones stands first as «Valgt», with its tee pressed', () => {
    renderEdit('bane', { course_id: 'course-2', tee_box_id: 'tee-2b', scheduled_tee_off_at: '2026-11-11T13:30' });
    const cards = screen.getAllByTestId('recent-course-card');
    expect(cards.map((c) => [c.dataset.courseId, c.getAttribute('aria-pressed')])).toEqual([
      ['course-2', 'true'],
      ['course-1', 'false'],
    ]);
    expect(cards[0]).toHaveTextContent('Valgt');
    const pressed = screen.getAllByTestId('tee-button').filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed.map((b) => b.dataset.teeId)).toEqual(['tee-2b']);
  });

  it('a tee-off on another day marks «Annen dag», with the date and the time in the fields', () => {
    renderEdit('navn-og-tid', { course_id: 'course-2', tee_box_id: 'tee-2b', scheduled_tee_off_at: '2026-11-11T13:30' });
    expect(screen.getByRole('radio', { name: 'Annen dag' })).toBeChecked();
    expect(screen.getByLabelText('Velg dag')).toHaveValue('2026-11-11');
    expect(screen.getByLabelText('Velg tid')).toHaveValue('13:30');
  });

  // As with the dropdown on main: the stored id matched no option, React showed
  // the placeholder, the form posted an empty tee and `required` held the save
  // until the organiser picked a tee again (contract §5).
  it('a tee archived since the game was made counts as no tee: nothing pressed, the save waits for a new tee', () => {
    const { container } = renderEdit('bane', {
      course_id: 'course-2',
      tee_box_id: 'tee-archived',
      scheduled_tee_off_at: FUTURE_TEE_OFF,
    });
    expect(screen.getAllByTestId('tee-button').some((b) => b.getAttribute('aria-pressed') === 'true')).toBe(false);
    const form = container.querySelector('form') as HTMLFormElement;
    expect(new FormData(form).get('tee_box_id')).toBe('');
    const save = screen.getByRole('button', { name: /lagre endringer/i });
    expect(save).toBeDisabled();
    expect(document.getElementById('publish-missing')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Rød/ }));
    expect(new FormData(form).get('tee_box_id')).toBe('tee-2b');
    expect(save).toBeEnabled();
  });

  it('a new course and tee reach the save', () => {
    const { container } = renderEdit('bane', { course_id: 'course-1', tee_box_id: 'tee-1', scheduled_tee_off_at: '2026-11-11T13:30' });
    fireEvent.focus(screen.getByTestId('course-search'));
    fireEvent.click(screen.getByRole('option', { name: 'Byneset North' }));
    fireEvent.click(screen.getByRole('button', { name: /^Gul/ }));
    const data = new FormData(container.querySelector('form') as HTMLFormElement);
    expect([data.get('course_id'), data.get('tee_box_id')]).toEqual(['course-2', 'tee-2a']);
  });
});

// #2478: «Rediger spill» uses the same team screen, so «Jevne lag» is there
// too. A scheduled game whose teams are saved: one press deals them again by
// handicap index, the best with the weakest.
describe('GameForm — «Jevne lag» i «Rediger spill» (#2478)', () => {
  const NO_OP_UPDATE = async () => {};
  const PLAYERS = [
    makePlayer('a', 'Ida Moen', 4.2),
    makePlayer('b', 'Jonas Berg', 9.4),
    makePlayer('c', 'Sondre Aas', 12.1),
    makePlayer('d', 'Anders Moe', 26.0),
  ];

  function renderEdit(gameMode: 'best_ball' | 'fourball_matchplay') {
    render(
      <GameForm
        courses={COURSES}
        players={PLAYERS}
        initialValues={{
          game_mode: gameMode,
          team_size: 2,
          // Saved as a, b on team 1 and c, d on team 2.
          players: PLAYERS.map((p, i) => ({
            user_id: p.id,
            team_number: i < 2 ? 1 : 2,
            flight_number: 1,
          })),
        }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: NO_OP_UPDATE }}
      />,
    );
  }

  it('best ball: «Jevne lag» setter Ida med Anders og Jonas med Sondre', () => {
    renderEdit('best_ball');
    fireEvent.click(screen.getByRole('button', { name: 'Jevne lag' }));
    const card1 = within(screen.getByTestId('team-card-1'));
    expect(card1.getByRole('button', { name: 'Ida Moen' })).toBeInTheDocument();
    expect(card1.getByRole('button', { name: 'Anders Moe' })).toBeInTheDocument();
    expect(card1.getByTestId('team-hcp')).toHaveTextContent('Sum HCP30,2');
    expect(within(screen.getByTestId('team-card-2')).getByTestId('team-hcp')).toHaveTextContent(
      'Sum HCP21,5',
    );
  });

  it('fourball matchplay: knappen står uten «Trekk tilfeldig», og linja sier «mellom sidene»', () => {
    renderEdit('fourball_matchplay');
    expect(screen.queryByTestId('draw-random-teams')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Jevne lag' }));
    expect(
      within(screen.getByTestId('team-card-1')).getByRole('button', { name: 'Anders Moe' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('balance-line')).toHaveTextContent(
      'Det skiller 8,7 i samlet handicap mellom sidene.',
    );
  });
});

describe('GameForm — «Hull» (#3198)', () => {
  // Type C: the pills have no name; the always-mounted mirror is what the save reads.
  it('the chosen pill is what the form posts, and a nine-hole course says it is played twice', () => {
    const nine = [{ ...COURSES[0]!, nineHoles: true }];
    const { container } = render(
      <GameForm
        courses={nine}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{ kind: 'create', createDraftAction: NO_OP, createAndPublishAction: NO_OP }}
        initialValues={{ game_mode: 'singles_matchplay', course_id: nine[0]!.id }}
      />,
    );
    fireEvent.focus(screen.getByTestId('course-search'));
    expect(screen.getByTestId('course-search-option').textContent).toBe(`${nine[0]!.name} · 9 hull`);
    const posted = () => new FormData(container.querySelector('form')!).getAll('hole_choice');
    const group = within(screen.getByRole('radiogroup', { name: 'Hull' }));
    expect(group.getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['9 hull', '18 hull']);
    expect(posted()).toEqual(['full']);
    expect(screen.getByText('Dere spiller banen to ganger.')).toBeInTheDocument();
    fireEvent.click(group.getByRole('radio', { name: '9 hull' }));
    expect(posted()).toEqual(['front9']);
    expect(screen.queryByText('Dere spiller banen to ganger.')).not.toBeInTheDocument();
  });

  it('in a format without the hole choice a nine-hole course is played twice', () => {
    const nine = [{ ...COURSES[0]!, nineHoles: true }];
    render(
      <GameForm
        courses={nine}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{ kind: 'create', createDraftAction: NO_OP, createAndPublishAction: NO_OP }}
        initialValues={{ game_mode: 'stableford', course_id: nine[0]!.id }}
      />,
    );
    fireEvent.focus(screen.getByTestId('course-search'));
    expect(screen.getByTestId('course-search-option').textContent).toBe(
      `${nine[0]!.name} · 9 hull, spilles to ganger`,
    );
  });

  it('the course part posts the longest drive a round cut to nine gets, though the settings are hidden', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        initialValues={{
          game_mode: 'singles_matchplay',
          course_id: COURSES[0]!.id,
          side_tournament_enabled: true,
        }}
        view="bane"
      />,
    );
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Hull' })).getByRole('radio', { name: 'Første ni' }),
    );
    expect(new FormData(container.querySelector('form')!).getAll('side_ld_count')).toEqual(['1']);
  });

  it('a side tournament switched on for nine holes has a contest, and says so when it has none', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        initialValues={{
          game_mode: 'singles_matchplay',
          course_id: COURSES[0]!.id,
          hole_rule: { kind: 'choice', choice: 'front9' },
        }}
      />,
    );
    const posted = () => new FormData(container.querySelector('form')!).getAll('side_ld_count');
    fireEvent.click(screen.getByRole('switch', { name: /legg til sideturnering/i }));
    expect(posted()).toEqual(['1']);
    expect(screen.queryByTestId('side-needs-contest')).toBeNull();
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: /lengste drive/i })).getByRole('radio', { name: '0' }),
    );
    expect(posted()).toEqual(['0']);
    expect(screen.getByTestId('side-needs-contest')).toBeInTheDocument();
  });

  // The pill the form chose is already checked, and a native radio fires no
  // change event then. The press still makes the count the organiser's own.
  it.each([
    ['nothing: back to 0', null, '0'],
    ['a press on 1: stays 1', 'press', '1'],
    ['a prize for it: stays 1', 'prize', '1'],
  ])('the longest drive the form raised, after «Alle 18» and %s', (_name, does, expected) => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        initialValues={{
          game_mode: 'singles_matchplay',
          course_id: COURSES[0]!.id,
          side_tournament_enabled: true,
        }}
      />,
    );
    const posted = () => new FormData(container.querySelector('form')!).getAll('side_ld_count');
    const holes = within(screen.getByRole('radiogroup', { name: 'Hull' }));
    fireEvent.click(holes.getByRole('radio', { name: 'Første ni' }));
    expect(posted()).toEqual(['1']);
    if (does === 'press') {
      fireEvent.click(
        within(screen.getByRole('radiogroup', { name: /lengste drive/i })).getByRole('radio', { name: '1' }),
      );
    }
    if (does === 'prize') {
      fireEvent.click(screen.getByTestId('prizes-toggle'));
      fireEvent.change(screen.getByTestId('prize-ld_1-desc'), { target: { value: 'Ny driver' } });
    }
    fireEvent.click(holes.getByRole('radio', { name: 'Alle 18' }));
    expect(posted()).toEqual([expected]);
    if (does === 'prize') {
      const fd = new FormData(container.querySelector('form')!);
      const shape = { hasPodium: false, ldCount: Number(posted()[0]), ctpCount: 0 };
      expect(parsePrizesFromFormData(fd, shape)).toEqual([expect.objectContaining({ category: 'longest_drive', description: 'Ny driver' })]);
    }
  });

  it('a cup match over 1–9 keeps a side hole outside its stretch, as a whole round does', () => {
    const { container } = render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS.slice(0, 2)}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        initialValues={{
          game_mode: 'singles_matchplay',
          course_id: COURSES[0]!.id,
          hole_rule: { kind: 'fixed', range: { from: 1, to: 9 } },
          side_tournament_enabled: true,
          side_ctp_count: 1,
          side_ctp_holes: [14],
        }}
      />,
    );
    expect(new FormData(container.querySelector('form')!).getAll('side_ctp_hole_1')).toEqual(['14']);
  });
});

describe('GameForm: a guest who is typed and not added (#3174)', () => {
  const STOP = 'Trykk «Legg til gjest» først, eller tøm feltene.';
  const saved = vi.fn(NO_OP);
  const initialValues = { name: 'Runden', course_id: 'course-1', tee_box_id: 'tee-1', game_mode: 'stableford' as const, scheduled_tee_off_at: FUTURE_TEE_OFF, players: [{ user_id: 'u0', team_number: null, flight_number: null }, { user_id: 'u1', team_number: null, flight_number: null }] };
  const typeGuest = () => {
    fireEvent.click(screen.getByRole('button', { name: /^legg til gjest/i }));
    fireEvent.change(screen.getByPlaceholderText('Navn på gjesten'), { target: { value: 'Anna' } });
  };
  const hcp = () => screen.getByPlaceholderText(/plusshandicap/);

  it.each(['Lagre utkast', 'Publiser'])('a draft: «%s» stops at the field, in an opened panel', async (button) => {
    saved.mockClear();
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        initialValues={initialValues}
        mode={{ kind: 'edit-draft', gameId: 'g1', saveDraftAction: saved, publishAction: saved }}
      />,
    );
    typeGuest();
    const save = screen.getByRole('button', { name: new RegExp(`^${button}`, 'i') });
    await act(async () => fireEvent.click(save));
    expect(saved).not.toHaveBeenCalled();
    expect(hcp()).toHaveAccessibleDescription(STOP);
    expect(hcp().closest('details')).toHaveAttribute('open');

    fireEvent.change(screen.getByPlaceholderText('Navn på gjesten'), { target: { value: '' } });
    await act(async () => fireEvent.click(save));
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('a guest in the draft stands in the list, another guest does not', () => {
    const guest = (id: string, name: string) => ({ ...makePlayer(id, name), isGuest: true });
    render(
      <GameForm
        courses={COURSES}
        players={[...EIGHT_PLAYERS, guest('there', 'Gjest A'), guest('before', 'Gjest B')]}
        initialValues={{
          ...initialValues,
          players: [...initialValues.players, { user_id: 'there', team_number: null, flight_number: null }],
        }}
        mode={{ kind: 'edit-draft', gameId: 'g1', saveDraftAction: saved, publishAction: saved }}
      />,
    );
    expect(screen.getAllByText('Gjest A').length).toBeGreaterThan(0);
    expect(screen.queryByText('Gjest B')).toBeNull();
  });

  const openRow = () => screen.getByRole('button', { name: /^legg til gjest/i, expanded: true });
  const nameField = () => screen.queryByPlaceholderText<HTMLInputElement>('Navn på gjesten');

  it('closing the row keeps what was typed, and a save opens it again', async () => {
    saved.mockClear();
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        initialValues={initialValues}
        mode={{ kind: 'edit-draft', gameId: 'g1', saveDraftAction: saved, publishAction: saved }}
      />,
    );
    typeGuest();
    fireEvent.click(openRow());
    expect(nameField()).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /^lagre utkast/i })));
    expect(saved).not.toHaveBeenCalled();
    expect(nameField()).toHaveValue('Anna');
    expect(document.activeElement).toBe(hcp());
    expect(hcp()).toHaveAccessibleDescription(STOP);
  });

  it('a planned round: the form is open when you come back, and a save from another part says where', async () => {
    saved.mockClear();
    const form = (view: 'spillere' | 'overview' | 'navn-og-tid') => (
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        initialValues={initialValues}
        mode={{ kind: 'edit-scheduled', gameId: 'g1', updateAction: saved }}
        view={view}
        editNav={{
          baseHref: '/games/g1/rediger',
          deleteHref: '/games/g1/slett',
          startlistHref: '/admin/games/g1/startlista',
          playersHref: '/games/g1/spillere',
          startBlock: null,
          playersLocked: false,
          flightCount: 1,
          title: 'Runden',
          statusLabel: 'Planlagt',
        }}
      />
    );
    const { rerender } = render(form('spillere'));
    typeGuest();
    rerender(form('overview'));
    rerender(form('navn-og-tid'));
    const save = () => screen.getByTestId('save-changes');
    expect(screen.queryByText(STOP)).toBeNull();
    await act(async () => fireEvent.click(save()));
    expect(saved).not.toHaveBeenCalled();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(STOP);
    expect(within(alert).getByRole('link')).toHaveAttribute('href', expect.stringContaining('/games/g1/rediger?del=spillere'));
    expect(save()).toHaveAccessibleDescription(expect.stringContaining(STOP));

    rerender(form('spillere'));
    expect(nameField()).toHaveValue('Anna');
    fireEvent.change(nameField()!, { target: { value: '' } });
    await act(async () => fireEvent.click(save()));
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('the count over the players is read out when it changes', () => {
    render(
      <GameForm
        courses={COURSES}
        players={EIGHT_PLAYERS}
        initialValues={initialValues}
        mode={{ kind: 'edit-draft', gameId: 'g1', saveDraftAction: saved, publishAction: saved }}
      />,
    );
    expect(screen.getAllByText('2 spillere valgt').some((el) => el.closest('[aria-live="polite"]'))).toBe(true);
  });
});
