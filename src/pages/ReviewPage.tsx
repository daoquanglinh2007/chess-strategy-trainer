// Spaced repetition (FSRS): review due positions and opening lines; grading is automatic
// (clean solve = Good, text hint = Hard, mistake or revealed move = Again).
import { useEffect, useState } from 'preact/hooks';
import { loadLessonOrPractice, loadIndex, flatLessons, PRACTICE_PREFIX } from '../lib/data';
import { useProgress, progress, dueCards, gradeOf } from '../lib/progress';
import { href } from '../lib/router';
import { StepView, KIND } from '../components/StepView';
import type { Lesson, Step } from '../lib/types';

const SESSION_MAX = 30;
const GRADE = ['', 'Again', 'Hard', 'Good', 'Easy'];

function when(d: Date) {
  const ms = +d - Date.now();
  if (ms <= 0) return 'now';
  const h = ms / 3.6e6;
  if (h < 24) return `in ${Math.max(1, Math.round(h))} h`;
  const days = Math.round(h / 24);
  return days < 60 ? `in ${days} d` : d.toLocaleDateString();
}

export function ReviewPage() {
  const p = useProgress();
  const { due, total, next } = dueCards(p);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [session, setSession] = useState<string[] | null>(null);
  const [i, setI] = useState(0);
  const [item, setItem] = useState<{ lesson: Lesson; step: Step } | null>(null);
  const [answered, setAnswered] = useState<number | null>(null);
  const [tally, setTally] = useState<number[]>([0, 0, 0, 0, 0]);

  useEffect(() => { loadIndex().then((ix) => setTitles(Object.fromEntries(flatLessons(ix).map((l) => [l.id, l.title])))); }, []);

  // load the current card's lesson and step
  useEffect(() => {
    if (!session || i >= session.length) { setItem(null); return; }
    const c = p.srs[session[i]];
    if (!c) { setI(i + 1); return; }
    setAnswered(null);
    loadLessonOrPractice(c.lesson).then((lesson) => {
      const step = lesson.steps.find((s) => s.id === c.step);
      if (!step) { progress.removeFromReview(session[i]); setI(i + 1); return; } // content changed: drop the card
      setItem({ lesson, step });
    }).catch(() => setI(i + 1));
  }, [session, i]);

  function start() { setSession(due.slice(0, SESSION_MAX).map((c) => c.key)); setI(0); setTally([0, 0, 0, 0, 0]); }

  if (session && i < session.length && item) {
    const c = p.srs[session[i]];
    return (
      <div class="page review">
        <nav class="crumbs"><a href={href.review()} onClick={() => setSession(null)}>Review</a> › <span>Session</span></nav>
        <StepView key={session[i]} lesson={item.lesson} step={item.step} checklist={false}
          header={<span class="count">Card {i + 1} / {session.length} · {titles[item.lesson.id] ?? item.lesson.title}</span>}
          onSolved={(firstTry, hinted) => {
            const g = gradeOf({ firstTry, hinted });
            progress.recordStep(item.lesson.id, item.step.id, item.step.type, { firstTry, hinted });
            setAnswered(g); const t = tally.slice(); t[g]++; setTally(t);
          }} />
        <footer class="lesson-nav">
          <button class="btn ghost" onClick={() => setSession(null)}>End session</button>
          {answered !== null && <span class={`grade g${answered}`}>{GRADE[answered]} · next review {c ? when(c.card.due) : ''}</span>}
          <button class={`btn ${answered !== null ? 'primary' : 'ghost'}`} onClick={() => setI(i + 1)}>{answered !== null ? 'Next card →' : 'Skip'}</button>
        </footer>
      </div>
    );
  }

  const finished = session && i >= session.length;
  const deck = Object.entries(p.srs).sort((a, b) => +a[1].card.due - +b[1].card.due);
  return (
    <div class="page review">
      <nav class="crumbs"><a href={href.home()}>Courses</a> › <span>Review</span></nav>
      <h1>Spaced repetition</h1>
      {finished && (
        <div class="feedback right">Session complete: {tally[3]} good, {tally[2]} hard, {tally[1]} again. Missed cards come back soon; solid ones are spaced further apart.</div>
      )}
      <p class="muted">Opening lines and book or master-game puzzles join your deck when you complete them; concept checks, questions and practice puzzles join when you miss them (or with ☆ Add to review). Each card is scheduled with the FSRS algorithm from how cleanly you solve it.</p>
      <div class="srs-stats">
        <div><b>{due.length}</b><span>due now</span></div>
        <div><b>{total}</b><span>cards in deck</span></div>
        <div><b>{next ? when(next) : '—'}</b><span>next due</span></div>
      </div>
      <div class="actions">
        {due.length > 0 ? <button class="btn primary big" onClick={start}>Start review ({Math.min(due.length, SESSION_MAX)}) →</button>
          : <span class="muted">{total ? 'Nothing due. Come back later.' : 'Your deck is empty. Complete some lessons first.'}</span>}
      </div>
      {deck.length > 0 && (
        <>
          <h2>Your deck</h2>
          <ol class="lessons">
            {deck.map(([key, c]) => (
              <li key={key}>
                <a href={c.lesson.startsWith(PRACTICE_PREFIX) ? href.practice(c.lesson.slice(PRACTICE_PREFIX.length)) : href.lesson(c.lesson)}>
                  <span class="check">{c.card.due <= new Date() ? '●' : '○'}</span>
                  <span class="title">{c.lesson.startsWith(PRACTICE_PREFIX) ? `${titles[c.lesson.slice(PRACTICE_PREFIX.length)] ?? ''} · practice` : titles[c.lesson] ?? c.lesson}</span>
                  <span class="counts"><span class={`tag ${c.type}`}>{KIND[c.type]}{c.step.startsWith('d') ? ` ${c.step.slice(1)}` : ''}</span></span>
                  <span class="pages">{when(c.card.due)}</span>
                </a>
                <button class="btn ghost small" onClick={() => progress.removeFromReview(key)} title="Remove from deck">✕</button>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
