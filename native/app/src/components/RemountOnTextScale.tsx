// native/app/src/components/RemountOnTextScale.tsx
// #3199: endrer leseren skriftstørrelsen mens appen er åpen, måler React Native
// teksten på nytt, men neste tegning legger inn de gamle høydene igjen (0.86.3).
// Da kuttes teksten til siden åpnes på nytt. Her åpnes innholdet på nytt når
// størrelsen endres. Endres den ikke, er nøkkelen den samme, og ingenting skjer.
import { Fragment, type ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';
import type { RootStackParamList } from '../navigation';

/**
 * Skjermene der noe er skrevet eller valgt før det lagres: oppsett av runde, bane,
 * cup, liga og sluttspill, trekk og bytte i cupen, laget du melder på, sidepremiene,
 * grunnen når et kort avvises, e-posten til en venn, spørreskjemaet og profilen. De
 * åpnes ikke på nytt, så teksten der kan stå kuttet til leseren går ut og inn igjen.
 */
const KEEPS_ITS_INPUT: ReadonlySet<keyof RootStackParamList> = new Set([
  'Approve',
  'CreateGame',
  'CreateCourse',
  'CreateCup',
  'CupGenerate',
  'CupLineup',
  'CupParticipants',
  'CupSideAwards',
  'CupSwapPlayer',
  'CupWithdraw',
  'EditProfile',
  'EndGame',
  'Friends',
  'KnockoutDecide',
  'KnockoutRound2',
  'LeagueRoundStart',
  'LeagueSurvey',
  'MarkerApprove',
  'RoundInvite',
  'TeamSlotPicker',
] as const);

/** Innhold som åpnes på nytt når skriftstørrelsen endres. `screen` er skjermen det hører til. */
export function RemountOnTextScale({ screen, children }: { screen?: keyof RootStackParamList; children: ReactNode }) {
  const { fontScale } = useWindowDimensions();
  const keeps = screen !== undefined && KEEPS_ITS_INPUT.has(screen);
  return <Fragment key={keeps ? 'keeps' : String(fontScale)}>{children}</Fragment>;
}
