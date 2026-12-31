import { describe, it, expect } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { GameForm, type CourseOption, type InitialValues, type PlayerOption } from './GameForm';
import type { EditNav } from './EditOverview';
import { AddressMessage, AddressMessageScope } from '@/components/ui/AddressMessage';

// «Rediger spill» for a scheduled game (#2322): the overview is GameForm's
// `view="overview"`, so it reads the same form state the parts save.

const FUTURE_TEE_OFF = (() => {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
})();

const COURSES: CourseOption[] = [
  {
    id: 'course-1',
    name: 'Byneset North',
    tee_boxes: [{ id: 'tee-1', name: 'Gul', has_mens: true, has_ladies: true, has_juniors: false }],
  },
];

const PLAYERS: PlayerOption[] = Array.from({ length: 12 }, (_, i) => ({
  id: `u${i}`,
  name: `Spiller ${i + 1}`,
  nickname: null,
  hcp_index: 18,
  pending: false,
  gender: null,
  level: 'normal',
}));

// Twelve players, ten in three flights and two without one.
const INITIAL: InitialValues = {
  name: 'Lørdagsrunden',
  course_id: 'course-1',
  tee_box_id: 'tee-1',
  scheduled_tee_off_at: FUTURE_TEE_OFF,
  game_mode: 'stableford',
  team_size: 1,
  lock_game_mode: true,
  hcp_allowance_pct: '85',
  players: PLAYERS.map((p, i) => ({
    user_id: p.id,
    team_number: null,
    flight_number: i < 10 ? Math.floor(i / 4) + 1 : null,
  })),
};

const NAV: EditNav = {
  playersLocked: false,
  baseHref: '/games/game-1/rediger',
  deleteHref: '/games/game-1/slett',
  startlistHref: '/admin/games/game-1/startlista',
  playersHref: '/games/game-1/spillere',
  startBlock: null,
  flightCount: 3,
  title: 'Lørdagsrunden',
  statusLabel: 'Planlagt',
};

function renderOverview(editNav: EditNav) {
  return render(
    <GameForm
      courses={COURSES}
      players={PLAYERS}
      initialValues={INITIAL}
      mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
      view="overview"
      editNav={editNav}
    />,
  );
}

describe('EditOverview (#2322)', () => {
  it('lists six parts, each with «Endre» to ?del=, and no form', () => {
    const { container } = renderOverview(NAV);
    expect(container.querySelector('form')).toBeNull();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(6);
    const hrefs = items.map((li) => within(li).getByRole('link').getAttribute('href'));
    for (const part of ['navn-og-tid', 'bane', 'format', 'spillere', 'pamelding', 'innstillinger']) {
      expect(hrefs.some((h) => h?.endsWith(`/games/game-1/rediger?del=${part}`))).toBe(true);
    }
    expect(screen.getByRole('link', { name: 'Endre bane' })).toBeInTheDocument();

    expect(screen.getByRole('heading', { level: 1, name: 'Lørdagsrunden' })).toBeInTheDocument();
    expect(screen.getByTestId('edit-row-bane')).toHaveTextContent('Byneset North · Tee: Gul');
    expect(screen.getByTestId('edit-row-format')).toHaveTextContent('85 % handicap');
    expect(screen.getByTestId('edit-row-spillere')).toHaveTextContent('12 spillere · 3 flighter');
    // #2460: a standalone round says whether it repeats.
    expect(screen.getByTestId('edit-row-innstillinger')).toHaveTextContent('Sideturnering av · Gjentas ikke');
    expect(screen.getByTestId('edit-row-bane')).toHaveAttribute('data-status', 'ok');
    expect(screen.getByTestId('edit-overview-autostart')).toHaveTextContent(/^Starter av seg selv /);
    expect(screen.getByTestId('edit-overview-delete')).toHaveAttribute(
      'href',
      expect.stringContaining('/games/game-1/slett'),
    );
    // No start action, no start button.
    expect(screen.queryByTestId('start-scheduled-game')).toBeNull();
  });

  // #3174: the save refuses other players than the matches have.
  it('a round that cup matches read has no «Spillere» or «Påmelding» to change', () => {
    renderOverview({
      ...NAV,
      playersLocked: true,
      startBlock: { reason: 'unassigned_teams', message: 'Kari mangler lag.', unassignedCount: 0 },
    });
    // The reason had its row; now it stands under the list.
    expect(screen.getByTestId('edit-overview-block')).toHaveTextContent('Kari mangler lag.');
    expect(screen.queryByTestId('edit-row-pamelding')).toBeNull();
    expect(screen.queryByTestId('edit-row-spillere')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('a ball in a knockout has no «Påmelding» and does not repeat (#3199)', () => {
    render(
      <GameForm
        courses={COURSES}
        players={PLAYERS}
        initialValues={{ ...INITIAL, game_mode: 'mini_cup', knockout_ball: true, repeat_weekly_linked: true }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        view="overview"
        editNav={NAV}
      />,
    );
    expect(screen.queryByTestId('edit-row-pamelding')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByTestId('edit-row-innstillinger')).not.toHaveTextContent('Gjentas');
  });

  it('#3198: a match over the back nine names its holes on the course row', () => {
    render(
      <GameForm
        courses={COURSES}
        players={PLAYERS}
        initialValues={{
          ...INITIAL,
          game_mode: 'singles_matchplay',
          players: PLAYERS.slice(0, 2).map((p, i) => ({ user_id: p.id, team_number: i + 1, flight_number: 1 })),
          hole_rule: { kind: 'choice', choice: 'back9' },
          side_tournament_enabled: true,
        }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        view="overview"
        editNav={NAV}
      />,
    );
    expect(screen.getByTestId('edit-row-bane')).toHaveTextContent('Byneset North · Tee: Gul · Siste ni');
    // Switched on, but without a hole contest there is nothing to win over nine holes.
    expect(screen.getByTestId('edit-row-innstillinger')).toHaveTextContent('Sideturnering av');
  });

  it('#3099: a round in another zone says its clock and «lokal tid» in the autostart line', () => {
    render(
      <GameForm
        courses={COURSES}
        players={PLAYERS}
        initialValues={{ ...INITIAL, scheduled_tee_off_at: `${FUTURE_TEE_OFF.slice(0, 10)}T10:00`, timezone: 'Asia/Dubai' }}
        mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => {} }}
        view="overview"
        editNav={NAV}
      />,
    );
    expect(screen.getByTestId('edit-overview-autostart')).toHaveTextContent(/ 10:00 lokal tid$/);
  });

  it('#3174: a match in a finished cup says why there is no start, and promises none', () => {
    renderOverview({ ...NAV, startClosed: 'Cupen ble avsluttet før matchen var spilt.' });
    expect(screen.getByTestId('edit-overview-start-closed')).toHaveTextContent('Cupen ble avsluttet før matchen var spilt.');
    expect(screen.queryByTestId('start-scheduled-game')).toBeNull();
    expect(screen.queryByTestId('edit-overview-autostart')).toBeNull();
  });

  it('players without a flight: the amber line and the Startlista link on Spillere, and no autostart', () => {
    renderOverview({
      ...NAV,
      startBlock: { reason: 'unassigned_flights', message: null, unassignedCount: 2 },
      start: { action: async () => {}, label: 'Start runden nå', confirmText: 'Sikker?' },
    });
    const row = screen.getByTestId('edit-row-spillere');
    expect(within(row).getByText('2 uten flight')).toHaveClass('text-warning-text');
    expect(within(row).getByTestId('edit-overview-startlist-link')).toHaveAttribute(
      'href',
      expect.stringContaining('/admin/games/game-1/startlista'),
    );
    // Orchestrator's decision 25.10: the line never says the round starts by
    // itself while something stops the start (as the Sekretariat's start card).
    expect(screen.queryByTestId('edit-overview-autostart')).toBeNull();
    expect(screen.getByTestId('start-scheduled-game')).toHaveTextContent('Start runden nå');
  });

  // #3174: «Spillere» is not among the parts of a cup round, so the way out is a link.
  it('a player in no match: the sentence and the link to the players', () => {
    renderOverview({
      ...NAV,
      playersLocked: true,
      startBlock: { reason: 'player_outside_matches', message: 'Noen er ikke med.', unassignedCount: 0 },
    });
    const block = screen.getByTestId('edit-overview-block');
    expect(within(block).getByText('Noen er ikke med.')).toBeInTheDocument();
    expect(within(block).getByRole('link', { name: 'Åpne spillerlista' })).toHaveAttribute('href', expect.stringContaining('/games/game-1/spillere'));
  });

  it('another reason to stop the start sits on the row it belongs to', () => {
    renderOverview({
      ...NAV,
      startBlock: { reason: 'tee_missing_rating', message: 'Teen mangler rating.', unassignedCount: 0 },
    });
    expect(within(screen.getByTestId('edit-row-bane')).getByText('Teen mangler rating.')).toBeInTheDocument();
    expect(within(screen.getByTestId('edit-row-spillere')).queryByText('Teen mangler rating.')).toBeNull();
  });
});

// The action answers a refusal, so the form is still there. React resets it when the save
// ends: the next save then sent what was stored before, while the cards showed the new choice.
describe('a refused save in «Rediger spill»', () => {
  it.each(['brutto', 'require_peer_approval', 'reveal', 'side_tournament_enabled', 'repeat_weekly'])(
    '%s: the choice stands, and the next save sends it',
    async (choice) => {
      const sent: string[][] = [];
      const { container } = render(
        <GameForm
          courses={COURSES}
          players={PLAYERS}
          initialValues={INITIAL}
          mode={{
            kind: 'edit-scheduled',
            gameId: 'game-1',
            updateAction: async (_id, data) => {
              sent.push([...data].map(([name, value]) => `${name}=${value}`));
              return { error: 'registration_cap_below_held', held: 4 };
            },
          }}
          view="full"
        />,
      );
      const field = () =>
        container.querySelector<HTMLInputElement>(`input[type=radio][value=${choice}], input[type=checkbox][name=${choice}]`)!;
      const save = () => act(async () => void fireEvent.click(screen.getByTestId('save-changes')));
      const before = field().checked;
      fireEvent.click(field());
      await save();
      expect(screen.getByTestId('game-form-error')).toHaveTextContent('4 spillere er alt med');
      expect(field().checked).toBe(!before);
      await save();
      expect(sent).toHaveLength(2);
      expect(sent[1]).toEqual(sent[0]);
    },
  );

  it('only the refusal is said: the message from the address goes', async () => {
    render(
      <AddressMessageScope>
        <AddressMessage>Klarte ikke å lagre spillerne</AddressMessage>
        <GameForm
          courses={COURSES}
          players={PLAYERS}
          initialValues={INITIAL}
          mode={{ kind: 'edit-scheduled', gameId: 'game-1', updateAction: async () => ({ error: 'tee_off_in_past' }) }}
          view="full"
        />
      </AddressMessageScope>,
    );
    expect(screen.getByText('Klarte ikke å lagre spillerne')).toBeInTheDocument();
    await act(async () => void fireEvent.click(screen.getByTestId('save-changes')));
    expect(screen.getByTestId('game-form-error')).toHaveTextContent('fortiden');
    expect(screen.queryByText('Klarte ikke å lagre spillerne')).toBeNull();
  });
});
