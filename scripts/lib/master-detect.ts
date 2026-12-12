// Theme detectors and game scanning for mining strategic positions from master games.
import { spawn } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PgnParser, startingPosition, type Game, type PgnNodeData } from 'chessops/pgn';
import { parseSan, makeSan } from 'chessops/san';
import { makeFen } from 'chessops/fen';
import { squareFile, squareRank, makeSquare, type Color, type Square } from 'chessops';
import type { Chess } from 'chessops/chess';
import type { MasterStep } from '../../src/lib/types.ts';
import { toStdUci } from '../../src/lib/uci.ts';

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

export interface Hit { theme: Theme; detail: Record<string, string> }
export type Theme = 'minority-attack' | 'iqp-break' | 'iqp-blockade' | 'outpost' | 'open-file' | 'doubled-rooks' | 'seventh' | 'chain-base' | 'hanging-break';

/** Detectors look at the position BEFORE the move and the master's move. */
export function detect(pos: Chess, mv: { from: Square; to: Square; promotion?: string }): Hit | null {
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
export const THEMES: Record<Theme, { section: string; hint: string; explain: (san: string, d: Record<string, string>) => string }> = {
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
export interface Cand {
  theme: Theme; fen: string; uci: string; san: string; detail: Record<string, string>;
  game: MasterStep['game']; gameKey: string;
  quiet: boolean;            // no capture and no check
  cont: string[];            // the game's next plies (UCI), for multi-move lines
}

/** Streams every broadcast file, calling onCand for each detected theme move in 2400+ human classical games. */
export async function scanGames(dir: string, minElo: number, onCand: (c: Cand) => void, log = true) {
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.pgn.zst')).sort() : [];
  if (!files.length) throw new Error(`No broadcast PGN files in ${dir}`);
  let games = 0, used = 0;
  const onGame = (game: Game<PgnNodeData>) => {
    games++;
    const h = game.headers;
    const we = Number(h.get('WhiteElo')), be = Number(h.get('BlackElo'));
    if (!(we >= minElo && be >= minElo)) return;
    // humans only: OTB players carry FIDE ids; engine events (TCEC/CCC broadcasts) do not
    if (!(Number(h.get('WhiteFideId')) > 0 && Number(h.get('BlackFideId')) > 0)) return;
    if ((h.get('Variant') ?? 'Standard') !== 'Standard' || h.has('FEN')) return;
    if (/blitz|rapid|bullet|armageddon|960|freestyle/i.test(`${h.get('Event')} ${h.get('TimeControl')} ${h.get('BroadcastName')}`)) return;
    const start = startingPosition(h);
    if (start.isErr) return;
    const pos = start.value as Chess;
    used++;
    const meta: MasterStep['game'] = {
      white: h.get('White') ?? '?', black: h.get('Black') ?? '?', whiteElo: we, blackElo: be,
      event: h.get('BroadcastName') ?? h.get('Event') ?? '', date: (h.get('Date') ?? '').replace(/\./g, '-'), moveNo: 0,
      url: h.get('GameURL') ?? undefined,
    };
    const key = h.get('GameURL') ?? `${meta.white}-${meta.black}-${meta.date}`;
    // replay the whole game first so each candidate knows the continuation
    const plies: { fen: string; mv: { from: Square; to: Square }; uci: string; san: string; capture: boolean; check: boolean }[] = [];
    for (const node of game.moves.mainline()) {
      const mv = parseSan(pos, node.san);
      if (!mv || !('from' in mv)) break;
      const fen = makeFen(pos.toSetup());
      const capture = !!pos.board.get(mv.to);
      const uci = toStdUci(pos, mv); const san = makeSan(pos, mv);
      const hit = Math.floor(plies.length / 2) + 1 >= 12 && Math.floor(plies.length / 2) + 1 <= 60 ? detect(pos, mv as { from: Square; to: Square }) : null;
      pos.play(mv);
      plies.push({ fen, mv: mv as { from: Square; to: Square }, uci, san, capture, check: pos.isCheck() });
      if (hit) (plies[plies.length - 1] as unknown as { hit: Hit }).hit = hit;
    }
    plies.forEach((p, i) => {
      const hit = (p as unknown as { hit?: Hit }).hit;
      if (!hit) return;
      onCand({ theme: hit.theme, fen: p.fen, uci: p.uci, san: p.san, detail: hit.detail, game: { ...meta, moveNo: Math.floor(i / 2) + 1 },
        gameKey: key, quiet: !p.capture && !p.check, cont: plies.slice(i + 1, i + 7).map((x) => x.uci) });
    });
  };
  for (const f of files) {
    const parser = new PgnParser((g, err) => { if (!err) onGame(g); });
    await new Promise<void>((res, rej) => {
      const z = spawn('zstd', ['-dc', join(dir, f)], { stdio: ['ignore', 'pipe', 'inherit'] });
      z.stdout.setEncoding('utf8');
      z.stdout.on('data', (chunk: string) => parser.parse(chunk, { stream: true }));
      z.on('close', (code) => { parser.parse(''); code === 0 ? res() : rej(new Error(`zstd exited ${code}`)); });
    });
    if (log) console.log(`${f}: ${games} games read, ${used} master games scanned`);
  }
}

export function hash(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
