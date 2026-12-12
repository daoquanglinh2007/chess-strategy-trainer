/**
 * Pre-analyses every position where the student has to move, with native Stockfish 19.
 * For each position it scores EVERY legal move (MultiPV = number of legal moves), so the app can
 * explain any wrong move instantly, with zero network and zero in-browser engine time.
 *
 * Usage: npm run stockfish:native && npm run content:build && npm run content:analyze && npm run content:build
 * Env:   STOCKFISH_PATH (default .stockfish/sf)
 *        SF_PROCS (parallel engines, default cores/2), SF_THREADS (per engine, default 2), SF_HASH (MB per engine, 256)
 *        DEPTH_BOOK (14), DEPTH_LICHESS (12), MOVETIME_MS (cap per position, 8000)
 * Cache: content-src/analysis.json (keyed by EPD = first four FEN fields). Re-runs only analyse new or shallower positions.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { cpus } from 'node:os';
import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import type { AnalysisCache, Lesson, PositionAnalysis } from '../src/lib/types.ts';
import { epd } from '../src/lib/epd.ts';
import { studentPositions } from './lib/positions.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const CACHE = join(ROOT, 'content-src', 'analysis.json');
const SF = process.env.STOCKFISH_PATH ?? join(ROOT, '.stockfish', 'sf');
const PROCS = Number(process.env.SF_PROCS ?? Math.max(1, Math.floor(cpus().length / 2)));
const THREADS = Number(process.env.SF_THREADS ?? 2);
const HASH = Number(process.env.SF_HASH ?? 256);
const DEPTH_BOOK = Number(process.env.DEPTH_BOOK ?? 14);
const DEPTH_LICHESS = Number(process.env.DEPTH_LICHESS ?? 12);
const MOVETIME = Number(process.env.MOVETIME_MS ?? 8000);
const PV_PLIES = 10;

if (!existsSync(SF)) {
  console.error(`Stockfish binary not found at ${SF}. Run "npm run stockfish:native" or set STOCKFISH_PATH.`);
  process.exit(1);
}

const cache: AnalysisCache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};

// ---- collect positions ----
const jobs = new Map<string, { fen: string; depth: number }>();
function add(fen: string, depth: number) {
  const key = epd(fen);
  const prev = jobs.get(key);
  if (!prev || prev.depth < depth) jobs.set(key, { fen, depth });
}
const lessonDir = join(ROOT, 'public', 'data', 'lessons');
for (const f of readdirSync(lessonDir)) {
  const lesson: Lesson = JSON.parse(readFileSync(join(lessonDir, f), 'utf8'));
  for (const s of lesson.steps) {
    const { fens, kind } = studentPositions(s);
    for (const fen of fens) add(fen, kind === 'book' ? DEPTH_BOOK : DEPTH_LICHESS);
  }
}
const todo = [...jobs.entries()].filter(([k, j]) => !cache[k] || cache[k].depth < j.depth);
console.log(`${jobs.size} positions, ${todo.length} to analyse (${PROCS} engines x ${THREADS} threads, depth ${DEPTH_BOOK}/${DEPTH_LICHESS})`);

// ---- one UCI engine process ----
class Engine {
  private p: ChildProcessWithoutNullStreams;
  private buf = '';
  private onLine: ((l: string) => void) | null = null;
  constructor() {
    this.p = spawn(SF, [], { stdio: ['pipe', 'pipe', 'pipe'] });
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
    this.send(`setoption name Threads value ${THREADS}`);
    this.send(`setoption name Hash value ${HASH}`);
    this.send('isready'); await this.waitFor((l) => l === 'readyok');
  }
  async analyse(fen: string, depth: number): Promise<PositionAnalysis | null> {
    const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
    let legal = 0;
    for (const [, dests] of pos.allDests()) legal += dests.size();
    if (legal === 0) return null;
    this.send(`setoption name MultiPV value ${legal}`);
    this.send('ucinewgame');
    this.send(`position fen ${fen}`);
    this.send('isready'); await this.waitFor((l) => l === 'readyok');
    const lines = new Map<number, { depth: number; cp?: number; mate?: number; pv: string[] }>();
    this.send(`go depth ${depth} movetime ${MOVETIME}`);
    const best = await this.waitFor((l) => l.startsWith('bestmove'), (l) => {
      if (!l.startsWith('info') || !l.includes(' pv ') || / (lower|upper)bound/.test(l)) return;
      const d = Number(l.match(/ depth (\d+)/)?.[1]);
      const mpv = Number(l.match(/ multipv (\d+)/)?.[1] ?? 1);
      const cp = l.match(/ score cp (-?\d+)/); const mate = l.match(/ score mate (-?\d+)/);
      const pv = l.split(' pv ')[1].split(' ').slice(0, PV_PLIES);
      const prev = lines.get(mpv);
      if (!prev || d >= prev.depth) lines.set(mpv, { depth: d, cp: cp ? Number(cp[1]) : undefined, mate: mate ? Number(mate[1]) : undefined, pv });
    });
    const moves: PositionAnalysis['moves'] = {};
    let reached = depth;
    for (const v of lines.values()) {
      const uci = v.pv[0];
      if (!moves[uci]) moves[uci] = { cp: v.cp, mate: v.mate, pv: v.pv };
      reached = Math.min(reached, v.depth);
    }
    return { depth: reached, best: best.split(' ')[1], moves };
  }
  quit() { this.send('quit'); }
}

(async () => {
  const t0 = Date.now();
  let next = 0, done = 0;
  const save = () => writeFileSync(CACHE, JSON.stringify(cache));
  const worker = async () => {
    const e = new Engine();
    await e.init();
    while (next < todo.length) {
      const [key, job] = todo[next++];
      const a = await e.analyse(job.fen, job.depth);
      if (a) cache[key] = { ...a, depth: job.depth }; // record the target depth so a time-capped search is not redone
      done++;
      if (done % 50 === 0 || done === todo.length) {
        save();
        const rate = (Date.now() - t0) / done / 1000;
        console.log(`${done}/${todo.length}  ${rate.toFixed(2)}s/pos  eta ${((todo.length - done) * rate / 60).toFixed(1)} min`);
      }
    }
    e.quit();
  };
  await Promise.all(Array.from({ length: Math.min(PROCS, Math.max(1, todo.length)) }, worker));
  save();
  console.log('done; now run "npm run content:build" to merge the analysis into the lessons');
})();
