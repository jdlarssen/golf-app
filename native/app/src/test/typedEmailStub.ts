// native/app/src/test/typedEmailStub.ts
// Et tomt e-postfelt for tester som viser spillersteget uten veiviseren rundt.
import type { TypedEmailField } from '../components/create/useTypedInviteEmail';

export const EMPTY_TYPED_EMAIL: TypedEmailField = {
  value: '',
  change: () => {},
  inputRef: { current: null },
  canAdd: false,
  reason: null,
  settle: () => true,
  clear: () => {},
};
