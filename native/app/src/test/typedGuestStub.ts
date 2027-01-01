// native/app/src/test/typedGuestStub.ts
// Et tomt gjesteskjema for tester som viser spillersteget uten veiviseren rundt.
import type { TypedGuest } from '../components/create/useTypedGuest';

export const EMPTY_TYPED_GUEST: TypedGuest = {
  name: '',
  hcp: '',
  tee: 'M',
  ownTee: null,
  setTee: () => {},
  change: () => {},
  nameRef: { current: null },
  hcpRef: { current: null },
  again: null,
  pick: () => {},
  clear: () => {},
  isTyped: false,
  stopped: null,
  stops: 0,
  settle: () => true,
};
