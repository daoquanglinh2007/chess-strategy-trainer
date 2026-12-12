/**
 * Plays through a fixed line: the student must find each of their moves exactly (the book's move);
 * the opponent's replies are played automatically. Wrong moves are explained instantly from the
 * pre-computed Stockfish 19 analysis (falls back to the in-browser engine if a position is missing).
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { Board } from './Board';
import { position, fenOf, dests, playUci, uciFromBoard, lastMoveKeys, checkColor, lineText, formatScore, scoreValue, numberedSans } from '../lib/chess';
import { epd } from '../lib/epd';
import { engine } from '../lib/engine';
import type { AnalysisCache, Score } from '../lib/types';
import type { Chess } from 'chessops/chess';
import type { Move } from 'chessops';

export interface TrainerProps {
  stepKey: string;
  startFen: string;
  line: string[];                     // standard UCI from startFen
  studentColor: 'white' | 'black';
  orientation: 'white' | 'black';
  analysis: AnalysisCache;
  hint?: string;
  wrongMoveNotes?: { san: string; note: string }[];
  acceptMateAlternatives?: boolean;   // Lichess rule: any mate on the final move is fine
  prompt: ComponentChildren;
  onSolved: (firstTry: boolean, hinted?: boolean) => void;
  onPlay?: () => void;                 // "Play it out vs Stockfish" after solving
  after?: ComponentChildren;          // shown once solved
  onExplore?: (fen: string) => void;
  solutionName?: string;              // "the book's move" (default) or "the solution"
}

interface Wrong { uci: string; san: string; fenBefore: string; pos: Chess; move: Move; feedback: Feedback }
interface Feedback { note?: string; mine?: Score; book?: Score; refutation?: string; refArrow?: [string, string]; close?: boolean; live?: boolean }

const OPP_DELAY = 450;

export function MoveTrainer(p: TrainerProps) {
  const [ply, setPly] = useState(0);
  const [wrong, setWrong] = useState<Wrong | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const [hintLevel, setHintLevel] = useState(0);
  const [solved, setSolved] = useState(false);
  const [lastMove, setLastMove] = useState<Move | undefined>(undefined);
  const [altEnd, setAltEnd] = useState<Chess | null>(null);   // an accepted alternative final move (Lichess mates)
  const reported = useRef(false);

  // Positions along the line, computed once.
  const states = useMemo(() => {
    const out: { pos: Chess; san?: string; move?: Move }[] = [{ pos: position(p.startFen) }];
    for (const u of p.line) {
      const r = playUci(out[out.length - 1].pos, u);
      if (!r) break;
      out.push({ pos: r.pos, san: r.san, move: r.move });
    }
    return out;
  }, [p.stepKey]);

  // Reset when the step changes.
  useEffect(() => {
    setPly(0); setWrong(null); setMistakes(0); setHintLevel(0); setSolved(false); setLastMove(undefined); setAltEnd(null);
    reported.current = false;
  }, [p.stepKey]);

  const pos = wrong ? wrong.pos : altEnd ?? states[Math.min(ply, states.length - 1)].pos;
  const studentToMove = !solved && !wrong && states[ply]?.pos.turn === p.studentColor && ply < states.length - 1;

  // Opponent auto-moves.
  useEffect(() => {
    if (solved || wrong) return;
    if (ply >= states.length - 1) {
      if (ply > 0 || states.length === 1) finish();
      return;
    }
    if (states[ply].pos.turn !== p.studentColor) {
      const t = setTimeout(() => { setLastMove(states[ply + 1].move); setPly(ply + 1); }, ply === 0 ? 700 : OPP_DELAY);
      return () => clearTimeout(t);
    }
  }, [ply, wrong, solved, p.stepKey]);

  function finish() {
    setSolved(true);
    if (!reported.current) { reported.current = true; p.onSolved(mistakes === 0 && hintLevel < 2, hintLevel >= 1); }
  }

  function onMove(orig: Key, dest: Key) {
    const cur = states[ply].pos;
    const expected = p.line[ply];
    const promo = expected && expected.slice(0, 4) === orig + dest ? expected[4] : undefined;
    const uci = uciFromBoard(cur, orig, dest, promo);
    if (!uci) return;
    if (uci === expected) {
      setLastMove(states[ply + 1].move); setPly(ply + 1); return;
    }
    const played = playUci(cur, uci);
    if (!played) return;
    if (p.acceptMateAlternatives && ply === p.line.length - 1 && played.pos.isCheckmate()) {
      setAltEnd(played.pos); setLastMove(played.move); setPly(ply + 1); return;
    }
    setMistakes((m) => m + 1);
    const fenBefore = fenOf(cur);
    const fb = explain(fenBefore, uci, expected, played.san, played.pos);
    setWrong({ uci, san: played.san, fenBefore, pos: played.pos, move: played.move, feedback: fb });
    setLastMove(played.move);
  }

  function explain(fenBefore: string, uci: string, expected: string, san: string, after: Chess): Feedback {
    const fb: Feedback = {};
    const note = p.wrongMoveNotes?.find((n) => n.san.replace(/[+#!?]/g, '') === san.replace(/[+#!?]/g, ''));
    if (note) fb.note = note.note;
    const a = p.analysis[epd(fenBefore)];
    if (a && a.moves[uci]) {
      const mine = a.moves[uci]; const book = a.moves[expected];
      fb.mine = { cp: mine.cp, mate: mine.mate }; fb.book = book ? { cp: book.cp, mate: book.mate } : undefined;
      const reply = mine.pv.slice(1);
      if (reply.length) {
        fb.refutation = lineText(fenOf(after), reply, 6);
        fb.refArrow = [reply[0].slice(0, 2), reply[0].slice(2, 4)];
      }
      if (book && scoreValue(book) - scoreValue(mine) < 40 && mine.mate === undefined) fb.close = true;
    } else fb.live = true;
    return fb;
  }

  // Live engine fallback when a position has no pre-computed analysis.
  useEffect(() => {
    if (!wrong?.feedback.live) return;
    const after = fenOf(wrong.pos);
    return engine().analyse(after, (lines, done) => {
      const l = lines[0];
      if (!l || (!done && l.depth < 12)) return;
      const mine = { cp: l.score.cp !== undefined ? -l.score.cp : undefined, mate: l.score.mate !== undefined ? -l.score.mate : undefined };
      setWrong((w) => (w && w.uci === wrong.uci ? {
        ...w, feedback: { ...w.feedback, mine, refutation: lineText(after, l.pv, 6), refArrow: [l.pv[0].slice(0, 2), l.pv[0].slice(2, 4)] },
      } : w));
    }, { depth: 16 });
  }, [wrong?.uci, wrong?.feedback.live]);

  function retry() { setWrong(null); setLastMove(states[ply].move); }
  function showHint() {
    setHintLevel((h) => Math.min(3, h + 1 + (h === 0 && !p.hint ? 1 : 0)));
  }

  // Keyboard: h = hint, r/Backspace = retry
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'h' && studentToMove) showHint();
      if ((e.key === 'r' || e.key === 'Backspace') && wrong) retry();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  const expected = p.line[ply];
  const shapes: DrawShape[] = [];
  if (wrong?.feedback.refArrow) shapes.push({ orig: wrong.feedback.refArrow[0] as Key, dest: wrong.feedback.refArrow[1] as Key, brush: 'red' });
  if (studentToMove && hintLevel >= 2 && expected) shapes.push({ orig: expected.slice(0, 2) as Key, brush: 'green' });
  if (studentToMove && hintLevel >= 3 && expected) shapes.push({ orig: expected.slice(0, 2) as Key, dest: expected.slice(2, 4) as Key, brush: 'green' });

  const played = states.slice(1, ply + 1).map((s) => s.san!);
  const moves = numberedSans(p.startFen, played);
  const studentSide = p.studentColor === 'white' ? 'White' : 'Black';

  return (
    <div class="trainer">
      <div class="board-col">
        <Board
          fen={fenOf(pos)}
          orientation={p.orientation}
          turnColor={pos.turn}
          movable={studentToMove ? p.studentColor : null}
          dests={studentToMove ? dests(pos) : undefined}
          lastMove={lastMoveKeys(lastMove)}
          check={checkColor(pos)}
          shapes={shapes}
          onMove={onMove}
        />
      </div>
      <div class="panel">
        <div class="prompt">{p.prompt}</div>
        {moves.length > 0 && (
          <div class="movelist">
            {moves.map((m, i) => <span key={i} class={i % 2 === (states[0].pos.turn === p.studentColor ? 0 : 1) ? 'mv mine' : 'mv'}>{m.num}{m.san}</span>)}
          </div>
        )}
        {!solved && !wrong && (
          <div class={`status ${studentToMove ? 'your-move' : 'waiting'}`}>
            {studentToMove ? <><span class={`dot ${p.studentColor}`} /> {studentSide} to move: your turn</> : 'Opponent is moving…'}
          </div>
        )}
        {!solved && !wrong && hintLevel >= 1 && p.hint && <div class="hint">💡 {p.hint}</div>}
        {!solved && !wrong && hintLevel >= 2 && <div class="hint subtle">The highlighted piece is the one to move.</div>}
        {wrong && <WrongBox w={wrong} onRetry={retry} name={p.solutionName ?? "the book's move"} />}
        {solved && <div class="status solved">✓ {mistakes === 0 && hintLevel < 2 ? 'Correct, first try!' : 'Solved'}</div>}
        {solved && p.after}
        <div class="actions">
          {!solved && !wrong && studentToMove && hintLevel < 3 && (
            <button class="btn ghost" onClick={showHint} title="Hint (h)">{hintLevel === 0 ? 'Hint' : hintLevel === 1 ? 'Show piece' : 'Show move'}</button>
          )}
          {p.onPlay && solved && <button class="btn primary" onClick={p.onPlay}>▶ Play it out vs Stockfish</button>}
          {p.onExplore && (solved || wrong) && (
            <button class="btn ghost" onClick={() => p.onExplore!(fenOf(pos))}>Analyse with Stockfish</button>
          )}
        </div>
      </div>
    </div>
  );
}

function WrongBox({ w, onRetry, name }: { w: Wrong; onRetry: () => void; name: string }) {
  const f = w.feedback;
  return (
    <div class="feedback wrong">
      <div class="fb-title">✗ {w.san} is not {name}</div>
      {f.note && <p class="fb-note">📖 {f.note}</p>}
      {f.close && <p>Stockfish rates {w.san} about as highly, but this lesson is about a specific idea. Look for the move that applies it.</p>}
      {(f.mine || f.live) && (
        <p class="fb-engine">
          <span class="sf">Stockfish 19</span>{' '}
          {f.mine ? <>your move <b>{formatScore(f.mine)}</b></> : 'analysing…'}
          {f.book && <> · {name.replace(/^the /, '')} <b>{formatScore(f.book)}</b></>}
          <span class="pov"> (from your side's point of view)</span>
        </p>
      )}
      {f.refutation && <p class="fb-line">Likely continuation: <span class="san">{f.refutation}</span></p>}
      <button class="btn primary" onClick={onRetry} autoFocus>Try again</button>
    </div>
  );
}
