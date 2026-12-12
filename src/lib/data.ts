// Lesson data is static JSON, fetched lazily per lesson and memoised. The next lesson is prefetched when idle.
import type { Course, Lesson, Quiz } from './types';

const BASE = new URL('data/', document.baseURI).href;
const memo = new Map<string, Promise<unknown>>();

function get<T>(path: string): Promise<T> {
  let p = memo.get(path) as Promise<T> | undefined;
  if (!p) {
    p = fetch(BASE + path).then((r) => {
      if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
      return r.json() as Promise<T>;
    });
    p.catch(() => memo.delete(path));
    memo.set(path, p);
  }
  return p;
}

export interface Index { generated: string; source: string; courses: Course[] }

export const loadIndex = () => get<Index>('index.json');
export const loadLesson = (id: string) => get<Lesson>(`lessons/${id}.json`);
export const loadQuiz = (course: string) => get<Quiz[]>(`quizzes/${course}.json`);

const idle: (cb: () => void) => void =
  (window as unknown as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback ?? ((cb) => setTimeout(cb, 300));

export function prefetchLesson(id: string | undefined) {
  if (id) idle(() => { loadLesson(id).catch(() => undefined); });
}

/** Flat ordered list of lessons in learning-path order, with course/unit context. */
export function flatLessons(index: Index) {
  const out: { id: string; title: string; course: Course; unit: string; bookPages: [number, number] }[] = [];
  for (const c of index.courses) for (const u of c.units) for (const l of u.lessons)
    out.push({ id: l.id, title: l.title, course: c, unit: u.title, bookPages: l.bookPages });
  return out;
}
