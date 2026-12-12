import { useEffect, useState } from 'preact/hooks';
import { loadIndex, flatLessons, type Index } from '../lib/data';
import { useProgress, dueCards, type Progress } from '../lib/progress';
import { href } from '../lib/router';
import type { Course } from '../lib/types';

export function useIndex() {
  const [index, setIndex] = useState<Index | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { loadIndex().then(setIndex).catch((e) => setErr(String(e))); }, []);
  return { index, err };
}

export function courseProgress(c: Course, p: Progress) {
  const ids = c.units.flatMap((u) => u.lessons.map((l) => l.id));
  const done = ids.filter((id) => p.lessonsDone[id]).length;
  return { done, total: ids.length, next: ids.find((id) => !p.lessonsDone[id]) };
}

const ICON: Record<string, string> = { opening: '♘', middlegame: '♛', endgame: '♔', practical: '⏱' };

export function Home() {
  const { index, err } = useIndex();
  const p = useProgress();
  if (err) return <div class="page"><p class="error">{err}</p></div>;
  if (!index) return <div class="page"><div class="loading">Loading…</div></div>;
  const flat = flatLessons(index);
  const last = p.last && flat.find((l) => l.id === p.last!.lesson);
  const firstNew = flat.find((l) => !p.lessonsDone[l.id]);
  const missed = dueCards(p).due.length;
  const totals = index.courses.reduce((a, c) => { const r = courseProgress(c, p); return { done: a.done + r.done, total: a.total + r.total }; }, { done: 0, total: 0 });

  return (
    <div class="page home">
      <section class="hero">
        <h1>Chess Strategy Trainer</h1>
        <p>Every chapter of Jeremy Silman's <i>The Complete Book of Chess Strategy</i> as interactive lessons: read the idea, then prove it on the board. Moves are graded against the book; Stockfish 19 explains why the alternatives fall short.</p>
        <div class="hero-actions">
          {last ? <a class="btn primary big" href={href.lesson(last.id, p.last!.step)}>Continue: {last.title} →</a>
            : firstNew && <a class="btn primary big" href={href.lesson(firstNew.id)}>Start with {firstNew.title} →</a>}
          {missed > 0 && <a class="btn ghost" href={href.review()}>Review {missed} due {missed === 1 ? 'card' : 'cards'}</a>}
        </div>
        <div class="overall"><div class="bar"><div style={{ width: `${(100 * totals.done) / Math.max(1, totals.total)}%` }} /></div><span>{totals.done} / {totals.total} lessons</span></div>
      </section>
      {(() => {
        const rated = Object.entries(p.ratings).filter(([, r]) => r.n > 0).map(([id, r]) => ({ id, r, title: flat.find((l) => l.id === id)?.title ?? id })).sort((a, b) => a.r.r - b.r.r);
        if (!rated.length) return null;
        const avg = Math.round(rated.reduce((n, x) => n + x.r.r, 0) / rated.length);
        return (
          <section class="card themes-card">
            <h2>Your theme ratings <span class="muted small">average {avg} over {rated.length} {rated.length === 1 ? 'theme' : 'themes'}</span></h2>
            <ol class="theme-list">
              {rated.slice(0, 6).map((x) => (
                <li key={x.id}><a href={href.practice(x.id)}><span class="title">{x.title}</span><span class="bar"><div style={{ width: `${Math.max(4, Math.min(100, (x.r.r - 1200) / 16))}%` }} /></span><b>{Math.round(x.r.r)}{x.r.rd > 110 ? '?' : ''}</b></a></li>
              ))}
            </ol>
            <p class="muted small">Weakest first. "?" marks a provisional rating (play more to firm it up).</p>
          </section>
        );
      })()}
      <section class="courses">
        {index.courses.map((c) => {
          const r = courseProgress(c, p);
          const puzzles = c.units.reduce((n, u) => n + u.lessons.reduce((m, l) => m + l.counts.puzzles + l.counts.lichess + l.counts.concepts + l.counts.openings + (l.counts.questions ?? 0) + (l.counts.masters ?? 0), 0), 0);
          return (
            <a class="card course-card" href={href.course(c.id)} key={c.id}>
              <div class="icon">{ICON[c.id] ?? '♟'}</div>
              <h2>{c.title}</h2>
              <p>{c.blurb}</p>
              <div class="meta">{r.total} lessons · {puzzles} interactive positions · {c.quizCount} quiz questions</div>
              <div class="bar"><div style={{ width: `${(100 * r.done) / Math.max(1, r.total)}%` }} /></div>
            </a>
          );
        })}
      </section>
      <p class="credit">{index.source}</p>
    </div>
  );
}
