// #2255: startbilletten øverst på spillets side.
//
// Ren presentasjon: skjermen regner ut hodet og feltene (`lib/gameTicket.ts`),
// og stubben kommer inn som `children`. Billetten vet ingenting om status.
//
// **Drakten er designlerretets, identisk** (eieren 30.09: «identisk med
// artboardet»): gull kicker og fylt statusmerke i salvie på samme rad,
// banenavnet i 30 pt, tre like kolonner med 24 pt-tall, deg først i
// avatarraden med fornavnene i egen kolonne, en tett perforering med rette
// streker og kortskyggen fra DESIGN.md. Ingen faktalinje: den står ikke på
// tegningen. Gull kicker er et bevisst unntak fra «gull er medalje» (DESIGN.md).
//
// **Skjermleseren.** Banenavnet er overskriften. Hvert felt er én node med
// etikett og verdi («Dine slag: 15»), og avatarraden er én node med navnene.
// Skivene, perforeringen og hakkene er dekor og skjult.
//
// **Hakkene** ligger over billetten som søsken, ikke inni den, av samme grunn
// som på Hjem (`NextStartTicket`): iOS tegner et elements kant over sine egne
// barn, så et hakk inni billetten ble en bule under kantlinja. Perforeringen
// står på en høyde som avhenger av innholdet over, så hakkene plasseres etter
// at den er målt.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { BundlePlayer } from '../../data/gameBundle';
import { shortDisplayNames } from '../../lib/display';
import { MAX_TICKET_COMPANIONS, companionsOf } from '../../lib/flightRoster';
import { rosterNames } from '../../lib/gameTicket';
import { nameShrink } from '../../lib/nameTextCap';
import { rosterA11y } from '../../lib/ticketCopy';
import { cardShadow, FONTS, fraunces, interLine, TAP, useTheme, withAlpha, TITLE_TEXT_CAP } from '../../theme';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';
import { FlightAvatars } from '../home/FlightAvatars';
import { useStackedText } from '../../lib/useStackedText';
import { LineText, useWrappingRow } from '../LineText';

export interface TicketField {
  label: string;
  value: string;
  /** Verdien er et lagnavn: det brytes mellom ordene, og krymper når et ord er for langt. */
  isName?: boolean;
  /** En andre linje under verdien, som datoen under klokkeslettet. */
  sub?: string | null;
  /** Hele feltet som én setning for skjermleseren. */
  a11y: string;
  testID: string;
  /** #3042 K17: en linje under verdien som gjør hele feltet til en knapp. */
  action?: { label: string; onPress: () => void };
}

export function GameTicket({
  kicker,
  title,
  headerLine,
  statusLabel,
  fields,
  roster,
  children,
}: {
  /** Spillnavnet over banenavnet, eller `null` når spillnavnet er tittelen. */
  kicker: string | null;
  title: string;
  headerLine: string;
  statusLabel: string;
  /** Uten felt (et rundekort i gang, #3174) står stubben rett under hodet, uten perforering. */
  fields: readonly TicketField[];
  /** Hvem du spiller med. `null` når skjermen ikke vet hvem du er. */
  roster: { players: readonly BundlePlayer[]; userId: string; flightNumber: number | null } | null;
  /** Stubben under perforeringen. */
  children: ReactNode;
}) {
  const { colors, ui, scheme } = useTheme();
  const wrap = useWrappingRow();
  // #3199: med stor skrift har ikke tre i bredden plass til ordene, så feltene står under hverandre.
  const stacked = useStackedText();
  const fieldStyle = [styles.field, stacked && styles.fieldStacked];
  const [perforationY, setPerforationY] = useState<number | null>(null);
  const ink = { color: colors.onStrong };
  const companions = roster ? companionsOf(roster.players, roster.userId, roster.flightNumber) : [];
  const names = rosterNames(shortDisplayNames(companions), MAX_TICKET_COMPANIONS);

  const notch = { backgroundColor: colors.bg, borderColor: colors.border };
  const notchTop = perforationY === null ? null : perforationY + PERFORATION / 2 - NOTCH / 2;

  return (
    <View style={[styles.wrap, { boxShadow: cardShadow(scheme) }]} testID="game-ticket">
      <View style={[styles.ticket, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={[styles.head, { backgroundColor: colors.surfaceStrong }]}>
          <View style={[styles.kickerRow, wrap.row, !kicker && styles.kickerRowEnd]}>
            {kicker ? (
              <LineText
                style={[ui.kicker, styles.kicker, wrap.text, { color: colors.accent }]}
                // #2688: «… – Runde 1» står sist i en ligarunde; kuttes navnet,
                // går det i midten så rundenummeret blir stående.
                ellipsizeMode="middle"
                testID="game-ticket-kicker"
              >
                {kicker}
              </LineText>
            ) : null}
            {/* Fylt merke uten kant, som i designet: salvie (`live`) i 22 %
                dekning og den varme kremen (`onStrongWarm`, #ECE5D2). Hodet er
                skog i begge draktene, så merket er likt i begge. */}
            <View style={[styles.badge, { backgroundColor: withAlpha(colors.live, BADGE_ALPHA) }]} testID="game-ticket-status">
              <Text style={[styles.badgeText, { color: colors.onStrongWarm }]}>{statusLabel}</Text>
            </View>
          </View>
          <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} accessibilityRole="header" style={[styles.title, ink]} testID="game-ticket-title">
            {title}
          </Text>
          {headerLine ? (
            <Text style={[styles.headerLine, ink]} testID="game-ticket-line">
              {headerLine}
            </Text>
          ) : null}
        </View>

        {fields.length > 0 ? (
        <View style={[styles.fields, stacked && styles.fieldsStacked]} testID="game-ticket-fields">
          {fields.map((field) => {
            const content = (
              <>
                <Text style={[styles.fieldLabel, { color: colors.muted }]}>{field.label}</Text>
                {field.isName ? (
                  <NameValue name={field.value} stacked={stacked} />
                ) : (
                  <Text style={[styles.fieldValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
                    {field.value}
                  </Text>
                )}
                {field.sub ? <Text style={[styles.small, ui.num, { color: colors.muted }]}>{field.sub}</Text> : null}
              </>
            );
            return field.action ? (
              <Tap
                key={field.testID}
                accessibilityRole="button"
                accessibilityLabel={`${field.a11y}. ${field.action.label}`}
                onPress={field.action.onPress}
                style={[fieldStyle, styles.fieldTap]}
                testID={field.testID}
              >
                {content}
                <View style={styles.action}>
                  <Text style={[styles.actionText, { color: colors.primary }]}>{field.action.label}</Text>
                  <ChevronIcon direction="right" color={colors.primary} size={10} strokeWidth={2.4} />
                </View>
              </Tap>
            ) : (
              <View
                key={field.testID}
                accessible
                accessibilityLabel={field.a11y}
                style={fieldStyle}
                testID={field.testID}
              >
                {content}
              </View>
            );
          })}
        </View>
        ) : null}

        {roster && companions.length > 0 ? (
          <View
            accessible
            accessibilityLabel={rosterA11y(roster.flightNumber != null, names)}
            style={[styles.roster, wrap.row]}
            testID="game-ticket-roster"
          >
            <FlightAvatars
              players={roster.players}
              userId={roster.userId}
              flightNumber={roster.flightNumber}
              variant="ticket"
              testID="game-ticket-avatars"
            />
            <Text style={[styles.names, wrap.text, { color: colors.muted }]} testID="game-ticket-names">
              {names}
            </Text>
          </View>
        ) : null}

        {fields.length > 0 ? (
        <View
          style={styles.perforation}
          onLayout={(event) => setPerforationY(event.nativeEvent.layout.y)}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          testID="game-ticket-perforation"
        >
          {Array.from({ length: DASHES }, (_, i) => (
            <View key={i} style={[styles.dash, { backgroundColor: colors.border }]} />
          ))}
        </View>
        ) : null}

        <View style={[styles.stub, fields.length === 0 && styles.stubAlone]} testID="game-ticket-stub">
          {children}
        </View>
      </View>

      {notchTop !== null ? (
        <>
          <View
            style={[styles.notchClip, styles.notchClipLeft, { top: notchTop }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <View style={[styles.notch, styles.notchLeft, notch]} />
          </View>
          <View
            style={[styles.notchClip, styles.notchClipRight, { top: notchTop }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <View style={[styles.notch, styles.notchRight, notch]} />
          </View>
        </>
      ) : null}
    </View>
  );
}

/**
 * Lagnavnet i feltet (#3199): i kolonnen sin, over inntil tre linjer. Et ord som er
 * bredere enn kolonnen, krymper. Blir det for smått, står navnet på én linje og kuttes.
 */
function NameValue({ name, stacked }: { name: string; stacked: boolean }) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const inner = width - AROUND_FIELDS;
  const room = (stacked ? inner : (inner - 2 * FIELD_GAP) / 3) - FIELD_AIR;
  const needed = nameShrink(name, FIELD_VALUE.fontSize * fontScale, room);
  const shrink = Math.max(needed, MIN_NAME / (FIELD_VALUE.fontSize * fontScale));
  return (
    <Text
      style={[
        styles.fieldValue,
        { color: colors.text },
        shrink < 1 && { fontSize: FIELD_VALUE.fontSize * shrink, lineHeight: FIELD_LINE * shrink },
      ]}
      numberOfLines={needed < shrink ? 1 : 3}
    >
      {name}
    </Text>
  );
}

/**
 * Perforeringen som i designet (`border-top: 2px dashed`, som nettleseren
 * tegner med 6 pt lange streker): 33 rette streker fra hakk til hakk.
 */
const DASHES = 33;
/** Statusmerket: designets `rgba(125,170,138,0.22)`, altså `live` i 22 %. */
const BADGE_ALPHA = 0.22;
const NOTCH = 20;
const PERFORATION = 20;
const RADIUS = 20;
/** Billettens kant; hakkene sentreres på den. */
const EDGE = 1;

/**
 * Designets linjebokser: tittelen har `line-height: 1.15` (34,5), og tallene
 * nettleserens `normal` for Fraunces 24 (29). Margen over kommer i tillegg.
 */
const TITLE = fraunces(500, 30, 34.5, { multiline: true });
const FIELD_LINE = 29;
const FIELD_VALUE = fraunces(600, 24, FIELD_LINE);
const HEADER_LINE = interLine(13, 16, { multiline: true });
/** Luften mellom en feltverdi og neste kolonne, utover de 8 pt mellom kolonnene (K8-3). */
export const FIELD_AIR = 12;
const FIELD_GAP = 8;
/** Skjermens marg, billettens kant og margen inni den, på begge sider av feltene. */
const AROUND_FIELDS = 2 * (16 + EDGE + 20);
/** Den minste størrelsen et lagnavn krymper til. */
const MIN_NAME = 12;

const styles = StyleSheet.create({
  // Avstanden over billetten gir skjermen (8 pt under toppen, som i designet).
  wrap: { borderRadius: RADIUS },
  ticket: { borderWidth: EDGE, borderRadius: RADIUS, overflow: 'hidden' },
  head: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 },
  kickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  kickerRowEnd: { justifyContent: 'flex-end' },
  // Selve stilen er den delte `ui.kicker` (#2385); her bare krympingen.
  kicker: { flexShrink: 1 },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  // Linjehøydene er det nettleseren gir designets `line-height: normal`.
  badgeText: { fontSize: 11, lineHeight: 14, fontFamily: FONTS.sansSemiBold },
  title: { ...TITLE, marginTop: 8 + TITLE.marginTop },
  // Inter 13 på nettleserens `normal` (16), 4 pt under tittelen, som i designet.
  headerLine: {
    ...HEADER_LINE,
    fontFamily: FONTS.sans,
    opacity: 0.9,
    marginTop: 4 + HEADER_LINE.marginTop,
  },
  fields: { flexDirection: 'row', gap: FIELD_GAP, paddingHorizontal: 20, paddingVertical: 16 },
  fieldsStacked: { flexDirection: 'column', gap: 12 },
  field: { flex: 1 },
  fieldStacked: { flex: 0 },
  // Trykkflaten er hele feltet, minst 44 × 44.
  fieldTap: { minHeight: TAP, minWidth: TAP },
  // Linja brytes heller enn å kuttes ved stor tekst.
  action: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginTop: 2 },
  actionText: { fontSize: 12, fontFamily: FONTS.sansSemiBold },
  fieldLabel: {
    fontSize: 12,
    fontFamily: FONTS.sansSemiBold,
  },
  fieldValue: {
    ...FIELD_VALUE,
    fontVariant: ['tabular-nums'],
    marginTop: 2 + FIELD_VALUE.marginTop,
    // K8-3 (#3042): with the largest text «00:00» filled its column and stood
    // against the number in the next one. The value shrinks to fit the column
    // minus this air, so the two never touch.
    marginRight: FIELD_AIR,
  },
  small: { fontSize: 12, fontFamily: FONTS.sans },
  roster: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 16 },
  names: { flex: 1, fontSize: 12, lineHeight: 16, fontFamily: FONTS.sans },
  perforation: {
    height: PERFORATION,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  dash: { width: 6, height: 2 },
  stub: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20, gap: 12 },
  stubAlone: { paddingTop: 16 },
  // Boksen dekker kanten og den indre halvdelen av sirkelen; resten klippes.
  notchClip: {
    position: 'absolute',
    pointerEvents: 'none',
    width: NOTCH / 2 + EDGE,
    height: NOTCH,
    overflow: 'hidden',
  },
  notchClipLeft: { left: 0 },
  notchClipRight: { right: 0 },
  notch: {
    position: 'absolute',
    top: 0,
    width: NOTCH,
    height: NOTCH,
    borderRadius: NOTCH / 2,
    borderWidth: EDGE,
  },
  notchLeft: { left: EDGE / 2 - NOTCH / 2 },
  notchRight: { right: EDGE / 2 - NOTCH / 2 },
});
