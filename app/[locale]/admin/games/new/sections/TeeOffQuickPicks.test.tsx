import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { TeeOffQuickPicks } from './TeeOffQuickPicks';

// Type B (#2448, #2463, #3097 PR 4): the TEE-OFF rows on «Hvor og når?», after
// the owner's choice of 17.12: «Nå» / «Senere», «Dato» with «I dag» / «Annen
// dag», and the browser's own time field under «Tid».
// Only Date is faked: Wednesday 4 November 2026, 08:30 in Oslo (07:30Z).
const NOW = '2026-11-04T08:30';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-04T07:30:00.000Z'));
});
afterEach(() => vi.useRealTimers());

function Harness({
  initial,
  now = NOW,
  allowNow = false,
  initialNow = false,
}: {
  initial: string;
  now?: string;
  allowNow?: boolean;
  initialNow?: boolean;
}) {
  const [value, setValue] = useState(initial);
  const [nowChosen, setNowChosen] = useState(initialNow);
  return (
    <>
      <TeeOffQuickPicks
        value={value}
        onChange={setValue}
        teeOffNow={now}
        zone="Europe/Oslo"
        allowNow={allowNow}
        now={nowChosen}
        // As useGameFormState's setTeeOffNow: «Nå» keeps no time.
        onNowChange={(next) => {
          setNowChosen(next);
          if (next) setValue('');
        }}
      />
      <output data-testid="value">{value}</output>
      <output data-testid="now">{nowChosen ? 'now' : ''}</output>
    </>
  );
}

const pills = (group: string) =>
  within(screen.getByRole('radiogroup', { name: group }))
    .getAllByRole('radio')
    .map((r) => ({
      label: r.closest('label')?.textContent,
      checked: (r as HTMLInputElement).checked,
      disabled: (r as HTMLInputElement).disabled,
    }));
const value = () => screen.getByTestId('value').textContent;

describe('TeeOffQuickPicks (#3097 PR 4)', () => {
  const timeField = () => screen.getByLabelText('Velg tid');

  it('draws «Dato» and «Tid»; the Saturday default is «Annen dag» with its date and 09:00', () => {
    render(<Harness initial="2026-11-07T09:00" />);
    expect(pills('Dato')).toEqual([
      { label: 'I dag', checked: false, disabled: false },
      { label: 'Annen dag', checked: true, disabled: false },
    ]);
    expect(screen.getByLabelText('Velg dag')).toHaveValue('2026-11-07');
    expect(timeField()).toHaveValue('09:00');
    // The old quick picks are gone.
    expect(screen.queryByRole('radio', { name: 'I morgen' })).toBeNull();
    expect(screen.queryByRole('radio', { name: '09:00' })).toBeNull();
  });

  it('«I dag» keeps the time, and the time field sets the tee-off', () => {
    render(<Harness initial="2026-11-07T09:00" />);
    fireEvent.click(screen.getByRole('radio', { name: 'I dag' }));
    expect(value()).toBe('2026-11-04T09:00');
    expect(screen.queryByLabelText('Velg dag')).toBeNull();
    fireEvent.change(timeField(), { target: { value: '13:45' } });
    expect(value()).toBe('2026-11-04T13:45');
  });

  // A browser `min` has no grace and would block a valid save in «Rediger
  // spill», where the field can sit in a hidden panel. The error line is the rule.
  it('the time field has no `min`, also with «I dag» chosen', () => {
    render(<Harness initial="2026-11-04T10:00" />);
    expect(pills('Dato').find((p) => p.checked)?.label).toBe('I dag');
    expect(timeField()).not.toHaveAttribute('min');
  });

  // Orchestrator's choice B: Oslo is 08:30 here.
  it('«I dag» moves a time that has passed today to the next whole quarter hour', () => {
    render(<Harness initial="2026-11-07T08:00" />);
    fireEvent.click(screen.getByRole('radio', { name: 'I dag' }));
    expect(value()).toBe('2026-11-04T08:45');
    expect(timeField()).toHaveValue('08:45');
  });

  it('«Annen dag» opens the date field, and the field sets the tee-off', () => {
    render(<Harness initial="2026-11-04T10:00" />);
    fireEvent.click(screen.getByRole('radio', { name: 'Annen dag' }));
    expect(screen.getByLabelText('Velg dag')).toHaveAttribute('min', '2026-11-04');
    fireEvent.change(screen.getByLabelText('Velg dag'), { target: { value: '2026-11-18' } });
    expect(value()).toBe('2026-11-18T10:00');
  });

  it('no tee-off: no day is marked, and a lone day waits for the time', () => {
    render(<Harness initial="" />);
    expect(pills('Dato').some((p) => p.checked)).toBe(false);
    fireEvent.click(screen.getByRole('radio', { name: 'I dag' }));
    expect([pills('Dato').find((p) => p.checked)?.label, value()]).toEqual(['I dag', '']);
    fireEvent.change(timeField(), { target: { value: '18:00' } });
    expect(value()).toBe('2026-11-04T18:00');
  });

  it('without allowNow there is no «Nå» / «Senere»', () => {
    render(<Harness initial="2026-11-07T09:00" initialNow />);
    expect(screen.queryByRole('radio', { name: 'Nå' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Senere' })).toBeNull();
    expect(screen.queryByText('Dere står på banen')).toBeNull();
    expect(timeField()).toBeInTheDocument();
  });
});

describe('TeeOffQuickPicks — «Nå» / «Senere» (#2463, #3097 PR 4)', () => {
  const nowValue = () => screen.getByTestId('now').textContent;

  it('«Nå» and «Senere» stand first; «Senere» is chosen with a time', () => {
    render(<Harness initial="2026-11-07T09:00" allowNow />);
    expect(pills('Tee-off').map((p) => [p.label, p.checked])).toEqual([
      ['Nå', false],
      ['Senere', true],
    ]);
  });

  it('choosing «Nå» hides the date and the time and shows «Dere står på banen»', () => {
    render(<Harness initial="2026-11-07T09:00" allowNow />);
    fireEvent.click(screen.getByRole('radio', { name: 'Nå' }));

    expect([nowValue(), value()]).toEqual(['now', '']);
    expect(screen.queryByRole('radiogroup', { name: 'Dato' })).toBeNull();
    expect(screen.queryByLabelText('Velg dag')).toBeNull();
    expect(screen.queryByLabelText('Velg tid')).toBeNull();

    const box = screen.getByText('Dere står på banen').parentElement!;
    expect(box).toHaveTextContent(
      'Tiden settes når du publiserer, og runden starter med en gang. Gjengen får varsel og kan føre slag fra første hull.',
    );
    // The row is described by the box, so a screen reader hears it with «Nå».
    expect(screen.getByRole('radiogroup', { name: 'Tee-off' })).toHaveAttribute('aria-describedby', box.id);
  });

  it('«Senere» after «Nå» brings back the date and the time, waiting for both', () => {
    render(<Harness initial="" allowNow initialNow />);
    fireEvent.click(screen.getByRole('radio', { name: 'Senere' }));
    expect([nowValue(), value()]).toEqual(['', '']);
    fireEvent.click(screen.getByRole('radio', { name: 'I dag' }));
    fireEvent.change(screen.getByLabelText('Velg tid'), { target: { value: '10:00' } });
    expect(value()).toBe('2026-11-04T10:00');
  });
});

// #3199: the page's «today» is the server's from when it was drawn. Left open
// past midnight, «I dag» gave yesterday.
describe('TeeOffQuickPicks: «I dag» is the day the button is pressed (#3199)', () => {
  const nextMorning = () => vi.setSystemTime(new Date('2026-11-05T07:30:00.000Z'));

  it('pressed after midnight, it gives the new day and stays chosen', () => {
    render(<Harness initial="2026-11-07T09:00" />);
    nextMorning();
    fireEvent.click(screen.getByRole('radio', { name: 'I dag' }));
    expect(value()).toBe('2026-11-05T09:00');
    expect(pills('Dato').map((p) => p.checked)).toEqual([true, false]);
  });

  it('chosen yesterday, a new press moves it to today', () => {
    render(<Harness initial="2026-11-04T09:00" />);
    nextMorning();
    fireEvent.click(screen.getByRole('radio', { name: 'I dag' }));
    expect(value()).toBe('2026-11-05T09:00');
  });
});
