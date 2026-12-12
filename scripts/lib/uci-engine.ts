// Native UCI engine process (Stockfish 19) for build-time analysis.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import type { PositionAnalysis } from '../../src/lib/types.ts';

export interface UciLine { depth: number; cp?: number; mate?: number; pv: string[] }

export class Engine {
  private p: ChildProcessWithoutNullStreams;
  private buf = '';
  private onLine: ((l: string) => void) | null = null;
  constructor(bin: string, private threads = 2, private hash = 256) {
    this.p = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.p.stdout.on('data', (d) => {
      this.buf += d.toString();
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) { const l = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1); this.onLine?.(l); }
    });
  }
  send(c: string) { this.p.stdin.write(c + '\n'); }
  waitFor(pred: (l: string) => boolean, each?: (l: string) => void) {
    return new Promise<string>((res) => { this.onLine = (l) => { each?.(l); if (pred(l)) { this.onLine = null; res(l); } }; });
  }
  async init() {
    this.send('uci'); await this.waitFor((l) => l === 'uciok');
    this.send(`setoption name Threads value ${this.threads}`);
    this.send(`setoption name Hash value ${this.hash}`);
    this.send('isready'); await this.waitFor((l) => l === 'readyok');
  }
  /** MultiPV search; returns lines keyed by multipv index (1-based) and the best move. */
  async search(fen: string, multipv: number, depth: number, movetime: number, pvPlies = 10) {
    this.send(`setoption name MultiPV value ${multipv}`);
    this.send('ucinewgame');
    this.send(`position fen ${fen}`);
    this.send('isready'); await this.waitFor((l) => l === 'readyok');
    const lines = new Map<number, UciLine>();
    this.send(`go depth ${depth} movetime ${movetime}`);
    const best = await this.waitFor((l) => l.startsWith('bestmove'), (l) => {
      if (!l.startsWith('info') || !l.includes(' pv ') || / (lower|upper)bound/.test(l)) return;
      const d = Number(l.match(/ depth (\d+)/)?.[1]);
      const mpv = Number(l.match(/ multipv (\d+)/)?.[1] ?? 1);
      const cp = l.match(/ score cp (-?\d+)/); const mate = l.match(/ score mate (-?\d+)/);
      const pv = l.split(' pv ')[1].split(' ').slice(0, pvPlies);
      const prev = lines.get(mpv);
      if (!prev || d >= prev.depth) lines.set(mpv, { depth: d, cp: cp ? Number(cp[1]) : undefined, mate: mate ? Number(mate[1]) : undefined, pv });
    });
    return { best: best.split(' ')[1], lines };
  }
  /**
   * Iterative-deepening trace: the best move found at each completed depth (multipv 1), plus the final
   * top-2 lines. Used to measure how deep a search must go before it finds (and keeps) a move.
   */
  async searchTrace(fen: string, depth: number, movetime: number) {
    this.send('setoption name MultiPV value 2');
    this.send('ucinewgame');
    this.send(`position fen ${fen}`);
    this.send('isready'); await this.waitFor((l) => l === 'readyok');
    const bestByDepth = new Map<number, string>();
    const lines = new Map<number, UciLine>();
    this.send(`go depth ${depth} movetime ${movetime}`);
    const best = await this.waitFor((l) => l.startsWith('bestmove'), (l) => {
      if (!l.startsWith('info') || !l.includes(' pv ') || / (lower|upper)bound/.test(l)) return;
      const d = Number(l.match(/ depth (\d+)/)?.[1]);
      const mpv = Number(l.match(/ multipv (\d+)/)?.[1] ?? 1);
      const cp = l.match(/ score cp (-?\d+)/); const mate = l.match(/ score mate (-?\d+)/);
      const pv = l.split(' pv ')[1].split(' ').slice(0, 4);
      if (mpv === 1) bestByDepth.set(d, pv[0]);
      const prev = lines.get(mpv);
      if (!prev || d >= prev.depth) lines.set(mpv, { depth: d, cp: cp ? Number(cp[1]) : undefined, mate: mate ? Number(mate[1]) : undefined, pv });
    });
    return { best: best.split(' ')[1], lines, bestByDepth };
  }

  /** Scores every legal move (MultiPV = number of legal moves). */
  async analyseAll(fen: string, depth: number, movetime: number, pvPlies = 10): Promise<PositionAnalysis | null> {
    const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
    let legal = 0;
    for (const [, dests] of pos.allDests()) legal += dests.size();
    if (legal === 0) return null;
    const { best, lines } = await this.search(fen, legal, depth, movetime, pvPlies);
    const moves: PositionAnalysis['moves'] = {};
    let reached = depth;
    for (const v of lines.values()) {
      const uci = v.pv[0];
      if (!moves[uci]) moves[uci] = { cp: v.cp, mate: v.mate, pv: v.pv };
      reached = Math.min(reached, v.depth);
    }
    return { depth: reached, best, moves };
  }
  quit() { this.send('quit'); }
}
