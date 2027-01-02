// native/app/src/components/create/TeeOffPicker.tsx
// #3097 PR 4: «Tee-off» på «Hvor og når?», etter eierens valg 17.12.
//
// #3097 tillegg 5: dette er det som står under den åpne linja «Tee-off» i kortet
// (`CourseStep`). Linja og etiketten eier steget; her er bare valgene.
//
// Først «Nå» eller «Senere» (to like brede segmenter). «Nå» viser boksen «Dere
// står på banen»: tiden settes når runden publiseres (`publishGame`). Under
// «Senere» står «I dag» og «Annen dag» som segmenter, så dato og tid på én rad
// og sonen («Norsk tid») under.
//
// - «Annen dag» åpner telefonens kalender: inline på iPhone, dialogen på Android.
// - «Tid» åpner et hjul med timer 00–23 og minutter 00–59 i hver sin kolonne, i
//   1 minutts steg og 24-timers klokke: telefonens eget hjul (`display="spinner"`,
//   `mode="time"`) på iPhone, og Androids spinner-dialog med `is24Hour`.
// - En tid som har passert, tas imot som på nettet: feilteksten står under, og
//   «Neste» venter (nettets `step3TeeOffPast`). Hjulet og raden viser da alltid
//   samme tid.
//
// Uten `now`-propen står bare dato og tid (cupen, som ikke har «Nå»).
//
// #2464: med `courseId` står været på banen under sonen (`TeeOffWeather`), ikke
// når «Nå» er valgt.
import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerChangeEvent,
} from '@react-native-community/datetimepicker';
import { openAndroidTeeOffDate, openAndroidTeeOffTime } from '../../lib/teeOffPicker';
import { formatClock } from '../../lib/display';
import { atTime, currentTime, isSameLocalDay, onDay, onToday, teeOffPassed } from '../../lib/teeOffChoice';
import { teeOffDayText, WHERE_WHEN_TEXT } from '../../lib/whereWhenCopy';
import { deviceTimeZone } from '../../lib/deviceTimeZone';
import { useStackedText } from '../../lib/useStackedText';
import { zoneOffsetLabel } from '../../../../../lib/format/zoneTime';
import { FONTS, TAP, interLine, useTheme } from '../../theme';
import { Tap } from '../Tap';
import { SegmentedControl } from './SegmentedControl';
import { TeeOffWeather } from './TeeOffWeather';
import { LineText } from '../LineText';

type DayChoice = 'today' | 'other';
type WhenChoice = 'now' | 'later';

export function TeeOffPicker({
  value,
  onChange,
  now,
  nowMs,
  zone = deviceTimeZone(),
  courseId = null,
}: {
  value: Date;
  onChange: (date: Date) => void;
  /** #3099: sonen klokka står i. Utelatt: telefonens. */
  zone?: string;
  /** «Nå» / «Senere» (bare en kompisrunde, som nettet). Utelatt: bare dato og tid. */
  now?: { value: boolean; onChange: (now: boolean) => void };
  /** Klokka testene står på. Utelatt: telefonens. */
  nowMs?: number;
  /** #2464: banen som er valgt, for værlinja under sonen. Utelatt eller `null`: ingen linje. */
  courseId?: string | null;
}) {
  const { colors, ui } = useTheme();
  const stacked = useStackedText();
  const [otherDayOpen, setOtherDayOpen] = useState(false);
  const [wheelOpen, setWheelOpen] = useState(false);
  const isAndroid = Platform.OS === 'android';
  // Klokka leses ved hver tegning, så «I dag» og en passert tid stemmer også
  // når steget står åpent over midnatt.
  const clock = () => currentTime(nowMs);
  const today = clock();

  const nowChosen = now?.value === true;
  const day: DayChoice = otherDayOpen || !isSameLocalDay(value, today) ? 'other' : 'today';
  const passed = !nowChosen && teeOffPassed(value, today.getTime());

  function pickTime(time: Date) {
    onChange(atTime(value, time));
  }

  function chooseDay(next: DayChoice) {
    if (next === 'today') {
      setOtherDayOpen(false);
      onChange(onToday(value, clock()));
      return;
    }
    if (isAndroid) {
      openAndroidTeeOffDate({
        value,
        minimumDate: clock(),
        onPick: onChange,
        open: DateTimePickerAndroid.open,
      });
      return;
    }
    setWheelOpen(false);
    setOtherDayOpen((open) => !open);
  }

  function openWheel() {
    if (isAndroid) {
      openAndroidTeeOffTime({ value, onPick: pickTime, open: DateTimePickerAndroid.open });
      return;
    }
    setOtherDayOpen(false);
    setWheelOpen((open) => !open);
  }

  return (
    <View style={styles.stack} testID="create-teeoff">
      {now ? (
        <SegmentedControl<WhenChoice>
          testID="create-teeoff-when"
          value={nowChosen ? 'now' : 'later'}
          onChange={(next) => now.onChange(next === 'now')}
          options={[
            { value: 'now', label: WHERE_WHEN_TEXT.teeOffNow, testID: 'create-teeoff-now' },
            { value: 'later', label: WHERE_WHEN_TEXT.teeOffLater, testID: 'create-teeoff-later' },
          ]}
        />
      ) : null}

      {nowChosen ? (
        <View style={[styles.nowBox, { backgroundColor: colors.primarySoft }]} testID="create-teeoff-now-box">
          <Text style={[styles.nowTitle, { color: colors.primary }]}>{WHERE_WHEN_TEXT.teeOffNowTitle}</Text>
          <Text style={[styles.nowBody, { color: colors.text }]}>{WHERE_WHEN_TEXT.teeOffNowBody}</Text>
        </View>
      ) : (
        <>
          <SegmentedControl<DayChoice>
            testID="create-teeoff-day"
            value={day}
            onChange={chooseDay}
            options={[
              { value: 'today', label: WHERE_WHEN_TEXT.today, testID: 'create-teeoff-today' },
              { value: 'other', label: WHERE_WHEN_TEXT.otherDay, testID: 'create-teeoff-other-day' },
            ]}
          />
          {/* Dato og tid på én rad. Datofeltet åpner kalenderen, som «Annen dag». */}
          <View style={[styles.row, stacked && styles.rowStacked]}>
            <View style={[styles.cell, stacked ? null : styles.beside]}>
              <Text style={[ui.kicker, styles.cellLabel]}>{WHERE_WHEN_TEXT.dateLabel}</Text>
              <Tap
                testID="create-teeoff-date-field"
                accessibilityRole="button"
                accessibilityLabel={`${WHERE_WHEN_TEXT.dateLabel}, ${teeOffDayText(value)}`}
                accessibilityState={{ selected: otherDayOpen }}
                onPress={() => chooseDay('other')}
                style={[styles.field, { backgroundColor: colors.surface, borderColor: colors.fieldBorder }]}
              >
                <LineText style={[ui.body, { color: colors.text }]} testID="create-teeoff-date">
                  {teeOffDayText(value)}
                </LineText>
              </Tap>
            </View>
            <View style={[styles.cell, stacked ? null : styles.beside]}>
              <Text style={[ui.kicker, styles.cellLabel]}>{WHERE_WHEN_TEXT.timeLabel}</Text>
              <Tap
                testID="create-teeoff-time"
                accessibilityRole="button"
                accessibilityLabel={`${WHERE_WHEN_TEXT.timeLabel}, ${formatClock(value.toISOString()) ?? ''}`}
                accessibilityState={{ selected: wheelOpen }}
                onPress={openWheel}
                style={[styles.field, { backgroundColor: colors.surface, borderColor: colors.fieldBorder }]}
              >
                <Text style={[ui.body, { color: colors.text }]}>{formatClock(value.toISOString()) ?? ''}</Text>
              </Tap>
            </View>
          </View>
          {/* #3099: hvilken tid klokka står i, regnet på tee-off-dagen. */}
          <Text style={ui.muted} testID="create-teeoff-zone">
            {zoneOffsetLabel(zone, value.toISOString(), 'no')}
          </Text>
          {/* #2464: været på banen ved tee-off, under sonen som på nettet. */}
          {courseId ? <TeeOffWeather courseId={courseId} teeOffIso={value.toISOString()} zone={zone} /> : null}
          {otherDayOpen && !isAndroid ? (
            <DateTimePicker
              testID="create-teeoff-calendar"
              value={value}
              mode="date"
              display="inline"
              minimumDate={today}
              onValueChange={(_event: DateTimePickerChangeEvent, date: Date) => {
                onChange(onDay(value, date));
                setOtherDayOpen(false);
              }}
              onDismiss={() => setOtherDayOpen(false)}
            />
          ) : null}
          {wheelOpen && !isAndroid ? (
            <DateTimePicker
              testID="create-teeoff-wheel"
              value={value}
              mode="time"
              display="spinner"
              // 24-timers klokke uansett telefonens språk, som nettet.
              locale="nb-NO"
              minuteInterval={1}
              onValueChange={(_event: DateTimePickerChangeEvent, time: Date) => pickTime(time)}
              onDismiss={() => setWheelOpen(false)}
            />
          ) : null}
          {passed ? (
            <Text style={ui.error} accessibilityRole="alert" testID="create-teeoff-past">
              {WHERE_WHEN_TEXT.teeOffPastError}
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 10 },
  row: { flexDirection: 'row', gap: 8 },
  // Med stor skrift står datoen over klokka: side om side ble den «09:0/0» (#3044).
  rowStacked: { flexDirection: 'column' },
  beside: { flex: 1 },
  cell: { gap: 4 },
  cellLabel: { marginLeft: 2 },
  // Samme høyde som segmentene over.
  field: {
    minHeight: TAP,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  // Nettets boks: 14 i hjørnene, 14 × 12 inni, tittel 15 halvfet, tekst 13.
  nowBox: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, gap: 4 },
  nowTitle: { ...interLine(15, 18), fontFamily: FONTS.sansSemiBold },
  nowBody: { ...interLine(13, 18.85, { multiline: true }), fontFamily: FONTS.sans },
});
