// Chess helpers for the UI (chessops).
import { Chess } from 'chessops/chess';
import { parseFen, makeFen } from 'chessops/fen';
import { makeSanAndPlay, makeSan } from 'chessops/san';
import { chessgroundDests } from 'chessops/compat';
import { makeSquare, parseSquare, type Move } from 'chessops';
import type { Key } from 'chessground/types';
import { fromStdUci, toStdUci } from './uci';
import type { Score } from './types';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function position(fen: string): Chess {
  return Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
}
export const fenOf = (pos: Chess) => makeFen(pos.toSetup());
export const dests = (pos: Chess) => chessgroundDests(pos) as Map<Key, Key[]>;
export const turnColor = (pos: Chess) => pos.turn;

/** Plays a standard-UCI move on a copy; returns the new position and SAN, or null if illegal. */
export function playUci(pos: Chess, uci: string): { pos: Chess; san: string; move: Move } | null {
  const next = pos.clone();
  const mv = fromStdUci(next, uci);
  if (!mv) return null;
  const san = makeSanAndPlay(next, mv);
  return { pos: next, san, move: mv };
}

export function sanOf(pos: Chess, uci: string): string {
  const mv = fromStdUci(pos, uci);
  return mv ? makeSan(pos, mv) : uci;
}

/** Board move from chessground (orig, dest) -> standard UCI, choosing a promotion piece. */
export function uciFromBoard(pos: Chess, orig: string, dest: string, preferPromo?: string): string | null {
  const from = parseSquare(orig); const to = parseSquare(dest);
  if (from === undefined || to === undefined) return null;
  const piece = pos.board.get(from);
  let promo = '';
  if (piece?.role === 'pawn' && (dest[1] === '8' || dest[1] === '1')) promo = preferPromo ?? 'q';
  const mv = fromStdUci(pos, orig + dest + promo);
  return mv ? toStdUci(pos, mv) : null;
}

/** "12...Nf6 13.Bg5 h6" style text for a line of standard UCI moves from a FEN. */
export function lineText(fen: string, ucis: string[], max = 99): string {
  const pos = position(fen);
  let num = Number(fen.split(' ')[5] ?? 1) || 1;
  const parts: string[] = [];
  for (let i = 0; i < ucis.length && i < max; i++) {
    const r = playUci(pos, ucis[i]);
    if (!r) break;
    const white = pos.turn === 'white';
    if (white) parts.push(`${num}.${r.san}`);
    else parts.push(i === 0 ? `${num}...${r.san}` : r.san);
    if (!white) num++;
    // advance in place
    const mv = fromStdUci(pos, ucis[i])!;
    pos.play(mv);
  }
  return parts.join(' ');
}

/** SAN move list with numbers for display: [{label:'12.', san:'Nf3'}...] */
export function numberedSans(fen: string, sans: string[]): { num: string; san: string }[] {
  let num = Number(fen.split(' ')[5] ?? 1) || 1;
  let white = fen.split(' ')[1] === 'w';
  return sans.map((san, i) => {
    const label = white ? `${num}.` : i === 0 ? `${num}...` : '';
    if (!white) num++;
    white = !white;
    return { num: label, san };
  });
}

export function lastMoveKeys(move: Move | undefined): Key[] | undefined {
  if (!move || !('from' in move)) return undefined;
  return [makeSquare(move.from) as Key, makeSquare(move.to) as Key];
}

export function checkColor(pos: Chess): 'white' | 'black' | false {
  return pos.isCheck() ? pos.turn : false;
}

/** Converts a side-to-move score to White's point of view. */
export function whitePov(score: Score, turn: 'white' | 'black'): Score {
  if (turn === 'white') return score;
  return { cp: score.cp !== undefined ? -score.cp : undefined, mate: score.mate !== undefined ? -score.mate : undefined };
}

export function formatScore(s: Score | undefined): string {
  if (!s) return '…';
  if (s.mate !== undefined) return s.mate === 0 ? '#' : `${s.mate > 0 ? '' : '-'}M${Math.abs(s.mate)}`;
  const v = (s.cp ?? 0) / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
}

/** A single number for comparisons, from the side-to-move POV. */
export function scoreValue(s: Score | undefined): number {
  if (!s) return 0;
  if (s.mate !== undefined) return s.mate > 0 ? 100000 - s.mate : -100000 - s.mate;
  return s.cp ?? 0;
}

/** Bar fill (0..1) for White from a White-POV score. */
export function barFill(s: Score | undefined): number {
  if (!s) return 0.5;
  if (s.mate !== undefined) return s.mate > 0 ? 1 : s.mate < 0 ? 0 : 0.5;
  const cp = Math.max(-1000, Math.min(1000, s.cp ?? 0));
  return 1 / (1 + Math.exp(-0.004 * cp));
}
