import { useEffect, useState } from 'preact/hooks';
import { loadQuiz } from '../lib/data';
import { progress } from '../lib/progress';
import { href } from '../lib/router';
import { useIndex } from './Home';
import type { Quiz } from '../lib/types';

export function QuizPage({ course }: { course: string }) {
  const { index } = useIndex();
  const [qs, setQs] = useState<Quiz[] | null>(null);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<(boolean | number | null)[]>([]);
  useEffect(() => { loadQuiz(course).then((q) => { setQs(q); setI(0); setPicked([]); }); }, [course]);
  const finished = !!qs && i >= qs.length;
  const score = qs ? qs.filter((q, k) => picked[k] === q.answer).length : 0;
  useEffect(() => { if (finished && qs?.length) progress.recordQuiz(course, score, qs.length); }, [finished]);
  if (!qs) return <div class="page"><div class="loading">Loading quiz…</div></div>;
  const c = index?.courses.find((x) => x.id === course);

  const q = qs[i];
  const answer = picked[i];
  const choose = (v: boolean | number) => { if (answer !== undefined && answer !== null) return; const n = [...picked]; n[i] = v; setPicked(n); };
  const correct = answer !== undefined && answer !== null && answer === q?.answer;

  return (
    <div class="page quiz">
      <nav class="crumbs"><a href={href.home()}>Courses</a> › {c && <a href={href.course(c.id)}>{c.title}</a>} › <span>Quiz</span></nav>
      <h1>{c?.title ?? course} quiz</h1>
      {!finished && q && (
        <div class="quiz-card">
          <div class="qnum">Question {i + 1} of {qs.length}</div>
          <div class="q-prompt">{q.type === 'true-false' ? 'True or false: ' : ''}{q.prompt}</div>
          <div class="options">
            {q.type === 'true-false'
              ? [true, false].map((v) => (
                <button key={String(v)} class={`option ${answer === v ? (v === q.answer ? 'correct' : 'incorrect') : answer !== undefined && answer !== null && v === q.answer ? 'correct' : ''}`}
                  disabled={answer !== undefined && answer !== null} onClick={() => choose(v)}>{v ? 'True' : 'False'}</button>))
              : (q.options ?? []).map((o, k) => (
                <button key={k} class={`option ${answer === k ? (k === q.answer ? 'correct' : 'incorrect') : answer !== undefined && answer !== null && k === q.answer ? 'correct' : ''}`}
                  disabled={answer !== undefined && answer !== null} onClick={() => choose(k)}>{o}</button>))}
          </div>
          {answer !== undefined && answer !== null && (
            <div class={`feedback ${correct ? 'right' : 'wrong'}`}>
              <b>{correct ? '✓ Correct.' : '✗ Not quite.'}</b> {q.explanation}
              {q.related.length > 0 && <div class="related">Related: {q.related.join(', ')}</div>}
            </div>
          )}
          <div class="actions">
            <button class="btn primary" disabled={answer === undefined || answer === null} onClick={() => setI(i + 1)}>{i + 1 < qs.length ? 'Next question →' : 'See results →'}</button>
          </div>
        </div>
      )}
      {finished && (
        <div class="quiz-card result">
          <div class="big-score">{score} / {qs.length}</div>
          <p>{score === qs.length ? 'Perfect!' : score >= qs.length * 0.8 ? 'Strong result.' : 'Review the lessons behind the questions you missed and try again.'}</p>
          <div class="actions">
            <button class="btn ghost" onClick={() => { setI(0); setPicked([]); }}>Retake</button>
            {c && <a class="btn primary" href={href.course(c.id)}>Back to {c.title}</a>}
          </div>
        </div>
      )}
    </div>
  );
}
