// Glicko-2 (Glickman, 2012), as used by Lichess for puzzle ratings. One update per puzzle attempt:
// the puzzle's rating is the "opponent", and solving it counts as a win.

export interface Rating { r: number; rd: number; vol: number; n: number }

const SCALE = 173.7178;
const TAU = 0.5;
export const INITIAL: Rating = { r: 1700, rd: 300, vol: 0.06, n: 0 };
export const PROVISIONAL_RD = 110;

export function update(p: Rating, oppR: number, oppRd: number, score: number): Rating {
  const mu = (p.r - 1500) / SCALE, phi = p.rd / SCALE;
  const muJ = (oppR - 1500) / SCALE, phiJ = oppRd / SCALE;
  const g = 1 / Math.sqrt(1 + (3 * phiJ * phiJ) / (Math.PI * Math.PI));
  const E = 1 / (1 + Math.exp(-g * (mu - muJ)));
  const v = 1 / (g * g * E * (1 - E));
  const delta = v * g * (score - E);

  // new volatility (Illinois algorithm)
  const a = Math.log(p.vol * p.vol);
  const f = (x: number) => {
    const ex = Math.exp(x);
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * (phi * phi + v + ex) ** 2) - (x - a) / (TAU * TAU);
  };
  let A = a, B: number;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else { let k = 1; while (f(a - k * TAU) < 0) k++; B = a - k * TAU; }
  let fA = f(A), fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else fA /= 2;
    B = C; fB = fC;
  }
  const vol = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + vol * vol);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * g * (score - E);
  return { r: muNew * SCALE + 1500, rd: Math.max(45, Math.min(350, phiNew * SCALE)), vol, n: p.n + 1 };
}

/** Probability of solving a puzzle of rating `puzzle` at rating `p` (for display). */
export function expected(p: Rating, puzzle: number): number {
  return 1 / (1 + 10 ** ((puzzle - p.r) / 400));
}
