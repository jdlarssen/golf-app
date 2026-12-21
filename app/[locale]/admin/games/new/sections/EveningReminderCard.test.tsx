import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { startGroupsOf, type TeeTimePlayer } from '@/lib/games/flightTeeTimes';
import { EveningReminderCard, eveningReminderPreview, reminderWeekday } from './EveningReminderCard';

// #2450. Type B: the card says what the drawing says (Nyttspill-forslag-paminnelse,
// row 61), through the real catalog. Type A: what the preview is built from.

// Saturday 3 October 2026, 09:00 Oslo (summer, UTC+2).
const TEE_OFF = '2026-10-03T07:00:00.000Z';

const DRAWN = {
  game_id: '00000000-0000-4000-8000-000000000000',
  game_name: 'Lørdagsrunden',
  tee_off_at: TEE_OFF,
  timezone: 'Europe/Oslo',
  course_name: 'Byneset North',
  tee_name: 'Gul',
  flight_number: 1,
  flight_mates: ['Marte', 'Jonas', 'Anders'],
  flight_mates_more: 0,
};

describe('EveningReminderCard', () => {
  it('on from the start: the switch, the evening and the reminder as the drawing has it', () => {
    render(<EveningReminderCard checked onChange={vi.fn()} preview={DRAWN} />);
    expect(screen.getByText('Påminnelse')).toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: 'Minn gjengen på runden' });
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription('Kvelden før, kl. 20:00');

    const preview = screen.getByTestId('evening-reminder-preview');
    expect(screen.getByText('Slik ser den ut')).toBeInTheDocument();
    expect(preview).toHaveTextContent(
      [
        'T',
        'Tørny',
        'fre. kl. 20:00',
        'I morgen: Lørdagsrunden',
        '09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Marte, Jonas og Anders.',
      ].join(''),
    );
  });

  it('off: the switch says so and the preview goes', () => {
    const onChange = vi.fn();
    const { rerender } = render(<EveningReminderCard checked onChange={onChange} preview={DRAWN} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Minn gjengen på runden' }));
    expect(onChange).toHaveBeenCalledWith(false);

    rerender(<EveningReminderCard checked={false} onChange={onChange} preview={DRAWN} />);
    expect(screen.getByRole('switch', { name: 'Minn gjengen på runden' })).not.toBeChecked();
    expect(screen.queryByTestId('evening-reminder-preview')).toBeNull();
  });

  it('no time yet: the switch stands, without a preview', () => {
    render(<EveningReminderCard checked onChange={vi.fn()} preview={null} />);
    expect(screen.getByRole('switch', { name: 'Minn gjengen på runden' })).toBeChecked();
    expect(screen.queryByTestId('evening-reminder-preview')).toBeNull();
  });

  it('posts nothing itself: the hidden field carries the value', () => {
    const { container } = render(
      <form>
        <EveningReminderCard checked onChange={vi.fn()} preview={DRAWN} />
      </form>,
    );
    expect([...new FormData(container.querySelector('form')!).keys()]).toEqual([]);
  });
});

describe('eveningReminderPreview', () => {
  const p = (user_id: string, flight_number: number): TeeTimePlayer => ({
    user_id,
    flight_number,
    team_number: null,
    withdrawn_at: null,
  });
  const people = [
    { id: 'u1', name: 'Jørgen Larssen', nickname: null },
    { id: 'u2', name: 'Marte Hansen', nickname: null },
    { id: 'u3', name: 'Jonas Berg', nickname: 'Jonte' },
    { id: 'u4', name: null, nickname: null, email: 'anders@example.test' },
    { id: 'u5', name: 'Kari Lund', nickname: null },
  ];
  const groups = (players: TeeTimePlayer[]) =>
    startGroupsOf({
      game_mode: 'stableford',
      team_size: 1,
      scheduled_tee_off_at: TEE_OFF,
      tee_interval_minutes: 10,
      players,
    });
  const input = {
    name: ' Lørdagsrunden ',
    teeOffIso: TEE_OFF,
    zone: 'Europe/Oslo',
    courseName: 'Byneset North',
    roundTeeName: 'Gul',
    players: people,
    teeNameFor: (id: string) => (id === 'u1' ? 'Rød' : 'Gul'),
  };

  it('the first flight\'s first player: their tee and the first names of the others', () => {
    const preview = eveningReminderPreview({
      ...input,
      startGroups: groups([p('u1', 1), p('u2', 1), p('u3', 1), p('u4', 1), p('u5', 2), p('u6', 2)]),
    });
    expect(preview).toEqual({
      ...DRAWN,
      tee_name: 'Rød',
      flight_mates: ['Marte', 'Jonas', 'an•••@example.test'],
    });
  });

  it('a round that goes out as one group: no flight, the round\'s tee', () => {
    expect(eveningReminderPreview({ ...input, startGroups: [] })).toMatchObject({
      flight_number: null,
      flight_mates: [],
      flight_mates_more: 0,
      tee_name: 'Gul',
    });
  });

  it('no time yet: no preview', () => {
    expect(eveningReminderPreview({ ...input, teeOffIso: null, startGroups: [] })).toBeNull();
  });
});

describe('reminderWeekday', () => {
  it.each([
    ['a Saturday round comes on Friday', TEE_OFF, 'fre.'],
    // Monday 30 March 2026 00:30 CEST is Sunday 22:30Z, the day after the clocks
    // go forward: the evening before is Sunday, not Saturday.
    ['just after midnight after the clocks go forward', '2026-03-29T22:30:00.000Z', 'søn.'],
  ])('%s', (_label, teeOff, weekday) => {
    expect(reminderWeekday(teeOff, 'no')).toBe(weekday);
  });

  it('in English', () => {
    expect(reminderWeekday(TEE_OFF, 'en')).toBe('Fri');
  });
});
