import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import { Board } from './Board';
import { MoveTrainer } from './MoveTrainer';
import { position, fenOf, playUci, lastMoveKeys, checkColor, numberedSans, START_FEN } from '../lib/chess';
import type { AnalysisCache, ConceptCheck, ConceptStep, LichessStep, MasterStep, OpeningStep, PuzzleStep, QuestionStep, Step } from '../lib/types';
import type { Chess } from 'chessops/chess';
import type { Move } from 'chessops';

export interface StepProps<S extends Step> {
  step: S;
  analysis: AnalysisCache;
  done: boolean;
  onSolved: (firstTry: boolean, hinted?: boolean) => void;
  onExplore: (fen: string, orientation: 'white' | 'black') => void;
  onPlay?: (fen: string) => void;      // play the position out against Stockfish
}

const side = (c: 'white' | 'black') => (c === 'white' ? 'White' : 'Black');

// ---------- concept check question ----------
export function CheckQuestion({ check, onAnswered, stepKey }: { check: ConceptCheck; onAnswered: (firstTry: boolean) => void; stepKey: string }) {
  const [tries, setTries] = useState<number[]>([]);
  const [right, setRight] = useState(false);
  useEffect(() => { setTries([]); setRight(false); }, [stepKey]);
  if (check.type !== 'multiple-choice') return null;
  const pick = (i: number) => {
    if (right) return;
    setTries([...tries, i]);
    if (i === check.answer) { setRight(true); onAnswered(tries.length === 0); }
  };
  return (
    <div class="question">
      <div class="q-prompt">{check.prompt}</div>
      <div class="options">
        {check.options.map((o, i) => {
          const cls = right && i === check.answer ? 'correct' : tries.includes(i) && i !== check.answer ? 'incorrect' : '';
          return <button key={i} class={`option ${cls}`} disabled={right || tries.includes(i)} onClick={() => pick(i)}>{o}</button>;
        })}
      </div>
      {tries.length > 0 && !right && <div class="feedback wrong small">Not quite. Look at the position again and try another answer.</div>}
      {right && check.explanation && <div class="feedback right">✓ {check.explanation}</div>}
    </div>
  );
}

// ---------- book line stepper (for illustrations) ----------
function useLine(fen: string, uci: string[] | undefined, key: string, playable = true) {
  const states = useMemo(() => {
    if (!playable) return [];  // one-sided set-up diagrams are not legal positions
    const out: { pos: Chess; san?: string; move?: Move }[] = [{ pos: position(fen) }];
    for (const u of uci ?? []) { const r = playUci(out[out.length - 1].pos, u); if (!r) break; out.push({ pos: r.pos, san: r.san, move: r.move }); }
    return out;
  }, [key]);
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [key]);
  return { states, i, setI };
}

function LineStepper({ fen, sans, i, setI, max, nags }: { fen: string; sans: string[]; nags: string[]; i: number; setI: (n: number) => void; max: number }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setI(Math.min(max, i + 1));
      if (e.key === 'ArrowLeft') setI(Math.max(0, i - 1));
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });
  const nums = numberedSans(fen, sans);
  return (
    <div class="stepper">
      <div class="movelist clickable">
        {nums.map((m, k) => (
          <button key={k} class={`mv ${k + 1 === i ? 'cur' : ''}`} onClick={() => setI(k + 1)}>{m.num}{m.san}{nags[k]}</button>
        ))}
      </div>
      <div class="actions">
        <button class="btn ghost" onClick={() => setI(0)} disabled={i === 0} title="Start">⏮</button>
        <button class="btn ghost" onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0} title="Back (←)">◀</button>
        <button class="btn ghost" onClick={() => setI(Math.min(max, i + 1))} disabled={i === max} title="Forward (→)">▶</button>
        <button class="btn ghost" onClick={() => setI(max)} disabled={i === max} title="End">⏭</button>
      </div>
    </div>
  );
}

function Notes({ step }: { step: ConceptStep | PuzzleStep }) {
  return (
    <>
      {step.explanation && <p class="explain">{step.explanation}</p>}
      {step.wrongMoveNotes.length > 0 && (
        <ul class="notes">{step.wrongMoveNotes.map((n, i) => <li key={i}><b>{n.san}?</b> {n.note}</li>)}</ul>
      )}
      {step.sidelines.length > 0 && (
        <details class="sidelines"><summary>Other lines from the book</summary><ul>{step.sidelines.map((s, i) => <li key={i}>{s}</li>)}</ul></details>
      )}
      {step.source && <p class="source">{step.source}</p>}
    </>
  );
}

// ---------- concept step ----------
export function ConceptView({ step, onSolved, onExplore, onPlay, done }: StepProps<ConceptStep>) {
  const check = step.check;
  const [answered, setAnswered] = useState(done);
  const [clicks, setClicks] = useState<string[]>([]);
  const [revealed, setRevealed] = useState(false);
  const line = useLine(step.fen, step.demo?.uci, step.id, !step.setup);
  useEffect(() => { setAnswered(done); setClicks([]); setRevealed(false); }, [step.id]);

  const finish = (firstTry: boolean) => { setAnswered(true); onSolved(firstTry); };

  function onSquare(k: Key) {
    if (check.type !== 'click-square' || answered) return;
    const next = [...clicks, k];
    setClicks(next);
    if (check.squares.includes(k)) finish(next.length === 1);
  }

  const cur = line.states[line.i] as (typeof line.states)[number] | undefined;
  const highlight: Record<string, string> = {};
  for (const m of step.marks) highlight[m] = 'marked';
  if (check.type === 'click-square') {
    for (const c of clicks) highlight[c] = check.squares.includes(c) ? 'good' : 'bad';
    if (answered || revealed) for (const s of check.squares) highlight[s] = 'good';
  }
  const shapes: DrawShape[] = [];
  const showFen = answered && cur ? fenOf(cur.pos) : step.fen;

  return (
    <div class="trainer">
      <div class="board-col">
        <Board fen={showFen} orientation={step.orientation} movable={null} turnColor={step.fen.split(' ')[1] === 'b' ? 'black' : 'white'}
          lastMove={answered && cur ? lastMoveKeys(cur.move) : undefined} check={answered && cur ? checkColor(cur.pos) : false}
          highlight={line.i === 0 ? highlight : {}} shapes={shapes} onSquare={onSquare} />
      </div>
      <div class="panel">
        <div class="prompt">
          <span class="diag">Diagram {step.diagram}</span>
          {step.caption && <span class="caption">{step.caption}</span>}
          {!step.setup && <span class="tomove"> · {side(step.fen.split(' ')[1] === 'b' ? 'black' : 'white')} to move</span>}
        </div>
        {check.type === 'multiple-choice'
          ? <CheckQuestion check={check} stepKey={step.id} onAnswered={finish} />
          : (
            <div class="question">
              <div class="q-prompt">{check.prompt}</div>
              {!answered && <div class="hint subtle">Click a square on the board.</div>}
              {!answered && clicks.length > 0 && <div class="feedback wrong small">Not that one. Try again{clicks.length >= 2 && !revealed ? <> or <button class="linkish" onClick={() => setRevealed(true)}>reveal</button></> : null}.</div>}
              {revealed && !answered && <div class="hint subtle">The highlighted square(s). Click one to continue.</div>}
              {answered && <div class="feedback right">✓ {check.explanation}</div>}
            </div>
          )}
        {answered && (
          <div class="after">
            <Notes step={step} />
            {step.demo && step.demo.uci.length > 0 && line.states.length > 1 && (
              <>
                <div class="sub">Play through the book's line</div>
                <LineStepper fen={step.fen} sans={step.demo.san} nags={step.demo.nags} i={line.i} setI={line.setI} max={line.states.length - 1} />
              </>
            )}
            {!step.setup && <div class="actions">
              {onPlay && <button class="btn primary" onClick={() => onPlay(step.fen)}>▶ Play it out vs Stockfish</button>}
              <button class="btn ghost" onClick={() => onExplore(showFen, step.orientation)}>Analyse with Stockfish</button>
            </div>}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- puzzle step (book diagram with a move to find) ----------
export function PuzzleView({ step, analysis, onSolved, onExplore, onPlay }: StepProps<PuzzleStep>) {
  const color = step.fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const [followDone, setFollowDone] = useState(false);
  useEffect(() => setFollowDone(false), [step.id]);
  const studentMoves = Math.ceil(step.line.uci.length / 2);
  return (
    <MoveTrainer
      stepKey={step.id}
      startFen={step.fen}
      line={step.line.uci}
      studentColor={color}
      orientation={color}
      analysis={analysis}
      hint={step.hint}
      wrongMoveNotes={step.wrongMoveNotes}
      onSolved={onSolved}
      onExplore={(f) => onExplore(f, color)}
      onPlay={onPlay && (() => onPlay(step.fen))}
      prompt={<>
        <span class="diag">Diagram {step.diagram}</span>
        {step.caption && <span class="caption">{step.caption}</span>}
        <div class="task">{side(color)} to play. Find the book's move{studentMoves > 1 ? `s (${studentMoves} moves)` : ''}.</div>
      </>}
      after={<div class="after">
        <Notes step={step} />
        {step.check && step.check.type === 'multiple-choice' && !followDone && (
          <CheckQuestion check={step.check} stepKey={step.id + '-f'} onAnswered={() => setFollowDone(true)} />
        )}
      </div>}
    />
  );
}

// ---------- opening drill ----------
export function OpeningView({ step, analysis, onSolved, onExplore, onPlay }: StepProps<OpeningStep>) {
  const finalFen = useMemo(() => {
    let pos = position(START_FEN);
    for (const u of step.line.uci) { const r = playUci(pos, u); if (!r) break; pos = r.pos; }
    return fenOf(pos);
  }, [step.id]);
  const playable = position(finalFen).turn === step.studentSide;
  return (
    <MoveTrainer
      stepKey={step.id + step.line.uci.join('')}
      startFen={START_FEN}
      line={step.line.uci}
      studentColor={step.studentSide}
      orientation={step.studentSide}
      analysis={analysis}
      onSolved={onSolved}
      onExplore={(f) => onExplore(f, step.studentSide)}
      onPlay={onPlay && playable ? () => onPlay(finalFen) : undefined}
      prompt={<>
        <span class="diag">Opening line</span> <b>{step.name}</b>
        <div class="task">Play {side(step.studentSide)}'s moves from the book; your opponent's replies are played for you.</div>
        {step.idea && <p class="idea">{step.idea}</p>}
      </>}
      after={<div class="after"><p class="explain">You've played the whole line. {step.idea}</p></div>}
    />
  );
}

// ---------- Lichess practice puzzle ----------
export function LichessView({ step, analysis, onSolved, onExplore, onPlay }: StepProps<LichessStep>) {
  const p = step.puzzle;
  const color = position(p.fen).turn === 'white' ? 'black' : 'white'; // solver moves after the opponent's first move
  return (
    <MoveTrainer
      stepKey={step.id}
      startFen={p.fen}
      line={p.moves}
      studentColor={color}
      orientation={color}
      analysis={analysis}
      acceptMateAlternatives
      solutionName="the solution"
      onSolved={onSolved}
      onExplore={(f) => onExplore(f, color)}
      onPlay={onPlay && (() => { const r = playUci(position(p.fen), p.moves[0]); if (r) onPlay(fenOf(r.pos)); })}
      prompt={<>
        <span class="diag">Practice</span> <span class="caption">Apply the lesson in a real game position.</span>
        <div class="task">{side(color)} to play: find the best move.</div>
      </>}
      after={<div class="after">
        <p class="source">Lichess puzzle <a href={`https://lichess.org/training/${p.id}`} target="_blank" rel="noopener noreferrer">#{p.id}</a> · rated {p.rating} · {p.themes.filter((t) => !/^(short|long|veryLong|oneMove|middlegame|endgame|opening|advantage|crushing|mate|master|masterVsMaster|superGM|equality)$/.test(t)).join(', ')}</p>
      </div>}
    />
  );
}

// ---------- position from a real master game ----------
export function MasterView({ step, analysis, onSolved, onExplore, onPlay }: StepProps<MasterStep>) {
  const color = step.fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const g = step.game;
  return (
    <MoveTrainer
      stepKey={step.id}
      startFen={step.fen}
      line={step.line.uci}
      studentColor={color}
      orientation={color}
      analysis={analysis}
      hint={step.hint}
      onSolved={onSolved}
      onExplore={(f) => onExplore(f, color)}
      onPlay={onPlay && (() => onPlay(step.fen))}
      solutionName="the master's move"
      prompt={<>
        <span class="diag">Master game</span>
        <span class="caption">{g.white}{g.whiteElo ? ` (${g.whiteElo})` : ''} – {g.black}{g.blackElo ? ` (${g.blackElo})` : ''}, {g.event} {g.date.slice(0, 4)}</span>
        <div class="task">{step.prompt}</div>
      </>}
      after={<div class="after">
        <p class="explain">{step.explanation}</p>
        <p class="source">Played at move {g.moveNo} · confirmed as Stockfish 19's choice{g.url ? <> · <a href={g.url} target="_blank" rel="noopener noreferrer">game</a></> : null}</p>
      </div>}
    />
  );
}

// ---------- book quiz question attached to a lesson ----------
export function QuestionView({ step, onSolved, done }: StepProps<QuestionStep>) {
  const q = step.quiz;
  const [seenBefore] = useState(done);
  const check: ConceptCheck = q.type === 'true-false'
    ? { type: 'multiple-choice', prompt: q.prompt, options: ['True', 'False'], answer: q.answer === true ? 0 : 1, explanation: q.explanation }
    : { type: 'multiple-choice', prompt: q.prompt, options: q.options ?? [], answer: Number(q.answer), explanation: q.explanation };
  return (
    <div class="question-card">
      <div class="prompt"><span class="diag">From the book's quiz</span>{q.type === 'true-false' && <span class="caption">True or false?</span>}</div>
      <CheckQuestion check={check} stepKey={step.id} onAnswered={onSolved} />
      {seenBefore && <p class="hint subtle">You've answered this one before.</p>}
    </div>
  );
}

export { fenOf };
