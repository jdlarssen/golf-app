// Navnet som er skrevet, står alt i runden eller cupen (#3174). Et råd som ikke stopper noe.
// Det står over knappen: over feltene ville det flyttet dem mens arrangøren skriver.
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { sameNameHint } from '../../../../../lib/names/sameName';
import { GUEST_FORM } from '../../lib/guestCopy';
import { formatMessage } from '../../lib/kavalkadeCopy';
import { useReadAloud } from '../../lib/useReadAloud';
import { useTheme } from '../../theme';
import type { GuestsInRound } from './EarlierGuests';

export function SameNameHint({
  name,
  people,
  own,
  style,
  testID,
}: {
  name: string;
  /** Alle som er med nå, også de med konto. */
  people: GuestsInRound;
  /** Gjesten skjemaet alt har sendt (`sameNameHint`). */
  own?: readonly string[];
  style: StyleProp<TextStyle>;
  testID: string;
}) {
  const { colors } = useTheme();
  const hint = sameNameHint(name, people, own);
  const shown = hint ? formatMessage(GUEST_FORM[hint.key], { name: hint.name }) : null;
  useReadAloud(shown);
  if (shown === null) return null;
  return (
    <Text style={[style, { color: colors.text }]} testID={testID}>
      {shown}
    </Text>
  );
}
