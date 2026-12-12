/**
 * Builds the app's lesson data from the extracted book content.
 *
 *   content-src/raw/*.json          paraphrased sections, diagrams, quizzes (one file per page range)
 *   content-src/diagrams.json       board placements recognised from the scanned diagrams
 *   content-src/fen-overrides.json  hand-corrected FENs (win over recognition)
 *   content-src/curriculum.json     learning-path order + Lichess themes per lesson
 *   content-src/lichess.json        selected Lichess puzzles (scripts/select-lichess.ts)
 *   content-src/analysis.json       Stockfish 19 analysis cache (scripts/precompute.ts)
 *
 * Writes public/data/index.json, public/data/lessons/<id>.json, public/data/quizzes/<part>.json
 * and content-src/validation-report.md. Every position and every book line is replayed with chessops;
 * anything that fails is reported and excluded from the interactive steps.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tokenize, replay, setupFromPlacement, tryPosition, boardOf, START_FEN } from './lib/chess.ts';
import { studentPositions } from './lib/positions.ts';
import { epd } from '../src/lib/epd.ts';
import type { AnalysisCache, ConceptCheck, Course, Lesson, LessonMeta, Step, Quiz, LichessPuzzle, ImbalanceTag, MasterStep, PracticeItem, PracticePool, Tier } from '../src/lib/types.ts';
import { tierOf } from '../src/lib/types.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'content-src');
const OUT = join(ROOT, 'public', 'data');

type Raw = any;
const readJson = <T = any>(p: string, fallback?: T): T =>
  existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : (fallback as T);

// ---------- load sources ----------
const chunks = readdirSync(join(SRC, 'raw')).filter((f) => f.endsWith('.json')).sort();
const sections = new Map<string, Raw>();
const quizzesRaw: Raw[] = [];
for (const f of chunks) {
  const d = readJson(join(SRC, 'raw', f));
  for (const s of d.sections ?? []) sections.set(s.id, s);
  for (const q of d.quizzes ?? []) quizzesRaw.push(q);
}
const recognised: { pdfPage: number; index: number; placement: string; marks?: string[] }[] =
  readJson(join(SRC, 'diagrams.json'), []);
const overrides: Record<string, string> = readJson(join(SRC, 'fen-overrides.json'), {});
const fixes: Record<string, Record<string, string>> = readJson(join(SRC, 'diagram-fixes.json'), {});
const lineFixes: Record<string, { bookLine: string; note?: string }> = readJson(join(SRC, 'line-fixes.json'), {});
const curriculum = readJson(join(SRC, 'curriculum.json'));
const lichess: Record<string, LichessPuzzle[]> = readJson(join(SRC, 'lichess.json'), {});
const analysis: AnalysisCache = readJson(join(SRC, 'analysis.json'), {});
const imbalanceList: Raw[] = readJson(join(SRC, 'imbalances.json'), []);
const masters: Record<string, MasterStep[]> = readJson(join(SRC, 'masters.json'), {});
const IMB_KEYS = ['material', 'space', 'pawnStructure', 'minorPieces', 'development', 'initiative'] as const;
const imbalances = new Map<number, ImbalanceTag>();
for (const t of imbalanceList) {
  const vals = t.imbalances ?? {};
  const ok = IMB_KEYS.every((k) => ['w', 'b', 'equal', 'none'].includes(vals[k])) && IMB_KEYS.includes(t.key);
  if (!ok) { console.warn(`imbalance tag #${t.num} malformed; skipped`); continue; }
  if (t.confidence === 'low') continue;   // never grade students against a doubtful reading
  imbalances.set(t.num, { values: vals, notes: t.notes ?? {}, key: t.key, plan: t.plan ?? '' });
}
const POINTS: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function materialSide(fen: string): 'w' | 'b' | 'equal' {
  let w = 0, b = 0;
  for (const ch of fen.split(' ')[0]) if (/[a-z]/i.test(ch)) { if (ch === ch.toUpperCase()) w += POINTS[ch.toLowerCase()]; else b += POINTS[ch]; }
  return w > b ? 'w' : b > w ? 'b' : 'equal';
}

const recByPage = new Map<string, (typeof recognised)[number]>();
for (const r of recognised) {
  const key = `${r.pdfPage}:${r.index}`;
  const fix = fixes[key];
  recByPage.set(key, fix ? { ...r, placement: patchPlacement(r.placement, fix) } : r);
}

function toGrid(placement: string): string[][] {
  return placement.split('/').map((row) => [...row].flatMap((ch) => (/\d/.test(ch) ? Array(Number(ch)).fill('.') : [ch])));
}
function fromGrid(g: string[][]): string {
  return g.map((row) => row.join('').replace(/\.+/g, (m) => String(m.length))).join('/');
}
function patchPlacement(placement: string, fix: Record<string, string>): string {
  const g = toGrid(placement);
  for (const [sq, pc] of Object.entries(fix)) g[8 - Number(sq[1])][sq.charCodeAt(0) - 97] = pc;
  return fromGrid(g);
}
function boardDiff(a: string, b: string): string[] {
  const ga = toGrid(a), gb = toGrid(b), out: string[] = [];
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++)
    if (ga[r][f] !== gb[r][f]) out.push(`${'abcdefgh'[f]}${8 - r}:${ga[r][f]}->${gb[r][f]}`);
  return out;
}

// ---------- validation ----------
const issues: string[] = [];
const warn = (msg: string) => issues.push(msg);
const diagramIndex: { num: number; pdfPage: number; index: number; fen: string; section: string; source: string }[] = [];
const stats = { imbalanceMaterialFixed: 0, masters: 0, diagrams: 0, puzzles: 0, concepts: 0, lines: 0, lineErrors: 0, excluded: 0, lichess: 0 };

function kingSquare(placement: string, k: 'K' | 'k'): string | null {
  const rows = placement.split('/');
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (/\d/.test(ch)) f += Number(ch);
      else { if (ch === k) return 'abcdefgh'[f] + (8 - r); f++; }
    }
  }
  return null;
}

function firstMoveNo(line: string): number {
  const m = line.match(/(\d+)\./);
  return m ? Number(m[1]) : 1;
}

interface ResolvedDiagram { fen: string; marks: string[]; source: string; setup?: boolean }

function resolveDiagram(d: Raw, sectionId: string): ResolvedDiagram | null {
  const tag = `#${d.num} (${sectionId})`;
  const turn: 'w' | 'b' = d.sideToMove === 'b' ? 'b' : 'w';
  if (overrides[String(d.num)]) {
    const fen = overrides[String(d.num)];
    const t = tryPosition(fen);
    if (!t.pos) { warn(`${tag}: override FEN invalid: ${t.error}`); return null; }
    return { fen, marks: [], source: 'override' };
  }
  const rec = recByPage.get(`${d.pdfPage}:${d.indexOnPage ?? 0}`);
  if (!rec) { warn(`${tag}: no recognised board at pdf page ${d.pdfPage} index ${d.indexOnPage}`); return null; }
  const fen = setupFromPlacement(rec.placement, turn, d.bookLine ? firstMoveNo(d.bookLine) : 1);
  // sanity: kings vs agent reading
  if (d.kings) {
    for (const [c, k] of [['w', 'K'], ['b', 'k']] as const) {
      const want = d.kings[c]; const got = kingSquare(rec.placement, k);
      if (want && got !== want) warn(`${tag}: ${c === 'w' ? 'white' : 'black'} king recognised on ${got}, text reading says ${want}`);
    }
  }
  // reachedBy gives an exact position (verified move by move). Prefer it when the book line also fits it.
  if (d.reachedBy) {
    const r = replay(START_FEN, tokenize(d.reachedBy));
    if (!r.ok) warn(`${tag}: reachedBy does not replay: ${r.error}`);
    else {
      const diff = boardDiff(rec.placement, boardOf(r.endFen));
      const lineFits = !d.bookLine || replay(r.endFen, tokenize(d.bookLine)).ok;
      if (diff.length === 0) return { fen: r.endFen, marks: rec.marks ?? [], source: 'reachedBy' };
      if (lineFits && diff.length <= 3) {
        warn(`${tag}: using reachedBy position; recognition differed on ${diff.join(', ')}`);
        return { fen: r.endFen, marks: rec.marks ?? [], source: 'reachedBy' };
      }
      warn(`${tag}: reachedBy board differs from recognition on ${diff.join(', ')}${lineFits ? '' : ' and the book line does not fit it'}; using recognition`);
    }
  }
  const t = tryPosition(fen);
  if (!t.pos) {
    // Set-up diagrams show only one side's pieces (e.g. "White's ideal formation"): display only.
    const oneSided = !/[a-z]/.test(rec.placement) || !/[A-Z]/.test(rec.placement);
    if (oneSided) return { fen, marks: rec.marks ?? [], source: 'recognised', setup: true };
    warn(`${tag}: recognised position illegal (${t.error}): ${fen}`);
    return null;
  }
  return { fen, marks: rec.marks ?? [], source: 'recognised' };
}

// The app shows at most a 6-move reply, so ship 7 plies per move (the move itself + 6).
function trimAnalysis(a: AnalysisCache[string]): AnalysisCache[string] {
  const moves: AnalysisCache[string]['moves'] = {};
  for (const [u, m] of Object.entries(a.moves)) moves[u] = { ...m, pv: m.pv.slice(0, 7) };
  return { ...a, moves };
}

function imbalanceFor(num: number, fen: string): ImbalanceTag | undefined {
  const t = imbalances.get(num);
  if (!t) return undefined;
  const material = materialSide(fen);   // computed from the board, never trusted from the tag
  if (t.values.material !== material) stats.imbalanceMaterialFixed++;
  return { ...t, values: { ...t.values, material } };
}

function normCheck(c: Raw): ConceptCheck | undefined {
  if (!c) return undefined;
  if (c.type === 'multiple-choice' && Array.isArray(c.options) && typeof c.answer === 'number')
    return { type: 'multiple-choice', prompt: c.prompt, options: c.options, answer: c.answer, explanation: c.explanation ?? '' };
  if (c.type === 'click-square' && Array.isArray(c.squares) && c.squares.length)
    return { type: 'click-square', prompt: c.prompt, squares: c.squares.map((s: string) => s.toLowerCase()), explanation: c.explanation ?? '' };
  return undefined;
}


function buildDiagramSteps(sec: Raw): Step[] {
  const steps: Step[] = [];
  for (const d0 of sec.diagrams ?? []) {
    stats.diagrams++;
    const lf = lineFixes[String(d0.num)];
    const d = lf ? { ...d0, bookLine: lf.bookLine, sidelines: [...(d0.sidelines ?? []), ...(lf.note ? [lf.note] : [])] } : d0;
    const tag = `#${d.num} (${sec.id})`;
    const res = resolveDiagram(d, sec.id);
    if (!res) { stats.excluded++; continue; }
    diagramIndex.push({ num: d.num, pdfPage: d.pdfPage, index: d.indexOnPage ?? 0, fen: res.fen, section: sec.id, source: res.source });
    const orientation = res.fen.split(' ')[1] === 'b' ? 'black' : 'white';
    let line: { uci: string[]; san: string[]; nags: string[]; fens: string[] } | undefined;
    if (d.bookLine && d.bookLine.trim() && !res.setup) {
      stats.lines++;
      const r = replay(res.fen, tokenize(d.bookLine));
      if (r.ok) line = r;
      else {
        // the side to move may be wrong in the text; try the other side once
        const flipped = res.fen.replace(/ ([wb]) /, (_m, s) => ` ${s === 'w' ? 'b' : 'w'} `);
        const r2 = replay(flipped, tokenize(d.bookLine));
        if (r2.ok) { line = r2; res.fen = flipped; warn(`${tag}: side to move corrected by replaying the book line`); }
        else { stats.lineErrors++; warn(`${tag}: book line "${d.bookLine}" fails: ${r.error}`); }
      }
    }
    const base = {
      id: `d${d.num}`,
      diagram: d.num as number,
      fen: res.fen,
      orientation: (line ? (res.fen.split(' ')[1] === 'b' ? 'black' : 'white') : orientation) as 'white' | 'black',
      caption: d.caption ?? '',
      explanation: d.explanation ?? '',
      source: d.source ?? undefined,
      sidelines: d.sidelines ?? [],
      wrongMoveNotes: d.wrongMoveNotes ?? [],
      marks: res.marks,
      setup: res.setup || undefined,
      imbalance: imbalanceFor(d.num, res.fen),
    };
    const check = normCheck(d.conceptCheck);
    // A puzzle needs a legal book line whose first move is not marked as bad.
    const badFirst = line && /\?/.test(line.nags[0] ?? '');
    if (d.kind === 'puzzle' && line && !badFirst) {
      // Student plays every move of the side to move until a move the book marks '?'/'?!'.
      let end = line.uci.length;
      for (let i = 0; i < line.uci.length; i += 2) if (/\?/.test(line.nags[i])) { end = i; break; }
      const uci = line.uci.slice(0, end); const san = line.san.slice(0, end); const nags = line.nags.slice(0, end);
      steps.push({
        type: 'puzzle', ...base,
        prompt: `${res.fen.split(' ')[1] === 'w' ? 'White' : 'Black'} to play. Find the book's move.`,
        hint: d.hint ?? '',
        line: { uci, san, nags },
        check,
      });
      stats.puzzles++;
    } else {
      steps.push({
        type: 'concept', ...base,
        check: check ?? fallbackCheck(d),
        demo: line ? { uci: line.uci, san: line.san, nags: line.nags } : undefined,
        hint: d.hint ?? '',
      });
      stats.concepts++;
    }
  }
  return steps;
}

function fallbackCheck(d: Raw): ConceptCheck {
  // Every illustration should come with a conceptCheck from extraction; this only guards gaps.
  warn(`#${d.num}: no concept check; using a generic one`);
  return {
    type: 'multiple-choice',
    prompt: 'What is this position mainly illustrating?',
    options: [d.caption || 'The idea described in this lesson', 'A forced checkmate', 'An opening trap', 'A drawn endgame'],
    answer: 0,
    explanation: d.explanation || '',
  };
}

function buildOpeningSteps(sec: Raw): Step[] {
  const steps: Step[] = [];
  (sec.openingLines ?? []).forEach((l: Raw, i: number) => {
    stats.lines++;
    const r = replay(START_FEN, tokenize(l.moves));
    if (!r.ok) { stats.lineErrors++; warn(`opening line "${l.name}" (${sec.id}): ${r.error}`); return; }
    const studentSide = l.studentSide === 'b' ? 'black' : 'white';
    steps.push({
      type: 'opening', id: `ol${i}`, name: l.name, idea: l.idea ?? '', studentSide,
      line: { uci: r.uci, san: r.san, nags: r.nags }, diagram: l.diagramNum ?? undefined,
    });
  });
  return steps;
}

// ---------- assemble lessons ----------
// Update files in place (deleting only stale ones) so a running dev server keeps serving the folder.
mkdirSync(join(OUT, 'lessons'), { recursive: true });
const staleLessons = new Set(readdirSync(join(OUT, 'lessons')));
mkdirSync(join(OUT, 'quizzes'), { recursive: true });

const partIntro: Record<string, string> = { opening: 'part-one-the-opening', middlegame: 'the-middlegame', endgame: 'part-three-the-endgame' };
const allQuizzes: Quiz[] = quizzesRaw.map((q, i) => ({
  id: `${q.part}-${q.num ?? i + 1}`, num: q.num, type: q.type,
  prompt: String(q.prompt).replace(/^\s*true\s+or\s+false\s*[:,.?-]?\s*/i, '').replace(/^./, (c: string) => c.toUpperCase()),
  options: q.type === 'multiple-choice' ? q.options : undefined, answer: q.answer,
  explanation: q.explanation ?? '', related: q.relatedSectionTitles ?? [],
}));
const partOfQuiz = new Map(quizzesRaw.map((q, i) => [allQuizzes[i].id, q.part as string]));
const quizzesFor = (title: string) => allQuizzes.filter((q) => q.related.some((t) => t.toLowerCase() === title.toLowerCase()));
// ---------- practice pools (tiered, rated) ----------
const practiceLichess: Record<string, Record<Tier, LichessPuzzle[]>> = readJson(join(SRC, 'practice-lichess.json'), {});
const practiceMasters: Record<string, MasterStep[]> = readJson(join(SRC, 'practice-masters.json'), {});
const pools = new Map<string, PracticeItem[]>();
for (const [lesson, tiers] of Object.entries(practiceLichess))
  for (const list of Object.values(tiers)) for (const p of list)
    (pools.get(lesson) ?? pools.set(lesson, []).get(lesson)!).push({ id: `p-${p.id}`, tier: tierOf(p.rating), rating: p.rating, step: { type: 'lichess', id: `pli-${p.id}`, puzzle: p } });
for (const [lesson, list] of Object.entries(practiceMasters))
  for (const m of list) {
    const rating = m.difficulty?.rating ?? 1800;
    (pools.get(lesson) ?? pools.set(lesson, []).get(lesson)!).push({ id: m.id, tier: tierOf(rating), rating, estimated: true, step: m });
  }
mkdirSync(join(OUT, 'practice'), { recursive: true });
const stalePractice = new Set(readdirSync(join(OUT, 'practice')));
let practiceMissing = 0, practiceItems = 0;

const courses: Course[] = [];
let missingAnalysis = 0;
for (const c of curriculum.courses) {
  const course: Course = { id: c.id, title: c.title, blurb: c.blurb, intro: undefined, units: [], quizCount: 0 };
  const intro = sections.get(partIntro[c.id]);
  if (intro) course.intro = { summary: intro.summary, keyPoints: intro.keyPoints ?? [] };
  for (const u of c.units) {
    const unit = { title: u.title, lessons: [] as LessonMeta[] };
    for (const l of u.lessons) {
      const sec = sections.get(l.section);
      if (!sec) { warn(`curriculum: unknown section ${l.section}`); continue; }
      const steps: Step[] = [...buildOpeningSteps(sec), ...buildDiagramSteps(sec)];
      for (const m of masters[sec.id] ?? []) { steps.push(m); stats.masters++; }
      for (const q of quizzesFor(sec.title)) steps.push({ type: 'question', id: `q-${q.id}`, quiz: q });
      const lp = lichess[l.section] ?? [];
      for (const p of lp) {
        steps.push({ type: 'lichess', id: `li-${p.id}`, puzzle: p });
        stats.lichess++;
      }
      const lesson: Lesson = {
        id: sec.id, title: sec.title, course: c.id, unit: u.title,
        bookPages: sec.bookPages, summary: sec.summary ?? '', keyPoints: sec.keyPoints ?? [],
        parent: sec.parent ?? null, steps, analysis: {},
      };
      for (const st of steps) for (const fen of studentPositions(st).fens) {
        const a = analysis[epd(fen)];
        if (a) lesson.analysis[epd(fen)] = trimAnalysis(a); else missingAnalysis++;
      }
      writeFileSync(join(OUT, 'lessons', `${sec.id}.json`), JSON.stringify(lesson));
      staleLessons.delete(`${sec.id}.json`);
      const items = (pools.get(sec.id) ?? []).sort((a, b) => a.rating - b.rating);
      if (items.length) {
        const pool: PracticePool = { lesson: sec.id, title: sec.title, items, analysis: {} };
        for (const it of items) for (const fen of studentPositions(it.step).fens) {
          const a = analysis[epd(fen)];
          if (a) pool.analysis[epd(fen)] = trimAnalysis(a); else practiceMissing++;
        }
        writeFileSync(join(OUT, 'practice', `${sec.id}.json`), JSON.stringify(pool));
        stalePractice.delete(`${sec.id}.json`);
        practiceItems += items.length;
      }
      unit.lessons.push({
        id: sec.id, title: sec.title, bookPages: sec.bookPages,
        counts: {
          puzzles: steps.filter((s) => s.type === 'puzzle').length,
          concepts: steps.filter((s) => s.type === 'concept').length,
          openings: steps.filter((s) => s.type === 'opening').length,
          lichess: steps.filter((s) => s.type === 'lichess').length,
          questions: steps.filter((s) => s.type === 'question').length,
          masters: steps.filter((s) => s.type === 'master').length,
        },
        practice: items.length ? {
          core: items.filter((i) => i.tier === 'core').length,
          advanced: items.filter((i) => i.tier === 'advanced').length,
          expert: items.filter((i) => i.tier === 'expert').length,
        } : undefined,
      });
    }
    course.units.push(unit);
  }
  // quizzes
  const qs: Quiz[] = allQuizzes.filter((q) => partOfQuiz.get(q.id) === c.quizPart);
  writeFileSync(join(OUT, 'quizzes', `${c.id}.json`), JSON.stringify(qs));
  course.quizCount = qs.length;
  courses.push(course);
}

for (const f of staleLessons) rmSync(join(OUT, 'lessons', f));
for (const f of stalePractice) rmSync(join(OUT, 'practice', f));
writeFileSync(join(OUT, 'index.json'), JSON.stringify({
  generated: new Date().toISOString().slice(0, 10),
  source: 'Based on Jeremy Silman, The Complete Book of Chess Strategy (Siles Press, 1998). Explanations paraphrased.',
  courses,
}));

const report = [
  '# Content validation report', '',
  `Diagrams: ${stats.diagrams} · puzzles: ${stats.puzzles} · concept checks: ${stats.concepts} · excluded: ${stats.excluded}`,
  `Book lines replayed: ${stats.lines} · failing: ${stats.lineErrors} · Lichess puzzles: ${stats.lichess}`,
  `Practice pools: ${pools.size} lessons, ${practiceItems} items · positions without analysis: ${practiceMissing}`,
  `Imbalance tags: ${imbalances.size} (material corrected from the board: ${stats.imbalanceMaterialFixed}) · master-game positions: ${stats.masters}`,
  `Analysis cache entries: ${Object.keys(analysis).length} · student positions without analysis: ${missingAnalysis}`, '',
  '## Issues', '', ...issues.map((i) => `- ${i}`), '',
].join('\n');
writeFileSync(join(SRC, 'validation-report.md'), report);
writeFileSync(join(SRC, 'diagram-index.json'), JSON.stringify(diagramIndex.sort((a, b) => a.num - b.num), null, 0));
console.log(report.split('\n').slice(0, 6).join('\n'));
console.log(`${issues.length} issues → content-src/validation-report.md`);
