// #3044: teksten i stripa under solotavla og lagtavla, med stor skrift.
import { useWindowDimensions } from 'react-native';
import { useStackedText } from '../../lib/useStackedText';

/** Plassen teksten trenger per skriftgrad: «Alexandra» i Fraunces 18 er rundt 84 pt. */
const WORD_ROOM = 100;
/** Så bredt kan et tegn i Inter 14 være, og så smalt er det i «Hull 18». */
const CHAR = 7.5;
const NARROW_CHAR = 5.9;
const BUTTON_PADDING = 32;

/**
 * Stripa er en rad som brytes. `style` gir teksten plass etter skriften, så knappen går ned
 * først når ordene trenger linja; alene får teksten hele bredden. Teksten må ikke kunne
 * krympe: når bare ett barn i raden både vokser og krymper, regner Yoga det fra 0.
 *
 * `breaks` sier om en tekst er bredere enn plassen den får, ved siden av knappen eller på hele
 * linja når knappen går ned, og må brytes mellom ordene. Knappen regnes smal når det avgjøres
 * om den går ned, og bred når plassen ved siden av den måles: bommer anslaget, brytes teksten.
 * Med vanlig skrift er alt som tegnet.
 */
export function useStripText(textCap = Infinity) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = useStackedText();
  const scale = Math.min(fontScale, textCap);
  const room = WORD_ROOM * scale;
  return {
    style: stacked ? ({ flexShrink: 0, flexBasis: room, maxWidth: '100%' } as const) : null,
    breaks: (text: string, line: { inset: number; gap: number; button: string | null }) => {
      const button = (char: number) =>
        line.button === null ? 0 : line.gap + BUTTON_PADDING + line.button.length * char * scale;
      const whole = width - line.inset;
      const space = whole - button(NARROW_CHAR) < room ? whole : whole - button(CHAR);
      return stacked && space < text.length * CHAR * scale;
    },
  };
}
