// #3042 K16-5 (tillegg 2): ordene rundt bryteren for nettoprosent på kortet
// etter runden.
export const NET_PERCENT_TEXT = {
  net: 'Netto',
  back: 'Tilbake til runden',
  sliderLabel: 'Nettoprosent',
  openHint: 'Viser en bryter der du velger nettoprosent',
  closeHint: 'Skjuler bryteren for nettoprosent',
} as const;

/**
 * Navnet på nettosummen: «Netto 85 %» når kortet står på under 100 %, ellers
 * «Netto». Står kortet på 100 % mens runden ble spilt med mindre, heter den
 * «Netto 100 %», så det er tydelig at tallet ikke er rundens.
 */
export function netLabel(percent: number, roundPercent: number): string {
  if (percent === 100 && roundPercent === 100) return NET_PERCENT_TEXT.net;
  return `${NET_PERCENT_TEXT.net} ${percent} %`;
}
