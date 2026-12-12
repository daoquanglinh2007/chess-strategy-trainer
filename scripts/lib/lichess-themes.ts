// Theme matching for Lichess puzzles (shared by select-lichess and select-practice).
import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { parseUci, parseSquare } from 'chessops';
import { fromStdUci } from '../../src/lib/uci.ts';

export function special(name: string, fen: string, moves: string[]): boolean {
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

export function matches(spec: string, themes: Set<string>, fen: string, moves: string[]): boolean {
  if (spec.startsWith('special:')) {
    const name = spec.slice(8);
    if (!themes.has('kingsideAttack') && !themes.has('mate') && !themes.has('sacrifice')) return false;
    return special(name, fen, moves);
  }
  return spec.split('+').every((t) => themes.has(t));
}

