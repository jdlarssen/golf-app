// #3042 K9-7: what the results page shows to the right of a match (Type B,
// the rendered words from messages/no.json). A match «Avslutt likevel»
// stopped reads «Avsluttet», never «0–0».
import { describe, expect, it } from 'vitest';
import no from '@/messages/no.json';
import { matchScore } from './matchScore';

const t = (key: 'public.matchEnded' | 'public.matchInProgress' | 'public.matchDraft') =>
  no.cup.public[key.slice('public.'.length) as 'matchEnded' | 'matchInProgress' | 'matchDraft'];
const base = { allScorecardsSubmitted: true, withdrawal: null, pointsTeam1: 0, pointsTeam2: 0 };

describe('matchScore', () => {
  it('a match stopped without a result, a played one, one in progress and one not started', () => {
    expect([
      matchScore({ ...base, status: 'finished', result: null }, t, 'no'),
      matchScore({ ...base, status: 'finished', result: { winnerSide: 1, formatted: '3&2' }, pointsTeam1: 1 }, t, 'no'),
      matchScore({ ...base, status: 'finished', result: { winnerSide: 'tied', formatted: 'AS' }, pointsTeam1: 0.5, pointsTeam2: 0.5 }, t, 'no'),
      matchScore({ ...base, status: 'active', result: null }, t, 'no'),
      matchScore({ ...base, status: 'scheduled', result: null }, t, 'no'),
    ]).toMatchInlineSnapshot(`
      [
        {
          "label": "Avsluttet",
          "status": "ended",
        },
        {
          "label": "1–0",
          "status": "finished",
        },
        {
          "label": "0,5–0,5",
          "status": "finished",
        },
        {
          "label": "Pågår",
          "status": "active",
        },
        {
          "label": "Ikke startet",
          "status": "scheduled",
        },
      ]
    `);
  });
});
