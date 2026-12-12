// Progress lives in localStorage (per browser). Export/import lets you move it between devices.
import { useEffect, useState } from 'preact/hooks';

export interface StepResult { done: boolean; firstTry: boolean; at: number }
export interface Progress {
  v: 1;
  steps: Record<string, Record<string, StepResult>>;   // lessonId -> stepId -> result
  lessonsDone: Record<string, number>;                 // lessonId -> timestamp
  quizzes: Record<string, { best: number; total: number }>;
  missed: Record<string, { lesson: string; step: string; at: number }>; // review queue: key `${lesson}/${step}`
  last?: { lesson: string; step: number };
}

const KEY = 'cst-progress-v1';
const empty = (): Progress => ({ v: 1, steps: {}, lessonsDone: {}, quizzes: {}, missed: {} });

function read(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...empty(), ...JSON.parse(raw) };
  } catch { /* private mode or corrupt data */ }
  return empty();
}

let state = read();
const subs = new Set<() => void>();
function commit() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full/blocked */ }
  subs.forEach((f) => f());
}

export const progress = {
  get: () => state,
  recordStep(lesson: string, step: string, firstTry: boolean) {
    const ls = (state.steps[lesson] ??= {});
    const prev = ls[step];
    ls[step] = { done: true, firstTry: prev ? prev.firstTry : firstTry, at: Date.now() };
    const key = `${lesson}/${step}`;
    if (!firstTry) state.missed[key] = { lesson, step, at: Date.now() };
    else if (state.missed[key] && prev) delete state.missed[key]; // solved cleanly on review
    commit();
  },
  completeLesson(lesson: string) { state.lessonsDone[lesson] = Date.now(); commit(); },
  setLast(lesson: string, step: number) { state.last = { lesson, step }; commit(); },
  recordQuiz(course: string, score: number, total: number) {
    const prev = state.quizzes[course];
    if (!prev || score > prev.best) state.quizzes[course] = { best: score, total };
    commit();
  },
  clearMissed(key: string) { delete state.missed[key]; commit(); },
  export: () => JSON.stringify(state),
  import(json: string) { state = { ...empty(), ...JSON.parse(json) }; commit(); },
  reset() { state = empty(); commit(); },
};

export function useProgress(): Progress {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return state;
}

export function lessonStats(p: Progress, lessonId: string, stepIds: string[]) {
  const s = p.steps[lessonId] ?? {};
  const done = stepIds.filter((id) => s[id]?.done).length;
  return { done, total: stepIds.length, complete: !!p.lessonsDone[lessonId] };
}
