'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import { LEAGUE_SURVEY, type SurveyAnswers } from '@/lib/league/survey';

/**
 * #3044: where a player is in the questionnaire, and what they have answered.
 *
 * The question is in the URL (`?sporsmal=3`), one step in the browser's history
 * for each, so the browser's back and a swipe on the iPhone go to the question
 * before. The answers are in this tab's `sessionStorage`, so a reload or a trip
 * back to the league keeps them; they go when they are sent, or with the tab.
 * The key holds the player, so nobody else on the device meets them.
 */

export const QUESTION_PARAM = 'sporsmal';
const { questions } = LEAGUE_SURVEY;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
/** Only for an answer the storage refused. It then lasts as long as the page. */
const memory = new Map<string, string>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

function read(key: string): string {
  const kept = memory.get(key);
  if (kept !== undefined) return kept;
  try {
    return window.sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function write(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    memory.set(key, value);
  }
}

function remove(key: string): void {
  memory.delete(key);
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Nothing was stored.
  }
}

/** The server checks every answer again, so a draft only has to be an object. */
function parseDraft(raw: string): SurveyAnswers {
  try {
    const draft: unknown = JSON.parse(raw);
    return typeof draft === 'object' && draft !== null && !Array.isArray(draft) ? draft : {};
  } catch {
    return {};
  }
}

const nothing = () => '';

/**
 * How many questions lie behind this one in the browser's history. Counted, not
 * taken from the question's number: a player sent by way of the sign-in comes
 * back to question 12 with none behind it.
 */
const stepsBehind = (): number => {
  const state: unknown = window.history.state;
  const steps = typeof state === 'object' && state !== null && 'surveySteps' in state ? state.surveySteps : 0;
  return typeof steps === 'number' ? steps : 0;
};

function urlOf(number: number): URL {
  const url = new URL(window.location.href);
  url.searchParams.set(QUESTION_PARAM, String(number));
  return url;
}

export function useSurveyDraft(leagueId: string, playerId: string) {
  const key = `torny:league-survey:${leagueId}:${playerId}`;
  const raw = useSyncExternalStore(subscribe, () => read(key), nothing);
  const search = useSyncExternalStore(subscribe, () => window.location.search, nothing);
  /** Set once the answers are in: the form stands still until the receipt takes its place. */
  const [sent, setSent] = useState<{ index: number; answers: SurveyAnswers } | null>(null);

  const answers = useMemo(() => parseDraft(raw), [raw]);
  const asked = Number(new URLSearchParams(search).get(QUESTION_PARAM) ?? 1) - 1;
  // A link into the middle, without the answers before it, starts at the top.
  const firstMissing = questions.findIndex((q) => q.required && answers[q.key] === undefined);
  const reachable = Number.isInteger(asked) && asked > 0 && asked < questions.length;
  const index = reachable && (firstMissing === -1 || asked <= firstMissing) ? asked : 0;

  return {
    index: sent?.index ?? index,
    answers: sent?.answers ?? answers,
    save(next: SurveyAnswers) {
      write(key, JSON.stringify(next));
      emit();
    },
    forward() {
      window.history.pushState({ surveySteps: stepsBehind() + 1 }, '', urlOf(index + 2));
      emit();
    },
    back() {
      if (stepsBehind() > 0) {
        window.history.back();
        return;
      }
      window.history.replaceState(null, '', urlOf(index));
      emit();
    },
    /** The answers are in. The receipt comes where the form was opened, one step from the page before it. */
    finish() {
      setSent({ index, answers });
      remove(key);
      const steps = stepsBehind();
      if (steps > 0) window.history.go(-steps);
    },
  };
}
