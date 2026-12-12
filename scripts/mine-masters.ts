/**
 * Mines strategic exercise positions from real over-the-board master games (Lichess broadcast database, CC0).
 *
 * For every game between two 2400+ players (classical), each master move is run through theme detectors
 * (minority attack, IQP break / blockade, knight outpost, open file, doubled rooks, 7th rank, pawn-chain base,
 * hanging-pawn break). A candidate is kept only if native Stockfish 19 independently chooses the master's move
 * as best, clearly ahead of the second choice, in a position that is not already decided.
 *
 *   mkdir -p .cache/broadcast && curl -L -o .cache/broadcast/lichess_db_broadcast_2026-11.pgn.zst \
 *     https://database.lichess.org/broadcast/lichess_db_broadcast_2026-11.pgn.zst     (any number of months)
 *   npm run content:masters
 *
 * Output: content-src/masters.json  { [sectionId]: MasterStep[] }
 */
import { spawn } from 'node:child_process';
import { readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PgnParser, startingPosition, type Game, type PgnNodeData } from 'chessops/pgn';
import { parseSan, makeSan } from 'chessops/san';
import { makeFen } from 'chessops/fen';
import { squareFile, squareRank, makeSquare, type Color, type Square } from 'chessops';
import type { Chess } from 'chessops/chess';
import type { MasterStep } from '../src/lib/types.ts';
import { toStdUci } from '../src/lib/uci.ts';
import { Engine } from './lib/uci-engine.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const DIR = process.env.BROADCAST_DIR ?? join(ROOT, '.cache', 'broadcast');
const SF = process.env.STOCKFISH_PATH ?? join(ROOT, '.stockfish', 'sf');
const MIN_ELO = Number(process.env.MIN_ELO ?? 2400);
const PER_THEME = Number(process.env.PER_THEME ?? 8);
const CAND_CAP = 400;           // reservoir size per theme before engine verification
const PROCS = Number(process.env.SF_PROCS ?? 5);

// ---------------- board helpers ----------------
const rel = (sq: Square, c: Color) => (c === 'white' ? squareRank(sq) : 7 - squareRank(sq)); // 0 = own back rank
const opp = (c: Color): Color => (c === 'white' ? 'black' : 'white');
const pawnsOn = (pos: Chess, c: Color, file: number) => [...pos.board.pieces(c, 'pawn')].filter((s) => squareFile(s) === file);
const hasPawnOn = (pos: Chess, c: Color, file: number) => pawnsOn(pos, c, file).length > 0;
const sqAt = (file: number, rank: number): Square | undefined => (file < 0 || file > 7 || rank < 0 || rank > 7 ? undefined : (rank * 8 + file) as Square);
const fileName = (f: number) => 'abcdefgh'[f];
const pawnDefends = (pos: Chess, c: Color, sq: Square) => {
  const back = c === 'white' ? -1 : 1;
  return [-1, 1].some((df) => { const s = sqAt(squareFile(sq) + df, squareRank(sq) + back); return s !== undefined && pos.board.get(s)?.role === 'pawn' && pos.board.get(s)?.color === c; });
};
const noQueens = (pos: Chess) => pos.board.queen.size() === 0;

interface Hit { theme: Theme; detail: Record<string, string> }
type Theme = 'minority-attack' | 'iqp-break' | 'iqp-blockade' | 'outpost' | 'open-file' | 'doubled-rooks' | 'seventh' | 'chain-base' | 'hanging-break';

/** Detectors look at the position BEFORE the move and the master's move. */
function detect(pos: Chess, mv: { from: Square; to: Square; promotion?: string }): Hit | null {
  const piece = pos.board.get(mv.from);
  if (!piece) return null;
  const c = piece.color, o = opp(c);
  const capture = !!pos.board.get(mv.to);
  const ff = squareFile(mv.from), tf = squareFile(mv.to);

  if (piece.role === 'pawn' && !capture && ff === tf) {
    // minority attack: Carlsbad structure, b-pawn advance
    if (ff === 1 && rel(mv.to, c) >= 3 && pawnsOn(pos, c, 3).some((s) => rel(s, c) === 3) && pawnsOn(pos, o, 3).some((s) => rel(s, o) === 3)
      && !hasPawnOn(pos, c, 2) && hasPawnOn(pos, o, 2) && !hasPawnOn(pos, o, 4) && hasPawnOn(pos, o, 1))
      return { theme: 'minority-attack', detail: {} };
    // IQP break d4-d5 (own isolated d-pawn)
    if (ff === 3 && rel(mv.from, c) === 3 && !hasPawnOn(pos, c, 2) && !hasPawnOn(pos, c, 4))
      return { theme: 'iqp-break', detail: {} };
    // hanging pawns c4+d4 (no b/e pawns, opponent has no c/d pawns) advancing
    if ((ff === 2 || ff === 3) && rel(mv.from, c) === 3 && pawnsOn(pos, c, 2).some((s) => rel(s, c) === 3) && pawnsOn(pos, c, 3).some((s) => rel(s, c) === 3)
      && !hasPawnOn(pos, c, 1) && !hasPawnOn(pos, c, 4) && !hasPawnOn(pos, o, 2) && !hasPawnOn(pos, o, 3))
      return { theme: 'hanging-break', detail: {} };
    // pawn-chain base: the pushed pawn attacks an enemy chain member that defends a blocked enemy pawn
    const fwd = c === 'white' ? 1 : -1;
    for (const df of [-1, 1]) {
      const b = sqAt(tf + df, squareRank(mv.to) + fwd);
      if (b === undefined || pos.board.get(b)?.role !== 'pawn' || pos.board.get(b)?.color !== o) continue;
      // b defends x (diagonally "ahead" from o's point of view = towards c's side)
      for (const dx of [-1, 1]) {
        const x = sqAt(squareFile(b) + dx, squareRank(b) - fwd);
        if (x === undefined || pos.board.get(x)?.role !== 'pawn' || pos.board.get(x)?.color !== o) continue;
        const blocker = sqAt(squareFile(x), squareRank(x) - fwd);
        if (blocker !== undefined && pos.board.get(blocker)?.role === 'pawn' && pos.board.get(blocker)?.color === c)
          return { theme: 'chain-base', detail: { base: makeSquare(b) } };
      }
    }
  }
  if (piece.role === 'knight' && !capture) {
    // blockade of an enemy isolated d-pawn
    const oD = pawnsOn(pos, o, 3).find((s) => rel(s, o) === 3);
    if (oD !== undefined && !hasPawnOn(pos, o, 2) && !hasPawnOn(pos, o, 4)) {
      const front = sqAt(3, squareRank(oD) + (o === 'white' ? 1 : -1));
      if (front === mv.to) return { theme: 'iqp-blockade', detail: { square: makeSquare(mv.to) } };
    }
    // outpost: enemy half, pawn-supported, no enemy pawn on adjacent files can ever attack it
    const rr = rel(mv.to, c);
    if ((rr === 4 || rr === 5) && pawnDefends(pos, c, mv.to)) {
      const attackable = [-1, 1].some((df) => pawnsOn(pos, o, tf + df).some((s) => rel(s, c) > rr));
      if (!attackable) return { theme: 'outpost', detail: { square: makeSquare(mv.to) } };
    }
  }
  if (piece.role === 'rook' && !capture) {
    const pawnsOnFile = hasPawnOn(pos, c, tf) || hasPawnOn(pos, o, tf);
    const myRooks = [...pos.board.pieces(c, 'rook')];
    const theirMajors = [...pos.board.pieces(o, 'rook'), ...pos.board.pieces(o, 'queen')];
    if (ff !== tf && !pawnsOnFile) {
      const otherRookThere = myRooks.some((s) => s !== mv.from && squareFile(s) === tf);
      if (otherRookThere) return { theme: 'doubled-rooks', detail: { file: fileName(tf) } };
      if (!theirMajors.some((s) => squareFile(s) === tf) && !myRooks.some((s) => squareFile(s) === tf))
        return { theme: 'open-file', detail: { file: fileName(tf) } };
    }
  }
  if (piece.role === 'rook' && noQueens(pos) && rel(mv.to, c) === 6 && rel(mv.from, c) !== 6) {
    const theirPawns7 = [...pos.board.pieces(o, 'pawn')].filter((s) => rel(s, c) === 6).length;
    const king = [...pos.board.pieces(o, 'king')][0];
    if (theirPawns7 >= 1 || (king !== undefined && rel(king, c) === 7)) return { theme: 'seventh', detail: {} };
  }
  return null;
}

// ---------------- theme texts (our own words) ----------------
const THEMES: Record<Theme, { section: string; hint: string; explain: (san: string, d: Record<string, string>) => string }> = {
  'minority-attack': { section: 'minority-attack', hint: 'Two queenside pawns against three: use them as a battering ram against the enemy c-pawn.',
    explain: (s) => `${s}: the minority attack. The b-pawn advances to exchange on the c-file, leaving the opponent with a weak pawn on a half-open file, a long-term target for the rooks.` },
  'iqp-break': { section: 'isolated-pawns', hint: 'The isolated pawn gives its owner space and activity; sometimes the pawn itself is the lever.',
    explain: (s) => `${s}: the owner of the isolani breaks with d5 at the right moment, opening lines for the active pieces before the pawn can become a static weakness.` },
  'iqp-blockade': { section: 'blockade', hint: 'Stop the isolated pawn in its tracks. Which piece blockades best?',
    explain: (s, d) => `${s}: a knight on ${d.square}, directly in front of the isolated pawn, is the ideal blockader: no pawn can drive it away and it eyes key squares in both camps.` },
  'outpost': { section: 'support-points', hint: 'Look for a square in the enemy camp that your pawns support and theirs can never attack.',
    explain: (s, d) => `${s}: the knight settles on ${d.square}, a support point: protected by a pawn and immune to enemy pawns. It can only be removed by trading a piece for it.` },
  'open-file': { section: 'who-owns-the-file', hint: 'Rooks need open files. Is there one that nobody controls yet?',
    explain: (s, d) => `${s}: the rook seizes the open ${d.file}-file before the opponent can contest it. Owning the file prepares an invasion of the 7th and 8th ranks.` },
  'doubled-rooks': { section: 'doubled-rooks', hint: 'One rook on a file is good. How do you make the pressure overwhelming?',
    explain: (s, d) => `${s}: doubling rooks on the ${d.file}-file doubles the pressure and makes it very hard for the opponent to challenge the file.` },
  'seventh': { section: 'active-rook', hint: 'In rook endgames activity is everything. Where does your rook do the most damage?',
    explain: (s) => `${s}: the rook reaches the 7th rank, attacking pawns from the side and cutting off the enemy king: the essence of an active rook.` },
  'chain-base': { section: 'pawn-chain', hint: 'When pawn chains are locked, strike the enemy chain at its base.',
    explain: (s, d) => `${s}: this pawn move hits the enemy chain at ${d.base}. Undermining the chain's base weakens the whole chain and frees your position.` },
  'hanging-break': { section: 'hanging-pawns', hint: 'Hanging pawns are dynamic: use them before they become targets.',
    explain: (s) => `${s}: the hanging pawns advance at the right moment, opening lines and gaining space instead of waiting to be attacked.` },
};

// ---------------- scan games ----------------
interface Cand { theme: Theme; fen: string; uci: string; san: string; detail: Record<string, string>; game: MasterStep['game']; gameKey: string }
const reservoir = new Map<Theme, { seen: number; items: Cand[] }>();
let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
function offer(c: Cand) {
  const r = reservoir.get(c.theme) ?? { seen: 0, items: [] };
  r.seen++;
  if (r.items.length < CAND_CAP) r.items.push(c);
  else { const j = Math.floor(rnd() * r.seen); if (j < CAND_CAP) r.items[j] = c; }
  reservoir.set(c.theme, r);
}

let games = 0, used = 0;
function onGame(game: Game<PgnNodeData>) {
  games++;
  const h = game.headers;
  const we = Number(h.get('WhiteElo')), be = Number(h.get('BlackElo'));
  if (!(we >= MIN_ELO && be >= MIN_ELO)) return;
  // humans only: OTB players carry FIDE ids; engine events (TCEC/CCC broadcasts) do not
  if (!(Number(h.get('WhiteFideId')) > 0 && Number(h.get('BlackFideId')) > 0)) return;
  if ((h.get('Variant') ?? 'Standard') !== 'Standard' || h.has('FEN')) return;
  if (/blitz|rapid|bullet|armageddon|960|freestyle/i.test(`${h.get('Event')} ${h.get('TimeControl')} ${h.get('BroadcastName')}`)) return;
  const start = startingPosition(h);
  if (start.isErr) return;
  const pos = start.value as Chess;
  used++;
  let ply = 0;
  const meta: MasterStep['game'] = {
    white: h.get('White') ?? '?', black: h.get('Black') ?? '?', whiteElo: we, blackElo: be,
    event: h.get('BroadcastName') ?? h.get('Event') ?? '', date: (h.get('Date') ?? '').replace(/\./g, '-'), moveNo: 0,
    url: h.get('GameURL') ?? undefined,
  };
  const key = h.get('GameURL') ?? `${meta.white}-${meta.black}-${meta.date}`;
  for (const node of game.moves.mainline()) {
    const mv = parseSan(pos, node.san);
    if (!mv || !('from' in mv)) break;
    const moveNo = Math.floor(ply / 2) + 1;
    if (moveNo >= 12 && moveNo <= 60) {
      const hit = detect(pos, mv as { from: Square; to: Square });
      if (hit) offer({ theme: hit.theme, fen: makeFen(pos.toSetup()), uci: toStdUci(pos, mv), san: makeSan(pos, mv), detail: hit.detail, game: { ...meta, moveNo }, gameKey: key });
    }
    pos.play(mv);
    ply++;
  }
}

async function scan() {
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.pgn.zst')).sort() : [];
  if (!files.length) { console.error(`No broadcast PGN files in ${DIR}`); process.exit(1); }
  for (const f of files) {
    const parser = new PgnParser((g, err) => { if (!err) onGame(g); });
    await new Promise<void>((res, rej) => {
      const z = spawn('zstd', ['-dc', join(DIR, f)], { stdio: ['ignore', 'pipe', 'inherit'] });
      z.stdout.setEncoding('utf8');
      z.stdout.on('data', (chunk: string) => parser.parse(chunk, { stream: true }));
      z.on('close', (code) => { parser.parse(''); code === 0 ? res() : rej(new Error(`zstd exited ${code}`)); });
    });
    console.log(`${f}: ${games} games read, ${used} master games scanned`);
  }
}

// ---------------- verify with Stockfish 19 ----------------
const score = (l?: { cp?: number; mate?: number }) => (!l ? -99999 : l.mate !== undefined ? (l.mate > 0 ? 100000 - l.mate : -100000 - l.mate) : l.cp ?? 0);

async function verify(): Promise<Record<string, MasterStep[]>> {
  const out: Record<string, MasterStep[]> = {};
  const queue: Cand[] = [];
  for (const [theme, r] of reservoir) {
    console.log(`${theme.padEnd(16)} ${String(r.seen).padStart(6)} detected, ${r.items.length} sampled`);
    queue.push(...r.items.sort(() => rnd() - 0.5));
  }
  const accepted = new Map<Theme, Cand[]>();
  const usedGames = new Set<string>();
  let next = 0;
  const worker = async () => {
    const e = new Engine(SF, 2, 128);
    await e.init();
    while (next < queue.length) {
      const c = queue[next++];
      if (!accepted.has(c.theme)) accepted.set(c.theme, []);
      if (accepted.get(c.theme)!.length >= PER_THEME || usedGames.has(c.gameKey + c.theme)) continue;
      const { best, lines } = await e.search(c.fen, 2, 18, 4000, 2);
      const l1 = lines.get(1), l2 = lines.get(2);
      const s1 = score(l1), s2 = score(l2);
      const fair = best === c.uci && s1 - s2 >= 40 && s1 >= -60 && s1 <= 300;
      const acc = accepted.get(c.theme)!;   // re-read after the await: other workers may have added
      if (fair && acc.length < PER_THEME && !usedGames.has(c.gameKey + c.theme)) {
        usedGames.add(c.gameKey + c.theme);
        acc.push(c);
        console.log(`  + ${c.theme} ${c.san} (${s1 >= 0 ? '+' : ''}${(s1 / 100).toFixed(2)}, gap ${((s1 - s2) / 100).toFixed(2)}) ${c.game.white}-${c.game.black}`);
      }
    }
    e.quit();
  };
  await Promise.all(Array.from({ length: PROCS }, worker));
  for (const [theme, list] of accepted) {
    const t = THEMES[theme];
    for (const c of list) {
      const color = c.fen.split(' ')[1] === 'w' ? 'white' : 'black';
      (out[t.section] ??= []).push({
        type: 'master', id: `m-${theme}-${Math.abs(hash(c.fen + c.uci)).toString(36)}`, fen: c.fen, orientation: color,
        line: { uci: [c.uci], san: [c.san], nags: ['!'] }, theme,
        prompt: `${color === 'white' ? 'White' : 'Black'} to play. Find the move the master chose.`,
        hint: t.hint, explanation: t.explain(c.san, c.detail), game: c.game,
      });
    }
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => (a.game.whiteElo ?? 0) + (a.game.blackElo ?? 0) - (b.game.whiteElo ?? 0) - (b.game.blackElo ?? 0));
  return out;
}

function hash(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

(async () => {
  await scan();
  const out = await verify();
  writeFileSync(join(ROOT, 'content-src', 'masters.json'), JSON.stringify(out, null, 1));
  console.log('wrote content-src/masters.json:', Object.entries(out).map(([k, v]) => `${k}=${v.length}`).join(' '));
})();
