/**
 * "Play it out": continue a lesson position against Stockfish 19 (or perfect tablebase play with <= 7 pieces)
 * with a concrete goal: convert a win, hold a draw, defend, or keep the balance. Moves that spoil the goal are
 * flagged immediately and can be taken back.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import { Board } from './Board';
import { position, fenOf, dests, playUci, uciFromBoard, lastMoveKeys, checkColor, formatScore, numberedSans } from '../lib/chess';
import { engine } from '../lib/engine';
import { epd } from '../lib/epd';
import { probe, pieceCount, outcome, TB_MAX_PIECES } from '../lib/tablebase';
import { progress, useProgress } from '../lib/progress';
import type { AnalysisCache, Score } from '../lib/types';
import type { Move } from 'chessops';

type GoalKind = 'win' | 'draw' | 'hold' | 'play';
interface Goal { kind: GoalKind; source: 'tablebase' | 'engine'; target: number; text: string }
interface Ply { fen: string; san?: string; move?: Move; by?: 'me' | 'engine' }
interface Verdict { ok: boolean; text: string }

const STRENGTHS = [{ v: 1500, label: '1500' }, { v: 1800, label: '1800' }, { v: 2000, label: '2000' }, { v: 2200, label: '2200' }, { v: 2500, label: '2500' }, { v: 0, label: 'Max' }];
const flip = (s: Score): Score => ({ cp: s.cp !== undefined ? -s.cp : undefined, mate: s.mate !== undefined ? -s.mate : undefined });
const cpOf = (s: Score) => (s.mate !== undefined ? (s.mate > 0 ? 10000 : -10000) : s.cp ?? 0);

export function PlayOut({ fen, analysis, onClose, side }: { fen: string; analysis?: AnalysisCache; onClose: () => void; side?: 'white' | 'black' }) {
  const prog = useProgress();
  const elo = prog.settings.playElo;
  const startTurn = position(fen).turn;
  const me = side ?? startTurn;                          // the student's side (defaults to the side to move)
  const pov = (s: Score | undefined) => (s && startTurn !== me ? flip(s) : s); // start-position scores -> my point of view
  const [hist, setHist] = useState<Ply[]>([{ fen }]);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [busy, setBusy] = useState(false);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [evalMe, setEvalMe] = useState<Score | undefined>(undefined);
  const [showEval, setShowEval] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const gen = useRef(0);
  const cancelers = useRef<(() => void)[]>([]);
  const cur = hist[hist.length - 1];
  const pos = position(cur.fen);
  const myMoves = hist.filter((h) => h.by === 'me').length;

  useEffect(() => () => { gen.current++; cancelers.current.forEach((c) => c()); }, []);

  // ---- goal from tablebase or engine evaluation of the start position ----
  useEffect(() => {
    let alive = true;
    (async () => {
      if (pieceCount(fen) <= TB_MAX_PIECES) {
        const tb = await probe(fen);
        if (tb && alive) {
          const o0 = outcome(tb.category);
          const o = startTurn === me ? o0 : o0 === 'win' ? 'loss' : o0 === 'loss' ? 'win' : o0;
          if (o === 'win') return setGoal({ kind: 'win', source: 'tablebase', target: 0, text: 'Tablebase: this is a theoretical win. Prove it against perfect defence.' });
          if (o === 'draw') return setGoal({ kind: 'draw', source: 'tablebase', target: 20, text: 'Tablebase: this is a theoretical draw. Hold it for 20 moves against perfect play.' });
          if (o === 'loss') return setGoal({ kind: 'hold', source: 'tablebase', target: 15, text: 'Tablebase: this is lost with perfect play. Make it as hard as possible: survive 15 moves.' });
        }
      }
      let s: Score | undefined;
      const a = analysis?.[epd(fen)];
      if (a?.moves[a.best]) s = a.moves[a.best];
      else {
        const job = engine().search(fen, { depth: 14 });
        cancelers.current.push(job.cancel);
        s = (await job.result.catch(() => null))?.lines[0]?.score;
      }
      if (!alive) return;
      s = pov(s);
      setEvalMe(s);
      const cp = s ? cpOf(s) : 0;
      if (cp >= 150) setGoal({ kind: 'win', source: 'engine', target: 25, text: `You are better (${formatScore(s)}). Convert the advantage: checkmate, or reach a decisive position (+6) while keeping the edge.` });
      else if (cp <= -150) setGoal({ kind: 'hold', source: 'engine', target: 25, text: `You are worse (${formatScore(s)}). Defend: survive 25 moves without collapsing (worse than −3.5).` });
      else setGoal({ kind: 'play', source: 'engine', target: 15, text: `The position is roughly balanced (${formatScore(s)}). Play 15 moves following the lesson's plan without falling behind (−1.5).` });
    })();
    return () => { alive = false; };
  }, [fen]);

  // ---- if the opponent is to move at the start (e.g. after an opening line), the engine moves first ----
  useEffect(() => {
    if (!goal || hist.length !== 1 || startTurn === me) return;
    const g = ++gen.current;
    setBusy(true);
    (async () => {
      let move: string | undefined;
      if (pieceCount(fen) <= TB_MAX_PIECES) move = (await probe(fen))?.moves[0]?.uci;
      if (!move) {
        const r = engine().search(fen, elo ? { elo, movetime: 350 } : { depth: 12 });
        cancelers.current.push(r.cancel);
        move = (await r.result.catch(() => null))?.best;
      }
      if (move) reply([{ fen }], move, g); else setBusy(false);
    })();
  }, [goal, hist.length]);

  // ---- game-end checks shared by both sides ----
  function terminal(h: Ply[]): { kind: 'mate' | 'draw'; text: string } | null {
    const p = position(h[h.length - 1].fen);
    if (p.isCheckmate()) return { kind: 'mate', text: 'Checkmate.' };
    if (p.isStalemate()) return { kind: 'draw', text: 'Stalemate.' };
    if (p.isInsufficientMaterial()) return { kind: 'draw', text: 'Draw by insufficient material.' };
    if (Number(h[h.length - 1].fen.split(' ')[4]) >= 100) return { kind: 'draw', text: 'Draw by the 50-move rule.' };
    const key = epd(h[h.length - 1].fen);
    if (h.filter((x) => epd(x.fen) === key).length >= 3) return { kind: 'draw', text: 'Draw by threefold repetition.' };
    return null;
  }

  async function afterMyMove(h: Ply[], g: number) {
    if (!goal) return;
    const t = terminal(h);
    const n = h.filter((x) => x.by === 'me').length;
    if (t) {
      if (t.kind === 'mate') return finish({ ok: true, text: `${t.text} Well played.` });
      return finish(goal.kind === 'win' ? { ok: false, text: `${t.text} The win slipped away.` } : { ok: true, text: `${t.text} Mission accomplished.` });
    }
    const after = h[h.length - 1].fen;
    setBusy(true);
    // Tablebase: exact result and perfect reply.
    if (goal.source === 'tablebase' || pieceCount(after) <= TB_MAX_PIECES) {
      const tb = await probe(after);
      if (g !== gen.current) return;
      if (tb && tb.moves.length) {
        const mine = outcome(tb.category) === 'win' ? 'loss' : outcome(tb.category) === 'loss' ? 'win' : outcome(tb.category);
        if (goal.kind === 'win' && mine !== 'win') return finish({ ok: false, text: `That move spoils the win: the position is now a ${mine === 'draw' ? 'draw' : 'loss'} with best play. Take it back and find the winning method.` }, true);
        if (goal.kind === 'draw' && mine === 'loss') return finish({ ok: false, text: 'That move loses against perfect play. Take it back and find the drawing method.' }, true);
        if (goal.kind === 'win' && (won(after) || queens(after) > queens(fen))) return finish({ ok: true, text: 'The win is secured: you have promoted (or only a basic mate remains) and the tablebase still says winning. Well played!' });
        if ((goal.kind === 'draw' || goal.kind === 'hold') && n >= goal.target) return finish({ ok: true, text: `You held for ${n} moves against perfect defence. Well done!` });
        return reply(h, tb.moves[0].uci, g);
      }
    }
    // Stockfish: full-strength evaluation of the new position for adjudication.
    const ev = engine().search(after, { depth: 11 });
    cancelers.current.push(ev.cancel);
    const res = await ev.result.catch(() => null);
    if (g !== gen.current || !res) { setBusy(false); return; }
    const s = res.lines[0] ? flip(res.lines[0].score) : undefined;   // my point of view
    setEvalMe(s);
    const cp = s ? cpOf(s) : 0;
    if (goal.kind === 'win') {
      if (cp < 80) return finish({ ok: false, text: `Your advantage has evaporated (Stockfish: ${formatScore(s)}). Take back and look for the plan from the lesson.` }, true);
      if ((s?.mate ?? 0) > 0 || (cp >= 600 && n >= 6) || (n >= goal.target && cp >= 200)) return finish({ ok: true, text: `Converted: Stockfish now rates the position ${formatScore(s)}. Well played!` });
    } else if (goal.kind === 'hold') {
      if (cp <= -350) return finish({ ok: false, text: `The defence has cracked (${formatScore(s)}). Take back and look for a more resilient move.` }, true);
      if (n >= goal.target) return finish({ ok: true, text: `You survived ${n} moves (${formatScore(s)}). Good defence!` });
    } else {
      if (cp <= -150) return finish({ ok: false, text: `You have fallen behind (${formatScore(s)}). Take back and stick to the lesson's plan.` }, true);
      if (n >= goal.target && cp >= -50) return finish({ ok: true, text: `${n} solid moves; Stockfish says ${formatScore(s)}. Well done!` });
    }
    let move = res.best;
    if (elo) {
      const r = engine().search(after, { elo, movetime: 350 });
      cancelers.current.push(r.cancel);
      move = (await r.result.catch(() => null))?.best ?? move;
      if (g !== gen.current) return;
    }
    reply(h, move, g);
  }

  function queens(f: string) { return (f.split(' ')[0].match(me === 'white' ? /Q/g : /q/g) ?? []).length; }

  function won(f: string) {
    const board = f.split(' ')[0];
    const mine = me === 'white' ? /[QR]/ : /[qr]/;
    const theirs = me === 'white' ? /[qrbnp]/ : /[QRBNP]/;
    return mine.test(board) && !theirs.test(board);   // only their king left vs my queen/rook: basic mate
  }

  function reply(h: Ply[], uci: string, g: number) {
    if (g !== gen.current) return;
    const p = position(h[h.length - 1].fen);
    const r = playUci(p, uci);
    setBusy(false);
    if (!r) return;
    const h2 = [...h, { fen: fenOf(r.pos), san: r.san, move: r.move, by: 'engine' as const }];
    setHist(h2);
    const t = terminal(h2);
    if (t) finish(t.kind === 'mate' ? { ok: false, text: `${t.text} Take back and try again.` } : goal?.kind === 'win' ? { ok: false, text: `${t.text} The win slipped away.` } : { ok: true, text: `${t.text} Mission accomplished.` }, t.kind === 'mate' || goal?.kind === 'win');
  }

  function finish(v: Verdict, _canTakeBack = false) {
    setBusy(false);
    setVerdict(v);
  }

  function onMove(o: Key, d: Key) {
    if (busy || verdict || !goal) return;
    const uci = uciFromBoard(pos, o, d);
    if (!uci) return;
    const r = playUci(pos, uci);
    if (!r) return;
    const g = ++gen.current;
    const h = [...hist, { fen: fenOf(r.pos), san: r.san, move: r.move, by: 'me' as const }];
    setHist(h); setHint(null);
    afterMyMove(h, g);
  }

  function takeBack() {
    gen.current++; cancelers.current.forEach((c) => c()); cancelers.current = [];
    let h = hist.slice();
    if (h.length > 1 && h[h.length - 1].by === 'engine') h.pop();
    if (h.length > 1 && h[h.length - 1].by === 'me') h.pop();
    setHist(h); setVerdict(null); setBusy(false); setHint(null);
  }
  function restart() { gen.current++; cancelers.current.forEach((c) => c()); cancelers.current = []; setHist([{ fen }]); setVerdict(null); setBusy(false); setHint(null); }

  async function askHint() {
    const r = engine().search(cur.fen, { depth: 16 });
    cancelers.current.push(r.cancel);
    const best = (await r.result.catch(() => null))?.best;
    if (best) setHint(best);
  }

  const myTurn = pos.turn === me && !busy && !verdict && !!goal;
  const shapes: DrawShape[] = hint ? [{ orig: hint.slice(0, 2) as Key, dest: hint.slice(2, 4) as Key, brush: 'green' }] : [];
  const sans = numberedSans(fen, hist.slice(1).map((h) => h.san!));

  return (
    <div class="trainer playout">
      <div class="board-col">
        <Board fen={cur.fen} orientation={me} turnColor={pos.turn} movable={myTurn ? me : null} dests={myTurn ? dests(pos) : undefined}
          lastMove={lastMoveKeys(cur.move)} check={checkColor(pos)} shapes={shapes} onMove={onMove} />
      </div>
      <div class="panel">
        <div class="prompt"><span class="diag">Play it out</span> <b>You play {me === 'white' ? 'White' : 'Black'}</b> vs {goal?.source === 'tablebase' ? 'perfect tablebase defence' : `Stockfish 19${elo ? ` (≈${elo})` : ' (full strength)'}`}</div>
        <div class="goal">{goal ? <>🎯 {goal.text}</> : 'Assessing the position…'}</div>
        {goal?.source === 'engine' && (
          <label class="strength">Opponent strength:{' '}
            <select value={elo} onChange={(e) => progress.setSetting('playElo', Number((e.target as HTMLSelectElement).value))}>
              {STRENGTHS.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
            </select>
          </label>
        )}
        {sans.length > 0 && <div class="movelist">{sans.map((m, i) => <span key={i} class="mv">{m.num}{m.san}</span>)}</div>}
        {!verdict && <div class={`status ${myTurn ? 'your-move' : 'waiting'}`}>{!goal ? '…' : busy ? 'Stockfish is thinking…' : myTurn ? <><span class={`dot ${me}`} /> Your move{goal.target ? ` · ${myMoves}/${goal.target}` : ''}</> : ''}</div>}
        {verdict && <div class={`feedback ${verdict.ok ? 'right' : 'wrong'}`}><b>{verdict.ok ? '✓ ' : '✗ '}</b>{verdict.text}</div>}
        {showEval && evalMe && <p class="fb-engine"><span class="sf">Stockfish 19</span> {formatScore(evalMe)} <span class="pov">(your point of view)</span></p>}
        <div class="actions">
          <button class="btn ghost" onClick={takeBack} disabled={hist.length < 2}>↶ Take back</button>
          <button class="btn ghost" onClick={restart} disabled={hist.length < 2}>Restart</button>
          <button class="btn ghost" onClick={askHint} disabled={!myTurn}>Hint</button>
          <button class="btn ghost" onClick={() => setShowEval(!showEval)}>{showEval ? 'Hide' : 'Show'} eval</button>
          <button class="btn primary" onClick={onClose}>Back to lesson</button>
        </div>
      </div>
    </div>
  );
}
