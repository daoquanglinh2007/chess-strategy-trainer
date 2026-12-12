/**
 * Builds the tiered practice pools (Core 1500–1999, Advanced 2000–2399, Expert 2400–2850) from the Lichess
 * puzzle database for every lesson that lists Lichess themes in content-src/curriculum.json.
 * Puzzles already used inside the lesson (content-src/lichess.json) are excluded.
 *
 *   npm run content:practice        (needs .cache/lichess_db_puzzle.csv.zst and the `zstd` CLI)
 *
 * Output: content-src/practice-lichess.json  { [lessonId]: { core: LichessPuzzle[], advanced: [...], expert: [...] } }
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { matches } from './lib/lichess-themes.ts';
import type { LichessPuzzle } from '../src/lib/types.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const DB = process.env.LICHESS_DB ?? join(ROOT, '.cache', 'lichess_db_puzzle.csv.zst');
if (!existsSync(DB)) { console.error(`Lichess DB not found at ${DB}`); process.exit(1); }

type Tier = 'core' | 'advanced' | 'expert';
const TIERS: { tier: Tier; min: number; max: number; take: number; minPlays: number }[] = [
  { tier: 'core', min: 1500, max: 1999, take: 12, minPlays: 1000 },
  { tier: 'advanced', min: 2000, max: 2399, take: 14, minPlays: 500 },
  { tier: 'expert', min: 2400, max: 2850, take: 14, minPlays: 300 },
];
const tierOf = (r: number) => TIERS.find((t) => r >= t.min && r <= t.max);

const curriculum = JSON.parse(readFileSync(join(ROOT, 'content-src', 'curriculum.json'), 'utf8'));
const used = new Set<string>(Object.values(JSON.parse(readFileSync(join(ROOT, 'content-src', 'lichess.json'), 'utf8')) as LichessPuzzle[][]).flat().map((p) => p.id));
const wants: { section: string; specs: string[] }[] = [];
for (const c of curriculum.courses) for (const u of c.units) for (const l of u.lessons)
  if (l.lichess?.length) wants.push({ section: l.section, specs: l.lichess });

// reservoir sample per (lesson, tier) over the whole database
const CAP = 160;
const res = new Map<string, { seen: number; items: LichessPuzzle[] }>();
let seed = 99;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

const zstd = spawn('zstd', ['-dc', DB], { stdio: ['ignore', 'pipe', 'inherit'] });
const rl = createInterface({ input: zstd.stdout, crlfDelay: Infinity });
let n = 0;
rl.on('line', (line) => {
  if (n++ === 0 || !line) return;
  // PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
  const f = line.split(',');
  const rating = Number(f[3]), rd = Number(f[4]), pop = Number(f[5]), plays = Number(f[6]);
  const t = tierOf(rating);
  if (!t || rd > 100 || pop < 80 || plays < t.minPlays || used.has(f[0])) return;
  const themes = new Set(f[7].split(' '));
  const moves = f[2].split(' ');
  for (const w of wants) {
    if (!w.specs.some((s) => matches(s, themes, f[1], moves))) continue;
    const key = `${w.section}|${t.tier}`;
    const r = res.get(key) ?? { seen: 0, items: [] };
    r.seen++;
    const p: LichessPuzzle = { id: f[0], fen: f[1], moves, rating, themes: [...themes] };
    if (r.items.length < CAP) r.items.push(p);
    else { const j = Math.floor(rnd() * r.seen); if (j < CAP) r.items[j] = p; }
    res.set(key, r);
  }
});
rl.on('close', () => {
  const out: Record<string, Record<Tier, LichessPuzzle[]>> = {};
  const taken = new Set<string>();
  for (const w of wants) {
    const row: Record<Tier, LichessPuzzle[]> = { core: [], advanced: [], expert: [] };
    for (const t of TIERS) {
      const list = (res.get(`${w.section}|${t.tier}`)?.items ?? []).filter((p) => !taken.has(p.id)).sort((a, b) => a.rating - b.rating);
      const k = Math.min(t.take, list.length);
      for (let i = 0; i < k; i++) { const p = list[Math.floor((i + 0.5) * list.length / k)]; row[t.tier].push(p); taken.add(p.id); }
    }
    out[w.section] = row;
    console.log(`${w.section.padEnd(46)} core ${row.core.length}  advanced ${row.advanced.length}  expert ${row.expert.length}`);
  }
  writeFileSync(join(ROOT, 'content-src', 'practice-lichess.json'), JSON.stringify(out));
  console.log(`scanned ${n - 1} puzzles; wrote content-src/practice-lichess.json`);
});
