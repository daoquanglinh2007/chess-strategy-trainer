// Progress and the spaced-repetition deck live in localStorage (per browser).
// Export/import on the settings page moves them between devices.
import { useEffect, useState } from 'preact/hooks';
import { fsrs, createEmptyCard, Rating, type Card, type Grade } from 'ts-fsrs';
import type { Step, Tier } from './types';
import { INITIAL, update, type Rating as GlickoRating } from './glicko';

export interface StepResult { done: boolean; firstTry: boolean; at: number }
export interface SolveResult { firstTry: boolean; hinted: boolean }

/** A review card: one lesson step scheduled with FSRS. */
export interface SrsCard { lesson: string; step: string; type: Step['type']; card: Card; added: number; lastGrade?: number }

export interface Progress {
  v: 2;
  steps: Record<string, Record<string, StepResult>>;   // lessonId -> stepId -> result
  lessonsDone: Record<string, number>;                 // lessonId -> timestamp
  quizzes: Record<string, { best: number; total: number }>;
  srs: Record<string, SrsCard>;                        // `${lesson}/${step}` -> card
  imbalance: Record<string, { right: number; total: number; at: number }>; // `${lesson}/${step}` -> checklist score
  ratings: Record<string, GlickoRating>;               // lessonId (theme) -> Glicko-2 rating
  practice: Record<string, Record<string, { solved: boolean; tier: Tier; at: number }>>; // lessonId -> itemId -> last result
  last?: { lesson: string; step: number };
  settings: { imbalanceChecklist: boolean; playElo: number; unlockAllTiers: boolean; playShowEval: boolean };
}

const KEY = 'cst-progress-v1';
const empty = (): Progress => ({
  v: 2, steps: {}, lessonsDone: {}, quizzes: {}, srs: {}, imbalance: {}, ratings: {}, practice: {},
  settings: { imbalanceChecklist: true, playElo: 2000, unlockAllTiers: false, playShowEval: false },
});

const scheduler = fsrs({ enable_fuzz: true, enable_short_term: false, request_retention: 0.9 });

/** Step types that always join the review deck once completed; the rest join only when missed. */
const ALWAYS_REVIEW = new Set<Step['type']>(['opening', 'puzzle', 'master']);

function revive(c: Card): Card {
  return { ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined };
}

function read(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = { ...empty(), ...JSON.parse(raw) } as Progress & { missed?: Record<string, { lesson: string; step: string }> };
      p.settings = { ...empty().settings, ...(p.settings ?? {}) };
      for (const k of Object.keys(p.srs)) p.srs[k].card = revive(p.srs[k].card);
      delete p.missed; // v1 review list is superseded by the SRS deck
      p.v = 2;
      return p;
    }
  } catch { /* private mode or corrupt data */ }
  return empty();
}

let state = read();
const subs = new Set<() => void>();
function commit() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full/blocked */ }
  subs.forEach((f) => f());
}

export function gradeOf(r: SolveResult): Grade {
  if (!r.firstTry) return Rating.Again as Grade;
  if (r.hinted) return Rating.Hard as Grade;
  return Rating.Good as Grade;
}

function review(key: string, grade: Grade, now = new Date()) {
  const c = state.srs[key];
  const next = scheduler.next(c.card, now, grade);
  c.card = next.card; c.lastGrade = grade;
}

export const progress = {
  get: () => state,
  /** Records a solved step and updates the review deck. */
  recordStep(lesson: string, step: string, type: Step['type'], r: SolveResult) {
    const ls = (state.steps[lesson] ??= {});
    const prev = ls[step];
    ls[step] = { done: true, firstTry: prev ? prev.firstTry : r.firstTry, at: Date.now() };
    const key = `${lesson}/${step}`;
    if (!state.srs[key] && (ALWAYS_REVIEW.has(type) || !r.firstTry)) {
      state.srs[key] = { lesson, step, type, card: createEmptyCard(new Date()), added: Date.now() };
    }
    if (state.srs[key]) review(key, gradeOf(r));
    commit();
  },
  addToReview(lesson: string, step: string, type: Step['type']) {
    const key = `${lesson}/${step}`;
    if (!state.srs[key]) { state.srs[key] = { lesson, step, type, card: createEmptyCard(new Date()), added: Date.now() }; commit(); }
  },
  removeFromReview(key: string) { delete state.srs[key]; commit(); },
  recordImbalance(lesson: string, step: string, right: number, total: number) {
    state.imbalance[`${lesson}/${step}`] = { right, total, at: Date.now() }; commit();
  },
  completeLesson(lesson: string) { state.lessonsDone[lesson] = Date.now(); commit(); },
  setLast(lesson: string, step: number) { state.last = { lesson, step }; commit(); },
  recordQuiz(course: string, score: number, total: number) {
    const prev = state.quizzes[course];
    if (!prev || score > prev.best) state.quizzes[course] = { best: score, total };
    commit();
  },
  /** Records a practice attempt and updates the theme rating; returns [before, after]. */
  recordPractice(lesson: string, item: string, tier: Tier, puzzleRating: number, puzzleRd: number, score: number): [GlickoRating, GlickoRating] {
    const before = state.ratings[lesson] ?? { ...INITIAL };
    const after = update(before, puzzleRating, puzzleRd, score);
    state.ratings[lesson] = after;
    const rec = (state.practice[lesson] ??= {});
    rec[item] = { solved: score > 0, tier, at: Date.now() };
    commit();
    return [before, after];
  },
  setSetting<K extends keyof Progress['settings']>(k: K, v: Progress['settings'][K]) { state.settings[k] = v; commit(); },
  export: () => JSON.stringify(state),
  import(json: string) { localStorage.setItem(KEY, json); state = read(); commit(); },
  reset() { state = empty(); commit(); },
};

/** Cards due now (oldest first), and when the next one falls due. */
export function dueCards(p: Progress, now = new Date()) {
  const all = Object.entries(p.srs).map(([key, c]) => ({ key, ...c }));
  const due = all.filter((c) => c.card.due <= now).sort((a, b) => +a.card.due - +b.card.due);
  const upcoming = all.filter((c) => c.card.due > now).sort((a, b) => +a.card.due - +b.card.due);
  return { due, total: all.length, next: upcoming[0]?.card.due };
}

export function useProgress(): Progress {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return state;
}
