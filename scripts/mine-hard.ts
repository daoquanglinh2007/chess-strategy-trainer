/**
 * Mines rated strategic positions from master games for the practice pools of the strategic lessons
 * (minority attack, IQP, outposts, open files, doubled rooks, 7th rank, pawn chains, hanging pawns).
 *
 * Difficulty is measured, not guessed:
 *  - depth-to-find: the shallowest search depth from which Stockfish 19's best move is the master's move
 *    and stays so through depth 20. A move found only at depth 12+ is one that is hard to see.
 *  - quiet moves only (no captures, no checks): strategic decisions, not tactics.
 *  - multi-move lines: if the master's next move (after the game reply) is again Stockfish's clear best,
 *    the exercise continues for up to 3 master moves.
 * Each position gets an estimated rating from these measurements (shown as "est." in the app).
 *
 *   npm run content:hard        (uses .cache/broadcast/*.pgn.zst; excludes positions already in lessons)
 * Output: content-src/practice-masters.json  { [lessonId]: MasterStep[] } (with difficulty)
 */
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chessops/chess';
import { parseFen, makeFen } from 'chessops/fen';
import { makeSanAndPlay } from 'chessops/san';
import type { MasterStep } from '../src/lib/types.ts';
import { fromStdUci } from '../src/lib/uci.ts';
import { Engine, type UciLine } from './lib/uci-engine.ts';
import { scanGames, THEMES, hash, type Cand, type Theme } from './lib/master-detect.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const DIR = process.env.BROADCAST_DIR ?? join(ROOT, '.cache', 'broadcast');
const SF = process.env.STOCKFISH_PATH ?? join(ROOT, '.stockfish', 'sf');
const MIN_ELO = Number(process.env.MIN_ELO ?? 2400);
// Quotas per theme: easy positions are plentiful, hard ones are the point, so cap Core and fill Advanced/Expert.
const CORE_QUOTA = Number(process.env.CORE_QUOTA ?? 10);
const HARD_QUOTA = Number(process.env.HARD_QUOTA ?? 20);
const CAND_CAP = 700;
const PROCS = Number(process.env.SF_PROCS ?? 5);
const DEPTH = 20;

const inLessons = new Set<string>();
const lessonsFile = join(ROOT, 'content-src', 'masters.json');
if (existsSync(lessonsFile)) for (const list of Object.values(JSON.parse(readFileSync(lessonsFile, 'utf8')) as MasterStep[][])) for (const s of list) inLessons.add(s.fen.split(' ').slice(0, 4).join(' '));

// ---- candidates: quiet theme moves only ----
const reservoir = new Map<Theme, { seen: number; items: Cand[] }>();
let seed = 777;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
function offer(c: Cand) {
  if (!c.quiet || inLessons.has(c.fen.split(' ').slice(0, 4).join(' '))) return;
  const r = reservoir.get(c.theme) ?? { seen: 0, items: [] };
  r.seen++;
  if (r.items.length < CAND_CAP) r.items.push(c);
  else { const j = Math.floor(rnd() * r.seen); if (j < CAND_CAP) r.items[j] = c; }
  reservoir.set(c.theme, r);
}

const score = (l?: UciLine) => (!l ? -99999 : l.mate !== undefined ? (l.mate > 0 ? 100000 - l.mate : -100000 - l.mate) : l.cp ?? 0);

/** Shallowest depth from which the best move equals `move` at every later depth. */
function depthToFind(byDepth: Map<number, string>, move: string): number | null {
  const depths = [...byDepth.keys()].sort((a, b) => a - b);
  if (!depths.length || byDepth.get(depths[depths.length - 1]) !== move) return null;
  let d = depths[depths.length - 1];
  for (let i = depths.length - 1; i >= 0 && byDepth.get(depths[i]) === move; i--) d = depths[i];
  return d;
}

function estimateRating(dtf: number, extraMoves: number, gap: number): number {
  let r = 1450 + 55 * dtf + 100 /* quiet */ + 160 * extraMoves;
  if (gap >= 300) r -= 150; else if (gap >= 150) r -= 60;   // an obvious best move is easier
  return Math.max(1500, Math.min(2800, Math.round(r / 10) * 10));
}

interface Accepted { c: Cand; line: string[]; dtf: number; gap: number; eval: number; rating: number }

async function verify() {
  // round-robin across themes so every theme makes progress at the same time
  const perTheme: Cand[][] = [];
  for (const [theme, r] of reservoir) {
    console.log(`${theme.padEnd(16)} ${String(r.seen).padStart(6)} quiet candidates, ${r.items.length} sampled`);
    perTheme.push(r.items.sort(() => rnd() - 0.5));
  }
  const queue: Cand[] = [];
  for (let i = 0; perTheme.some((l) => i < l.length); i++) for (const l of perTheme) if (i < l.length) queue.push(l[i]);
  const accepted = new Map<Theme, Accepted[]>();
  const usedGames = new Set<string>();
  let next = 0;
  const worker = async () => {
    const e = new Engine(SF, 2, 128);
    await e.init();
    while (next < queue.length) {
      const c = queue[next++];
      if (!accepted.has(c.theme)) accepted.set(c.theme, []);
      const have = accepted.get(c.theme)!;
      const nCore = have.filter((a) => a.rating < 2000).length, nHard = have.length - nCore;
      if ((nCore >= CORE_QUOTA && nHard >= HARD_QUOTA) || usedGames.has(c.gameKey + c.theme)) continue;
      // cheap pre-check: a move already found by depth 4 is easy; once Core is full, skip the deep search
      if (nCore >= CORE_QUOTA) {
        const quick = await e.searchTrace(c.fen, 10, 1500);
        const d10 = depthToFind(quick.bestByDepth, c.uci);
        if (d10 !== null && d10 <= 4) continue;
      }
      const t = await e.searchTrace(c.fen, DEPTH, 6000);
      const s1 = score(t.lines.get(1)), s2 = score(t.lines.get(2));
      const dtf = depthToFind(t.bestByDepth, c.uci);
      if (dtf === null || t.best !== c.uci || s1 - s2 < 40 || s1 < -60 || s1 > 300) continue;
      // try to extend with the master's following moves (each must again be Stockfish's clear choice)
      const line = [c.uci];
      const pos = Chess.fromSetup(parseFen(c.fen).unwrap()).unwrap();
      pos.play(fromStdUci(pos, c.uci)!);
      for (let k = 0; k + 1 < c.cont.length && line.length < 5; k += 2) {
        const reply = fromStdUci(pos, c.cont[k]); if (!reply) break;
        pos.play(reply);
        const nextMaster = c.cont[k + 1];
        const nm = fromStdUci(pos, nextMaster); if (!nm) break;
        const r = await e.search(makeFen(pos.toSetup()), 2, 18, 5000, 2);
        const g = score(r.lines.get(1)) - score(r.lines.get(2));
        if (r.best !== nextMaster || g < 40) break;
        line.push(c.cont[k], nextMaster);
        pos.play(nm);
      }
      const extra = (line.length - 1) / 2;
      const acc = accepted.get(c.theme)!;
      const rating = estimateRating(dtf, extra, s1 - s2);
      const isHard = rating >= 2000;
      const quotaLeft = isHard ? acc.filter((a) => a.rating >= 2000).length < HARD_QUOTA : acc.filter((a) => a.rating < 2000).length < CORE_QUOTA;
      if (quotaLeft && !usedGames.has(c.gameKey + c.theme)) {
        usedGames.add(c.gameKey + c.theme);
        acc.push({ c, line, dtf, gap: s1 - s2, eval: s1, rating });
        console.log(`  + ${c.theme.padEnd(15)} ${c.san.padEnd(6)} depth-to-find ${String(dtf).padStart(2)}  moves ${extra + 1}  est ${rating}  ${c.game.white} - ${c.game.black}`);
      }
    }
    e.quit();
  };
  await Promise.all(Array.from({ length: PROCS }, worker));
  return accepted;
}

(async () => {
  await scanGames(DIR, MIN_ELO, offer);
  const accepted = await verify();
  const out: Record<string, MasterStep[]> = {};
  for (const [theme, list] of accepted) {
    const t = THEMES[theme];
    for (const a of list) {
      const color = a.c.fen.split(' ')[1] === 'w' ? 'white' : 'black';
      const pos = Chess.fromSetup(parseFen(a.c.fen).unwrap()).unwrap();
      const san: string[] = [];
      for (const u of a.line) san.push(makeSanAndPlay(pos, fromStdUci(pos, u)!));
      const n = (a.line.length + 1) / 2;
      (out[t.section] ??= []).push({
        type: 'master', id: `h-${theme}-${Math.abs(hash(a.c.fen + a.c.uci)).toString(36)}`, fen: a.c.fen, orientation: color,
        line: { uci: a.line, san, nags: a.line.map((_, i) => (i % 2 === 0 ? '!' : '')) }, theme,
        prompt: `${color === 'white' ? 'White' : 'Black'} to play. Find the master's plan${n > 1 ? ` (${n} moves)` : ''}.`,
        hint: t.hint, explanation: t.explain(san[0], a.c.detail) + (n > 1 ? ` The master followed up with ${san.filter((_, i) => i % 2 === 0).slice(1).join(' and ')}, each again Stockfish's clear choice.` : ''),
        game: a.c.game,
        difficulty: { rating: a.rating, depthToFind: a.dtf, estimated: true },
      });
    }
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => (a.difficulty?.rating ?? 0) - (b.difficulty?.rating ?? 0));
  writeFileSync(join(ROOT, 'content-src', 'practice-masters.json'), JSON.stringify(out, null, 1));
  console.log('wrote content-src/practice-masters.json:', Object.entries(out).map(([k, v]) => `${k}=${v.length}`).join(' '));
})();
