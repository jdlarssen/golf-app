// Navnet som er skrevet, står alt i runden eller cupen (#3174). Et råd som ikke stopper noe.
// Det står over knappen: over feltene ville det flyttet dem mens arrangøren skriver.
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { sameNameHint } from '../../../../../lib/names/sameName';
import { GUEST_FORM } from '../../lib/guestCopy';
import { formatMessage } from '../../lib/kavalkadeCopy';
import { useTheme } from '../../theme';

export function SameNameHint({
  name,
  names,
  style,
  testID,
}: {
  name: string;
  /** Alle som er med nå, også de med konto. */
  names: readonly (string | null)[];
  style: StyleProp<TextStyle>;
  testID: string;
}) {
  const { colors } = useTheme();
  const hint = sameNameHint(name, names);
  if (!hint) return null;
  return (
    <Text style={[style, { color: colors.text }]} accessibilityLiveRegion="polite" testID={testID}>
      {formatMessage(GUEST_FORM[hint.key], { name: hint.name })}
    </Text>
  );
}
