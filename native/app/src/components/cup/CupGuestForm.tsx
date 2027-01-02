// #3174: «Legg til gjest» under «Spillere» i en cup (`11-gjester`). Gjesten får lag og
// gruppe med en gang: appen foreslår laget som mangler en spiller og gruppa med ledig
// plass, og arrangøren kan velge noe annet. Serveren lager gjesten og setter den på lista
// i ett kall. Navn og handicap sjekkes på telefonen først, med den samme regelen.
import { useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { CupGuestBody } from '../../../../../lib/cup/appCupSetupView';
import {
  groupPlacementError,
  suggestGroup,
  suggestTeam,
  type CupTeam,
  type GroupMember,
} from '../../../../../lib/cup/cupGroups';
import { guestsToOffer, type EarlierGuest } from '../../../../../lib/games/earlierGuests';
import { parseGuestProfile, type GuestTee } from '../../../../../lib/games/guestProfile';
import { PLAYER_NAME_MAX } from '../../../../../lib/moderation/textLimits';
import { GUEST_TEXT, participantFailureText, SETUP_APP_TEXT } from '../../lib/cupSetupCopy';
import { GUEST_NOT_ADDED } from '../../lib/guestCopy';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, interLine, useTheme } from '../../theme';
import { EarlierGuests, useGuestScroll, useListWhenIdle } from '../create/EarlierGuests';
import { SameNameHint } from '../create/SameNameHint';
import { useShowStopped, type TypedGuest } from '../create/useTypedGuest';
import { GroupSelect } from './GroupSelect';
import { Label, OutlinedButton, Pills, PrimaryButton, SectionLabel, text } from './round/parts';

const TEES: readonly { value: GuestTee; label: string; testID: string }[] = [
  { value: 'M', label: GUEST_TEXT.teeMens, testID: 'cup-guest-tee-M' },
  { value: 'D', label: GUEST_TEXT.teeLadies, testID: 'cup-guest-tee-D' },
  { value: 'J', label: GUEST_TEXT.teeJuniors, testID: 'cup-guest-tee-J' },
];

export function CupGuestForm({
  typed,
  members,
  team1Name,
  team2Name,
  usesGroups,
  busy,
  locked,
  earlierGuests,
  onRetry,
  onAdd,
}: {
  typed: TypedGuest;
  members: readonly (GroupMember & { name: string })[];
  team1Name: string;
  team2Name: string;
  /** Et oppsett uten grupper viser ikke valget. */
  usesGroups: boolean;
  busy: boolean;
  /** Lista er ikke hentet. Skjemaet venter til arrangøren ser hvem som står der. */
  locked: boolean;
  /** Gjestene fra før (`useEarlierGuests`), hentet av siden skjemaet står på. */
  earlierGuests: readonly EarlierGuest[];
  /** Henter lista. Knappen står her også, for den øverst er utenfor skjermen i en lang liste. */
  onRetry: () => void;
  /**
   * Setningen når det ikke gikk, ellers `null`. Da er skjemaet borte, eller tomt når det
   * er flere gjester fra før å legge til (`more`).
   */
  onAdd: (guest: CupGuestBody, more: boolean) => Promise<string | null>;
}) {
  const { colors } = useTheme();
  const { name, hcp, tee, setTee, change, nameRef, hcpRef, again, pick: fill, clear, stopped } = typed;
  // `null` og `undefined`: ikke valgt, så forslaget gjelder og følger lista.
  const [ownTeam, setOwnTeam] = useState<CupTeam | null>(null);
  const [ownGroup, setOwnGroup] = useState<number | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  // Det som sist ble sendt, og hvem som sto på lista da. Går svaret tapt, er id-en ukjent, men
  // gjesten er den nye på lista.
  const [sent, setSent] = useState<{ key: string; before: readonly string[] } | null>(null);
  const { earlier, field } = useListWhenIdle(earlierGuests, name === '' && hcp === '');
  const { list: listRef, fields: fieldsRef, button: buttonRef, showFields, showList } = useGuestScroll();
  // Med stor tekst deles «Handicap» i en smal kolonne. Da står feltene under hverandre.
  const stacked = useStackedText();
  const hcpBox = useRef<View>(null);
  // Side om side har feltene én setning sammen, over begge.
  useShowStopped(typed, fieldsRef, stacked ? hcpBox : fieldsRef);
  const inCup = members.map(({ userId, name: memberName }) => ({ id: userId, name: memberName }));

  const key = `${name.trim()}|${hcp.trim()}|${tee}`;
  const added = sent?.key === key ? inCup.filter(({ id }) => !sent.before.includes(id)).map(({ id }) => id) : [];
  const own = again ? [again.id, ...added] : added;

  const pick = (guest: EarlierGuest) => {
    fill(guest);
    setError(null);
    showFields();
  };

  const team = ownTeam ?? suggestTeam(members);
  const group = ownGroup === undefined ? suggestGroup(members, team) : ownGroup;

  const pickTeam = (next: CupTeam) => {
    setOwnTeam(next);
    // En gruppe laget alt fyller, kan ikke bli stående. Da gjelder forslaget igjen.
    if (ownGroup !== undefined && groupPlacementError(members, next, ownGroup)) setOwnGroup(undefined);
  };

  const submit = async () => {
    if (sending.current) return;
    const parsed = parseGuestProfile({ name, hcp, tee });
    if (!parsed.ok) {
      setError(participantFailureText(parsed.error, 0));
      return;
    }
    sending.current = true;
    setSent({ key, before: inCup.map(({ id }) => id) });
    setError(null);
    try {
      // Id-en til en ny gjest kjenner bare serveren. Navnet er nok til å telle dem som er igjen.
      const more = guestsToOffer(earlier, [...inCup, { id: again?.id ?? '', name }]).length > 0;
      const body = { name: name.trim(), hcp: hcp.trim(), tee, teamNumber: team, groupNumber: usesGroups ? group : null };
      const refused = await onAdd(again ? { ...body, guestId: again.id } : body, more);
      if (refused !== null) {
        setError(refused);
        return;
      }
      setSent(null);
      clear();
      if (!more) return;
      setOwnTeam(null);
      setOwnGroup(undefined);
      showList();
    } finally {
      sending.current = false;
    }
  };

  const input = [styles.input, { backgroundColor: colors.surface, borderColor: colors.fieldBorder, color: colors.text }];

  // Over feltene: under dem ville tastaturet dekket setningen.
  const notAdded = stopped ? (
    <Text
      style={[text.p13, stacked ? styles.notAdded : styles.error, { color: colors.danger }]}
      testID="cup-guest-not-added"
    >
      {GUEST_NOT_ADDED}
    </Text>
  ) : null;

  return (
    <View testID="cup-guest-form">
      <EarlierGuests
        ref={listRef}
        guests={guestsToOffer(earlier, inCup)}
        pickedId={again?.id ?? null}
        disabled={busy || locked}
        onPick={pick}
        testID="cup-guest-earlier"
      />
      <SectionLabel>{GUEST_TEXT.heading}</SectionLabel>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[text.p13, { color: colors.muted }]}>{GUEST_TEXT.hint}</Text>
        <View ref={stacked ? undefined : fieldsRef}>
          {stacked ? null : notAdded}
          <View style={[styles.two, stacked && styles.stacked]}>
            <View style={stacked ? undefined : styles.name} ref={stacked ? fieldsRef : undefined}>
              <Text style={[styles.label, { color: colors.text }]}>{GUEST_TEXT.name}</Text>
              {stacked && stopped === 'name' ? notAdded : null}
              <TextInput
                ref={nameRef}
                style={input}
                value={name}
                onChangeText={(next) => change('name', next)}
                {...field}
                accessibilityLabel={GUEST_TEXT.name}
                autoCapitalize="words"
                autoCorrect={false}
                editable={!busy}
                maxLength={PLAYER_NAME_MAX}
                testID="cup-guest-name"
              />
            </View>
            <View style={stacked ? undefined : styles.hcp} ref={hcpBox}>
              <Text style={[styles.label, { color: colors.text }]}>{GUEST_TEXT.hcp}</Text>
              {stacked && stopped === 'hcp' ? notAdded : null}
              <TextInput
                ref={hcpRef}
                style={input}
                value={hcp}
                onChangeText={(next) => change('hcp', next)}
                {...field}
                accessibilityLabel={GUEST_TEXT.hcp}
                accessibilityHint={GUEST_TEXT.plusHint}
                // «+» for plusshandicap: tallfeltet på iPhone har ikke pluss.
                keyboardType="numbers-and-punctuation"
                autoCorrect={false}
                editable={!busy}
                testID="cup-guest-hcp"
              />
            </View>
          </View>
        </View>
        <Label>{GUEST_TEXT.tee}</Label>
        <Pills options={TEES} value={tee} onChange={setTee} />
        <Label>{GUEST_TEXT.team}</Label>
        <Pills
          options={[
            { value: 1 as CupTeam, label: team1Name, testID: 'cup-guest-team-1' },
            { value: 2 as CupTeam, label: team2Name, testID: 'cup-guest-team-2' },
          ]}
          value={team}
          onChange={pickTeam}
        />
        {usesGroups ? (
          <>
            <Label>{GUEST_TEXT.group}</Label>
            <GroupSelect others={members} team={team} value={group} onChange={setOwnGroup} testID="cup-guest-group" />
          </>
        ) : null}
        {busy ? null : (
          <SameNameHint
            name={name}
            people={inCup}
            own={own}
            style={[text.p13, styles.error]}
            testID="cup-guest-same-name"
          />
        )}
        {error ? (
          <Text style={[text.p13, styles.error, { color: colors.danger }]} accessibilityRole="alert" testID="cup-guest-error">
            {error}
          </Text>
        ) : null}
        {locked && !busy ? (
          <View style={styles.locked} testID="cup-guest-locked">
            <Text style={[text.p13, { color: colors.text }]}>{GUEST_TEXT.locked}</Text>
            <OutlinedButton label={SETUP_APP_TEXT.retry} onPress={onRetry} testID="cup-guest-retry" />
          </View>
        ) : null}
        <View style={styles.submit} ref={buttonRef}>
          <PrimaryButton
            label={busy ? GUEST_TEXT.adding : GUEST_TEXT.add}
            onPress={() => void submit()}
            disabled={locked || name.trim() === '' || hcp.trim() === ''}
            busy={busy}
            testID="cup-guest-submit"
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 14 },
  two: { flexDirection: 'row', gap: 10, marginTop: 12 },
  stacked: { flexDirection: 'column' },
  notAdded: { marginBottom: 6 },
  name: { flex: 1.6, minWidth: 0 },
  hcp: { flex: 1, minWidth: 0 },
  label: { ...interLine(13, 16, { multiline: true }), fontFamily: FONTS.sansSemiBold, marginBottom: 6 },
  input: { minHeight: 50, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 16, fontFamily: FONTS.sans },
  error: { marginTop: 12 },
  locked: { marginTop: 12, gap: 8 },
  submit: { marginTop: 16 },
});
