/**
 * Picks extra practice puzzles from the Lichess puzzle database (CC0) for the lessons that list
 * Lichess themes in content-src/curriculum.json.
 *
 *   curl -L -o .cache/lichess_db_puzzle.csv.zst https://database.lichess.org/lichess_db_puzzle.csv.zst
 *   npm run content:lichess            (LICHESS_DB=path to override; needs the `zstd` CLI)
 *
 * Theme spec syntax in curriculum.json: "fork" (has theme), "pawnEndgame+zugzwang" (has all),
 * "special:greekGift" | "special:targetH7" | "special:targetG7" (move-pattern filters).
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { parseUci, parseSquare } from 'chessops';
import { fromStdUci } from '../src/lib/uci.ts';
import type { LichessPuzzle } from '../src/lib/types.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const DB = process.env.LICHESS_DB ?? join(ROOT, '.cache', 'lichess_db_puzzle.csv.zst');
const PER_LESSON = Number(process.env.PER_LESSON ?? 8);
const MIN_RATING = Number(process.env.MIN_RATING ?? 1500);
const MAX_RATING = Number(process.env.MAX_RATING ?? 2200);
if (!existsSync(DB)) { console.error(`Lichess DB not found at ${DB}`); process.exit(1); }

const curriculum = JSON.parse(readFileSync(join(ROOT, 'content-src', 'curriculum.json'), 'utf8'));
const wants: { section: string; specs: string[] }[] = [];
for (const c of curriculum.courses) for (const u of c.units) for (const l of u.lessons)
  if (l.lichess?.length) wants.push({ section: l.section, specs: l.lichess });

const CAP = 400; // candidates kept per lesson before final selection
const cands = new Map<string, LichessPuzzle[]>(wants.map((w) => [w.section, []]));

function special(name: string, fen: string, moves: string[]): boolean {
  const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
  const first = fromStdUci(pos, moves[0]);
  if (!first) return false;
  pos.play(first); // opponent's move; now the solver is to move
  const solver = pos.turn;
  const sol = moves.slice(1);
  const mv = parseUci(sol[0]);
  if (!mv || !('from' in mv)) return false;
  const piece = pos.board.get(mv.from);
  const h7 = parseSquare(solver === 'white' ? 'h7' : 'h2');
  const g7 = parseSquare(solver === 'white' ? 'g7' : 'g2');
  if (name === 'greekGift') {
    if (piece?.role !== 'bishop' || mv.to !== h7 || !pos.board.get(h7)) return false;
    pos.play(mv);
    return pos.isCheck();
  }
  const targets = name === 'targetH7' ? h7 : name === 'targetG7' ? g7 : -1;
  if (targets < 0) return false;
  // any solver move in the solution that lands on the target square
  return sol.some((u, i) => i % 2 === 0 && parseUci(u) && (parseUci(u) as { to: number }).to === targets);
}

function matches(spec: string, themes: Set<string>, fen: string, moves: string[]): boolean {
  if (spec.startsWith('special:')) {
    const name = spec.slice(8);
    if (!themes.has('kingsideAttack') && !themes.has('mate') && !themes.has('sacrifice')) return false;
    return special(name, fen, moves);
  }
  return spec.split('+').every((t) => themes.has(t));
}

const zstd = spawn('zstd', ['-dc', DB], { stdio: ['ignore', 'pipe', 'inherit'] });
const rl = createInterface({ input: zstd.stdout, crlfDelay: Infinity });
let n = 0;
rl.on('line', (line) => {
  if (n++ === 0 || !line) return; // header
  // PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
  const f = line.split(',');
  const rating = Number(f[3]), rd = Number(f[4]), pop = Number(f[5]), plays = Number(f[6]);
  if (rating < MIN_RATING || rating > MAX_RATING || rd > 90 || pop < 85 || plays < 1000) return;
  const themes = new Set(f[7].split(' '));
  const moves = f[2].split(' ');
  for (const w of wants) {
    const list = cands.get(w.section)!;
    if (list.length >= CAP) continue;
    if (w.specs.some((s) => matches(s, themes, f[1], moves)))
      list.push({ id: f[0], fen: f[1], moves, rating, themes: [...themes] });
  }
});
rl.on('close', () => {
  const used = new Set<string>();
  const out: Record<string, LichessPuzzle[]> = {};
  for (const w of wants) {
    const list = cands.get(w.section)!.filter((p) => !used.has(p.id)).sort((a, b) => a.rating - b.rating);
    // spread picks evenly across the rating range: easy -> hard within the lesson
    const pick: LichessPuzzle[] = [];
    const k = Math.min(PER_LESSON, list.length);
    for (let i = 0; i < k; i++) pick.push(list[Math.floor((i + 0.5) * list.length / k)]);
    for (const p of pick) used.add(p.id);
    out[w.section] = pick;
    console.log(`${w.section.padEnd(48)} ${String(list.length).padStart(4)} candidates -> ${pick.length}`);
  }
  writeFileSync(join(ROOT, 'content-src', 'lichess.json'), JSON.stringify(out, null, 1));
  console.log(`scanned ${n - 1} puzzles; wrote content-src/lichess.json`);
});
