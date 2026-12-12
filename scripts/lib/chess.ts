// Helpers to turn the book's printed move lines into verified UCI/SAN sequences.
import { Chess } from 'chessops/chess';
import { parseFen, makeFen, INITIAL_FEN, makeBoardFen } from 'chessops/fen';
import { parseSan, makeSanAndPlay } from 'chessops/san';
import { parseSquare } from 'chessops';
import { toStdUci } from '../../src/lib/uci.ts';
import type { Color } from 'chessops';

export interface Token {
  moveNo: number | null;
  color: Color | null; // inferred from move-number syntax when present
  san: string;         // cleaned SAN (no annotation glyphs)
  nag: string;         // '!', '?', '!?', '?!', '!!', '??' or ''
}

const NAG_RE = /(!!|\?\?|!\?|\?!|!|\?)+$/;
const SKIP = new Set(['mate', 'e.p.', 'ep', '1-0', '0-1', '1/2-1/2', '½-½', '+-', '-+', '=', '+=', '=+', '±', '∓', '...', '…']);

export function tokenize(line: string): Token[] {
  const out: Token[] = [];
  // Drop parenthetical comments; normalize unicode and castling zeros.
  const text = line
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/0-0-0/g, 'O-O-O')
    .replace(/0-0/g, 'O-O');
  let moveNo: number | null = null;
  let nextColor: Color | null = null;
  for (let raw of text.split(/\s+/)) {
    if (!raw) continue;
    // move number prefix like "12." "12..." "12.Nf3" "12...Nf3"
    const m = raw.match(/^(\d+)(\.{1,3})(.*)$/);
    if (m) {
      moveNo = Number(m[1]);
      nextColor = m[2].length >= 2 ? 'black' : 'white';
      raw = m[3];
      if (!raw) continue;
    }
    if (SKIP.has(raw.toLowerCase())) continue;
    let nag = '';
    const n = raw.match(NAG_RE);
    if (n) { nag = n[0]; raw = raw.slice(0, -n[0].length); }
    raw = raw.replace(/[,;]+$/, '').replace(/e\.p\.?$/, '');
    if (!raw || SKIP.has(raw)) continue;
    // promotion without '=' (e8Q) -> e8=Q
    raw = raw.replace(/^([a-h](?:x[a-h])?[18])([QRBN])/, '$1=$2');
    // trailing '#'/'+' are fine for parseSan; strip anyway for clean SAN
    out.push({ moveNo, color: nextColor, san: raw.replace(/[+#]+$/, ''), nag });
    nextColor = nextColor === 'white' ? 'black' : nextColor === 'black' ? 'white' : null;
  }
  return out;
}

export function setupFromPlacement(placement: string, turn: 'w' | 'b', fullmove = 1): string {
  const rows = expand(placement);
  const at = (sq: string) => rows[8 - Number(sq[1])][sq.charCodeAt(0) - 97];
  let castling = '';
  if (at('e1') === 'K') { if (at('h1') === 'R') castling += 'K'; if (at('a1') === 'R') castling += 'Q'; }
  if (at('e8') === 'k') { if (at('h8') === 'r') castling += 'k'; if (at('a8') === 'r') castling += 'q'; }
  return `${placement} ${turn} ${castling || '-'} - 0 ${Math.max(1, fullmove)}`;
}

function expand(placement: string): string[][] {
  return placement.split('/').map((r) => {
    const row: string[] = [];
    for (const ch of r) { if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) row.push('.'); else row.push(ch); }
    return row;
  });
}

export function positionFromFen(fen: string): Chess {
  return Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
}

export function tryPosition(fen: string): { pos?: Chess; error?: string } {
  const setup = parseFen(fen);
  if (setup.isErr) return { error: `bad FEN: ${setup.error.message}` };
  const pos = Chess.fromSetup(setup.value);
  if (pos.isErr) return { error: `illegal position: ${pos.error.message}` };
  return { pos: pos.value };
}

export interface Replay {
  ok: boolean;
  error?: string;
  uci: string[];
  san: string[];
  nags: string[];
  fens: string[];      // FEN before each move, plus final FEN at the end
  endFen: string;
}

export function replay(startFen: string, tokens: Token[]): Replay {
  const res: Replay = { ok: true, uci: [], san: [], nags: [], fens: [], endFen: startFen };
  const t = tryPosition(startFen);
  if (!t.pos) return { ...res, ok: false, error: t.error };
  const pos = t.pos;
  for (const tok of tokens) {
    if (tok.color && tok.color !== pos.turn) {
      return { ...res, ok: false, error: `move ${tok.moveNo}${tok.color === 'white' ? '.' : '...'}${tok.san}: expected ${pos.turn} to move` };
    }
    const mv = parseSan(pos, tok.san);
    if (!mv) return { ...res, ok: false, error: `illegal/ambiguous move "${tok.san}" (${pos.turn} to move) in ${makeFen(pos.toSetup())}` };
    res.fens.push(makeFen(pos.toSetup()));
    res.uci.push(toStdUci(pos, mv));
    res.nags.push(tok.nag);
    res.san.push(makeSanAndPlay(pos, mv));
  }
  res.endFen = makeFen(pos.toSetup());
  res.fens.push(res.endFen);
  return res;
}

export function boardOf(fen: string): string { return fen.split(' ')[0]; }

export const START_FEN = INITIAL_FEN;
export { makeFen, parseFen, makeBoardFen, parseSquare };
