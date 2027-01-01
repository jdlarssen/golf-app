// #3174: gjestene fra før over «Legg til gjest» (Type C). Reglene for lista er
// `lib/games/earlierGuests.test.ts` sine; her låses hva et trykk gjør.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import type { EarlierGuest } from '../../../../../lib/games/earlierGuests';
import { createGuest } from '../../data/guests';
import { GuestForm } from './GuestForm';
import { useTypedGuest } from './useTypedGuest';
import type { GuestsInRound } from './EarlierGuests';

let earlierGuests: EarlierGuest[] = [];
jest.mock('../../data/guests', () => ({
  createGuest: jest.fn(async ({ name }: { name: string }) => ({
    ok: true,
    guest: { id: 'ny', name, hcpIndex: 23, tee: 'D', gender: 'ladies', level: 'normal' },
  })),
}));

const ANNA: EarlierGuest = { id: 'anna', name: 'Anna', hcpIndex: 24.6, tee: 'D' };
const BO: EarlierGuest = { id: 'bo', name: 'Bo', hcpIndex: 18.4, tee: 'M' };
const ALL = { M: true, D: true, J: true };

/** Skjemaet slik en side viser det: siden eier det som er skrevet. */
function Form(props: Partial<ComponentProps<typeof GuestForm>> & { onAdded: jest.Mock }) {
  return <GuestForm typed={useTypedGuest()} teeAvailability={ALL} earlierGuests={earlierGuests} names={[]} {...props} />;
}

async function open(over: { inRound?: GuestsInRound; names?: (string | null)[]; teeAvailability?: typeof ALL; onAdded?: jest.Mock } = {}) {
  const onAdded = over.onAdded ?? jest.fn();
  await render(<Form {...over} onAdded={onAdded} />);
  return onAdded;
}
const value = (field: 'name' | 'hcp') => screen.getByTestId(`guest-form-${field}`).props.value;
const tap = (id: string) => fireEvent.press(screen.getByTestId(`guest-form-${id}`));

beforeEach(() => {
  jest.clearAllMocks();
  earlierGuests = [ANNA, BO];
});

it('et trykk fyller ut feltene, og uendret brukes den samme gjesten', async () => {
  const onAdded = await open();
  await tap('earlier-anna');
  expect([value('name'), value('hcp')]).toEqual(['Anna', '24,6']);
  expect(screen.getByTestId('guest-form-tee-D')).toBeSelected();
  expect(screen.getByTestId('guest-form-earlier-anna')).toBeSelected();

  await tap('submit');
  expect(createGuest).not.toHaveBeenCalled();
  expect(onAdded).toHaveBeenCalledWith({ ...ANNA, gender: 'ladies', level: 'normal' }, true);
  expect(value('name')).toBe('');
});

it('et rettet handicap gir en ny gjest', async () => {
  const onAdded = await open();
  await tap('earlier-anna');
  await fireEvent.changeText(screen.getByTestId('guest-form-hcp'), '23');
  expect(screen.getByTestId('guest-form-earlier-anna')).not.toBeSelected();
  await tap('submit');
  expect(createGuest).toHaveBeenCalledWith({ name: 'Anna', hcp: '23', tee: 'D' });
  expect(onAdded).toHaveBeenCalledWith(expect.objectContaining({ id: 'ny' }), true);
});

it('en bane uten dameteer gjør ikke gjesten til en ny', async () => {
  const onAdded = await open({ teeAvailability: { M: true, D: false, J: false } });
  await tap('earlier-anna');
  await tap('submit');
  expect(createGuest).not.toHaveBeenCalled();
  expect(onAdded).toHaveBeenCalledWith(expect.objectContaining({ id: 'anna', tee: 'M', gender: 'ladies' }), true);
});

describe('teen mangler tall for kategorien', () => {
  const MEN = { M: true, D: false, J: false };
  const correct = async () => {
    await tap('earlier-anna');
    await fireEvent.changeText(screen.getByTestId('guest-form-hcp'), '23');
    expect(screen.getByTestId('guest-form-tee-M')).toBeSelected();
  };

  it('et rettet handicap: gjesten beholder sin egen, og plassen i runden følger teen', async () => {
    const onAdded = await open({ teeAvailability: MEN });
    await correct();
    await tap('submit');
    expect(createGuest).toHaveBeenCalledWith({ name: 'Anna', hcp: '23', tee: 'D' });
    expect(onAdded).toHaveBeenCalledWith(expect.objectContaining({ id: 'ny', tee: 'M', gender: 'ladies' }), true);
  });

  it('velger arrangøren den som vises, etter at neste steg feilet, lages en ny gjest med den', async () => {
    await open({ teeAvailability: MEN, onAdded: jest.fn(async () => 'Det gikk ikke.') });
    await correct();
    await tap('submit');
    await tap('tee-M');
    await tap('submit');
    expect(jest.mocked(createGuest).mock.calls.map(([guest]) => guest.tee)).toEqual(['D', 'M']);
  });

  it('en ny gjest ingen har valgt kategori for, får den som vises', async () => {
    await open({ teeAvailability: { M: false, D: true, J: false } });
    await fireEvent.changeText(screen.getByTestId('guest-form-name'), 'Ny');
    await fireEvent.changeText(screen.getByTestId('guest-form-hcp'), '23');
    expect(screen.getByTestId('guest-form-tee-D')).toBeSelected();
    await tap('submit');
    expect(createGuest).toHaveBeenCalledWith({ name: 'Ny', hcp: '23', tee: 'D' });
  });
});

it('en som er i runden, vises ikke, og den siste melder at lista er tom', async () => {
  const onAdded = await open({ inRound: [{ id: 'anna', name: 'Anna' }] });
  expect(screen.queryByTestId('guest-form-earlier-anna')).toBeNull();
  await tap('earlier-bo');
  await tap('submit');
  expect(onAdded).toHaveBeenCalledWith(expect.objectContaining({ id: 'bo' }), false);
});

it('feiler neste steg, står setningen, og gjesten er fortsatt valgt', async () => {
  const onAdded = await open({ onAdded: jest.fn(async () => 'Det gikk ikke.') });
  await tap('earlier-bo');
  await tap('submit');
  expect(screen.getByTestId('guest-form-error')).toHaveTextContent('Det gikk ikke.');
  await tap('submit');
  expect(onAdded.mock.calls.map(([guest]) => guest.id)).toEqual(['bo', 'bo']);
});

it('ingen gjester fra før: skjemaet er som før', async () => {
  earlierGuests = [];
  await open();
  expect(screen.queryByTestId('guest-form-earlier')).toBeNull();
  expect(screen.getByTestId('guest-form-name')).toBeOnTheScreen();
});

it('er lista full, kan det som er skrevet, fortsatt tømmes', async () => {
  earlierGuests = [];
  const form = (full: boolean) => <Form disabled={full} onAdded={jest.fn()} />;
  const { rerender } = await render(form(false));
  const name = () => screen.getByTestId('guest-form-name');
  await fireEvent.changeText(name(), 'Kari');
  await rerender(form(true));
  expect(screen.getByTestId('guest-form-submit')).toBeDisabled();
  expect(name().props.editable).toBe(true);
  await fireEvent.changeText(name(), '');
  expect(name().props.editable).toBe(false);
});

it('kommer lista mens noen skriver, venter den til skjemaet er tomt og uten fokus', async () => {
  const form = (guests: EarlierGuest[]) => <Form earlierGuests={guests} onAdded={jest.fn()} />;
  const name = () => screen.getByTestId('guest-form-name');
  const list = () => screen.queryByTestId('guest-form-earlier');
  const { rerender } = await render(form([]));
  await fireEvent(name(), 'focus');
  await rerender(form([ANNA]));
  expect(list()).toBeNull();
  await fireEvent.changeText(name(), 'Kari');
  await fireEvent(name(), 'blur');
  expect(list()).toBeNull();
  await fireEvent.changeText(name(), '');
  expect(list()).toBeOnTheScreen();
  // Står den der, går den ikke bort igjen.
  await fireEvent(name(), 'focus');
  await fireEvent.changeText(name(), 'Kari');
  expect(list()).toBeOnTheScreen();
});

describe('et navn som alt står i runden', () => {
  const type = (name: string) => fireEvent.changeText(screen.getByTestId('guest-form-name'), name);

  it('ber om etternavn, og gjesten kan legges til likevel', async () => {
    const onAdded = await open({ names: ['Kari', 'Ola'] });
    await type('Ol');
    expect(screen.queryByTestId('guest-form-same-name')).toBeNull();
    await type('Ola');
    expect(screen.getByTestId('guest-form-same-name')).toHaveTextContent(
      'Det er alt en Ola her. Legg til etternavn, så ser dere forskjell.',
    );
    await type('Ola Hansen');
    expect(screen.queryByTestId('guest-form-same-name')).toBeNull();

    await type('Ola');
    await fireEvent.changeText(screen.getByTestId('guest-form-hcp'), '18');
    await tap('submit');
    expect(onAdded).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ola' }), true);
  });

  it('sier ingenting om gjesten selv mens hen legges til', async () => {
    let done!: () => void;
    const onAdded = jest.fn(() => new Promise<null>((resolve) => (done = () => resolve(null))));
    const view = await render(<Form onAdded={onAdded} />);
    await type('Ola');
    await fireEvent.changeText(screen.getByTestId('guest-form-hcp'), '18');
    await tap('submit');
    await view.rerender(<Form onAdded={onAdded} names={['Ola']} />);
    expect(screen.queryByTestId('guest-form-same-name')).toBeNull();
    await act(async () => done());
    expect(screen.queryByTestId('guest-form-same-name')).toBeNull();
  });
});
