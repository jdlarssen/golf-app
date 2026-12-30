// native/app/src/components/UnsavedChoiceNotice.tsx
// Varselet når et valg på et hull ikke ble lagret og spilleren har gått videre:
// «Hull 7: Bingo til Nina ble ikke lagret.» Ett varsel per hull, i samme drakt
// som `SyncBanner` og rett under den. Hullet på skjermen har ikke varsel: der
// viser kortet feilen selv.
//
// Varselet går bort når valget er lagret, eller når spilleren lukker det. Det
// sender ingenting på nytt: spilleren går til hullet og velger en gang til.
import { useIsFocused } from '@react-navigation/native';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { useEffect, useRef } from 'react';
import { dismissUnsavedChoices, unsavedHoles } from '../../../../lib/choices/unsavedChoices';
import { closeHoleLabel, goToHoleLabel, unsavedChoiceLine } from '../lib/unsavedChoiceCopy';
import { useUnsavedChoices } from '../lib/useUnsavedChoices';
import { FONTS, TAP, useTheme } from '../theme';
import { HOLE_TEXT_CAP } from './hole/holeTextCap';
import { LukkIcon } from './icons/Icons';
import { Tap } from './Tap';

export function UnsavedChoiceNotice({
  gameId,
  siblingGameId = null,
  holeOnScreen = null,
  onOpenHole,
}: {
  gameId: string;
  /** Den andre halvdelen av en delt cup-dag: samme runde for spilleren. */
  siblingGameId?: string | null;
  /** Hullet som vises, bare på hullsiden. */
  holeOnScreen?: number | null;
  onOpenHole: (holeNumber: number, gameId: string) => void;
}) {
  const { colors, hole: holeTheme } = useTheme();
  const holes = unsavedHoles(
    useUnsavedChoices(),
    siblingGameId === null ? [gameId] : [gameId, siblingGameId],
    holeOnScreen === null ? null : { gameId, holeNumber: holeOnScreen },
  );

  // iOS har ingen live region: et nytt varsel leses opp med en kunngjøring. Bare
  // skjermen i front leser: rundens side ligger montert under hullsiden.
  const focused = useIsFocused();
  const spoken = holes.flatMap((h) => h.whats.map((what) => unsavedChoiceLine(h.holeNumber, what))).join(' ');
  const announced = useRef(spoken);
  useEffect(() => {
    if (announced.current === spoken) return;
    announced.current = spoken;
    if (spoken && focused && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken, focused]);

  if (holes.length === 0) return null;
  // Hullsiden har tak på tekststørrelsen i hver tekst; de andre skjermene ikke.
  const cap = holeOnScreen === null ? undefined : HOLE_TEXT_CAP;
  // Temaets kant: 3 i sollys på hullsiden (#2252), ellers 1.
  const edge = { borderWidth: holeTheme.borderW, borderColor: colors.danger };

  return (
    <View style={styles.stack} accessibilityLiveRegion="polite" testID="unsaved-choices">
      {holes.map(({ gameId: holeGameId, holeNumber, whats }) => (
        <View
          key={`${holeGameId}-${holeNumber}`}
          style={[styles.box, edge, { backgroundColor: colors.surface }]}
          testID={`unsaved-hole-${holeNumber}`}
        >
          <View style={styles.text}>
            {whats.map((what) => (
              <Text key={what} maxFontSizeMultiplier={cap} style={[styles.message, { color: colors.danger }]}>
                {unsavedChoiceLine(holeNumber, what)}
              </Text>
            ))}
            <Tap
              accessibilityRole="button"
              onPress={() => onOpenHole(holeNumber, holeGameId)}
              style={[styles.action, edge]}
              testID={`unsaved-hole-${holeNumber}-open`}
            >
              <Text maxFontSizeMultiplier={cap} style={[styles.actionText, { color: colors.danger }]}>
                {goToHoleLabel(holeNumber)}
              </Text>
            </Tap>
          </View>
          <Tap
            accessibilityRole="button"
            accessibilityLabel={closeHoleLabel(holeNumber)}
            onPress={() => dismissUnsavedChoices(holeGameId, holeNumber)}
            style={styles.close}
            testID={`unsaved-hole-${holeNumber}-close`}
          >
            <LukkIcon color={colors.muted} size={18} strokeWidth={2} />
          </Tap>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 8, marginBottom: 8 },
  box: { flexDirection: 'row', borderRadius: 12, paddingLeft: 12, paddingVertical: 8 },
  text: { flex: 1, gap: 4 },
  message: { fontSize: 14, fontFamily: FONTS.sansMedium },
  // Samme knapp som i `SyncBanner`.
  action: {
    alignSelf: 'flex-start',
    minHeight: TAP,
    borderRadius: 6,
    paddingHorizontal: 12,
    marginTop: 4,
    justifyContent: 'center',
  },
  actionText: { fontSize: 12, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  // 44 pt å treffe på, uten å gjøre boksen høyere.
  close: { width: TAP, height: TAP, marginTop: -8, alignItems: 'center', justifyContent: 'center' },
});
