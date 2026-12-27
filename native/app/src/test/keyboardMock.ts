// Programvaretastaturet i en test: et felt har fokus, og appen har fått beskjed om
// at tastaturet er oppe. RNTL sender trykket rett til knappen, forbi rullefeltet, så
// testene kan bare vise hva knappen selv gjør når trykket kommer fram.
import { act } from '@testing-library/react-native';
import { Keyboard, TextInput } from 'react-native';

type Listener = (event: { endCoordinates: { height: number; screenY: number } }) => void;

const SHOW = ['keyboardWillShow', 'keyboardDidShow'];
const HIDE = ['keyboardWillHide', 'keyboardDidHide'];

/** Kall før `render`, og `restore` (eller `jest.restoreAllMocks`) etterpå. */
export function mockKeyboard() {
  const listeners: Record<string, Listener[]> = {};
  let focused = false;
  const emit = (events: readonly string[]) => {
    for (const event of events) {
      for (const cb of listeners[event] ?? []) cb({ endCoordinates: { height: 312, screenY: 578 } });
    }
  };
  const spies = [
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: Listener) => {
      (listeners[event] ??= []).push(cb);
      return { remove: () => (listeners[event] = (listeners[event] ?? []).filter((x) => x !== cb)) };
    }) as never),
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockImplementation((() => (focused ? {} : null)) as never),
  ];
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {
    if (!focused) return;
    focused = false;
    emit(HIDE);
  });
  return {
    dismiss,
    /** Et felt får fokus, og tastaturet kommer opp. */
    up: () =>
      act(async () => {
        focused = true;
        emit(SHOW);
      }),
    /** Tastaturet er oppe, men ingen felt i appen har fokus. */
    upWithoutFocus: () => act(async () => emit(SHOW)),
    /** Et felt har fokus uten at tastaturet er oppe (fysisk tastatur, eller tilbake på Android). */
    focusOnly: () => {
      focused = true;
    },
    restore: () => {
      for (const spy of spies) spy.mockRestore();
      dismiss.mockRestore();
    },
  };
}
