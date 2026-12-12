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
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { cpus } from 'node:os';
import type { AnalysisCache, Lesson, PracticePool } from '../src/lib/types.ts';
import { Engine } from './lib/uci-engine.ts';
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
const practiceDir = join(ROOT, 'public', 'data', 'practice');
if (existsSync(practiceDir)) for (const f of readdirSync(practiceDir)) {
  const pool: PracticePool = JSON.parse(readFileSync(join(practiceDir, f), 'utf8'));
  for (const it of pool.items) {
    const { fens, kind } = studentPositions(it.step);
    for (const fen of fens) add(fen, kind === 'book' ? DEPTH_BOOK : DEPTH_LICHESS);
  }
}
const todo = [...jobs.entries()].filter(([k, j]) => !cache[k] || cache[k].depth < j.depth);
console.log(`${jobs.size} positions, ${todo.length} to analyse (${PROCS} engines x ${THREADS} threads, depth ${DEPTH_BOOK}/${DEPTH_LICHESS})`);

(async () => {
  const t0 = Date.now();
  let next = 0, done = 0;
  const save = () => writeFileSync(CACHE, JSON.stringify(cache));
  const worker = async () => {
    const e = new Engine(SF, THREADS, HASH);
    await e.init();
    while (next < todo.length) {
      const [key, job] = todo[next++];
      const a = await e.analyseAll(job.fen, job.depth, MOVETIME, PV_PLIES);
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
