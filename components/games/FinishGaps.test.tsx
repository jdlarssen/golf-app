import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/lib/games/remindUnsubmitted', () => ({ previewReminder: vi.fn() }));
vi.mock('@/lib/league/leagueFlight', () => ({ readLeagueFlight: vi.fn() }));

import { previewReminder } from '@/lib/games/remindUnsubmitted';
import { readLeagueFlight } from '@/lib/league/leagueFlight';
import { HolesFilledNote, HolesLeftNote, LeagueFinishNote } from './FinishGaps';

const preview = vi.mocked(previewReminder);
const flight = vi.mocked(readLeagueFlight);
type Preview = Awaited<ReturnType<typeof previewReminder>>;
type Flight = Awaited<ReturnType<typeof readLeagueFlight>>;

const holes = (total: number, byUser: Record<string, number>, shortCards: string[] = []) =>
  preview.mockResolvedValue({ ok: true, holes: { total, byUser, shortCards } } as Preview);
const league = (isSimulator: boolean) => flight.mockResolvedValue({ isSimulator } as Flight);

const AT = '2026-12-26T12:00:00Z';
const row = (name: string, submitted_at: string | null) => ({
  user_id: name,
  name,
  submitted_at,
  approved_at: null,
  withdrawn_at: null,
});

beforeEach(() => {
  preview.mockReset();
  holes(18, {});
  flight.mockReset();
});

describe('how many holes a player without a card has entered', () => {
  const both = async () =>
    render(
      <>
        {await HolesFilledNote({ gameId: 'g', userId: 'even' })}
        {await HolesLeftNote({ gameId: 'g' })}
      </>,
    );

  it('says 13 of 18, and that strokes may be on the phone', async () => {
    holes(18, { even: 13 });
    await both();
    expect(screen.getByTestId('holes-filled-even')).toHaveTextContent('13 av 18 hull ført');
    expect(screen.getByTestId('holes-left')).toHaveTextContent(
      'Slagene kan ligge på en telefon uten nett. Be den som førte slagene, om å åpne Tørny med nett først.',
    );
  });

  it('says 9 of 9 and nothing about the phone when every hole is there', async () => {
    holes(9, { even: 9 });
    await both();
    expect(screen.getByTestId('holes-filled-even')).toHaveTextContent('9 av 9 hull ført');
    expect(screen.queryByTestId('holes-left')).toBeNull();
  });

  it('shows no number for a match whose round is finished', async () => {
    preview.mockResolvedValue({ ok: false, reason: 'not_active' });
    const { container } = await both();
    expect(container).toBeEmptyDOMElement();
  });

  it('shows no number when the read fails, never «0 av 18»', async () => {
    preview.mockRejectedValue(new Error('read failed'));
    const { container } = await both();
    expect(container).toBeEmptyDOMElement();
  });
});

describe('a league flight', () => {
  const note = async (players: ReturnType<typeof row>[], allowWd?: boolean) =>
    render(
      <>
        {await LeagueFinishNote({
          gameId: 'g',
          players,
          nameOf: (p: ReturnType<typeof row>) => p.name,
          allowWd,
          children: <p>teller fortsatt</p>,
        })}
      </>,
    );

  it('one delivered card: the round counts for neither, and the usual text is gone', async () => {
    league(false);
    const { container } = await note([row('Jon', AT), row('Even', null)]);
    expect(container).toHaveTextContent(
      'Even har ikke levert, så runden teller ikke for Even i ligaen. ' +
        'Den teller heller ikke for Jon, for en ligarunde må ha minst to leverte kort.',
    );
    expect(container).not.toHaveTextContent('teller fortsatt');
  });

  it('two delivered cards: only the one without a card is named', async () => {
    league(false);
    const { container } = await note([row('Jon', AT), row('Kari', AT), row('Even', null)]);
    expect(container).toHaveTextContent('så runden teller ikke for Even i ligaen.');
    expect(container).not.toHaveTextContent('Jon');
  });

  it('still says what the tick does, where there is one', async () => {
    league(false);
    const ticks = await note([row('Jon', AT), row('Even', null)], true);
    expect(ticks.container).toHaveTextContent('Spillere med hake markeres som Trukket.');
    expect(ticks.container).toHaveTextContent('låses runden');
    ticks.unmount();
    const none = await note([row('Jon', AT), row('Even', null)], false);
    expect(none.container).not.toHaveTextContent('hake');
    expect(none.container).toHaveTextContent('låses runden');
  });

  it('two without a card are «dem»', async () => {
    league(true);
    const { container } = await note([row('Even', null), row('Tuva', null)]);
    expect(container).toHaveTextContent(
      'Even og Tuva har ikke levert, så runden teller ikke for dem i ligaen.',
    );
  });

  it('nobody is missing, but only one card is left', async () => {
    league(false);
    const { container } = await note([row('Jon', AT)]);
    expect(container).toHaveTextContent(
      'Runden teller ikke for Jon i ligaen. En ligarunde må ha minst to leverte kort.',
    );
  });

  it('a delivered card that lacks holes is named, also when everyone has delivered', async () => {
    league(false);
    holes(18, {}, ['Kari']);
    const one = await note([row('Ola', AT), row('Kari', AT)]);
    expect(one.container).toHaveTextContent(
      'Kortet til Kari mangler hull, så runden teller ikke for Kari i ligaen. ' +
        'Skal den telle, må du åpne kortet igjen før du avslutter.',
    );
    expect(one.container).not.toHaveTextContent('Ola');
    one.unmount();
    holes(18, {}, ['Kari', 'Jon']);
    const two = await note([row('Ola', AT), row('Kari', AT), row('Jon', AT)]);
    expect(two.container).toHaveTextContent(
      'Kortene til Kari og Jon mangler hull, så runden teller ikke for dem i ligaen. ' +
        'Skal den telle, må du åpne kortene igjen før du avslutter.',
    );
  });

  it('names nobody for lacking holes when the read failed', async () => {
    league(false);
    preview.mockRejectedValue(new Error('read failed'));
    const { container } = await note([row('Ola', AT), row('Kari', AT)]);
    expect(container).toHaveTextContent(/^teller fortsatt$/);
  });

  it('does not ask for the league when there is nothing to say', async () => {
    flight.mockRejectedValue(new Error('read failed'));
    const { container } = await note([row('Ola', AT), row('Kari', AT)]);
    expect(container).toHaveTextContent(/^teller fortsatt$/);
    expect(flight).not.toHaveBeenCalled();
  });

  it('keeps the usual text outside a league, and when every card counts', async () => {
    flight.mockResolvedValue(null);
    const outside = await note([row('Jon', AT), row('Even', null)]);
    expect(outside.container).toHaveTextContent(/^teller fortsatt$/);
    league(false);
    const all = await note([row('Jon', AT), row('Kari', AT)]);
    expect(all.container).toHaveTextContent(/^teller fortsatt$/);
  });
});
