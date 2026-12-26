// Native (#1832): den ene render-testen (Type C) for BBB-kortet.
//
// To ting kan gå galt her uten at noen ren funksjon ser det:
//
//  1. **Bare den trykte kategorien skrives (#1950).** Et tapp på «Bango»
//     sender bare bango. Sendte kortet hele raden fra øyeblikksbildet sitt,
//     ville det nullet en kategori en i flighten registrerte i mellomtiden.
//  2. **Ukjent tilstand låser kortet.** Har hentingen ikke lyktes, vet kortet
//     ikke hva som står valgt og viser tomme rader. Et tapp ville da
//     overskrive en registrering i den kategorien som spilleren ikke ser,
//     eller tømme den med «Ingen». Knappene er låst, med en ærlig forklaring
//     i stedet.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { setBingoBangoBongoHole } from '../../data/choices';
import { clearUnsavedChoices } from '../../../../../lib/choices/unsavedChoices';
import { SUNLIGHT_THEME, ThemeScope } from '../../theme';
import { BingoBangoBongoCard } from './BingoBangoBongoCard';

jest.mock('../../data/choices', () => ({
  setBingoBangoBongoHole: jest.fn(async () => ({ ok: true })),
}));

const setHoleMock = setBingoBangoBongoHole as jest.MockedFunction<
  typeof setBingoBangoBongoHole
>;

const PLAYERS = [
  { userId: 'p1', name: 'Per Persen' },
  { userId: 'p2', name: 'Ada Aas' },
];

beforeEach(() => clearUnsavedChoices());

describe('BingoBangoBongoCard', () => {
  it('skriver bare den trykte kategorien, tømmer med «Ingen», og låser seg når valgene ikke er hentet', async () => {
    const onSaved = jest.fn(async () => undefined);
    const { rerender } = await render(
      <BingoBangoBongoCard
        gameId="game-1"
        holeNumber={3}
        gameStatus="active"
        players={PLAYERS}
        saved={{
          holeNumber: 3,
          bingoUserId: 'p1',
          bangoUserId: null,
          bongoUserId: null,
        }}
        loaded
        onSaved={onSaved}
      />,
    );

    await fireEvent.press(screen.getByTestId('bbb-bangoUserId-p2'));

    // Bare bango sendes. Bingoen som alt står, rører kortet ikke (#1950).
    // `gameStatus` går med som andre argument: finished-låsen bor i datalaget,
    // RLS håndhever den ikke.
    expect(setHoleMock).toHaveBeenCalledWith(
      { gameId: 'game-1', holeNumber: 3, key: 'bangoUserId', userId: 'p2' },
      'active',
    );
    expect(onSaved).toHaveBeenCalledTimes(1);

    // «Ingen» fjerner mottakeren — en retting skal faktisk kunne rette.
    await fireEvent.press(screen.getByTestId('bbb-bingoUserId-ingen'));

    expect(setHoleMock).toHaveBeenLastCalledWith(
      { gameId: 'game-1', holeNumber: 3, key: 'bingoUserId', userId: null },
      'active',
    );

    // Et avsluttet spill svarer med låsen, på norsk.
    setHoleMock.mockResolvedValueOnce({ ok: false, error: 'game_finished' });
    await fireEvent.press(screen.getByTestId('bbb-bongoUserId-p1'));

    expect(screen.getByTestId('bbb-error').props.children).toBe(
      'Runden er avsluttet. Nå kan ingenting registreres mer.',
    );

    // Hentingen har ikke lyktes: kortet sier fra og tar ikke imot tapp.
    const callsBefore = setHoleMock.mock.calls.length;
    await rerender(
      <BingoBangoBongoCard
        gameId="game-1"
        holeNumber={3}
        gameStatus="active"
        players={PLAYERS}
        saved={null}
        loaded={false}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByTestId('bbb-notice')).toBeTruthy();
    expect(screen.getByTestId('bbb-bingoUserId-p1')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('bbb-bingoUserId-p1'));
    expect(setHoleMock.mock.calls.length).toBe(callsBefore);

    // #2252: i sollys er kant og tekst svarte, så valget er en fylt flate.
    await rerender(
      <ThemeScope theme={SUNLIGHT_THEME}>
        <BingoBangoBongoCard
          gameId="game-1"
          holeNumber={3}
          gameStatus="active"
          players={PLAYERS}
          saved={{ holeNumber: 3, bingoUserId: 'p1', bangoUserId: null, bongoUserId: null }}
          loaded
          onSaved={onSaved}
        />
      </ThemeScope>,
    );
    expect(screen.getByTestId('bbb-bingoUserId-p1')).toHaveStyle({
      backgroundColor: SUNLIGHT_THEME.colors.primary,
    });
    expect(screen.getByTestId('bbb-bingoUserId-p2')).toHaveStyle({
      backgroundColor: SUNLIGHT_THEME.colors.bg,
    });
  });

  // #2090: the card shows a poll snapshot that can be up to 10 s old, or older
  // when a poll fails. «Ingen» on a category that already shows empty sends
  // nothing (it could only write NULL over a flight-mate's registration the
  // player never saw) and fetches again instead.
  it('«Ingen» på en tom kategori sender ingenting og henter på nytt', async () => {
    setHoleMock.mockClear();
    const onSaved = jest.fn(async () => undefined);
    await render(
      <BingoBangoBongoCard
        gameId="game-1"
        holeNumber={3}
        gameStatus="active"
        players={PLAYERS}
        saved={{
          holeNumber: 3,
          bingoUserId: 'p1',
          bangoUserId: null,
          bongoUserId: null,
        }}
        loaded
        onSaved={onSaved}
      />,
    );

    await fireEvent.press(screen.getByTestId('bbb-bangoUserId-ingen'));

    expect(setHoleMock).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledTimes(1);

    // A deliberate clear of a shown player still writes.
    await fireEvent.press(screen.getByTestId('bbb-bingoUserId-ingen'));

    expect(setHoleMock).toHaveBeenCalledWith(
      { gameId: 'game-1', holeNumber: 3, key: 'bingoUserId', userId: null },
      'active',
    );
  });

  const SAVED_P1 = { holeNumber: 3, bingoUserId: 'p1', bangoUserId: null, bongoUserId: null };
  const card = (over: Partial<Parameters<typeof BingoBangoBongoCard>[0]> = {}) => (
    <BingoBangoBongoCard
      gameId="game-1"
      holeNumber={3}
      gameStatus="active"
      players={PLAYERS}
      saved={SAVED_P1}
      loaded
      onSaved={async () => undefined}
      {...over}
    />
  );

  // Et ekstra trykk på navnet som alt er valgt, tømte kategorien uten å si fra.
  it('et trykk på navnet som alt er valgt, tømmer det ikke', async () => {
    setHoleMock.mockClear();
    const onSaved = jest.fn(async () => undefined);
    await render(card({ onSaved }));
    await fireEvent.press(screen.getByTestId('bbb-bingoUserId-p1'));
    expect(setHoleMock).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('feilen står på raden den gjelder, også når kortet åpnes igjen, og går bort når valget er lagret', async () => {
    setHoleMock.mockClear();
    setHoleMock.mockResolvedValueOnce({ ok: false, error: 'db_error' });
    const view = await render(card());
    await fireEvent.press(screen.getByTestId('bbb-bangoUserId-p2'));
    const bango = () => within(screen.getByTestId('bbb-row-bangoUserId'));
    expect(bango().getByTestId('bbb-error')).toBeTruthy();
    await view.unmount();

    await render(card());
    expect(bango().getByTestId('bbb-error')).toBeTruthy();
    // Et annet valg på hullet rører ikke feilen.
    await fireEvent.press(screen.getByTestId('bbb-bongoUserId-p1'));
    expect(bango().getByTestId('bbb-error')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('bbb-bangoUserId-p2'));
    expect(screen.queryByTestId('bbb-error')).toBeNull();
  });

  it('feilet valget, sendes et trykk på navnet som står på skjermen, så spilleren kan bekrefte det', async () => {
    setHoleMock.mockClear();
    setHoleMock.mockResolvedValueOnce({ ok: false, error: 'db_error' });
    await render(card());
    await fireEvent.press(screen.getByTestId('bbb-bingoUserId-p2'));
    await fireEvent.press(screen.getByTestId('bbb-bingoUserId-p1'));
    expect(setHoleMock.mock.calls.map(([w]) => w.userId)).toEqual(['p2', 'p1']);
    expect(screen.queryByTestId('bbb-error')).toBeNull();
  });
});
