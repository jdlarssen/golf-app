// native/app/src/components/create/TeeOffPicker.tsx
// #3097 PR 4: «Tee-off» på «Hvor og når?», etter eierens valg 17.12.
//
// Først «Nå» eller «Senere». «Nå» viser boksen «Dere står på banen»: tiden
// settes når runden publiseres (`publishGame`). Under «Senere» står «Dato» med
// «I dag» og «Annen dag», og «Tid» med klokkeslettet.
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
import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerChangeEvent,
} from '@react-native-community/datetimepicker';
import { formatWeekdayDayMonth } from '../../lib/homeDates';
import { openAndroidTeeOffDate, openAndroidTeeOffTime } from '../../lib/teeOffPicker';
import { formatClock } from '../../lib/display';
import { atTime, currentTime, isSameLocalDay, onDay, onToday, teeOffPassed } from '../../lib/teeOffChoice';
import { WHERE_WHEN_TEXT } from '../../lib/whereWhenCopy';
import { deviceTimeZone } from '../../lib/deviceTimeZone';
import { zoneOffsetLabel } from '../../../../../lib/format/zoneTime';
import { FONTS, interLine, useTheme } from '../../theme';
import { Chips, Field, SelectRow } from './primitives';

type DayChoice = 'today' | 'other';
type WhenChoice = 'now' | 'later';

export function TeeOffPicker({
  value,
  onChange,
  now,
  nowMs,
  zone = deviceTimeZone(),
}: {
  value: Date;
  onChange: (date: Date) => void;
  /** #3099: sonen klokka står i. Utelatt: telefonens. */
  zone?: string;
  /** «Nå» / «Senere» (bare en kompisrunde, som nettet). Utelatt: bare dato og tid. */
  now?: { value: boolean; onChange: (now: boolean) => void };
  /** Klokka testene står på. Utelatt: telefonens. */
  nowMs?: number;
}) {
  const { colors, ui } = useTheme();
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
    <Field label={WHERE_WHEN_TEXT.teeOffLabel} testID="create-teeoff">
      {now ? (
        <Chips<WhenChoice>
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
          <Text style={[ui.label, styles.sub]}>{WHERE_WHEN_TEXT.dateLabel}</Text>
          <Chips<DayChoice>
            testID="create-teeoff-day"
            value={day}
            onChange={chooseDay}
            options={[
              { value: 'today', label: WHERE_WHEN_TEXT.today, testID: 'create-teeoff-today' },
              { value: 'other', label: WHERE_WHEN_TEXT.otherDay, testID: 'create-teeoff-other-day' },
            ]}
          />
          {day === 'other' ? (
            <Text style={ui.muted} testID="create-teeoff-date">
              {formatWeekdayDayMonth(value)}
            </Text>
          ) : null}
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

          <Text style={[ui.label, styles.sub]}>{WHERE_WHEN_TEXT.timeLabel}</Text>
          <SelectRow
            testID="create-teeoff-time"
            title={formatClock(value.toISOString()) ?? ''}
            selected={wheelOpen}
            onPress={openWheel}
          />
          {/* #3099: hvilken tid klokka står i, regnet på tee-off-dagen. */}
          <Text style={ui.muted} testID="create-teeoff-zone">
            {zoneOffsetLabel(zone, value.toISOString(), 'no')}
          </Text>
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
    </Field>
  );
}

const styles = StyleSheet.create({
  sub: { marginTop: 6 },
  // Nettets boks: 14 i hjørnene, 14 × 12 inni, tittel 15 halvfet, tekst 13.
  nowBox: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, gap: 4 },
  nowTitle: { ...interLine(15, 18), fontFamily: FONTS.sansSemiBold },
  nowBody: { ...interLine(13, 18.85, { multiline: true }), fontFamily: FONTS.sans },
});
