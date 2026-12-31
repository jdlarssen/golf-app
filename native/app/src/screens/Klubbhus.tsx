// native/app/src/screens/Klubbhus.tsx
// #3101: Klubbhuset, fanen i bunnmenyen (tegningen `3101-klubbhus.html`). Eieren
// 19.12: «jeg liker ikke at vi går rett inn i baner når man trykker på klubbhuset.
// Jeg synes vi skulle hatt en bedre "meny" der inne», og valgte lista, i Profils
// mønster: grupper med `SettingList` og `SettingRow`.
//
// Skjermen kjenner ingen rad. Den tegner overskriften og så gruppene og radene som
// står på i `KLUBBHUS_SECTIONS`, i lista-rekkefølgen. Et nytt rom endrer ikke denne
// fila. Banene har sin egen side (`Courses.tsx`).
//
// Som Hjem har den ingen topp-rad: tittelen står 16 pt under statuslinja, og
// stripa over statuslinja står når innholdet ruller under den.
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomInsetUnlessKeyboard } from '../components/KeyboardInset';
import { SettingList, SettingRow } from '../components/SettingRow';
import { StatusBarBand } from '../components/StatusBarBand';
import { fetchOwnProfile } from '../data/profile';
import { bagTagModel } from '../lib/bagTag';
import { KLUBBHUS_TEXT } from '../lib/klubbhusCopy';
import { KLUBBHUS_SECTIONS } from '../lib/klubbhusSections';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { fraunces, useTheme, TITLE_TEXT_CAP } from '../theme';

export function Klubbhus({ navigation }: ScreenProps<'Klubbhus'>) {
  const { colors, ui } = useTheme();
  const { userId, email } = useSession();
  const insets = useSafeAreaInsets();
  const bottomInset = useBottomInsetUnlessKeyboard();

  // Initialene til «Du er på …» på Topplista, som Profil sender dem. Raden åpner
  // Topplista uten dem til profilen er lest; Topplista tar da initialene fra lista.
  const [selfInitials, setSelfInitials] = useState<string | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    void fetchOwnProfile(userId)
      .then((profile) => {
        if (!cancelled) setSelfInitials(bagTagModel(profile, undefined, new Date(), email).initials);
      })
      .catch((err: unknown) => {
        console.error('[Klubbhus] profiloppslag feilet', err);
      });
    return () => {
      cancelled = true;
    };
  }, [userId, email]);

  return (
    <>
      <ScrollView
        contentContainerStyle={[
          ui.scroll,
          styles.scroll,
          { paddingTop: insets.top + 16, paddingBottom: bottomInset + 20 },
        ]}
        testID="klubbhus-screen"
      >
        <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {KLUBBHUS_TEXT.heading}
        </Text>
        {KLUBBHUS_SECTIONS.map((section) => {
          const rows = section.rows.filter((row) => row.enabled);
          if (rows.length === 0) return null;
          return (
            <View key={section.key} testID={`klubbhus-section-${section.key}`}>
              <Text accessibilityRole="header" style={ui.sectionHead}>
                {section.heading}
              </Text>
              <SettingList>
                {rows.map((row) => (
                  <SettingRow
                    key={row.key}
                    label={row.label}
                    sublabel={row.sublabel}
                    chevron
                    onPress={() => row.open({ navigation, selfInitials })}
                    testID={`klubbhus-row-${row.key}`}
                  />
                ))}
              </SettingList>
            </View>
          );
        })}
      </ScrollView>
      <StatusBarBand color={colors.bg} />
    </>
  );
}

const styles = StyleSheet.create({
  // Kortene står 16 pt fra kanten og tekstene 20 inn, som på Hjem.
  scroll: { paddingHorizontal: 16 },
  title: { ...fraunces(500, 28, undefined, { multiline: true }), marginHorizontal: 4 },
});
