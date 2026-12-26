// #2756: tak på tekstskaleringen i resultatets topp og i stripa under den. På
// iPhone med største tekst ble stripa 731 pt høy og dekket «Del resultat», så
// knappen ikke var til å nå. Taket gjelder bare den ferdige tavla.
export const RESULT_TEXT_CAP = 1.5;
/** «Plass» over en smal kolonne: over dette går ordet utenfor den. */
export const RESULT_BOX_TEXT_CAP = 1.2;
