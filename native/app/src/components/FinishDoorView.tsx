// native/app/src/components/FinishDoorView.tsx
// #3174: setningen og knappen som tar deg dit matchen avsluttes (`finishDoorOf`).
import { StyleSheet, Text, View } from 'react-native';
import { FINISH_DOOR_TEXT, type FinishDoor } from '../lib/finishDoor';
import { useTheme } from '../theme';
import { Tap } from './Tap';
import { WebLinkButton } from './WebLinkButton';

export function FinishDoorView({ door, onOpen }: { door: FinishDoor; onOpen: (door: FinishDoor) => void }) {
  const { ui } = useTheme();
  const text = FINISH_DOOR_TEXT[door.to];
  return (
    <View style={styles.wrap} testID="finish-door">
      <Text style={ui.muted}>{text.body}</Text>
      {door.to === 'web' ? (
        <WebLinkButton label={text.button} path={door.path} testID="finish-door-web" />
      ) : (
        <Tap style={ui.button} accessibilityRole="button" onPress={() => onOpen(door)} testID="finish-door-open">
          <Text style={ui.buttonText}>{text.button}</Text>
        </Tap>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: 12 } });
