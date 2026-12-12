import { useEffect, useState } from 'preact/hooks';
import { loadLesson, loadIndex, flatLessons } from '../lib/data';
import { useProgress, progress } from '../lib/progress';
import { href } from '../lib/router';

/** Positions you needed more than one try (or a hint) for, newest first. */
export function ReviewPage() {
  const p = useProgress();
  const items = Object.entries(p.missed).sort((a, b) => b[1].at - a[1].at);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [stepIdx, setStepIdx] = useState<Record<string, number>>({});

  useEffect(() => {
    loadIndex().then((ix) => setTitles(Object.fromEntries(flatLessons(ix).map((l) => [l.id, l.title]))));
    const lessons = [...new Set(items.map(([, m]) => m.lesson))];
    Promise.all(lessons.map((id) => loadLesson(id).then((l) => [id, l] as const))).then((ls) => {
      const map: Record<string, number> = {};
      for (const [id, l] of ls) l.steps.forEach((s, i) => (map[`${id}/${s.id}`] = i + 1));
      setStepIdx(map);
    });
  }, [items.length]);

  return (
    <div class="page review">
      <nav class="crumbs"><a href={href.home()}>Courses</a> › <span>Review</span></nav>
      <h1>Review missed positions</h1>
      {items.length === 0 ? <p>Nothing to review: every position so far was solved on the first try.</p> : (
        <ol class="lessons">
          {items.map(([key, m]) => (
            <li key={key}>
              <a href={href.lesson(m.lesson, stepIdx[key] ?? 0)}>
                <span class="check">↻</span>
                <span class="title">{titles[m.lesson] ?? m.lesson}</span>
                <span class="counts"><span class="tag">{m.step.startsWith('d') ? `Diagram ${m.step.slice(1)}` : m.step.startsWith('li-') ? 'Practice' : m.step.startsWith('q-') ? 'Question' : 'Opening line'}</span></span>
              </a>
              <button class="btn ghost small" onClick={() => progress.clearMissed(key)} title="Remove from review">✕</button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
