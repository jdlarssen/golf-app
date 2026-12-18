// native/app/src/lib/klubbhusSections.ts
// #3101: seksjonene i appens Klubbhus, i rekkefølge, som `ENABLED_TABS` for
// fanene. Eieren 18.12: «Jeg tenker at vi må tilrettelegge Klubbhuset så vi er
// klar for å legge til en ny ting "eks spill" eller "liga" osv.»
//
// En ny seksjon er én rad her og én komponent. Skjermen, menyen og navigasjonen
// endres ikke. Lista er kode: ingen innstilling fra serveren og ingen bryter per
// bruker. Fra start finnes bare «Baner».
import type { ComponentType } from 'react';
import { CoursesSection } from '../components/klubbhus/CoursesSection';
import type { ScreenProps } from '../navigation';
import { KLUBBHUS_TEXT } from './klubbhusCopy';

/** Det en seksjon får fra skjermen. */
export type KlubbhusSectionProps = { navigation: ScreenProps<'Klubbhus'>['navigation'] };

export type KlubbhusSection = {
  key: string;
  /** Overskriften over seksjonen (`klubbhusCopy.ts`). */
  heading: string;
  /** Innholdet under overskriften. */
  Component: ComponentType<KlubbhusSectionProps>;
  enabled: boolean;
};

export const KLUBBHUS_SECTIONS: readonly KlubbhusSection[] = [
  { key: 'courses', heading: KLUBBHUS_TEXT.courses, Component: CoursesSection, enabled: true },
];
