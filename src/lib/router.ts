// Tiny hash router: works on any static host with no rewrite rules.
import { useEffect, useState } from 'preact/hooks';

export type Route =
  | { name: 'home' }
  | { name: 'course'; id: string }
  | { name: 'lesson'; id: string; step: number }
  | { name: 'quiz'; course: string }
  | { name: 'practice'; id: string }
  | { name: 'review' }
  | { name: 'about' };

export function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  switch (parts[0]) {
    case 'course': return parts[1] ? { name: 'course', id: parts[1] } : { name: 'home' };
    case 'lesson': return parts[1] ? { name: 'lesson', id: parts[1], step: Number(parts[2] ?? 0) || 0 } : { name: 'home' };
    case 'quiz': return parts[1] ? { name: 'quiz', course: parts[1] } : { name: 'home' };
    case 'practice': return parts[1] ? { name: 'practice', id: parts[1] } : { name: 'home' };
    case 'review': return { name: 'review' };
    case 'about': return { name: 'about' };
    default: return { name: 'home' };
  }
}

export const href = {
  home: () => '#/',
  course: (id: string) => `#/course/${id}`,
  lesson: (id: string, step = 0) => (step ? `#/lesson/${id}/${step}` : `#/lesson/${id}`),
  quiz: (course: string) => `#/quiz/${course}`,
  practice: (id: string) => `#/practice/${id}`,
  review: () => '#/review',
  about: () => '#/about',
};

export function go(to: string, replace = false) {
  if (replace) history.replaceState(null, '', to);
  else history.pushState(null, '', to);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
