// #3044: «Hva syntes du om ligaen?» øverst på ligasiden, for en deltaker som
// ikke har svart mens skjemaet er åpent. Samme kort og ord som på nettet.
import { StyleSheet, Text, View } from 'react-native';
import { LEAGUE_SURVEY } from '../../../../../lib/league/survey';
import { SURVEY_TEXT, surveyCardBody } from '../../lib/surveyCopy';
import { FONTS, interLine, useTheme } from '../../theme';
import { Tap } from '../Tap';
import { surveyHeading } from './surveyHeading';

export function SurveyCard({ closesAt, onOpen }: { closesAt: string; onOpen: () => void }) {
  const { colors, ui } = useTheme();
  return (
    <View
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID="league-survey-card"
    >
      <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        {SURVEY_TEXT.title}
      </Text>
      <Text style={[styles.body, { color: colors.muted }]}>
        {surveyCardBody(LEAGUE_SURVEY.questions.length, closesAt)}
      </Text>
      <Tap accessibilityRole="button" onPress={onOpen} style={[ui.button, styles.button]} testID="league-survey-open">
        <Text style={ui.buttonText}>{SURVEY_TEXT.card.button}</Text>
      </Tap>
    </View>
  );
}

const BODY = interLine(14, 21, { multiline: true });

const styles = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, padding: 20, marginTop: 16, marginHorizontal: 16 },
  title: { ...surveyHeading(20, 26), letterSpacing: -0.4 },
  body: { ...BODY, fontFamily: FONTS.sans, marginTop: 6 + BODY.marginTop },
  button: { marginTop: 16 },
});
