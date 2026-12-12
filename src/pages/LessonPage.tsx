import { useEffect, useState } from 'preact/hooks';
import { loadIndex, loadLesson, prefetchLesson, flatLessons, lessonMeta, type Index } from '../lib/data';
import { INITIAL } from '../lib/glicko';
import { fmtRating } from './PracticePage';
import { progress, useProgress } from '../lib/progress';
import { href, go } from '../lib/router';
import type { Lesson, Step } from '../lib/types';
import { StepView, KIND } from '../components/StepView';
import { prefetchEngine } from '../lib/engine';

export function LessonPage({ id, step }: { id: string; step: number }) {
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [index, setIndex] = useState<Index | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const prog = useProgress();

  useEffect(() => {
    setLesson(null); setErr(null);
    loadLesson(id).then(setLesson).catch((e) => setErr(String(e)));
    loadIndex().then(setIndex).catch(() => undefined);
  }, [id]);
  useEffect(() => { if (lesson) progress.setLast(id, step); window.scrollTo(0, 0); }, [id, step, !!lesson]);

  const flat = index ? flatLessons(index) : [];
  const at = flat.findIndex((l) => l.id === id);
  const next = at >= 0 ? flat[at + 1] : undefined;
  const prev = at > 0 ? flat[at - 1] : undefined;
  useEffect(() => { prefetchLesson(next?.id); }, [next?.id]);
  useEffect(() => { const t = setTimeout(prefetchEngine, 2500); return () => clearTimeout(t); }, []);

  if (err) return <div class="page"><p class="error">Could not load this lesson: {err}</p></div>;
  if (!lesson) return <div class="page"><div class="loading">Loading lesson…</div></div>;

  const steps = lesson.steps;
  const done = prog.steps[lesson.id] ?? {};
  const cur = step > 0 ? steps[step - 1] : undefined;
  const allDone = steps.every((s) => done[s.id]?.done);
  const course = flat[at]?.course;
  const practice = index ? lessonMeta(index, lesson.id)?.practice : undefined;
  const practiceTotal = practice ? practice.core + practice.advanced + practice.expert : 0;
  const practiceBox = practiceTotal > 0 && (
    <div class="practice-box">
      <div><b>Practice this theme</b> · {practiceTotal} rated puzzles (Core {practice!.core} · Advanced {practice!.advanced} · Expert {practice!.expert})
        <div class="muted small">Adaptive mode matches puzzles to your rating for this theme: {fmtRating(prog.ratings[lesson.id] ?? INITIAL)}.</div></div>
      <a class="btn primary" href={href.practice(lesson.id)}>Practice →</a>
    </div>
  );

  const solved = (s: Step) => (firstTry: boolean, hinted: boolean) => {
    progress.recordStep(lesson.id, s.id, s.type, { firstTry, hinted });
    const p = progress.get().steps[lesson.id] ?? {};
    if (steps.every((x) => p[x.id]?.done)) progress.completeLesson(lesson.id);
  };
  const goStep = (n: number) => go(href.lesson(lesson.id, n));

  return (
    <div class="page lesson">
      <nav class="crumbs">
        <a href={href.home()}>Courses</a> › {course && <a href={href.course(course.id)}>{course.title}</a>} › <span>{lesson.unit}</span>
      </nav>
      <header class="lesson-head">
        <h1>{lesson.title}</h1>
        <span class="pages">Book pp. {lesson.bookPages[0]}{lesson.bookPages[1] !== lesson.bookPages[0] ? `–${lesson.bookPages[1]}` : ''}</span>
      </header>
      <div class="stepbar" role="tablist">
        <button class={`sdot intro ${step === 0 ? 'cur' : ''}`} onClick={() => goStep(0)} title="Lesson">i</button>
        {steps.map((s, i) => (
          <button key={s.id} class={`sdot ${s.type} ${step === i + 1 ? 'cur' : ''} ${done[s.id]?.done ? (done[s.id].firstTry ? 'ok' : 'retry') : ''}`}
            onClick={() => goStep(i + 1)} title={`${i + 1}. ${KIND[s.type]}`} />
        ))}
      </div>

      {step === 0 && (
        <section class="intro">
          <p class="summary">{lesson.summary}</p>
          {lesson.keyPoints.length > 0 && (
            <>
              <h3>Key points</h3>
              <ul class="keypoints">{lesson.keyPoints.map((k, i) => <li key={i}>{k}</li>)}</ul>
            </>
          )}
          <div class="intro-meta">
            {count(steps, 'opening') > 0 && <span class="tag opening">{count(steps, 'opening')} opening lines</span>}
            {count(steps, 'puzzle') > 0 && <span class="tag puzzle">{count(steps, 'puzzle')} book puzzles</span>}
            {count(steps, 'concept') > 0 && <span class="tag concept">{count(steps, 'concept')} concept checks</span>}
            {count(steps, 'question') > 0 && <span class="tag question">{count(steps, 'question')} questions</span>}
            {count(steps, 'master') > 0 && <span class="tag master">{count(steps, 'master')} master-game positions</span>}
            {count(steps, 'lichess') > 0 && <span class="tag lichess">{count(steps, 'lichess')} practice puzzles</span>}
          </div>
          {practiceBox}
          <div class="actions">
            {steps.length > 0
              ? <button class="btn primary big" onClick={() => goStep(firstUndone(steps, done))}>{Object.keys(done).length ? 'Continue' : 'Start'} →</button>
              : <button class="btn primary big" onClick={() => { progress.completeLesson(lesson.id); if (next) go(href.lesson(next.id)); }}>Mark as read{next ? ' & continue' : ''} →</button>}
          </div>
        </section>
      )}

      {cur && <StepView key={cur.id} lesson={lesson} step={cur} onSolved={solved(cur)} header={<span class="count">{step} / {steps.length}</span>} />}

      {step === steps.length && steps.length > 0 && allDone && practiceBox}
      <footer class="lesson-nav">
        {step > 0
          ? <button class="btn ghost" onClick={() => goStep(step - 1)}>← Back</button>
          : prev ? <a class="btn ghost" href={href.lesson(prev.id)}>← {prev.title}</a> : <span />}
        {step < steps.length
          ? <button class={`btn ${cur && done[cur.id]?.done ? 'primary' : 'ghost'}`} onClick={() => goStep(step + 1)}>{cur && !done[cur.id]?.done ? 'Skip' : 'Next'} →</button>
          : allDone || steps.length === 0
            ? next ? <a class="btn primary" href={href.lesson(next.id)}>Next lesson: {next.title} →</a> : course ? <a class="btn primary" href={href.quiz(course.id)}>Take the {course.title} quiz →</a> : <span />
            : <button class="btn ghost" onClick={() => goStep(firstUndone(steps, done))}>Finish remaining steps</button>}
      </footer>
    </div>
  );
}

const count = (steps: Step[], t: Step['type']) => steps.filter((s) => s.type === t).length;
function firstUndone(steps: Step[], done: Record<string, { done: boolean }>) {
  const i = steps.findIndex((s) => !done[s.id]?.done);
  return i < 0 ? 1 : i + 1;
}
