// Free analysis board with live Stockfish 19 (WASM): play any moves for either side.
import { useEffect, useState } from 'preact/hooks';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import { Board } from './Board';
import { position, fenOf, dests, playUci, uciFromBoard, lastMoveKeys, checkColor, lineText, formatScore, whitePov, barFill } from '../lib/chess';
import { engine, type EngineLine } from '../lib/engine';
import type { Move } from 'chessops';

export function Explorer({ fen, orientation, onClose }: { fen: string; orientation: 'white' | 'black'; onClose: () => void }) {
  const [hist, setHist] = useState<{ fen: string; san?: string; move?: Move }[]>([{ fen }]);
  const [lines, setLines] = useState<EngineLine[]>([]);
  const [depth, setDepth] = useState(0);
  const [flip, setFlip] = useState(false);
  const cur = hist[hist.length - 1];
  const pos = position(cur.fen);
  const over = pos.isEnd();

  useEffect(() => {
    setLines([]); setDepth(0);
    if (over) return;
    return engine().analyse(cur.fen, (ls) => { setLines(ls); setDepth(ls[0]?.depth ?? 0); }, { multipv: 3, depth: 24 });
  }, [cur.fen]);

  function onMove(o: Key, d: Key) {
    const uci = uciFromBoard(pos, o, d);
    if (!uci) return;
    const r = playUci(pos, uci);
    if (r) setHist([...hist, { fen: fenOf(r.pos), san: r.san, move: r.move }]);
  }

  const top = lines[0];
  const white = top ? whitePov(top.score, pos.turn) : undefined;
  const shapes: DrawShape[] = top?.pv[0] ? [{ orig: top.pv[0].slice(0, 2) as Key, dest: top.pv[0].slice(2, 4) as Key, brush: 'blue' }] : [];
  const eng = engine();
  const ori = flip ? (orientation === 'white' ? 'black' : 'white') : orientation;

  return (
    <div class="trainer explorer">
      <div class="board-col with-bar">
        <div class={`evalbar ${ori}`} title="Stockfish 19 evaluation (White's point of view)">
          <div class="fill" style={{ height: `${(ori === 'white' ? barFill(white) : 1 - barFill(white)) * 100}%` }} />
          <span class="val">{formatScore(white)}</span>
        </div>
        <Board fen={cur.fen} orientation={ori} turnColor={pos.turn} movable={over ? null : pos.turn} dests={dests(pos)}
          lastMove={lastMoveKeys(cur.move)} check={checkColor(pos)} shapes={shapes} onMove={onMove} />
      </div>
      <div class="panel">
        <div class="prompt"><b>Analysis board</b>: move pieces for either side. Stockfish 19 runs in your browser.</div>
        <div class="engine-head">
          <span class="sf">Stockfish 19</span> lite · {eng.threaded ? `${eng.threads} threads` : '1 thread'} · depth {depth || '…'}
        </div>
        {over && <div class="status">{pos.isCheckmate() ? 'Checkmate.' : 'Game over (stalemate or draw).'}</div>}
        <ol class="pvs">
          {lines.map((l) => (
            <li key={l.multipv}><b>{formatScore(whitePov(l.score, pos.turn))}</b> <span class="san">{lineText(cur.fen, l.pv, 10)}</span></li>
          ))}
        </ol>
        {hist.length > 1 && <div class="movelist">{hist.slice(1).map((h, i) => <span key={i} class="mv">{h.san}</span>)}</div>}
        <div class="actions">
          <button class="btn ghost" disabled={hist.length < 2} onClick={() => setHist(hist.slice(0, -1))}>← Undo</button>
          <button class="btn ghost" disabled={hist.length < 2} onClick={() => setHist([hist[0]])}>Reset</button>
          <button class="btn ghost" onClick={() => setFlip(!flip)}>Flip</button>
          <button class="btn primary" onClick={onClose}>Back to lesson</button>
        </div>
      </div>
    </div>
  );
}
