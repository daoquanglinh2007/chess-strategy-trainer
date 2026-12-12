// Lichess Syzygy tablebase (perfect play for positions with up to 7 pieces). Public, CORS-enabled.
// Only the position (FEN) is sent. Results are memoised; failures fall back to Stockfish.

export type TbCategory = 'win' | 'loss' | 'draw' | 'cursed-win' | 'blessed-loss' | 'maybe-win' | 'maybe-loss' | 'unknown';
export interface TbMove { uci: string; san: string; category: TbCategory; dtz: number | null; dtm: number | null }
export interface TbResult { category: TbCategory; dtz: number | null; dtm: number | null; moves: TbMove[] }

const memo = new Map<string, Promise<TbResult | null>>();
export const TB_MAX_PIECES = 7;

export function pieceCount(fen: string): number {
  return fen.split(' ')[0].replace(/[^a-zA-Z]/g, '').length;
}

export function probe(fen: string): Promise<TbResult | null> {
  if (pieceCount(fen) > TB_MAX_PIECES) return Promise.resolve(null);
  const key = fen.split(' ').slice(0, 4).join(' ');
  let p = memo.get(key);
  if (!p) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    p = fetch(`https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`, { signal: ctrl.signal, mode: 'cors', credentials: 'omit' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j ? { category: j.category, dtz: j.dtz, dtm: j.dtm, moves: j.moves ?? [] } as TbResult : null))
      .catch(() => null)
      .finally(() => clearTimeout(t));
    p.then((r) => { if (!r) memo.delete(key); });
    memo.set(key, p);
  }
  return p;
}

/** Outcome class from the side-to-move's point of view. */
export function outcome(c: TbCategory): 'win' | 'draw' | 'loss' | 'unknown' {
  if (c === 'win' || c === 'maybe-win') return 'win';
  if (c === 'loss' || c === 'maybe-loss') return 'loss';
  if (c === 'draw' || c === 'cursed-win' || c === 'blessed-loss') return 'draw';
  return 'unknown';
}
