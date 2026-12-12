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
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MasterStep } from '../src/lib/types.ts';
import { Engine } from './lib/uci-engine.ts';
import { scanGames, THEMES, hash, type Cand, type Theme } from './lib/master-detect.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const DIR = process.env.BROADCAST_DIR ?? join(ROOT, '.cache', 'broadcast');
const SF = process.env.STOCKFISH_PATH ?? join(ROOT, '.stockfish', 'sf');
const MIN_ELO = Number(process.env.MIN_ELO ?? 2400);
const PER_THEME = Number(process.env.PER_THEME ?? 8);
const CAND_CAP = 400;           // reservoir size per theme before engine verification
const PROCS = Number(process.env.SF_PROCS ?? 5);

// ---------------- candidates ----------------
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


(async () => {
  await scanGames(DIR, MIN_ELO, offer);
  const out = await verify();
  writeFileSync(join(ROOT, 'content-src', 'masters.json'), JSON.stringify(out, null, 1));
  console.log('wrote content-src/masters.json:', Object.entries(out).map(([k, v]) => `${k}=${v.length}`).join(' '));
})();
