// #2752: spillerlista som egen skjerm, som nettets Spillere-rom. Døra står i cup-rommet
// mens cupen er et utkast, og et trykk på `cup_signup` åpner den. Å åpne lista merker
// varselet om påmeldingen som lest, som på nettet.
import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTypedGuest } from '../components/create/useTypedGuest';
import { CupPlayersBody } from '../components/cup/CupPlayersBody';
import { KEYBOARD_SCROLL_PROPS, SearchScrollView, useBottomInsetUnlessKeyboard } from '../components/KeyboardInset';
import { openOrReturn } from '../lib/backTo';
import { PLAYERS_TEXT } from '../lib/cupSetupCopy';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import type { ScreenProps } from '../navigation';
import { fraunces, useTheme, TITLE_TEXT_CAP } from '../theme';

export function CupParticipants({ route, navigation }: ScreenProps<'CupParticipants'>) {
  const { colors } = useTheme();
  const bottomInset = useBottomInsetUnlessKeyboard();
  const { cupId, notice } = route.params;
  const typedGuest = useTypedGuest();
  useMarkVisitRead('cupParticipants', cupId);
  const showName = useCallback((cupName: string) => navigation.setParams({ cupName }), [navigation]);

  return (
    <SearchScrollView
      {...KEYBOARD_SCROLL_PROPS}
      contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: bottomInset + 24 }]}
      testID="cup-participants-screen"
    >
      <View style={styles.head}>
        <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {PLAYERS_TEXT.pageTitle}
        </Text>
      </View>
      <CupPlayersBody
        cupId={cupId}
        typedGuest={typedGuest}
        notice={notice === 'participant_removed' ? PLAYERS_TEXT.removed : null}
        onName={showName}
        onRemove={(player, cupName) => {
          // Angrer du, kommer du tilbake uten kvittering. Sveiper du tilbake, sendes ingen ny.
          navigation.setParams({ notice: undefined });
          openOrReturn(navigation, 'CupRemovePlayer', {
            cupId,
            userId: player.userId,
            name: player.name,
            cupName,
            captain: player.isCaptain,
            guest: player.isGuest,
            returnTo: 'CupParticipants',
          });
        }}
      />
    </SearchScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 16 },
  head: { paddingTop: 10 },
  title: { ...fraunces(500, 26, 30) },
});
