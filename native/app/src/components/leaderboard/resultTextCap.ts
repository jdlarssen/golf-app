// #2756: tak på tekstskaleringen i resultatets topp og i stripa under den. På
// iPhone med største tekst ble stripa 731 pt høy og dekket «Del resultat», så
// knappen ikke var til å nå. Radene på alle tavlene har det samme (#3044).
export const RESULT_TEXT_CAP = 1.5;
/**
 * Titler og tall i en kolonne med fast bredde. «Plass» får plass i 44 opp til 1,42, og
 * «104» i 58 opp til 1,35. Over det brekker de tegn for tegn.
 */
export const RESULT_BOX_TEXT_CAP = 1.2;

/** Et tall i en tredel av et kort: «100,0» er hel på 320 pt, med litt luft. */
export const THIRD_TEXT_CAP = 1.35;
