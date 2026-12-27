/**
 * #3042: det skjermleseren sier om en rad i sesongtabellen: «Plass 2, Bo,
 * Beste 8: 69, Runde 1: 36, Runde 2: ikke spilt». Tallene kommer ferdig
 * skrevet, de samme som står i cellene; `null` er en runde uten tall.
 */
export function standingsRowText({
  rank,
  name,
  valueLabel,
  value,
  rounds,
}: {
  rank: number | null;
  name: string;
  valueLabel: string;
  value: string;
  rounds: readonly { label: string; value: string | null }[];
}): string {
  return [
    rank === null ? 'Ikke rangert' : `Plass ${rank}`,
    name,
    `${valueLabel}: ${value}`,
    ...rounds.map((round) => `${round.label}: ${round.value ?? 'ikke spilt'}`),
  ].join(', ');
}
