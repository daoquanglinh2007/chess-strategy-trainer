// Tiered, rated practice for one lesson's theme. Adaptive mode serves puzzles just above your Glicko-2 rating
// for this theme; tier mode works through Core (<2000), Advanced (2000–2399) or Expert (2400+) in order.
import { useEffect, useState } from 'preact/hooks';
import { loadPractice, loadIndex, flatLessons, PRACTICE_PREFIX } from '../lib/data';
import { useProgress, progress } from '../lib/progress';
import { INITIAL, PROVISIONAL_RD, expected, type Rating } from '../lib/glicko';
import { href } from '../lib/router';
import { StepView } from '../components/StepView';
import type { Lesson, PracticeItem, PracticePool, Tier } from '../lib/types';

type Mode = 'adaptive' | Tier;
const TIERS: { tier: Tier; label: string; range: string }[] = [
  { tier: 'core', label: 'Core', range: '< 2000' },
  { tier: 'advanced', label: 'Advanced', range: '2000–2399' },
  { tier: 'expert', label: 'Expert', range: '2400+' },
];
export const fmtRating = (r: Rating) => `${Math.round(r.r)}${r.rd > PROVISIONAL_RD ? '?' : ''}`;

export function PracticePage({ id }: { id: string }) {
  const p = useProgress();
  const [pool, setPool] = useState<PracticePool | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [course, setCourse] = useState<{ id: string; title: string } | null>(null);
  const [mode, setMode] = useState<Mode>('adaptive');
  const [item, setItem] = useState<PracticeItem | null>(null);
  const [result, setResult] = useState<{ score: number; before: Rating; after: Rating } | null>(null);
  const rating = p.ratings[id] ?? INITIAL;
  const attempts = p.practice[id] ?? {};

  useEffect(() => {
    setPool(null); setErr(null);
    loadPractice(id).then(setPool).catch((e) => setErr(String(e)));
    loadIndex().then((ix) => { const l = flatLessons(ix).find((x) => x.id === id); if (l) setCourse({ id: l.course.id, title: l.course.title }); });
  }, [id]);

  const solvedIn = (t: Tier) => (pool?.items ?? []).filter((i) => i.tier === t && attempts[i.id]?.solved).length;
  const countIn = (t: Tier) => (pool?.items ?? []).filter((i) => i.tier === t).length;
  const unlocked: Record<Tier, boolean> = {
    core: true,
    advanced: p.settings.unlockAllTiers || rating.r >= 1950 || solvedIn('core') >= 6,
    expert: p.settings.unlockAllTiers || rating.r >= 2300 || solvedIn('advanced') >= 6,
  };

  function pick(m: Mode, exclude?: string): PracticeItem | null {
    if (!pool) return null;
    const inMode = pool.items.filter((i) => (m === 'adaptive' ? true : i.tier === m) && i.id !== exclude);
    const fresh = inMode.filter((i) => !attempts[i.id]);
    const unsolved = inMode.filter((i) => !attempts[i.id]?.solved);
    const list = fresh.length ? fresh : unsolved.length ? unsolved : inMode;
    if (!list.length) return null;
    if (m !== 'adaptive') return list.slice().sort((a, b) => a.rating - b.rating)[0];
    const target = rating.r + 50;  // slightly above your level: about a 43% expected solve rate
    let best = list[0], bestScore = Infinity;
    for (const i of list) { const s = Math.abs(i.rating - target) + Math.random() * 80; if (s < bestScore) { best = i; bestScore = s; } }
    return best;
  }

  useEffect(() => { if (pool) { setItem(pick(mode)); setResult(null); } }, [pool, mode]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === 'n' && result) next(); };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  function next() { setItem(pick(mode, item?.id)); setResult(null); window.scrollTo(0, 0); }

  if (err) return <div class="page"><p class="error">No practice pool for this lesson.</p></div>;
  if (!pool) return <div class="page"><div class="loading">Loading practice…</div></div>;

  const lessonLike = { id: PRACTICE_PREFIX + id, title: pool.title, analysis: pool.analysis } as unknown as Lesson;
  const delta = result ? Math.round(result.after.r - result.before.r) : 0;

  return (
    <div class="page practice">
      <nav class="crumbs"><a href={href.home()}>Courses</a> › {course && <a href={href.course(course.id)}>{course.title}</a>} › <a href={href.lesson(id)}>{pool.title}</a> › <span>Practice</span></nav>
      <header class="lesson-head">
        <h1>{pool.title}: practice</h1>
        <span class="rating-pill" title={`Glicko-2 rating ${Math.round(rating.r)} ± ${Math.round(rating.rd * 2)}${rating.rd > PROVISIONAL_RD ? ' (provisional)' : ''}`}>
          Your rating: <b>{fmtRating(rating)}</b>{rating.n ? ` · ${rating.n} played` : ''}
        </span>
      </header>
      <div class="tiers">
        <button class={`tierbtn ${mode === 'adaptive' ? 'on' : ''}`} onClick={() => setMode('adaptive')}>
          <b>Adaptive</b><span>matched to {fmtRating(rating)}</span>
        </button>
        {TIERS.map((t) => (
          <button key={t.tier} class={`tierbtn ${mode === t.tier ? 'on' : ''}`} disabled={!unlocked[t.tier] || !countIn(t.tier)} onClick={() => setMode(t.tier)}
            title={!unlocked[t.tier] ? (t.tier === 'advanced' ? 'Unlocks after 6 Core solves or at 1950' : 'Unlocks after 6 Advanced solves or at 2300') : ''}>
            <b>{!unlocked[t.tier] ? '🔒 ' : ''}{t.label}</b><span>{t.range} · {solvedIn(t.tier)}/{countIn(t.tier)}</span>
          </button>
        ))}
      </div>
      {!item && <p class="muted">Nothing left in this tier. Try another tier or adaptive mode.</p>}
      {item && (
        <StepView key={item.id} lesson={lessonLike} step={item.step} checklist={false}
          header={<span class="count">{TIERS.find((t) => t.tier === item.tier)!.label} · rated {item.rating}{item.estimated ? ' (est.)' : ''}{!result ? ` · ${Math.round(expected(rating, item.rating) * 100)}% expected` : ''}</span>}
          onSolved={(firstTry, hinted) => {
            const score = firstTry ? (hinted ? 0.5 : 1) : 0;
            const [before, after] = progress.recordPractice(id, item.id, item.tier, item.rating, item.estimated ? 150 : 80, score);
            if (!firstTry) progress.recordStep(PRACTICE_PREFIX + id, item.step.id, item.step.type, { firstTry, hinted });
            setResult({ score, before, after });
          }} />
      )}
      <footer class="lesson-nav">
        <a class="btn ghost" href={href.lesson(id)}>← Back to the lesson</a>
        {result && <span class={`grade ${delta >= 0 ? 'g3' : 'g1'}`}>Rating {Math.round(result.before.r)} → {Math.round(result.after.r)} ({delta >= 0 ? '+' : ''}{delta})</span>}
        <button class={`btn ${result ? 'primary' : 'ghost'}`} onClick={next} title="Next (n)">{result ? 'Next puzzle →' : 'Skip'}</button>
      </footer>
    </div>
  );
}
