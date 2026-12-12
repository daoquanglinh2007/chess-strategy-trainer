/**
 * Sanity checks over the generated lesson data (npm test). Fails with a non-zero exit code on any problem.
 *  - every lesson in index.json has a file, and every file is in the index
 *  - every puzzle / opening / Lichess line replays legally from its start position
 *  - concept checks and quiz answers point at valid options / squares
 *  - Lichess puzzles end in checkmate or a material/positional gain (sanity: solution is legal)
 *  - analysis entries exist for student positions (warning only: the cache may be partial)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { position, playUci, START_FEN } from '../src/lib/chess.ts';
import { epd } from '../src/lib/epd.ts';
import { studentPositions } from './lib/positions.ts';
import type { Lesson, Course, Quiz, ConceptCheck, PracticePool } from '../src/lib/types.ts';
import { tierOf } from '../src/lib/types.ts';
import { existsSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const DATA = join(ROOT, 'public', 'data');
const errors: string[] = [];
let warnMissing = 0, checked = 0;

function replays(fen: string, line: string[], tag: string) {
  let pos;
  try { pos = position(fen); } catch (e) { errors.push(`${tag}: bad start FEN ${fen}`); return; }
  for (const [i, u] of line.entries()) {
    const r = playUci(pos, u);
    if (!r) { errors.push(`${tag}: illegal move #${i + 1} ${u}`); return; }
    pos = r.pos;
  }
}
const SQ = /^[a-h][1-8]$/;
function checkCheck(c: ConceptCheck, tag: string) {
  if (c.type === 'multiple-choice') {
    if (!(c.answer >= 0 && c.answer < c.options.length)) errors.push(`${tag}: answer index out of range`);
    if (c.options.length < 2) errors.push(`${tag}: fewer than 2 options`);
  } else if (!c.squares.length || !c.squares.every((s) => SQ.test(s))) errors.push(`${tag}: bad click squares ${c.squares}`);
}

const index: { courses: Course[] } = JSON.parse(readFileSync(join(DATA, 'index.json'), 'utf8'));
const ids = index.courses.flatMap((c) => c.units.flatMap((u) => u.lessons.map((l) => l.id)));
const files = readdirSync(join(DATA, 'lessons')).map((f) => f.replace(/\.json$/, ''));
for (const id of ids) if (!files.includes(id)) errors.push(`index lists ${id} but no lesson file`);
for (const f of files) if (!ids.includes(f)) errors.push(`lesson file ${f} not in index`);

for (const id of ids) {
  const l: Lesson = JSON.parse(readFileSync(join(DATA, 'lessons', `${id}.json`), 'utf8'));
  for (const s of l.steps) {
    const tag = `${id}/${s.id}`;
    checked++;
    if (s.type === 'puzzle') { replays(s.fen, s.line.uci, tag); if (!s.line.uci.length) errors.push(`${tag}: empty puzzle line`); if (s.check) checkCheck(s.check, tag); }
    if (s.type === 'concept') { checkCheck(s.check, tag); if (s.demo && !s.setup) replays(s.fen, s.demo.uci, tag); }
    if (s.type === 'opening') replays(START_FEN, s.line.uci, tag);
    if (s.type === 'lichess') replays(s.puzzle.fen, s.puzzle.moves, tag);
    if (s.type === 'master') { replays(s.fen, s.line.uci, tag); if (!s.line.uci.length) errors.push(`${tag}: empty master line`); }
    if ((s.type === 'puzzle' || s.type === 'concept') && s.imbalance) {
      const vals = Object.values(s.imbalance.values);
      if (vals.length !== 6 || !vals.every((v) => ['w', 'b', 'equal', 'none'].includes(v))) errors.push(`${tag}: malformed imbalance tag`);
    }
    if (s.type === 'question') {
      const q = s.quiz;
      if (q.type === 'true-false' && typeof q.answer !== 'boolean') errors.push(`${tag}: true/false answer is not boolean`);
      if (q.type === 'multiple-choice' && !(typeof q.answer === 'number' && q.answer >= 0 && q.answer < (q.options?.length ?? 0))) errors.push(`${tag}: bad answer index`);
    }
    for (const fen of studentPositions(s).fens) if (!l.analysis[epd(fen)]) warnMissing++;
  }
}
// practice pools: every item replays, ratings are sane, tiers match ratings, index counts match files
let practiceItems = 0, practiceMissing = 0;
const pDir = join(DATA, 'practice');
for (const c of index.courses) for (const u of c.units) for (const l of u.lessons) {
  const file = join(pDir, `${l.id}.json`);
  if (!l.practice) { if (existsSync(file)) errors.push(`${l.id}: practice file without index entry`); continue; }
  if (!existsSync(file)) { errors.push(`${l.id}: index lists practice but no file`); continue; }
  const pool: PracticePool = JSON.parse(readFileSync(file, 'utf8'));
  const ids = new Set<string>();
  for (const it of pool.items) {
    const tag = `practice/${l.id}/${it.id}`;
    practiceItems++;
    if (ids.has(it.id)) errors.push(`${tag}: duplicate id`); ids.add(it.id);
    if (!(it.rating >= 1000 && it.rating <= 3200)) errors.push(`${tag}: rating ${it.rating} out of range`);
    if (tierOf(it.rating) !== it.tier) errors.push(`${tag}: tier ${it.tier} does not match rating ${it.rating}`);
    if (it.step.type === 'lichess') replays(it.step.puzzle.fen, it.step.puzzle.moves, tag);
    else replays(it.step.fen, it.step.line.uci, tag);
    for (const fen of studentPositions(it.step).fens) if (!pool.analysis[epd(fen)]) practiceMissing++;
  }
  const counts = { core: 0, advanced: 0, expert: 0 };
  for (const it of pool.items) counts[it.tier]++;
  if (counts.core !== l.practice.core || counts.advanced !== l.practice.advanced || counts.expert !== l.practice.expert) errors.push(`${l.id}: practice counts differ from index`);
}
console.log(`${practiceItems} practice items checked; ${practiceMissing} practice positions without pre-computed analysis`);

for (const c of index.courses) {
  const qs: Quiz[] = JSON.parse(readFileSync(join(DATA, 'quizzes', `${c.id}.json`), 'utf8'));
  if (qs.length !== c.quizCount) errors.push(`${c.id}: quiz count mismatch`);
}

console.log(`${ids.length} lessons, ${checked} steps checked; ${warnMissing} student positions without pre-computed analysis (live engine fallback)`);
if (errors.length) { console.error(errors.slice(0, 50).join('\n')); console.error(`${errors.length} error(s)`); process.exit(1); }
console.log('content OK');
