import { useIndex, courseProgress } from './Home';
import { useProgress } from '../lib/progress';
import { href } from '../lib/router';

export function CoursePage({ id }: { id: string }) {
  const { index, err } = useIndex();
  const p = useProgress();
  if (err) return <div class="page"><p class="error">{err}</p></div>;
  if (!index) return <div class="page"><div class="loading">Loading…</div></div>;
  const c = index.courses.find((x) => x.id === id);
  if (!c) return <div class="page"><p class="error">Unknown course.</p></div>;
  const r = courseProgress(c, p);
  const quiz = p.quizzes[c.id];
  return (
    <div class="page course">
      <nav class="crumbs"><a href={href.home()}>Courses</a> › <span>{c.title}</span></nav>
      <header class="course-head">
        <h1>{c.title}</h1>
        <p>{c.blurb}</p>
        <div class="overall"><div class="bar"><div style={{ width: `${(100 * r.done) / Math.max(1, r.total)}%` }} /></div><span>{r.done} / {r.total} lessons</span></div>
        <div class="actions">
          {r.next && <a class="btn primary" href={href.lesson(r.next)}>{r.done ? 'Continue' : 'Start'} →</a>}
          {c.quizCount > 0 && <a class="btn ghost" href={href.quiz(c.id)}>Quiz ({c.quizCount} questions){quiz ? ` · best ${quiz.best}/${quiz.total}` : ''}</a>}
        </div>
      </header>
      {c.intro && (c.intro.summary || c.intro.keyPoints.length > 0) && (
        <details class="course-intro"><summary>About this part of the book</summary>
          <p>{c.intro.summary}</p>{c.intro.keyPoints.length > 0 && <ul>{c.intro.keyPoints.map((k, i) => <li key={i}>{k}</li>)}</ul>}
        </details>
      )}
      {c.units.map((u, ui) => (
        <section class="unit" key={ui}>
          <h2><span class="unum">{ui + 1}</span>{u.title}</h2>
          <ol class="lessons">
            {u.lessons.map((l) => {
              const steps = p.steps[l.id] ?? {};
              const total = l.counts.puzzles + l.counts.concepts + l.counts.openings + l.counts.lichess + (l.counts.questions ?? 0) + (l.counts.masters ?? 0);
              const doneN = Object.values(steps).filter((s) => s.done).length;
              const complete = !!p.lessonsDone[l.id];
              return (
                <li key={l.id} class={complete ? 'complete' : doneN ? 'started' : ''}>
                  <a href={href.lesson(l.id)}>
                    <span class="check">{complete ? '✓' : doneN ? '◐' : '○'}</span>
                    <span class="title">{l.title}</span>
                    <span class="counts">
                      {l.counts.openings > 0 && <span class="tag opening">{l.counts.openings} lines</span>}
                      {l.counts.puzzles > 0 && <span class="tag puzzle">{l.counts.puzzles} puzzles</span>}
                      {l.counts.concepts > 0 && <span class="tag concept">{l.counts.concepts} checks</span>}
                      {(l.counts.masters ?? 0) > 0 && <span class="tag master">{l.counts.masters} master games</span>}
                      {(l.counts.questions ?? 0) > 0 && <span class="tag question">{l.counts.questions} {l.counts.questions === 1 ? 'question' : 'questions'}</span>}
                      {l.counts.lichess > 0 && <span class="tag lichess">{l.counts.lichess} practice</span>}
                      {l.practice && <span class="tag rated" title="Rated practice pool (Core / Advanced / Expert)">{p.ratings[l.id] ? `★ ${Math.round(p.ratings[l.id].r)}` : `+${l.practice.core + l.practice.advanced + l.practice.expert} rated`}</span>}
                      {total === 0 && <span class="tag">reading</span>}
                    </span>
                    <span class="pages">p. {l.bookPages[0]}</span>
                  </a>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
