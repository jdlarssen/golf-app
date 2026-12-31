// native/app/src/components/create/PlayerTray.tsx
// #3097 PR 5: brettet nederst på spillersteget, som nettets `PlayerTray`
// (artboardet `Spillere-forslag`): de valgte som initialer, telleren mot målet
// («3 av 4 · én til») og knappen videre, «Neste: Klar?» eller «Neste: lagene».
//
// Målet er formatets faste antall, ellers «Dere er N» fra steg 2 i en
// kompisrunde (`playerTarget`). Uten mål står bare «3 spillere valgt».
//
// Brettet står over rullefeltet nederst (ikke inni det), så det blir stående
// mens kortene ruller; innholdet får bunnpolstring lik brettets høyde. Initialene er pynt (`accessible={false}`): kortet i velgeren
// er kontrollen som tar en spiller bort. Telleren leses opp når den endres.
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { nameInitials } from '../../../../../lib/names/initials';
import { trayCount } from '../../../../../lib/wizard/playerTarget';
import { PLAYERS_TEXT } from '../../lib/teamsCopy';
import { DISC_TEXT_CAP, fraunces, FONTS, PILL, interLine, useTheme } from '../../theme';
import { Tap } from '../Tap';

/** Initialer før resten blir «+N». */
const TRAY_AVATARS = 7;

export function PlayerTray({
  selected,
  target,
  buttonLabel,
  canAdvance,
  disabledHint,
  onNext,
  bottomInset,
  onHeight,
  inPage = false,
}: {
  /** De valgte, i rekkefølgen de ble valgt. `name` er `null` for en uten profil. */
  selected: readonly { id: string; name: string | null }[];
  target: number | null;
  buttonLabel: string;
  canAdvance: boolean;
  disabledHint: string | null;
  onNext: () => void;
  bottomInset: number;
  /**
   * Brettets høyde, målt. Brettet ligger over innholdet (`position: absolute`), så
   * skjermen gir rullefeltet like mye bunnpolstring, og ingenting står bak det.
   */
  onHeight?: (height: number) => void;
  /** Brettet er for høyt til å stå fast (`useFixedBar`) og ligger sist i siden. */
  inPage?: boolean;
}) {
  const { colors } = useTheme();
  const count = trayCount({ selected: selected.length, target });
  const shown = selected.slice(0, TRAY_AVATARS);
  const more = selected.length - shown.length;

  return (
    <View
      testID="player-tray"
      onLayout={(e: LayoutChangeEvent) => onHeight?.(e.nativeEvent.layout.height)}
      style={[
        styles.tray,
        { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: 20 + bottomInset },
        inPage ? styles.inPage : null,
      ]}
    >
      <View style={styles.row}>
        <View style={styles.avatars} accessible={false} importantForAccessibility="no-hide-descendants">
          {shown.map((p, i) => (
            <View
              key={p.id}
              style={[
                styles.avatar,
                { backgroundColor: colors.surfaceStrong, borderColor: colors.surface },
                i > 0 && styles.overlap,
              ]}
            >
              <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.initials, { color: colors.onStrong }]}>{nameInitials(p.name)}</Text>
            </View>
          ))}
          {more > 0 ? (
            <View
              style={[
                styles.avatar,
                { backgroundColor: colors.surface2, borderColor: colors.surface },
                shown.length > 0 && styles.overlap,
              ]}
            >
              <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.initials, { color: colors.muted }]}>{PLAYERS_TEXT.trayMore(more)}</Text>
            </View>
          ) : null}
          {count.kind === 'missing' ? (
            <View
              style={[
                styles.avatar,
                styles.seat,
                { borderColor: colors.border, backgroundColor: colors.surface },
                shown.length > 0 && styles.overlap,
              ]}
            />
          ) : null}
        </View>
        <Text style={[styles.count, { color: colors.text }]} accessibilityLiveRegion="polite" testID="player-tray-count">
          {count.kind === 'noTarget' ? (
            count.selected === 1 ? (
              PLAYERS_TEXT.counterSingular(count.selected)
            ) : (
              PLAYERS_TEXT.counterPlural(count.selected)
            )
          ) : (
            <>
              <Text style={styles.countNumber}>{PLAYERS_TEXT.trayCount(count.selected, count.target)}</Text>
              {count.kind === 'missing' ? ` · ${PLAYERS_TEXT.trayMissing(count.missing)}` : null}
              {count.kind === 'over' ? ` · ${PLAYERS_TEXT.trayOver(count.over)}` : null}
            </>
          )}
        </Text>
      </View>
      <Tap
        testID="create-next"
        accessibilityRole="button"
        accessibilityState={{ disabled: !canAdvance }}
        disabled={!canAdvance}
        onPress={onNext}
        style={[styles.button, { backgroundColor: colors.primary }, !canAdvance && styles.dimmed]}
      >
        <Text style={[styles.buttonText, { color: colors.onPrimary }]}>{buttonLabel}</Text>
      </Tap>
      {!canAdvance && disabledHint ? (
        <Text style={[styles.hint, { color: colors.muted }]} testID="create-next-hint">
          {disabledHint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Nettets brett: 20 i de øvre hjørnene, kantlinje øverst, 12 over og 16 til sidene.
  tray: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    paddingTop: 12,
    paddingHorizontal: 16,
    gap: 10,
  },
  // Ut til kantene, forbi skjermens 20 pt luft.
  inPage: { position: 'relative', marginTop: 16, marginHorizontal: -20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatars: { flexDirection: 'row' },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 999,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlap: { marginLeft: -8 },
  seat: { borderWidth: 1.5, borderStyle: 'dashed' },
  initials: { ...interLine(10, 12), fontFamily: FONTS.sansSemiBold },
  count: { flex: 1, ...interLine(14, 20) },
  countNumber: { ...fraunces(600, 18, 22), fontVariant: ['tabular-nums'] },
  button: { minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, borderRadius: PILL, alignItems: 'center', justifyContent: 'center' },
  buttonText: { ...interLine(16, 20), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  dimmed: { opacity: 0.5 },
  hint: { ...interLine(12, 16), textAlign: 'center' },
});
