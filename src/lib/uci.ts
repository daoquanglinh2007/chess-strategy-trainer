// Standard UCI (castling as e1g1, like Stockfish and Lichess) <-> chessops moves (castling as king-takes-rook).
import { castlingSide, normalizeMove, type Position } from 'chessops/chess';
import { makeUci, parseUci, kingCastlesTo, type Move } from 'chessops';

export function toStdUci(pos: Position, move: Move): string {
  const side = castlingSide(pos, move);
  if (side && 'from' in move) return makeUci({ from: move.from, to: kingCastlesTo(pos.turn, side) });
  return makeUci(move);
}

/** Parses standard (or chessops-style) UCI into a legal move for this position, or undefined. */
export function fromStdUci(pos: Position, uci: string): Move | undefined {
  const raw = parseUci(uci);
  if (!raw) return undefined;
  const mv = normalizeMove(pos, raw);
  return pos.isLegal(mv) ? mv : undefined;
}
