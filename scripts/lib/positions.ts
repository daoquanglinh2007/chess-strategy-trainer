// Enumerates the positions in a step where the student must find a move.
import { Chess } from 'chessops/chess';
import { parseFen, makeFen } from 'chessops/fen';
import { fromStdUci } from '../../src/lib/uci.ts';
import type { Step } from '../../src/lib/types.ts';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function walk(fen: string, uci: string[], studentParity: number): string[] {
  const out: string[] = [];
  const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
  for (let i = 0; i < uci.length; i++) {
    if (i % 2 === studentParity) out.push(makeFen(pos.toSetup()));
    const mv = fromStdUci(pos, uci[i]);
    if (!mv) break;
    pos.play(mv);
  }
  return out;
}

/** FENs where the student is to move, plus how deep they deserve to be analysed. */
export function studentPositions(s: Step): { fens: string[]; kind: 'book' | 'lichess' } {
  switch (s.type) {
    case 'puzzle': return { fens: walk(s.fen, s.line.uci, 0), kind: 'book' };
    case 'concept': return { fens: s.setup ? [] : [s.fen], kind: 'book' };
    case 'opening': return { fens: walk(START_FEN, s.line.uci, s.studentSide === 'white' ? 0 : 1), kind: 'book' };
    case 'lichess': return { fens: walk(s.puzzle.fen, s.puzzle.moves, 1), kind: 'lichess' };
    case 'question': return { fens: [], kind: 'book' };
    case 'master': return { fens: walk(s.fen, s.line.uci, 0), kind: 'book' };
  }
}
